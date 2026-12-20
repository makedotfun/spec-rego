// L079-glob: the lexer of the gobwas/glob pattern syntax, as OPA v1.23.0 compiles it (its go.mod pins
// gobwas/glob v1.1.0; syntax/lexer.go). A faithful port: the same tokens, the same error reasons, and byte
// offsets counted the same way, so a SyntaxError reads letter for letter as Go's. The parser lives in parse.js.
//
// The lexer reads runes (Unicode code points). A lone surrogate in a JavaScript string is read as U+FFFD,
// which is what Go's JSON decoding makes of one before OPA ever sees the string; its byte width is then 3.

const EOF_RUNE = -1;

/** The code points of `s`: each `{cp, ch, bytes}` (bytes: its UTF-8 width). */
export function codePointsOf(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const bytes = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    out.push({ cp, ch: String.fromCodePoint(cp), bytes });
  }
  return out;
}

const CH = { any: 0x2a, comma: 0x2c, single: 0x3f, escape: 0x5c, rangeOpen: 0x5b, rangeClose: 0x5d, termsOpen: 0x7b, termsClose: 0x7d, rangeNot: 0x21, rangeBetween: 0x2d };

const inTextBreakers = [CH.single, CH.any, CH.rangeOpen, CH.termsOpen];
const inTermsBreakers = [...inTextBreakers, CH.termsClose, CH.comma];

const token = (type, data) => ({ type, data });

export class Lexer {
  constructor(source) {
    this.cps = codePointsOf(source);
    this.i = 0;
    this.pos = 0;
    this.err = null;
    this.tokens = [];
    this.termsLevel = 0;
    this.lastCp = EOF_RUNE;
    this.lastBytes = 0;
    this.hasRune = false;
  }

  /** The byte offset the lexer stopped at: right after the most recently read rune. */
  offset() {
    return this.pos;
  }

  /** The next token; once an error happened, that error token, repeatedly (buffered tokens are stranded). */
  next() {
    if (this.err !== null) return token('error', this.err);
    if (this.tokens.length > 0) return this.tokens.shift();
    this.fetchItem();
    return this.next();
  }

  peek() {
    return this.i < this.cps.length ? this.cps[this.i].cp : EOF_RUNE;
  }

  read() {
    if (this.hasRune) {
      this.hasRune = false;
      this.i += 1;
      this.pos += this.lastBytes;
      return this.lastCp;
    }
    if (this.i >= this.cps.length) {
      this.lastCp = EOF_RUNE;
      this.lastBytes = 0;
      return EOF_RUNE;
    }
    const r = this.cps[this.i];
    this.i += 1;
    this.pos += r.bytes;
    this.lastCp = r.cp;
    this.lastBytes = r.bytes;
    return r.cp;
  }

  unread() {
    this.i -= 1;
    this.pos -= this.lastBytes;
    this.hasRune = true;
  }

  errorf(message) {
    this.err = message;
  }

  fetchItem() {
    const r = this.read();
    if (r === EOF_RUNE) {
      this.tokens.push(token('eof', ''));
    } else if (r === CH.termsOpen) {
      this.termsLevel += 1;
      this.tokens.push(token('terms_open', '{'));
    } else if (r === CH.comma && this.termsLevel > 0) {
      this.tokens.push(token('separator', ','));
    } else if (r === CH.termsClose && this.termsLevel > 0) {
      this.tokens.push(token('terms_close', '}'));
      this.termsLevel -= 1;
    } else if (r === CH.rangeOpen) {
      this.tokens.push(token('range_open', '['));
      this.fetchRange();
    } else if (r === CH.single) {
      this.tokens.push(token('single', '?'));
    } else if (r === CH.any) {
      if (this.read() === CH.any) {
        this.tokens.push(token('super', '**'));
      } else {
        this.unread();
        this.tokens.push(token('any', '*'));
      }
    } else {
      this.unread();
      this.fetchText(this.termsLevel > 0 ? inTermsBreakers : inTextBreakers);
    }
  }

  fetchRange() {
    let wantHi = false;
    let wantClose = false;
    let seenNot = false;
    for (;;) {
      const r = this.read();
      if (r === EOF_RUNE) {
        this.errorf('unexpected end of input');
        return;
      }
      if (wantClose) {
        if (r !== CH.rangeClose) this.errorf('expected close range character');
        else this.tokens.push(token('range_close', ']'));
        return;
      }
      if (wantHi) {
        this.tokens.push(token('range_hi', String.fromCodePoint(r)));
        wantClose = true;
        continue;
      }
      if (!seenNot && r === CH.rangeNot) {
        this.tokens.push(token('not', '!'));
        seenNot = true;
        continue;
      }
      if (this.peek() === CH.rangeBetween) {
        this.i += 1;
        this.pos += 1;
        this.tokens.push(token('range_lo', String.fromCodePoint(r)));
        this.tokens.push(token('range_between', '-'));
        wantHi = true;
        continue;
      }
      this.unread();
      this.fetchText([CH.rangeClose]);
      wantClose = true;
    }
  }

  fetchText(breakers) {
    const data = [];
    let escaped = false;
    for (;;) {
      const r = this.read();
      if (r === EOF_RUNE) {
        if (escaped) this.errorf('trailing backslash');
        break;
      }
      if (!escaped) {
        if (r === CH.escape) {
          escaped = true;
          continue;
        }
        if (breakers.includes(r)) {
          this.unread();
          break;
        }
      }
      escaped = false;
      data.push(r);
    }
    if (data.length > 0) this.tokens.push(token('text', String.fromCodePoint(...data)));
  }
}
