// L061-sprintf: one directive's flags, width and precision, and the text written so far, as Go's fmt keeps them
// (fmt/format.go: pad, writePadding). A width counts runes; the padding is zeros only when the 0 flag is set and
// the - flag is not.

/** The runes of `s`. */
export const runeCount = (s) => Array.from(s).length;

export class Fmt {
  constructor() {
    this.out = [];
    this.clear();
  }

  clear() {
    this.widPresent = false;
    this.precPresent = false;
    this.minus = false;
    this.plus = false;
    this.sharp = false;
    this.space = false;
    this.zero = false;
    this.plusV = false;
    this.sharpV = false;
    this.wid = 0;
    this.prec = 0;
  }

  write(s) {
    this.out.push(s);
  }

  writePadding(n) {
    if (n > 0) this.out.push((this.zero && !this.minus ? '0' : ' ').repeat(n));
  }

  /** `s` padded to the width, on the left unless the - flag is set. */
  pad(s) {
    if (!this.widPresent || this.wid === 0) {
      this.write(s);
      return;
    }
    const width = this.wid - runeCount(s);
    if (this.minus) {
      this.write(s);
      this.writePadding(width);
    } else {
      this.writePadding(width);
      this.write(s);
    }
  }

  /** pad(s) with the 0 flag off for the while. */
  padSpaces(s) {
    const zero = this.zero;
    this.zero = false;
    this.pad(s);
    this.zero = zero;
  }

  /** Go's State.Flag(c), as a fmt.Formatter (big.Int) reads it. */
  flag(c) {
    if (c === '-') return this.minus;
    if (c === '+') return this.plus || this.plusV;
    if (c === '#') return this.sharp || this.sharpV;
    if (c === ' ') return this.space;
    return this.zero;
  }

  text() {
    return this.out.join('');
  }
}
