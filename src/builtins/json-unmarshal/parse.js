// L067-json-unmarshal: Go's encoding/json decoder as OPA drives it (util.UnmarshalJSON: Decode one
// value with UseNumber, then one Token to refuse trailing data), and json.Valid for json.is_valid.
// The text is read as its UTF-8 bytes, as Go reads the string. Errors carry Go's scanner messages:
// `invalid character 'x' looking for beginning of value`, `... after array element`, `... after
// object key`, `... after object key:value pair`, `... looking for beginning of object key string`,
// `... in numeric literal`, `... in string`, `invalid escape sequence ... in string`, `EOF` for an
// empty text, `unexpected EOF` for a cut-off one, and `exceeded max depth` past 10000 open
// containers. A trailing token is refused as `error: invalid character '<token>' after top-level
// value`, a boolean token in Go's %!s form, and a trailing null not at all: Token answers nil for
// it, so the rest of the text is never read. Numbers keep their text; of a repeated object key the
// last value stands; a lone surrogate escape reads as U+FFFD. The number range check (number.js)
// runs last, over the finished value, so a repeated key's earlier number is never checked.

import { RegoNumber } from '../../core/number.js';
import { RegoObject, arrayOf, objectOf } from '../../core/value.js';
import { checkNumber } from './number.js';
import { quoteChar, quoteSequence, runeAt } from './quote.js';

const MAX_DEPTH = 10000;

/** A bad text: `message` is Go's, without the builtin's name. */
export class JsonFail extends Error {}

const fail = (message) => { throw new JsonFail(message); };

/** The UTF-8 bytes of a Rego string (well-formed; a lone surrogate would read as U+FFFD). */
function utf8(text) {
  const bs = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bs.push(cp);
    else if (cp < 0x800) bs.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bs.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bs.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bs;
}

const isDigit = (b) => b >= 0x30 && b <= 0x39;
const isHex = (b) => isDigit(b) || (b >= 0x61 && b <= 0x66) || (b >= 0x41 && b <= 0x46);
const ESCAPES = new Map([[0x22, '"'], [0x5c, '\\'], [0x2f, '/'], [0x62, '\b'], [0x66, '\f'], [0x6e, '\n'], [0x72, '\r'], [0x74, '\t']]);

class Reader {
  constructor(text) {
    this.bs = utf8(text);
    this.i = 0;
  }

  ws() {
    while (this.i < this.bs.length && [0x20, 0x09, 0x0a, 0x0d].includes(this.bs[this.i])) this.i += 1;
  }

  get eof() { return this.i >= this.bs.length; }

  invalid(context) {
    fail(`invalid character ${quoteChar(runeAt(this.bs, this.i)[0])} ${context}`);
  }

  /** A value's first character is wanted; answers the byte, refusing EOF and anything else later. */
  scalar() {
    const b = this.bs[this.i];
    if (b === 0x22) return this.string();
    if (b === 0x2d || isDigit(b)) return this.number();
    if (b === 0x74) return this.literal('true', true);
    if (b === 0x66) return this.literal('false', false);
    if (b === 0x6e) return this.literal('null', null);
    return this.invalid('looking for beginning of value');
  }

  literal(word, value) {
    for (let k = 0; k < word.length; k += 1) {
      if (this.eof) fail('unexpected EOF');
      if (this.bs[this.i] !== word.charCodeAt(k)) {
        fail(`invalid character ${quoteChar(runeAt(this.bs, this.i)[0])} in literal ${word} (expecting '${word[k]}')`);
      }
      this.i += 1;
    }
    return value;
  }

  digits() {
    if (this.eof) fail('unexpected EOF');
    if (!isDigit(this.bs[this.i])) this.invalid('in numeric literal');
    while (!this.eof && isDigit(this.bs[this.i])) this.i += 1;
  }

  number() {
    const start = this.i;
    if (this.bs[this.i] === 0x2d) this.i += 1;
    if (this.bs[this.i] === 0x30) this.i += 1;
    else this.digits();
    if (this.bs[this.i] === 0x2e) { this.i += 1; this.digits(); }
    if (this.bs[this.i] === 0x65 || this.bs[this.i] === 0x45) {
      this.i += 1;
      if (this.bs[this.i] === 0x2b || this.bs[this.i] === 0x2d) this.i += 1;
      this.digits();
    }
    return new RegoNumber(this.bs.slice(start, this.i).map((c) => String.fromCharCode(c)).join(''));
  }

  /** The four hex digits of a \u escape at `at` (the u), or null when they are not all hex. */
  hex4(at) {
    let v = 0;
    for (let k = 1; k <= 4; k += 1) {
      const b = this.bs[at + k];
      if (b === undefined) fail('unexpected EOF');
      if (!isHex(b)) return null;
      v = v * 16 + parseInt(String.fromCharCode(b), 16);
    }
    return v;
  }

  escape(parts) {
    const start = this.i; // the backslash
    this.i += 1;
    if (this.eof) fail('unexpected EOF');
    const b = this.bs[this.i];
    if (ESCAPES.has(b)) { parts.push(ESCAPES.get(b)); this.i += 1; return; }
    if (b !== 0x75) fail(`invalid escape sequence ${quoteSequence(this.bs.slice(start, start + 2))} in string`);
    const v = this.hex4(this.i);
    if (v === null) {
      fail(`invalid escape sequence ${quoteSequence(this.bs.slice(start, start + 6))} in string`);
    }
    this.i += 5;
    if (v < 0xd800 || v > 0xdfff) { parts.push(String.fromCodePoint(v)); return; }
    if (v <= 0xdbff && this.bs[this.i] === 0x5c && this.bs[this.i + 1] === 0x75) {
      const w = this.tryHex4(this.i + 1);
      if (w !== null && w >= 0xdc00 && w <= 0xdfff) {
        parts.push(String.fromCodePoint(0x10000 + ((v - 0xd800) << 10) + (w - 0xdc00)));
        this.i += 6;
        return;
      }
    }
    parts.push('\uFFFD');
  }

  /** hex4 without the EOF refusal, for peeking at a possible low surrogate. */
  tryHex4(at) {
    let v = 0;
    for (let k = 1; k <= 4; k += 1) {
      const b = this.bs[at + k];
      if (b === undefined || !isHex(b)) return null;
      v = v * 16 + parseInt(String.fromCharCode(b), 16);
    }
    return v;
  }

  string() {
    this.i += 1; // the opening quote
    const parts = [];
    for (;;) {
      if (this.eof) fail('unexpected EOF');
      const b = this.bs[this.i];
      if (b === 0x22) { this.i += 1; return parts.join(''); }
      if (b === 0x5c) { this.escape(parts); continue; }
      if (b < 0x20) this.invalid('in string');
      const [cp, len] = runeAt(this.bs, this.i);
      parts.push(String.fromCodePoint(cp));
      this.i += len;
    }
  }

  /** An object key and its colon, into frame.key. */
  key(frame) {
    this.ws();
    if (this.eof) fail('unexpected EOF');
    if (this.bs[this.i] !== 0x22) this.invalid('looking for beginning of object key string');
    frame.key = this.string();
    this.ws();
    if (this.eof) fail('unexpected EOF');
    if (this.bs[this.i] !== 0x3a) this.invalid('after object key');
    this.i += 1;
  }

  /** One JSON value; the caller has refused an empty text. Iterative: depth 10000 is Go's. */
  value() {
    const stack = [];
    let state = 'value';
    let done;
    const deliver = (v) => {
      for (;;) {
        if (stack.length === 0) { done = v; return 'done'; }
        const top = stack[stack.length - 1];
        this.ws();
        if (this.eof) fail('unexpected EOF');
        const b = this.bs[this.i];
        if (top.kind === 'a') {
          top.items.push(v);
          if (b === 0x2c) { this.i += 1; return 'value'; }
          if (b !== 0x5d) this.invalid('after array element');
          this.i += 1; stack.pop(); v = arrayOf(top.items);
        } else {
          top.pairs.push([top.key, v]);
          if (b === 0x2c) { this.i += 1; return 'key'; }
          if (b !== 0x7d) this.invalid('after object key:value pair');
          this.i += 1; stack.pop(); v = objectOf(top.pairs);
        }
      }
    };
    while (state !== 'done') {
      if (state === 'key') {
        this.key(stack[stack.length - 1]);
        state = 'value';
        continue;
      }
      this.ws();
      if (this.eof) fail('unexpected EOF');
      const b = this.bs[this.i];
      if (b !== 0x5b && b !== 0x7b) { state = deliver(this.scalar()); continue; }
      if (stack.length >= MAX_DEPTH) fail('exceeded max depth');
      this.i += 1;
      this.ws();
      const close = b === 0x5b ? 0x5d : 0x7d;
      if (this.bs[this.i] === close) {
        this.i += 1;
        state = deliver(b === 0x5b ? arrayOf([]) : objectOf([]));
      } else if (b === 0x5b) {
        stack.push({ kind: 'a', items: [] });
        state = 'value';
      } else {
        stack.push({ kind: 'o', pairs: [], key: '' });
        state = 'key';
      }
    }
    return done;
  }

  /** The trailing Token check of util.UnmarshalJSON, after the first value. */
  trailing() {
    this.ws();
    if (this.eof) return;
    const b = this.bs[this.i];
    if (b === 0x5b || b === 0x7b) {
      fail(`error: invalid character '${String.fromCharCode(b)}' after top-level value`);
    }
    if (b === 0x22) fail(`error: invalid character '${this.string()}' after top-level value`);
    if (b === 0x2d || isDigit(b)) fail(`error: invalid character '${this.number().text}' after top-level value`);
    if (b === 0x74 || b === 0x66) {
      const v = this.literal(b === 0x74 ? 'true' : 'false', b === 0x74);
      fail(`error: invalid character '%!s(bool=${v})' after top-level value`);
    }
    if (b === 0x6e) { this.literal('null', null); return; } // Token answers nil: the rest is unread
    this.invalid('looking for beginning of value');
  }
}

/** The number range check over the finished value, array order first. */
function checkNumbers(value) {
  const stack = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (v instanceof RegoNumber) {
      const bad = checkNumber(v.text);
      if (bad !== null) fail(`invalid number: ${bad}`);
    } else if (Array.isArray(v)) {
      for (let k = v.length - 1; k >= 0; k -= 1) stack.push(v[k]);
    } else if (v instanceof RegoObject) {
      const entries = v.entries();
      for (let k = entries.length - 1; k >= 0; k -= 1) stack.push(entries[k][1]);
    }
  }
}

/** unmarshalText(text): the value of the JSON text, or a JsonFail with Go's message. */
export function unmarshalText(text) {
  const r = new Reader(text);
  r.ws();
  if (r.eof) fail('EOF');
  const value = r.value();
  r.trailing();
  checkNumbers(value);
  return value;
}

/** isValidText(text): Go's json.Valid over the whole text. */
export function isValidText(text) {
  const r = new Reader(text);
  try {
    r.ws();
    if (r.eof) return false;
    r.value();
    r.ws();
    return r.eof;
  } catch (err) {
    if (err instanceof JsonFail) return false;
    throw err;
  }
}
