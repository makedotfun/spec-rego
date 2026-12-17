// L073-re2: Go regexp syntax translator to a JavaScript RegExp source string. It parses Go's
// syntax (groups, inline flags i/m/s/U, named captures, quantifiers up to 1000, escapes,
// character classes, \p classes, anchors) and rejects constructs RE2 does not support
// (lookarounds, backreferences, unknown escapes). The result matches with the u flag; tokens
// affected by case folding are wrapped in JavaScript inline modifier groups.

import { parseClass } from './klass.js';
import { literalSource } from './chars.js';
import { escapeSpecial, isLetter, isOctal, parseHex, parseOctal } from './escape.js';

const isDigit = (c) => c >= '0' && c <= '9';

class Parser {
  constructor(pattern) {
    this.pattern = pattern;
    this.chars = [...pattern];
    this.i = 0;
    this.groupCount = 0;
    this.names = [''];
  }

  fail(code, expr) {
    throw new Error(`error parsing regexp: ${code}: \`${expr}\``);
  }

  peek(off = 0) {
    return this.chars[this.i + off];
  }

  expectClose() {
    if (this.peek() !== ')') this.fail('missing closing )', this.pattern);
    this.i += 1;
  }

  parseAlt(state) {
    const branches = [this.parseConcat(state)];
    while (this.peek() === '|') {
      this.i += 1;
      branches.push(this.parseConcat(state));
    }
    return branches.join('|');
  }

  parseConcat(state) {
    let out = '';
    while (this.i < this.chars.length && this.peek() !== '|' && this.peek() !== ')') {
      const atom = this.parseAtom(state);
      if (atom === null) continue;
      out += atom.src + this.parseQuant(state, atom.repeat);
    }
    return out;
  }

  braceAt() {
    const rest = this.chars.slice(this.i).join('');
    const m = /^\{([0-9]+)(,([0-9]*))?\}/.exec(rest);
    if (m === null) return null;
    const min = Number(m[1]);
    const max = m[2] === undefined ? min : (m[3] === '' ? Infinity : Number(m[3]));
    return { text: m[0], min, max };
  }

  quantifierBase() {
    const c = this.peek();
    if (c === '*') { this.i += 1; return { text: '*', q: '*', min: 0, max: Infinity }; }
    if (c === '+') { this.i += 1; return { text: '+', q: '+', min: 1, max: Infinity }; }
    if (c === '?') { this.i += 1; return { text: '?', q: '?', min: 0, max: 1 }; }
    if (c !== '{') return null;
    const b = this.braceAt();
    if (b === null) return null;
    this.i += b.text.length;
    if (b.min > 1000 || (b.max !== Infinity && b.max > 1000) || b.max < b.min) {
      this.fail('invalid repeat count', b.text);
    }
    const q = b.max === b.min ? `{${b.min}}` : (b.max === Infinity ? `{${b.min},}` : `{${b.min},${b.max}}`);
    return { text: b.text, q, ...b };
  }

  parseQuant(state, repeat) {
    const base = this.quantifierBase();
    if (base === null) return '';
    if (!repeat) this.fail('missing argument to repetition operator', base.text);
    let lazy = false;
    if (this.peek() === '?') {
      lazy = true;
      this.i += 1;
    }
    const next = this.peek();
    if (next === '*' || next === '+' || next === '?') {
      this.fail('invalid nested repetition operator', base.text + next);
    }
    if (next === '{' && this.braceAt() !== null) {
      this.fail('invalid nested repetition operator', base.text + this.braceAt().text);
    }
    const jsLazy = lazy !== state.U;
    return base.q + (jsLazy ? '?' : '');
  }

  parseAtom(state) {
    const c = this.peek();
    if (c === '(') return this.parseGroup(state);
    if (c === '[') {
      const cl = parseClass(this);
      if (state.i) cl.src = `(?i:${cl.src})`;
      return cl;
    }
    if (c === '.') {
      this.i += 1;
      return { src: state.s ? '[\\s\\S]' : '[^\\n]', repeat: true };
    }
    if (c === '^') {
      this.i += 1;
      return { src: state.m ? '(?:^|(?<=\\n))' : '(?<![\\s\\S])', repeat: false };
    }
    if (c === '$') {
      this.i += 1;
      return { src: state.m ? '(?=\\n|(?![\\s\\S]))' : '(?![\\s\\S])', repeat: false };
    }
    if (c === '*' || c === '+' || c === '?') {
      this.fail('missing argument to repetition operator', c);
    }
    if (c === '\\') return this.parseBackslashAtom(state);
    this.i += 1;
    const src = literalSource(c.codePointAt(0));
    return { src: state.i ? `(?i:${src})` : src, repeat: true };
  }

  parseBackslashAtom(state) {
    const next = this.peek(1);
    if (next === 'Q') {
      this.i += 2;
      let out = '';
      while (this.i < this.chars.length) {
        if (this.peek() === '\\' && this.peek(1) === 'E') { this.i += 2; break; }
        out += literalSource(this.chars[this.i].codePointAt(0));
        this.i += 1;
      }
      return { src: state.i ? `(?i:${out})` : out, repeat: true };
    }
    const w = '[0-9A-Za-z_]';
    const edge = '(?<![\\uD800-\\uDBFF])(?![\\uDC00-\\uDFFF])';
    const anchors = {
      A: '(?<![\\s\\S])',
      z: '(?![\\s\\S])',
      b: `${edge}(?:(?<=${w})(?!${w})|(?<!${w})(?=${w}))`,
      B: `${edge}(?:(?<=${w})(?=${w})|(?<!${w})(?!${w}))`,
    };
    if (anchors[next] !== undefined && next !== undefined) {
      this.i += 2;
      return { src: anchors[next], repeat: false };
    }
    const esc = this.parseEscape(false);
    if (esc.cp !== undefined) {
      const src = literalSource(esc.cp);
      return { src: state.i ? `(?i:${src})` : src, repeat: true };
    }
    const src = esc.atom;
    return { src: state.i ? `(?i:${src})` : src, repeat: true };
  }

  parseEscape(inClass) {
    const start = this.i;
    this.i += 1;
    if (this.i >= this.chars.length) this.fail('trailing backslash at end of expression', '');
    const c = this.peek();
    const special = escapeSpecial(this, start, c);
    if (special !== null) return special;
    if (c === 'x') return { cp: parseHex(this, start) };
    if (isOctal(c)) return { cp: parseOctal(this, start, c) };
    if (isLetter(c) || isDigit(c) || c === undefined || c.codePointAt(0) >= 128) {
      if (isLetter(c) || isDigit(c)) this.i += 1;
      this.fail('invalid escape sequence', this.chars.slice(start, this.i).join(''));
    }
    this.i += 1;
    if (inClass && (c === 'b' || c === 'B')) {
      this.fail('invalid escape sequence', this.chars.slice(start, this.i).join(''));
    }
    return { cp: c.codePointAt(0) };
  }

  parseNamedGroup(state, start) {
    this.i += 1; // <
    let name = '';
    while (this.i < this.chars.length && this.peek() !== '>') {
      name += this.chars[this.i];
      this.i += 1;
    }
    if (this.peek() !== '>' || !/^[A-Za-z0-9_]+$/.test(name)) {
      this.fail('invalid named capture', this.chars.slice(start, this.i + 1).join(''));
    }
    this.i += 1;
    const idx = ++this.groupCount;
    this.names[idx] = name;
    const child = { ...state };
    const inner = this.parseAlt(child);
    this.expectClose();
    return { src: `(${inner})`, repeat: true };
  }

  parseFlags(state, start) {
    const changes = [];
    let negative = false;
    while (this.i < this.chars.length && ![':', ')'].includes(this.peek())) {
      const c = this.peek();
      if (c === '-') {
        if (negative) this.fail('invalid or unsupported Perl syntax', this.chars.slice(start, this.i + 1).join(''));
        negative = true;
        this.i += 1;
        continue;
      }
      if (!'imsU'.includes(c)) {
        this.fail('invalid or unsupported Perl syntax', this.chars.slice(start, this.i + 1).join(''));
      }
      changes.push({ flag: c, on: !negative });
      this.i += 1;
    }
    if (this.peek() === undefined) {
      this.fail('invalid or unsupported Perl syntax', this.chars.slice(start).join(''));
    }
    const close = this.peek();
    this.i += 1;
    if (close === ')') {
      for (const { flag, on } of changes) state[flag] = on;
      return null;
    }
    const child = { ...state };
    for (const { flag, on } of changes) child[flag] = on;
    const inner = this.parseAlt(child);
    this.expectClose();
    return { src: `(?:${inner})`, repeat: true };
  }

  parseGroup(state) {
    const start = this.i;
    this.i += 1;
    if (this.peek() !== '?') {
      const idx = ++this.groupCount;
      this.names[idx] = '';
      const child = { ...state };
      const inner = this.parseAlt(child);
      this.expectClose();
      return { src: `(${inner})`, repeat: true };
    }
    this.i += 1;
    const c = this.peek();
    if (c === ':') {
      this.i += 1;
      const child = { ...state };
      const inner = this.parseAlt(child);
      this.expectClose();
      return { src: `(?:${inner})`, repeat: true };
    }
    if (c === 'P' && this.peek(1) === '<') {
      this.i += 1;
      return this.parseNamedGroup(state, start);
    }
    if (c === '<') {
      if (this.peek(1) === '=' || this.peek(1) === '!') {
        this.fail('invalid named capture', this.chars.slice(start).join(''));
      }
      return this.parseNamedGroup(state, start);
    }
    if (c === '=' || c === '!' || c === '>') {
      this.fail('invalid or unsupported Perl syntax', `(?${c}`);
    }
    if ('imsU-'.includes(c ?? '')) return this.parseFlags(state, start);
    this.fail('invalid or unsupported Perl syntax', `(?${c ?? ''}`);
  }
}

export function translatePattern(pattern) {
  const p = new Parser(pattern);
  const state = { i: false, m: false, s: false, U: false };
  const source = p.parseAlt(state);
  if (p.i < p.chars.length) {
    const c = p.peek();
    p.fail(c === ')' ? 'unexpected )' : 'unexpected character', p.pattern);
  }
  try {
    new RegExp(source, 'u');
  } catch {
    p.fail('invalid or unsupported Perl syntax', pattern);
  }
  return { source, names: p.names, pattern };
}
