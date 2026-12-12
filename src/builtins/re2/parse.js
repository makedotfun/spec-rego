// Go's regexp syntax (RE2) parsed to an AST: alternation, concatenation, captures, repetition and the flags
// i, m, s, U scoped as Go scopes them; escapes and character classes are re2/parse-escape.js. A syntax error is
// a RegoError carrying Go's message `error parsing regexp: <what>: \`<expr>\``, which the builtin that asked
// wraps with its own name.

import { CODES, regoError } from '../../core/errors.js';
import { dotPred, foldRanges, literalPred } from './classes.js';
import { charNode, concatOf, cpOf, escapeAtom, isAlnum, parseClass } from './parse-escape.js';

const isDigit = (ch) => ch >= '0' && ch <= '9';

class Parser {
  constructor(pattern) {
    this.pattern = pattern;
    this.chars = [...pattern];
    this.pos = 0;
    this.groups = 0;
    this.names = [];
  }

  error(what, expr) {
    throw regoError(CODES.evalBuiltin, `error parsing regexp: ${what}: \`${expr}\``);
  }

  peek() { return this.chars[this.pos]; }

  slice(from, to = this.pos) { return this.chars.slice(from, to).join(''); }

  parse() {
    const node = this.parseAlt({ i: false, m: false, s: false, U: false });
    if (this.pos < this.chars.length) {
      this.pos++;
      this.error('unexpected )', this.slice(0));
    }
    return { node, groups: this.groups, names: this.names };
  }

  parseAlt(flags) {
    const parts = [this.parseConcat(flags)];
    while (this.peek() === '|') {
      this.pos++;
      parts.push(this.parseConcat(flags));
    }
    return parts.length === 1 ? parts[0] : { t: 'alt', parts };
  }

  parseConcat(flagsIn) {
    let flags = flagsIn;
    const parts = [];
    while (this.pos < this.chars.length && this.peek() !== '|' && this.peek() !== ')') {
      const atom = this.parseAtom(flags);
      if (atom.flags !== undefined) {
        flags = atom.flags;
        continue;
      }
      parts.push(this.parseRepeat(atom.node, flags));
    }
    return concatOf(parts);
  }

  repeatAt(pos) {
    const ch = this.chars[pos];
    if (ch === '*' || ch === '+' || ch === '?') {
      return { text: ch, min: ch === '+' ? 1 : 0, max: ch === '?' ? 1 : Infinity };
    }
    if (ch !== '{') return null;
    let i = pos + 1;
    let min = '';
    while (isDigit(this.chars[i])) min += this.chars[i++];
    if (min === '') return null;
    let max = min;
    if (this.chars[i] === ',') {
      i++;
      max = '';
      while (isDigit(this.chars[i])) max += this.chars[i++];
    }
    if (this.chars[i] !== '}') return null;
    return {
      text: this.slice(pos, i + 1),
      min: Number(min),
      max: max === '' ? Infinity : Number(max),
    };
  }

  parseRepeat(node, flags) {
    const rep = this.repeatAt(this.pos);
    if (rep === null) return node;
    if (rep.min > 1000 || (rep.max !== Infinity && (rep.max > 1000 || rep.min > rep.max))) {
      this.error('invalid repeat count', rep.text);
    }
    this.pos += [...rep.text].length;
    let greedy = !flags.U;
    let text = rep.text;
    if (this.peek() === '?') {
      greedy = !greedy;
      text += '?';
      this.pos++;
    }
    const next = this.repeatAt(this.pos);
    if (next !== null) this.error('invalid nested repetition operator', text + next.text);
    if (rep.min === 1 && rep.max === 1) return node;
    return { t: 'rep', node, min: rep.min, max: rep.max, greedy };
  }

  parseAtom(flags) {
    const ch = this.peek();
    if (ch === '(') {
      const group = this.parseGroup(flags);
      return group.flags !== undefined ? group : { node: group };
    }
    if (ch === '[') return { node: parseClass(this, flags) };
    if (ch === '.') {
      this.pos++;
      const ranges = flags.s ? [[0, 0x10ffff]] : [[0, 9], [11, 0x10ffff]];
      return { node: charNode(dotPred(flags.s), [{ ranges, negated: false }]) };
    }
    if (ch === '^') { this.pos++; return { node: { t: 'assert', kind: flags.m ? 'bol' : 'bot' } }; }
    if (ch === '$') { this.pos++; return { node: { t: 'assert', kind: flags.m ? 'eol' : 'eot' } }; }
    if (ch === '\\') return { node: escapeAtom(this, flags) };
    const rep = this.repeatAt(this.pos);
    if (rep !== null) this.error('missing argument to repetition operator', rep.text);
    this.pos++;
    const cp = cpOf(ch);
    const ranges = flags.i ? foldRanges([[cp, cp]]) : [[cp, cp]];
    return { node: charNode(literalPred(cp, flags.i), [{ ranges, negated: false }]) };
  }

  groupBody(flags, start, capture, name) {
    let index = 0;
    if (capture) {
      index = ++this.groups;
      this.names[index - 1] = name;
    }
    const node = this.parseAlt(flags);
    if (this.peek() !== ')') this.error('missing closing )', this.slice(start));
    this.pos++;
    return capture ? { t: 'cap', index, node } : node;
  }

  parseGroup(flags) {
    const start = this.pos;
    this.pos++;
    if (this.peek() !== '?') return this.groupBody(flags, start, true, '');
    this.pos++;
    const ch = this.peek();
    if (ch === ':') { this.pos++; return this.groupBody(flags, start, false, ''); }
    if (ch === 'P' && this.chars[this.pos + 1] === '<') return this.namedGroup(flags, start, 2);
    if (ch === '<' && isAlnum(this.chars[this.pos + 1])) return this.namedGroup(flags, start, 1);
    return this.flagGroup(flags, start);
  }

  namedGroup(flags, start, skip) {
    this.pos += skip;
    const nameStart = this.pos;
    while (this.pos < this.chars.length && this.peek() !== '>') this.pos++;
    const name = this.slice(nameStart);
    if (this.peek() !== '>' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      this.error('invalid named capture group', this.slice(start, Math.min(this.pos + 1, this.chars.length)));
    }
    this.pos++;
    return this.groupBody(flags, start, true, name);
  }

  flagGroup(flags, start) {
    const next = { ...flags };
    let negate = false;
    let seen = false;
    while (this.pos < this.chars.length) {
      const ch = this.peek();
      if (ch === ':' || ch === ')') {
        if (!seen) this.error('invalid or unsupported Perl syntax', this.slice(start, this.pos + 1));
        this.pos++;
        if (ch === ')') return { flags: next };
        return this.groupBody(next, start, false, '');
      }
      if (ch === '-' && !negate) { negate = true; this.pos++; continue; }
      if (!'imsU'.includes(ch)) {
        this.error('invalid or unsupported Perl syntax', this.slice(start, this.pos + 1));
      }
      next[ch] = !negate;
      seen = true;
      this.pos++;
    }
    this.error('missing closing )', this.slice(start));
  }
}

/** Parses `pattern` as Go's regexp does: {node, groups, names}, or throws Go's parse error as a RegoError. */
export function parseRegex(pattern) {
  return new Parser(pattern).parse();
}
