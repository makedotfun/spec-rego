// L067-json-unmarshal: json.unmarshal and json.is_valid, as OPA v1.23.0
// reads them through Go's encoding/json. Numbers keep their exact text
// (a RegoNumber), a repeated object key keeps its last value, and a lone
// surrogate escape reads as U+FFFD. A bad text is a builtin error carrying
// Go's own message: the scanner's "invalid character ... <where>", "EOF"
// for an empty text, "unexpected EOF" for one cut short, and OPA util's
// trailing-token check after the first value. json.is_valid answers false
// for a non-string and for any text that is not one JSON value.

import { decimalOf, RegoNumber } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, objectOf } from '../core/value.js';

const MAX_DEPTH = 10000;
// A number whose magnitude passes 10^30102 (or whose reciprocal does) is
// beyond what OPA accepts: 1e40000 is undefined, 1e400 is a value.
const MAX_MAGNITUDE = 30102n;
const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const LITERALS = { t: ['true', true], f: ['false', false], n: ['null', null] };

class BadText extends Error {}

// Go's quoteChar of the first UTF-8 byte of the character at `i`:
// strconv.Quote of that byte as a rune, in single quotes.
function quoteChar(text, i) {
  const cp = text.codePointAt(i);
  const b = cp < 0x80 ? cp : cp < 0x800 ? 0xc0 | (cp >> 6) : cp < 0x10000 ? 0xe0 | (cp >> 12) : 0xf0 | (cp >> 18);
  if (b === 0x27) return "'\\''";
  if (b === 0x22) return '\'"\'';
  if (b === 0x5c) return "'\\\\'";
  const named = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' }[b];
  if (named !== undefined) return `'${named}'`;
  if (b >= 0x20 && b < 0x7f) return `'${String.fromCharCode(b)}'`;
  if (b < 0x80) return `'\\x${b.toString(16).padStart(2, '0')}'`;
  if (b < 0xa1 || b === 0xad) return `'\\u${b.toString(16).padStart(4, '0')}'`;
  return `'${String.fromCharCode(b)}'`;
}

const isDigit = (c) => c >= '0' && c <= '9';
const isSpace = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\n';

// One JSON text read the way Go's decoder reads it. `i` is the read place;
// every failure throws BadText with Go's message for it.
class Reader {
  constructor(text) {
    this.text = text;
    this.i = 0;
  }

  fail(where) {
    if (this.i >= this.text.length) throw new BadText('unexpected EOF');
    throw new BadText(`invalid character ${quoteChar(this.text, this.i)} ${where}`);
  }

  skip() {
    while (isSpace(this.text[this.i])) this.i++;
  }

  // The string starting at the quote under `i`, decoded: escapes, a
  // surrogate pair as its code point, a lone surrogate as U+FFFD.
  string() {
    this.i++;
    let out = '';
    let start = this.i;
    for (;;) {
      const c = this.text.charCodeAt(this.i);
      if (c === 0x22) break;
      if (Number.isNaN(c)) throw new BadText('unexpected EOF');
      if (c < 0x20) this.fail('in string literal');
      if (c !== 0x5c) {
        this.i++;
        continue;
      }
      out += this.text.slice(start, this.i);
      this.i++;
      out += this.escape();
      start = this.i;
    }
    out += this.text.slice(start, this.i);
    this.i++;
    return out.toWellFormed();
  }

  escape() {
    const c = this.text[this.i];
    if (c === undefined) throw new BadText('unexpected EOF');
    if (ESCAPES[c] !== undefined) {
      this.i++;
      return ESCAPES[c];
    }
    if (c !== 'u') this.fail('in string escape code');
    const digits = this.text.slice(this.i + 1, this.i + 5);
    for (let k = 0; k < 4; k++) {
      if (digits[k] === undefined) throw new BadText('unexpected EOF');
      if (!/[0-9a-fA-F]/.test(digits[k])) {
        this.i += 1 + k;
        this.fail('in \\u hexadecimal character escape');
      }
    }
    this.i += 5;
    return String.fromCharCode(parseInt(digits, 16));
  }

  // The number starting under `i`, its text kept whole. A character that
  // ends the number is left unread for the context around it.
  number() {
    const start = this.i;
    if (this.text[this.i] === '-') this.i++;
    if (!isDigit(this.text[this.i])) this.fail('in numeric literal');
    if (this.text[this.i] === '0') this.i++;
    else while (isDigit(this.text[this.i])) this.i++;
    if (this.text[this.i] === '.') {
      this.i++;
      if (!isDigit(this.text[this.i])) this.fail('after decimal point in numeric literal');
      while (isDigit(this.text[this.i])) this.i++;
    }
    if (this.text[this.i] === 'e' || this.text[this.i] === 'E') {
      this.i++;
      if (this.text[this.i] === '+' || this.text[this.i] === '-') this.i++;
      if (!isDigit(this.text[this.i])) this.fail('in exponent of numeric literal');
      while (isDigit(this.text[this.i])) this.i++;
    }
    return new RegoNumber(this.text.slice(start, this.i));
  }

  literal() {
    const [word, value] = LITERALS[this.text[this.i]];
    for (let k = 1; k < word.length; k++) {
      const c = this.text[this.i + k];
      if (c === undefined) throw new BadText('unexpected EOF');
      if (c !== word[k]) {
        this.i += k;
        this.fail(`in literal ${word} (expecting '${word[k]}')`);
      }
    }
    this.i += word.length;
    return value;
  }

  scalar() {
    const c = this.text[this.i];
    if (c === '"') return this.string();
    if (c === '-' || isDigit(c)) return this.number();
    if (LITERALS[c] !== undefined) return this.literal();
    return this.fail('looking for beginning of value');
  }

  // Reads the key of the object frame on top of the stack, after its '{'
  // (empty allowed) or after a ',' (a key is owed).
  key(stack, emptyAllowed) {
    this.skip();
    const c = this.text[this.i];
    if (c === '}' && emptyAllowed) {
      this.i++;
      return false;
    }
    if (c !== '"') this.fail('looking for beginning of object key string');
    stack[stack.length - 1].key = this.string();
    this.skip();
    if (this.text[this.i] !== ':') this.fail('after object key');
    this.i++;
    return true;
  }

  // Puts a finished value into the innermost container, closing as many
  // containers as the following separators close. Answers the whole
  // value when the stack empties, else null with a value still owed.
  settle(stack, initial) {
    let value = initial;
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top.items !== undefined) top.items.push(value);
      else top.pairs.push([top.key, value]);
      this.skip();
      const c = this.text[this.i];
      if (c === ',') {
        this.i++;
        if (top.items === undefined) this.key(stack, false);
        return null;
      }
      const close = top.items !== undefined ? ']' : '}';
      if (c !== close) {
        this.fail(top.items !== undefined ? 'after array element' : 'after object key:value pair');
      }
      this.i++;
      value = top.items !== undefined ? arrayOf(top.items) : objectOf(top.pairs);
      stack.pop();
    }
    return value;
  }

  // The first JSON value of the text, as Go's decoder.Decode reads it:
  // what follows it is left unread.
  value() {
    const stack = [];
    for (;;) {
      this.skip();
      const c = this.text[this.i];
      let value;
      if (c === '[' || c === '{') {
        if (stack.length >= MAX_DEPTH) this.fail('exceeded max depth');
        this.i++;
        if (c === '[') {
          stack.push({ items: [] });
          this.skip();
          if (this.text[this.i] === ']') {
            this.i++;
            value = arrayOf([]);
            stack.pop();
          } else continue;
        } else {
          stack.push({ pairs: [], key: '' });
          if (this.key(stack, true)) continue;
          value = objectOf([]);
          stack.pop();
        }
      } else {
        value = this.scalar();
      }
      if (stack.length === 0) return value;
      const done = this.settle(stack, value);
      if (done !== null) return done;
    }
  }

  // OPA util's check after Decode: one more token is read, and a token
  // that is not null is the error `error: invalid character '<token>'
  // after top-level value`, the token written as Go's %s writes it (a
  // boolean as %!s(bool=true)). A trailing null token passes, and what
  // follows it is never read. With `strict`, any trailing token fails.
  trailing(strict) {
    this.skip();
    if (this.i >= this.text.length) return;
    const c = this.text[this.i];
    let token;
    if (c === '{' || c === '[') token = c;
    else if (c === '"') token = this.string();
    else if (c === '-' || isDigit(c)) token = this.number().text;
    else if (LITERALS[c] !== undefined) token = this.literal();
    else this.fail('looking for beginning of value');
    if (token === null && !strict) return;
    const shown = typeof token === 'boolean' ? `%!s(bool=${token})` : token;
    throw new BadText(`error: invalid character '${shown}' after top-level value`);
  }
}

// Whether any number in the value is past OPA's magnitude limit.
function tooBig(value) {
  const stack = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (v instanceof RegoNumber) {
      const d = decimalOf(v);
      if (d.sign !== 0 && (d.exp - 1n > MAX_MAGNITUDE || d.exp - 1n < -MAX_MAGNITUDE)) return true;
    } else if (isArray(v)) stack.push(...v);
    else if (isObject(v)) for (const [, x] of v.entries()) stack.push(x);
  }
  return false;
}

function read(text, strict) {
  const reader = new Reader(text);
  reader.skip();
  if (reader.i >= text.length) throw new BadText(strict ? 'unexpected end of JSON input' : 'EOF');
  const value = reader.value();
  reader.trailing(strict);
  return value;
}

/** The value of the JSON `text`; throws the eval_builtin_error of `name`. */
export function unmarshal(name, text) {
  let value;
  try {
    value = read(text, false);
  } catch (err) {
    if (err instanceof BadText) throw builtinError(name, err.message);
    throw err;
  }
  if (tooBig(value)) throw builtinError(name, 'number too big');
  return value;
}

defineBuiltin('json.unmarshal', {
  fn: (args) => unmarshal('json.unmarshal', operandOf('json.unmarshal', 1, args[0], 'string')),
});

defineBuiltin('json.is_valid', {
  fn: ([value]) => {
    if (typeof value !== 'string') return false;
    try {
      read(value, true);
      return true;
    } catch (err) {
      if (err instanceof BadText) return false;
      throw err;
    }
  },
});
