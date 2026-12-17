// L067-json-unmarshal: the JSON reader of Go's encoding/json Decoder with UseNumber (Go 1.27
// json v2 with the v1 defaults), and its Token-after-value check, as used by OPA's
// util.UnmarshalJSON. Syntax error texts follow v2's messages with the v1 rewording
// (transformSyntacticError), copyright The Go Authors (BSD). The reader works over UTF-8 bytes
// so escape slices and error quotes cut bytes as Go does.

import { JsonSyntaxError, bytesToString, decodeRune, encodeUtf8, invalidCharacter, invalidEscape } from './text.js';

const ESCAPES = new Map([[0x22, '"'], [0x5c, '\\'], [0x2f, '/'], [0x62, '\b'], [0x66, '\f'], [0x6e, '\n'], [0x72, '\r'], [0x74, '\t']]);
const MAX_DEPTH = 10000;
const MINUS = 0x2d;
const ZERO = 0x30;
const NINE = 0x39;
const DOT = 0x2e;

export class NumText {
  constructor(text) {
    this.text = text;
  }
}

const isSpaceByte = (b) => b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d;
const isDigitByte = (b) => b >= ZERO && b <= NINE;
const hexDigit = (b) => {
  if (b >= 0x30 && b <= 0x39) return b - 0x30;
  if (b >= 0x41 && b <= 0x46) return b - 0x41 + 10;
  if (b >= 0x61 && b <= 0x66) return b - 0x61 + 10;
  return -1;
};

function hex4At(bytes, at) {
  if (at + 4 > bytes.length) return -1;
  let v = 0;
  for (let i = 0; i < 4; i += 1) {
    const d = hexDigit(bytes[at + i]);
    if (d < 0) return -1;
    v = v * 16 + d;
  }
  return v;
}

function unicodePrefix(rest, lowerHalf) {
  for (let i = 0; i < rest.length; i += 1) {
    const c = rest[i];
    if (i === 0 && c !== 0x5c) return false;
    if (i === 1 && c !== 0x75) return false;
    if (lowerHalf && i === 2 && c !== 0x64 && c !== 0x44) return false;
    if (lowerHalf && i === 3 && !'cdefCDEF'.includes(String.fromCharCode(c))) return false;
    if (i >= 2 && i < 6 && hexDigit(c) < 0) return false;
  }
  return true;
}

export class JsonParser {
  constructor(text) {
    this.bytes = encodeUtf8(text);
    this.pos = 0;
  }

  fail(message) {
    throw new JsonSyntaxError(message);
  }

  unexpected() {
    this.fail('unexpected EOF');
  }

  skipSpace() {
    while (this.pos < this.bytes.length && isSpaceByte(this.bytes[this.pos])) this.pos += 1;
  }

  charStringAt(at) {
    const [cp] = decodeRune(this.bytes, at);
    return String.fromCodePoint(cp);
  }

  badChar(where) {
    this.fail(invalidCharacter(this.charStringAt(this.pos), where));
  }

  parseLiteral(lit, value) {
    for (let i = 0; i < lit.length; i += 1) {
      if (this.pos + i >= this.bytes.length) this.unexpected();
      if (this.bytes[this.pos + i] !== lit.charCodeAt(i)) {
        const got = this.charStringAt(this.pos + i);
        this.fail(invalidCharacter(got, `in literal ${lit} (expecting '${lit[i]}')`));
      }
    }
    this.pos += lit.length;
    return value;
  }

  parseHexEscape() {
    const bytes = this.bytes;
    if (this.pos + 6 > bytes.length) {
      const rest = bytes.slice(this.pos);
      if (unicodePrefix(rest, false)) this.unexpected();
      this.fail(invalidEscape(rest));
    }
    const code = hex4At(bytes, this.pos + 2);
    if (code < 0) this.fail(invalidEscape(bytes.slice(this.pos, this.pos + 6)));
    this.pos += 6;
    return code;
  }

  parseString() {
    const bytes = this.bytes;
    this.pos += 1;
    let out = '';
    for (;;) {
      if (this.pos >= bytes.length) this.unexpected();
      const byte = bytes[this.pos];
      if (byte === 0x22) {
        this.pos += 1;
        return out;
      }
      if (byte === 0x5c) {
        if (this.pos + 1 >= bytes.length) this.unexpected();
        const esc = bytes[this.pos + 1];
        if (ESCAPES.has(esc)) {
          out += ESCAPES.get(esc);
          this.pos += 2;
          continue;
        }
        if (esc !== 0x75) this.fail(invalidEscape(bytes.slice(this.pos, this.pos + 2)));
        const code = this.parseHexEscape();
        if (code >= 0xd800 && code <= 0xdbff && this.pos + 6 <= bytes.length) {
          if (bytes[this.pos] === 0x5c && bytes[this.pos + 1] === 0x75) {
            const low = hex4At(bytes, this.pos + 2);
            if (low >= 0xdc00 && low <= 0xdfff) {
              out += String.fromCodePoint(0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00));
              this.pos += 6;
              continue;
            }
          }
        }
        out += code >= 0xd800 && code <= 0xdfff ? '\ufffd' : String.fromCodePoint(code);
        continue;
      }
      if (byte < 0x20) this.fail(invalidCharacter(String.fromCharCode(byte), 'in string'));
      const [cp, size] = decodeRune(bytes, this.pos);
      out += String.fromCodePoint(cp);
      this.pos += size;
    }
  }

  digits() {
    while (this.pos < this.bytes.length && isDigitByte(this.bytes[this.pos])) this.pos += 1;
  }

  requireDigit() {
    if (this.pos >= this.bytes.length) this.unexpected();
    if (!isDigitByte(this.bytes[this.pos])) this.badChar('in numeric literal');
  }

  parseNumber() {
    const bytes = this.bytes;
    const start = this.pos;
    if (bytes[this.pos] === MINUS) {
      this.pos += 1;
      this.requireDigit();
    }
    if (bytes[this.pos] === ZERO) this.pos += 1;
    else this.digits();
    if (this.pos < bytes.length && bytes[this.pos] === DOT) {
      this.pos += 1;
      this.requireDigit();
      this.digits();
    }
    if (this.pos < bytes.length && (bytes[this.pos] === 0x65 || bytes[this.pos] === 0x45)) {
      this.pos += 1;
      if (this.pos < bytes.length && (bytes[this.pos] === 0x2b || bytes[this.pos] === MINUS)) this.pos += 1;
      this.requireDigit();
      this.digits();
    }
    return new NumText(bytesToString(bytes.slice(start, this.pos)));
  }

  parseValue(depth) {
    this.skipSpace();
    if (this.pos >= this.bytes.length) this.unexpected();
    const b = this.bytes[this.pos];
    if (b === 0x7b) return this.parseObject(depth);
    if (b === 0x5b) return this.parseArray(depth);
    if (b === 0x22) return this.parseString();
    if (b === 0x74) return this.parseLiteral('true', true);
    if (b === 0x66) return this.parseLiteral('false', false);
    if (b === 0x6e) return this.parseLiteral('null', null);
    if (b === MINUS || isDigitByte(b)) return this.parseNumber();
    return this.badChar('looking for beginning of value');
  }

  parseObject(depth) {
    if (depth > MAX_DEPTH) this.fail('exceeded max depth');
    const bytes = this.bytes;
    this.pos += 1;
    const out = new Map();
    this.skipSpace();
    if (this.pos >= bytes.length) this.unexpected();
    if (bytes[this.pos] === 0x7d) {
      this.pos += 1;
      return out;
    }
    for (;;) {
      if (this.pos >= bytes.length) this.unexpected();
      if (bytes[this.pos] !== 0x22) this.badChar('looking for beginning of object key string');
      const key = this.parseString();
      this.skipSpace();
      if (this.pos >= bytes.length) this.unexpected();
      if (bytes[this.pos] !== 0x3a) this.badChar('after object key');
      this.pos += 1;
      const value = this.parseValue(depth + 1);
      out.set(key, value);
      this.skipSpace();
      if (this.pos >= bytes.length) this.unexpected();
      const next = bytes[this.pos];
      if (next === 0x2c) {
        this.pos += 1;
        this.skipSpace();
        continue;
      }
      if (next === 0x7d) {
        this.pos += 1;
        return out;
      }
      this.badChar('after object key:value pair');
    }
  }

  parseArray(depth) {
    if (depth > MAX_DEPTH) this.fail('exceeded max depth');
    const bytes = this.bytes;
    this.pos += 1;
    const out = [];
    this.skipSpace();
    if (this.pos >= bytes.length) this.unexpected();
    if (bytes[this.pos] === 0x5d) {
      this.pos += 1;
      return out;
    }
    for (;;) {
      out.push(this.parseValue(depth + 1));
      this.skipSpace();
      if (this.pos >= bytes.length) this.unexpected();
      const next = bytes[this.pos];
      if (next === 0x2c) {
        this.pos += 1;
        continue;
      }
      if (next === 0x5d) {
        this.pos += 1;
        return out;
      }
      this.badChar('after array element');
    }
  }

  /** One top-level value; empty input is Go's io.EOF ("EOF"). */
  parseTop() {
    this.skipSpace();
    if (this.pos >= this.bytes.length) this.fail('EOF');
    return this.parseValue(1);
  }

  /** Go's json.Decoder.Token called right after Decode: null passes, anything else errors. */
  checkTrailing() {
    this.skipSpace();
    if (this.pos >= this.bytes.length) return;
    const b = this.bytes[this.pos];
    if (b === 0x7b) this.fail("error: invalid character '{' after top-level value");
    if (b === 0x5b) this.fail("error: invalid character '[' after top-level value");
    if (b === 0x22) {
      const s = this.parseString();
      this.fail(`error: invalid character '${s}' after top-level value`);
    }
    if (b === 0x74) {
      this.parseLiteral('true', true);
      this.fail("error: invalid character '%!s(bool=true)' after top-level value");
    }
    if (b === 0x66) {
      this.parseLiteral('false', false);
      this.fail("error: invalid character '%!s(bool=false)' after top-level value");
    }
    if (b === 0x6e) {
      this.parseLiteral('null', null);
      return;
    }
    if (b === MINUS || isDigitByte(b)) {
      const raw = this.parseNumber().text;
      this.fail(`error: invalid character '${raw}' after top-level value`);
    }
    this.badChar('looking for beginning of value');
  }

  onlySpaceLeft() {
    this.skipSpace();
    return this.pos >= this.bytes.length;
  }
}
