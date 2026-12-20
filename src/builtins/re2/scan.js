// L073-re2: a cursor over a pattern, by code point (DESIGN.md "Leaves").
//
// Positions are UTF-16 indices into the pattern text, so a slice of it is the fragment Go's parse
// errors name; reading and stepping are by code point, as Go reads runes.

export class Scanner {
  constructor(src) {
    this.src = src;
    this.pos = 0;
  }

  get eof() {
    return this.pos >= this.src.length;
  }

  /** The code point at the cursor, or -1 at the end. */
  peek() {
    return this.eof ? -1 : this.src.codePointAt(this.pos);
  }

  /** The character at the cursor as a string, or '' at the end. */
  peekChar() {
    const cp = this.peek();
    return cp < 0 ? '' : String.fromCodePoint(cp);
  }

  /** Whether the text at the cursor starts with `text`. */
  startsWith(text) {
    return this.src.startsWith(text, this.pos);
  }

  /** Consumes and returns the code point at the cursor, or -1 at the end. */
  next() {
    const cp = this.peek();
    if (cp >= 0) this.pos += cp > 0xffff ? 2 : 1;
    return cp;
  }

  /** Consumes `text` at the cursor when it stands there; answers whether it did. */
  eat(text) {
    if (!this.startsWith(text)) return false;
    this.pos += text.length;
    return true;
  }
}
