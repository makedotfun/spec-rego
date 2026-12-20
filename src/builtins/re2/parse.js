// L073-re2: the pattern parser, Go's regexp syntax (DESIGN.md "Leaves").
//
// parsePattern answers {ast, names}: names[0] is '' for the whole match and names[i] the name of
// capture group i ('' when unnamed), as Go's SubexpNames. AST nodes are
//   {kind: 'empty'}  {kind: 'char', test}  {kind: 'assert', assert}
//   {kind: 'concat'|'alt', parts}  {kind: 'capture', index, sub}
//   {kind: 'repeat', sub, min, max, greedy}   (max -1 is unbounded)
// Flags i, m, s and U are settled while parsing: a literal or class carries its folding, ^ and $
// carry whether they are line or text anchors, . carries whether it takes a newline, and a
// repetition carries its greediness (U swaps it, a trailing ? swaps it back). A flag directive
// (?i) holds for the rest of its group, later alternation branches included, and no further.
// A { that does not open a counted repetition ({x}, {,5}, {1) is a literal {, as Go reads it;
// a counted repetition with no atom before it, a second repetition stacked on the first, and
// lookaround or a backreference are Go's parse errors, in Go's words.

import { classTest, escapeClass, literalTest } from './classes.js';
import { parseCharClass } from './charclass.js';
import { ERR, syntaxError } from './errors.js';
import { parseEscape } from './escapes.js';
import { Scanner } from './scan.js';

const FLAG_LETTERS = 'imsU';
const NAME_CHAR = /^[\p{L}\p{Nd}_]$/u;
const empty = () => ({ kind: 'empty' });
const concatOf = (parts) => (parts.length === 0 ? empty()
  : parts.length === 1 ? parts[0] : { kind: 'concat', parts });

/** The counted-repetition form {n}, {n,} or {n,m} at `pos`, as {text, min, max}, or null. */
function repeatForm(src, pos) {
  let i = pos + 1;
  const digits = () => {
    const from = i;
    while (i < src.length && src[i] >= '0' && src[i] <= '9') i += 1;
    return src.slice(from, i);
  };
  const minText = digits();
  if (minText === '') return null;
  let maxText = minText;
  if (src[i] === ',') {
    i += 1;
    maxText = digits();
  }
  if (src[i] !== '}') return null;
  const capped = (text) => (text.length > 4 ? 1001 : parseInt(text, 10));
  return {
    text: src.slice(pos, i + 1),
    min: capped(minText),
    max: maxText === '' ? -1 : capped(maxText),
  };
}

class Parser {
  constructor(src) {
    this.sc = new Scanner(src);
    this.names = [''];
  }

  parse() {
    const ast = this.parseAlt({ i: false, m: false, s: false, U: false });
    if (!this.sc.eof) throw syntaxError(ERR.unexpectedParen, ')');
    return { ast, names: this.names };
  }

  parseAlt(flags) {
    const branches = [this.parseConcat(flags)];
    while (this.sc.eat('|')) branches.push(this.parseConcat(flags));
    return branches.length === 1 ? branches[0] : { kind: 'alt', parts: branches };
  }

  parseConcat(flags) {
    const parts = [];
    while (!this.sc.eof && this.sc.peekChar() !== '|' && this.sc.peekChar() !== ')') {
      const atom = this.parseAtom(flags);
      if (atom !== null) parts.push(this.applyRepeat(atom, flags));
    }
    return concatOf(parts);
  }

  charNode(test) {
    return { kind: 'char', test };
  }

  escapeAtom(flags) {
    const esc = parseEscape(this.sc, false);
    if (esc.kind === 'cp') return this.charNode(literalTest(esc.cp, flags.i));
    if (esc.kind === 'assert') return { kind: 'assert', assert: esc.assert };
    if (esc.kind === 'class') {
      return this.charNode(classTest(escapeClass(esc.add), flags.i));
    }
    const parts = esc.cps.map((cp) => this.charNode(literalTest(cp, flags.i)));
    return { kind: 'quote', parts };
  }

  parseAtom(flags) {
    const ch = this.sc.peekChar();
    if (ch === '.') {
      this.sc.next();
      const dotAll = flags.s;
      return this.charNode((cp) => dotAll || cp !== 0xa);
    }
    if (ch === '^' || ch === '$') {
      this.sc.next();
      const assert = ch === '^' ? (flags.m ? 'bol' : 'bot') : (flags.m ? 'eol' : 'eot');
      return { kind: 'assert', assert };
    }
    if (ch === '[') return this.charNode(parseCharClass(this.sc, flags.i));
    if (ch === '(') return this.parseGroup(flags);
    if (ch === '\\') return this.escapeAtom(flags);
    if (ch === '*' || ch === '+' || ch === '?') throw syntaxError(ERR.missingRepeatArg, ch);
    if (ch === '{') {
      const form = repeatForm(this.sc.src, this.sc.pos);
      if (form !== null) throw syntaxError(ERR.missingRepeatArg, form.text);
    }
    return this.charNode(literalTest(this.sc.next(), flags.i));
  }

  expectClose(start) {
    if (!this.sc.eat(')')) throw syntaxError(ERR.missingParen, this.sc.src.slice(start));
  }

  capture(flags, start, name) {
    const index = this.names.length;
    this.names.push(name);
    const sub = this.parseAlt({ ...flags });
    this.expectClose(start);
    return { kind: 'capture', index, sub };
  }

  namedGroup(flags, start) {
    this.sc.eat('P');
    if (!this.sc.eat('<')) {
      throw syntaxError(ERR.perl, this.sc.src.slice(start, Math.min(start + 3, this.sc.src.length)));
    }
    const close = this.sc.src.indexOf('>', this.sc.pos);
    if (close < 0) throw syntaxError(ERR.namedCapture, this.sc.src.slice(start));
    const name = this.sc.src.slice(this.sc.pos, close);
    if (name === '' || ![...name].every((ch) => NAME_CHAR.test(ch))) {
      throw syntaxError(ERR.namedCapture, this.sc.src.slice(start, close + 1));
    }
    this.sc.pos = close + 1;
    return this.capture(flags, start, name);
  }

  flagGroup(flags, start) {
    const set = [];
    const clear = [];
    let target = set;
    let dashed = false;
    while (!this.sc.eof && (FLAG_LETTERS.includes(this.sc.peekChar()) || this.sc.peekChar() === '-')) {
      const ch = this.sc.peekChar();
      if (ch === '-' && dashed) throw syntaxError(ERR.perl, this.sc.src.slice(start, this.sc.pos + 1));
      if (ch === '-') dashed = true;
      if (ch === '-') target = clear;
      else target.push(ch);
      this.sc.next();
    }
    if (this.sc.eof) throw syntaxError(ERR.missingParen, this.sc.src.slice(start));
    const bad = (set.length === 0 && clear.length === 0) || (dashed && clear.length === 0);
    if (bad || (this.sc.peekChar() !== ')' && this.sc.peekChar() !== ':')) {
      throw syntaxError(ERR.perl, this.sc.src.slice(start, this.sc.pos + 1));
    }
    const next = { ...flags };
    for (const ch of set) next[ch] = true;
    for (const ch of clear) next[ch] = false;
    if (this.sc.eat(')')) {
      Object.assign(flags, next);
      return null;
    }
    this.sc.next();
    const sub = this.parseAlt(next);
    this.expectClose(start);
    return sub;
  }

  parseGroup(flags) {
    const start = this.sc.pos;
    this.sc.next();
    if (!this.sc.eat('?')) return this.capture(flags, start, '');
    if (this.sc.eat(':')) {
      const sub = this.parseAlt({ ...flags });
      this.expectClose(start);
      return sub;
    }
    const ch = this.sc.peekChar();
    if (ch === 'P' || ch === '<') return this.namedGroup(flags, start);
    if (FLAG_LETTERS.includes(ch) || ch === '-') return this.flagGroup(flags, start);
    throw syntaxError(ERR.perl, this.sc.src.slice(start, Math.min(start + 3, this.sc.src.length)));
  }

  scanRepeat() {
    const ch = this.sc.peekChar();
    const simple = { '*': [0, -1], '+': [1, -1], '?': [0, 1] };
    if (Object.hasOwn(simple, ch)) {
      this.sc.next();
      return { text: ch, min: simple[ch][0], max: simple[ch][1] };
    }
    if (ch !== '{') return null;
    const form = repeatForm(this.sc.src, this.sc.pos);
    if (form === null) return null;
    this.sc.pos += form.text.length;
    if (form.min > 1000 || form.max > 1000 || (form.max >= 0 && form.min > form.max)) {
      throw syntaxError(ERR.repeatCount, form.text);
    }
    return form;
  }

  repeatTextAt(pos) {
    const ch = this.sc.src[pos];
    if (ch === '*' || ch === '+' || ch === '?') return ch;
    return ch === '{' ? repeatForm(this.sc.src, pos)?.text ?? null : null;
  }

  applyRepeat(atom, flags) {
    const rep = this.scanRepeat();
    if (rep === null) return atom.kind === 'quote' ? concatOf(atom.parts) : atom;
    const lazy = this.sc.eat('?');
    const written = rep.text + (lazy ? '?' : '');
    const nested = this.repeatTextAt(this.sc.pos);
    if (nested !== null) throw syntaxError(ERR.repeatOp, written + nested);
    const greedy = flags.U ? lazy : !lazy;
    let prefix = [];
    let sub = atom;
    if (atom.kind === 'quote') {
      prefix = atom.parts.slice(0, -1);
      sub = atom.parts.length === 0 ? empty() : atom.parts[atom.parts.length - 1];
    }
    const repeated = { kind: 'repeat', sub, min: rep.min, max: rep.max, greedy };
    return concatOf([...prefix, repeated]);
  }
}

/** Parses `pattern` whole, or throws Go's parse error for it. */
export function parsePattern(pattern) {
  return new Parser(pattern).parse();
}
