// gobwas/glob patterns parsed and matched: `*` any run without a delimiter, `**` any run at all, `?` one
// character that is not a delimiter, `[...]` and `[!...]` character classes and ranges (also barred from matching
// a delimiter), `{a,b}` alternatives, and `\` quoting the next character. Anything else is literal text.

class GlobError extends Error {}

const cpOf = (ch) => {
  const cp = ch.codePointAt(0);
  return cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
};

class Parser {
  constructor(pattern) {
    this.chars = [...pattern];
    this.pos = 0;
  }

  peek() { return this.chars[this.pos]; }

  parse() {
    const node = this.pattern(false);
    if (this.pos < this.chars.length) throw new GlobError(`unexpected token ${this.peek()}`);
    return node;
  }

  pattern(inBraces) {
    const parts = [];
    while (this.pos < this.chars.length) {
      const ch = this.peek();
      if (inBraces && (ch === ',' || ch === '}')) break;
      if (ch === ']' || ch === '}' || ch === ',') throw new GlobError(`unexpected token ${ch}`);
      parts.push(this.term());
    }
    return { t: 'concat', parts };
  }

  term() {
    const ch = this.peek();
    if (ch === '*') {
      let count = 0;
      while (this.peek() === '*') { count++; this.pos++; }
      return { t: count === 1 ? 'any' : 'super' };
    }
    if (ch === '?') { this.pos++; return { t: 'single' }; }
    if (ch === '[') return this.charClass();
    if (ch === '{') return this.alternatives();
    return { t: 'text', cps: this.text() };
  }

  text() {
    const cps = [];
    while (this.pos < this.chars.length) {
      const ch = this.peek();
      if ('*?[{}],'.includes(ch)) break;
      if (ch === '\\') {
        this.pos++;
        if (this.pos >= this.chars.length) throw new GlobError('unexpected end of input');
        cps.push(cpOf(this.chars[this.pos++]));
      } else {
        cps.push(cpOf(ch));
        this.pos++;
      }
    }
    return cps;
  }

  alternatives() {
    this.pos++;
    const parts = [this.pattern(true)];
    while (this.peek() === ',') {
      this.pos++;
      parts.push(this.pattern(true));
    }
    if (this.peek() !== '}') throw new GlobError('unexpected end of input');
    this.pos++;
    return { t: 'alt', parts };
  }

  classChar() {
    if (this.pos >= this.chars.length) throw new GlobError('unexpected end of input');
    let ch = this.chars[this.pos++];
    if (ch === '\\') {
      if (this.pos >= this.chars.length) throw new GlobError('unexpected end of input');
      ch = this.chars[this.pos++];
    }
    return cpOf(ch);
  }

  charClass() {
    this.pos++;
    let negated = false;
    if (this.peek() === '!') { negated = true; this.pos++; }
    const ranges = [];
    let first = true;
    while (this.pos < this.chars.length) {
      if (this.peek() === ']' && !first) {
        this.pos++;
        return { t: 'class', ranges, negated };
      }
      const lo = this.classChar();
      first = false;
      if (this.peek() === '-' && this.chars[this.pos + 1] !== undefined && this.chars[this.pos + 1] !== ']') {
        this.pos++;
        const hi = this.classChar();
        if (lo > hi) throw new GlobError('invalid character range');
        ranges.push([lo, hi]);
      } else {
        ranges.push([lo, lo]);
      }
    }
    throw new GlobError('unexpected end of input');
  }
}

/** Parses a glob pattern to its AST, or throws an Error with gobwas/glob's message. */
export function parseGlob(pattern) {
  return new Parser(pattern).parse();
}
