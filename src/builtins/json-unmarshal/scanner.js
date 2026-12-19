// Go's encoding/json scanner (scanner.go) as a validator with Go's messages (L067-json-unmarshal): the text is fed
// byte by byte through the same states, so the first byte that does not fit is reported as Go reports it,
// `invalid character 'x' looking for beginning of value` and its kin, the character quoted as quoteChar quotes a byte.
// decodeError(text) answers as a json.Decoder reading one value from the text does, trailing data included (OPA's
// util.UnmarshalJSON): null when the text is one JSON value, else the error's text; valid(text) is json.Valid.

const SPACE = new Set([0x20, 0x09, 0x0a, 0x0d]);
const isDigit = (c) => c >= 0x30 && c <= 0x39;
const isHex = (c) => isDigit(c) || (c >= 0x61 && c <= 0x66) || (c >= 0x41 && c <= 0x46);
const SHORT_ESCAPES = { 7: '\\a', 8: '\\b', 12: '\\f', 10: '\\n', 13: '\\r', 9: '\\t', 11: '\\v' };
const LITERALS = { 0x74: 'true', 0x66: 'false', 0x6e: 'null' };
const EOF = 'unexpected EOF';

// Go's quoteChar: a byte as a rune, quoted in single quotes with strconv.Quote's escapes.
export function quoteChar(c) {
  if (c === 0x27) return "'\\''";
  if (c === 0x22) return '\'"\'';
  if (c === 0x5c) return "'\\\\'";
  if (SHORT_ESCAPES[c] !== undefined) return `'${SHORT_ESCAPES[c]}'`;
  if (c < 0x20 || c === 0x7f) return `'\\x${c.toString(16).padStart(2, '0')}'`;
  if ((c >= 0x80 && c <= 0xa0) || c === 0xad) return `'\\u${c.toString(16).padStart(4, '0')}'`;
  return `'${String.fromCharCode(c)}'`;
}

/** The bytes of `text` in UTF-8, as the scanner reads them. */
function utf8(text) {
  const out = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return out;
}

// One value scanned from `bytes` at `start`. After run(): `i` is the index after the value (the byte that ended a
// number or a literal is not consumed), `error` Go's message or null. Each step returns null to go on, or the error.
class Scanner {
  constructor(bytes, start) {
    this.bytes = bytes;
    this.i = start;
    this.start = start;
    this.stack = []; // the innermost open container and what it waits for: 'first' (key or `}`) | 'key' | 'value' | 'array'
    this.error = null;
  }

  at() {
    return this.i < this.bytes.length ? this.bytes[this.i] : -1;
  }

  fail(c, context) {
    return c === -1 ? EOF : `invalid character ${quoteChar(c)} ${context}`;
  }

  skipSpace() {
    while (SPACE.has(this.at())) this.i += 1;
  }

  // After a complete value: the byte that follows decides; the stack says what is open.
  endValue() {
    while (this.stack.length > 0) {
      this.skipSpace();
      const c = this.at();
      const top = this.stack[this.stack.length - 1];
      if (top === 'key' || top === 'first') {
        if (c !== 0x3a) return this.fail(c, 'after object key');
        this.stack[this.stack.length - 1] = 'value';
        this.i += 1;
        return null;
      }
      if (c === 0x2c) {
        if (top === 'value') this.stack[this.stack.length - 1] = 'key';
        this.i += 1;
        return null;
      }
      if (c !== (top === 'value' ? 0x7d : 0x5d)) return this.fail(c, top === 'value' ? 'after object key:value pair' : 'after array element');
      this.stack.pop();
      this.i += 1;
    }
    return null;
  }

  string() {
    this.i += 1;
    for (;;) {
      const c = this.at();
      if (c === 0x22) {
        this.i += 1;
        return null;
      }
      if (c < 0x20) return this.fail(c, 'in string literal');
      this.i += 1;
      if (c === 0x5c) {
        const problem = this.escape();
        if (problem !== null) return problem;
      }
    }
  }

  escape() {
    const e = this.at();
    this.i += 1;
    if (e === 0x75) {
      for (let k = 0; k < 4; k += 1) {
        const h = this.at();
        if (!isHex(h)) return this.fail(h, 'in \\u hexadecimal character escape');
        this.i += 1;
      }
      return null;
    }
    return e !== -1 && 'bfnrt\\/"'.includes(String.fromCharCode(e)) ? null : this.fail(e, 'in string escape code');
  }

  digits() {
    while (isDigit(this.at())) this.i += 1;
  }

  number() {
    if (this.at() === 0x2d) {
      this.i += 1;
      if (!isDigit(this.at())) return this.fail(this.at(), 'in numeric literal');
    }
    if (this.at() === 0x30) this.i += 1;
    else this.digits();
    if (this.at() === 0x2e) {
      this.i += 1;
      if (!isDigit(this.at())) return this.fail(this.at(), 'after decimal point in numeric literal');
      this.digits();
    }
    if (this.at() === 0x65 || this.at() === 0x45) {
      this.i += 1;
      if (this.at() === 0x2b || this.at() === 0x2d) this.i += 1;
      if (!isDigit(this.at())) return this.fail(this.at(), 'in exponent of numeric literal');
      this.digits();
    }
    return null;
  }

  literal(word) {
    for (let k = 0; k < word.length; k += 1) {
      const c = this.at();
      if (c !== word.charCodeAt(k)) return this.fail(c, `in literal ${word} (expecting '${word[k]}')`);
      this.i += 1;
    }
    return null;
  }

  // An object key, or the closing brace of an object with no members at all.
  key(c, waiting) {
    if (c === 0x7d && waiting === 'first') {
      this.stack.pop();
      this.i += 1;
      return this.endValue();
    }
    if (c !== 0x22) return this.fail(c, 'looking for beginning of object key string');
    return this.string() ?? this.endValue();
  }

  // The start of a value at `c`.
  value(c) {
    if (c === 0x7b) {
      this.i += 1;
      this.stack.push('first');
      return null;
    }
    if (c === 0x5b) return this.openArray();
    if (c === 0x22) return this.string() ?? this.endValue();
    if (c === 0x2d || isDigit(c)) return this.number() ?? this.endValue();
    if (LITERALS[c] !== undefined) return this.literal(LITERALS[c]) ?? this.endValue();
    return this.fail(c, 'looking for beginning of value');
  }

  openArray() {
    this.i += 1;
    this.skipSpace();
    if (this.at() === 0x5d) {
      this.i += 1;
      return this.endValue();
    }
    this.stack.push('array');
    return null;
  }

  run() {
    for (;;) {
      this.skipSpace();
      const c = this.at();
      if (c === -1) {
        this.error = this.stack.length === 0 ? 'EOF' : EOF; // nothing but spaces so far: io.EOF
        return this;
      }
      const waiting = this.stack[this.stack.length - 1];
      const problem = waiting === 'key' || waiting === 'first' ? this.key(c, waiting) : this.value(c);
      if (problem !== null) {
        this.error = problem;
        return this;
      }
      if (this.stack.length === 0) return this;
    }
  }
}

// A value scanned from `start`, with the scanner's own complaint about the byte glued to a top-level scalar: a
// string, number or literal ends only when the next byte is read, and stateEndTop refuses one that is no space.
function scan(bytes, start) {
  const s = new Scanner(bytes, start).run();
  const opener = bytes[start];
  if (s.error === null && opener !== 0x7b && opener !== 0x5b && s.i < bytes.length && !SPACE.has(bytes[s.i])) {
    s.error = `invalid character ${quoteChar(bytes[s.i])} after top-level value`;
  }
  return s;
}

/** The text a json.Token after the value prints as in `error: invalid character '%s' after top-level value`. */
function tokenText(bytes, i) {
  const next = scan(bytes, i);
  if (next.error !== null) return next.error === 'EOF' ? EOF : next.error;
  const text = String.fromCharCode(...bytes.slice(i, next.i)).trim();
  const token = bytes[i] === 0x22 ? JSON.parse(text) : text;
  return `error: invalid character '${token}' after top-level value`;
}

/** null when `text` decodes as one JSON value (trailing whitespace allowed), else Go's error text. */
export function decodeError(text) {
  const bytes = utf8(text);
  const first = scan(bytes, 0);
  if (first.error !== null) return first.error;
  let i = first.i;
  while (i < bytes.length && SPACE.has(bytes[i])) i += 1;
  if (i >= bytes.length) return null;
  const c = bytes[i];
  if (c === 0x5d || c === 0x7d || c === 0x3a || c === 0x2c) return `invalid character ${quoteChar(c)} looking for beginning of value`;
  if (c === 0x7b || c === 0x5b) return `error: invalid character '${String.fromCharCode(c)}' after top-level value`;
  return tokenText(bytes, i);
}

/** json.Valid: whether `text` is exactly one JSON value with whitespace around it. */
export function valid(text) {
  const bytes = utf8(text);
  const first = scan(bytes, 0);
  if (first.error !== null) return false;
  for (let i = first.i; i < bytes.length; i += 1) {
    if (!SPACE.has(bytes[i])) return false;
  }
  return true;
}
