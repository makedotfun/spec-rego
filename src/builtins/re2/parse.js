// Go's regexp/syntax parser (parse.go) with the Perl flags: the pattern to a tree of nodes.
//   {op: 'lit', r, fold}  {op: 'class', test}  {op: 'any'} {op: 'anynl'}  {op: 'empty'} {op: 'nomatch'}
//   {op: 'bol'|'eol'|'bot'|'eot'|'wordb'|'nwordb'}  {op: 'cap', cap, sub}  {op: 'star'|'plus'|'quest', greedy, sub}
//   {op: 'repeat', min, max, greedy, sub}  {op: 'concat'|'alt', subs}
// The stack holds the pseudo nodes {op: '('} (with the capture index and the flags to restore) and {op: '|'} while
// a group or alternation is open. Errors are Go's, letter for letter (escape.js); `(?` is groups.js.

import { parseClass, parseEscape, parsePerlClassEscape, parseUnicodeClass, syntaxError } from './escape.js';
import { foldOrbit } from './fold.js';
import { parsePerlFlags } from './groups.js';

const MAX_REPEAT = 1000;
const PSEUDO = new Set(['(', '|']);
const REPEAT_OPS = new Map([['*', 'star'], ['+', 'plus'], ['?', 'quest']]);
const SIMPLE_ESCAPES = new Map([['A', 'bot'], ['b', 'wordb'], ['B', 'nwordb'], ['z', 'eot']]);
const MISSING_ARGUMENT = 'missing argument to repetition operator';

// repeatIsValid: Go's limit on nested repeats: the product of the counts stays within `n`.
function repeatIsValid(re, n) {
  let limit = n;
  if (re.op === 'repeat') {
    let m = re.max;
    if (m === 0) return true;
    if (m < 0) m = re.min;
    if (m > limit) return false;
    if (m > 0) limit = Math.floor(limit / m);
  }
  const subs = re.subs ?? (re.sub === undefined ? [] : [re.sub]);
  return subs.every((sub) => repeatIsValid(sub, limit));
}

// collapse: one node of `op` over `subs`, nested nodes of the same op flattened; a single sub is itself.
function collapse(subs, op) {
  if (subs.length === 1) return subs[0];
  return { op, subs: subs.flatMap((sub) => (sub.op === op ? sub.subs : [sub])) };
}

class Parser {
  constructor(pattern) {
    this.s = pattern;
    this.i = 0;
    this.flags = { fold: false, dotnl: false, oneline: true, nongreedy: false };
    this.stack = [];
    this.numCap = 0;
    this.names = [''];
  }

  push(node) {
    this.stack.push(node);
  }

  literal(cp) {
    this.push({ op: 'lit', r: cp, fold: this.flags.fold });
  }

  parse() {
    const { s } = this;
    let lastRepeat = -1;
    while (this.i < s.length) {
      let repeat = -1;
      const c = s[this.i];
      if (c === '(') this.parseParen();
      else if (c === '|') this.parseVerticalBar();
      else if (c === ')') this.parseRightParen();
      else if (c === '^') this.pushSimple(this.flags.oneline ? 'bot' : 'bol');
      else if (c === '$') this.pushSimple(this.flags.oneline ? 'eot' : 'eol');
      else if (c === '.') this.pushSimple(this.flags.dotnl ? 'any' : 'anynl');
      else if (c === '[') this.push(parseClass(this));
      else if (REPEAT_OPS.has(c)) repeat = this.parseRepeatOp(lastRepeat);
      else if (c === '{') repeat = this.parseBraces(lastRepeat);
      else if (c === '\\') this.parseBackslash();
      else this.literal(this.nextRune());
      lastRepeat = repeat;
    }
    this.concat();
    if (this.swapVerticalBar()) this.stack.pop();
    this.alternate();
    if (this.stack.length !== 1) throw syntaxError('missing closing )', s);
    return this.stack[0];
  }

  nextRune() {
    const cp = this.s.codePointAt(this.i);
    this.i += cp > 0xffff ? 2 : 1;
    return cp;
  }

  pushSimple(op) {
    this.push({ op });
    this.i += 1;
  }

  // parseRepeatOp: `*`, `+` or `?` at this.i; returns its index as the last repeat.
  parseRepeatOp(lastRepeat) {
    const before = this.i;
    this.i += 1;
    this.repeat(REPEAT_OPS.get(this.s[before]), 0, 0, before, lastRepeat);
    return before;
  }

  // parseBraces: `{` at this.i: a counted repeat when it reads as one, else the literal `{`.
  parseBraces(lastRepeat) {
    const before = this.i;
    const counts = this.parseRepeat();
    if (counts === null) {
      this.literal(0x7b);
      this.i += 1;
      return -1;
    }
    const { min, max } = counts;
    if (min < 0 || min > MAX_REPEAT || max > MAX_REPEAT || (max >= 0 && min > max)) {
      throw syntaxError('invalid repeat count', this.s.slice(before, this.i));
    }
    this.repeat('repeat', min, max, before, lastRepeat);
    return before;
  }

  // parseRepeat: {n}, {n,} or {n,m} at this.i, moved past the `}`; null (not moved) when it is not of that form.
  // A count too big for Go's int parsing comes back as -1 (Go: min == -1, ok).
  parseRepeat() {
    const { s } = this;
    let j = this.i + 1;
    const int = () => {
      if (j >= s.length || s[j] < '0' || s[j] > '9') return null;
      if (s[j] === '0' && j + 1 < s.length && s[j + 1] >= '0' && s[j + 1] <= '9') return null;
      let n = 0;
      while (j < s.length && s[j] >= '0' && s[j] <= '9') {
        if (n >= 0) n = n >= 1e8 ? -1 : n * 10 + (s.charCodeAt(j) - 0x30);
        j += 1;
      }
      return n;
    };
    let min = int();
    if (min === null || j >= s.length) return null;
    let max = min;
    if (s[j] === ',') {
      j += 1;
      if (j >= s.length) return null;
      if (s[j] === '}') max = -1;
      else {
        max = int();
        if (max === null) return null;
        if (max < 0) min = -1;
      }
    }
    if (s[j] !== '}') return null;
    this.i = j + 1;
    return { min, max };
  }

  // repeat: the repetition `op` of the node on top of the stack, a `?` after it flipping greediness.
  repeat(op, min, max, before, lastRepeat) {
    let greedy = !this.flags.nongreedy;
    if (this.s[this.i] === '?') {
      this.i += 1;
      greedy = !greedy;
    }
    if (lastRepeat >= 0) throw syntaxError('invalid nested repetition operator', this.s.slice(lastRepeat, this.i));
    const sub = this.stack[this.stack.length - 1];
    if (sub === undefined || PSEUDO.has(sub.op)) throw syntaxError(MISSING_ARGUMENT, this.s.slice(before, this.i));
    const re = { op, min, max, greedy, sub };
    this.stack[this.stack.length - 1] = re;
    if (op === 'repeat' && (min >= 2 || max >= 2) && !repeatIsValid(re, MAX_REPEAT)) {
      throw syntaxError('invalid repeat count', this.s.slice(before, this.i));
    }
  }

  parseParen() {
    if (this.s[this.i + 1] === '?') {
      parsePerlFlags(this);
      return;
    }
    this.openGroup('');
    this.i += 1;
  }

  // openGroup: a capturing group (name '' when unnamed), or with cap 0 a plain group; both restore the flags.
  openGroup(name, cap = this.numCap + 1) {
    if (cap > 0) {
      this.numCap = cap;
      this.names.push(name);
    }
    this.push({ op: '(', cap, flags: { ...this.flags } });
  }

  parseVerticalBar() {
    this.concat();
    if (!this.swapVerticalBar()) this.push({ op: '|' });
    this.i += 1;
  }

  // swapVerticalBar: the concatenation on top goes below the `|` under it, becoming an alternative.
  swapVerticalBar() {
    const n = this.stack.length;
    if (n < 2 || this.stack[n - 2].op !== '|') return false;
    [this.stack[n - 2], this.stack[n - 1]] = [this.stack[n - 1], this.stack[n - 2]];
    return true;
  }

  // operands: the nodes above the nearest pseudo node, removed from the stack.
  operands() {
    let i = this.stack.length;
    while (i > 0 && !PSEUDO.has(this.stack[i - 1].op)) i -= 1;
    return this.stack.splice(i);
  }

  concat() {
    const subs = this.operands();
    this.push(subs.length === 0 ? { op: 'empty' } : collapse(subs, 'concat'));
  }

  alternate() {
    const subs = this.operands();
    this.push(subs.length === 0 ? { op: 'nomatch' } : collapse(subs, 'alt'));
  }

  parseRightParen() {
    this.concat();
    if (this.swapVerticalBar()) this.stack.pop();
    this.alternate();
    const n = this.stack.length;
    if (n < 2 || this.stack[n - 2].op !== '(') throw syntaxError('unexpected )', this.s);
    const sub = this.stack.pop();
    const open = this.stack.pop();
    this.flags = open.flags;
    this.push(open.cap === 0 ? sub : { op: 'cap', cap: open.cap, sub });
    this.i += 1;
  }

  // parseBackslash: `\` at this.i: an assertion (\A \b \B \z), \Q...\E, a group (\d \pL), or an escaped character.
  parseBackslash() {
    const { s } = this;
    const i = this.i;
    const c = s[i + 1];
    if (c !== undefined) {
      if (SIMPLE_ESCAPES.has(c)) {
        this.push({ op: SIMPLE_ESCAPES.get(c) });
        this.i += 2;
        return;
      }
      if (c === 'C') throw syntaxError('invalid escape sequence', s.slice(i, i + 2));
      if (c === 'Q') {
        const end = s.indexOf('\\E', i + 2);
        for (const ch of s.slice(i + 2, end < 0 ? s.length : end)) this.literal(ch.codePointAt(0));
        this.i = end < 0 ? s.length : end + 2;
        return;
      }
      if (c === 'p' || c === 'P') {
        this.pushGroup(parseUnicodeClass(this));
        return;
      }
      const perl = parsePerlClassEscape(this);
      if (perl !== null) {
        this.pushGroup(perl);
        return;
      }
    }
    this.literal(parseEscape(this));
  }

  // pushGroup: a group {test, neg} outside a class as a class node (its fold expansion as Go's).
  pushGroup({ test, neg }) {
    const { fold } = this.flags;
    const has = (cp) => (fold ? foldOrbit(cp).some(test) : test(cp));
    this.push({ op: 'class', test: neg ? (cp) => !has(cp) : has });
  }
}

/**
 * The parse of `pattern` with Go's Perl flags: {re, numCap, names} (names by capture index, '' when unnamed), or a
 * RegexSyntaxError.
 */
export function parseRegex(pattern) {
  const p = new Parser(pattern);
  const re = p.parse();
  return { re, numCap: p.numCap, names: p.names };
}
