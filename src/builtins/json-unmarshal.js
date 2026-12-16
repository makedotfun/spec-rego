// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in DESIGN.md
// "Leaves". OPA decodes with encoding/json (UseNumber): a number keeps its text, a repeated key's last value
// stands, a lone surrogate reads as U+FFFD — core/json.js already reads a good text that way, so this leaf
// owns the bad text: a scanner in Go's encoding/json scanner's shape, whose first refusal is Go's own message
// (`invalid character '}' looking for beginning of value`, `unexpected end of JSON input`), reported as the
// builtin's eval_builtin_error. json.is_valid is Go's json.Valid over a string, and false for a non-string.
// A number whose magnitude is past OPA's supported exponent range is refused the same way.

import { JsonSyntaxError, parseJSON } from '../core/json.js';
import { RegoNumber } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject } from '../core/value.js';

// Go's quoteChar: a printable character in single quotes, the quote and backslash escaped, anything else
// as '\u00xx' when it is a control character.
function quoteChar(ch) {
  if (ch === "'") return `'\\''`;
  if (ch === '"') return `'"'`;
  if (ch === '\\') return `'\\\\'`;
  const cp = ch.codePointAt(0);
  if (cp >= 0x20 && cp !== 0x7f) return `'${ch}'`;
  return `'\\u${cp.toString(16).padStart(4, '0')}'`;
}

class BadText extends Error {}

// A scanner over `text` in Go's encoding/json scanner's shape: each method consumes one piece or throws
// BadText with Go's message for the first character that does not fit.
class Scanner {
  constructor(text) {
    this.text = text;
    this.i = 0;
  }

  bad(context) {
    if (this.i >= this.text.length) throw new BadText('unexpected end of JSON input');
    throw new BadText(`invalid character ${quoteChar(this.text[this.i])} ${context}`);
  }

  skip() {
    while (this.i < this.text.length && ' \t\n\r'.includes(this.text[this.i])) this.i++;
  }

  value() {
    this.skip();
    const ch = this.text[this.i];
    if (ch === '{') return this.object();
    if (ch === '[') return this.array();
    if (ch === '"') return this.string();
    if (ch === '-' || (ch >= '0' && ch <= '9')) return this.number();
    if (ch === 't') return this.literal('true');
    if (ch === 'f') return this.literal('false');
    if (ch === 'n') return this.literal('null');
    return this.bad('looking for beginning of value');
  }

  literal(word) {
    for (let k = 1; k < word.length; k++) {
      this.i++;
      if (this.text[this.i] !== word[k]) this.bad(`in literal ${word} (expecting '${word[k]}')`);
    }
    this.i++;
  }

  digits() {
    while (this.text[this.i] >= '0' && this.text[this.i] <= '9') this.i++;
  }

  number() {
    if (this.text[this.i] === '-') {
      this.i++;
      if (!(this.text[this.i] >= '0' && this.text[this.i] <= '9')) this.bad('in numeric literal');
    }
    if (this.text[this.i] === '0') this.i++;
    else this.digits();
    if (this.text[this.i] === '.') {
      this.i++;
      if (!(this.text[this.i] >= '0' && this.text[this.i] <= '9')) {
        this.bad('after decimal point in numeric literal');
      }
      this.digits();
    }
    if (this.text[this.i] === 'e' || this.text[this.i] === 'E') {
      this.i++;
      if (this.text[this.i] === '+' || this.text[this.i] === '-') this.i++;
      if (!(this.text[this.i] >= '0' && this.text[this.i] <= '9')) {
        this.bad('in exponent of numeric literal');
      }
      this.digits();
    }
  }

  string() {
    this.i++;
    for (;;) {
      const ch = this.text[this.i];
      if (ch === undefined) this.bad('in string literal');
      if (ch === '"') {
        this.i++;
        return;
      }
      if (ch === '\\') {
        this.i++;
        const esc = this.text[this.i];
        if (esc === 'u') {
          for (let k = 0; k < 4; k++) {
            this.i++;
            if (!/[0-9a-fA-F]/.test(this.text[this.i] ?? '')) {
              this.bad('in \\u hexadecimal character escape');
            }
          }
          this.i++;
        } else if ('"\\/bfnrt'.includes(esc ?? '')) this.i++;
        else this.bad('in string escape code');
        continue;
      }
      if (ch < ' ') this.bad('in string literal');
      this.i++;
    }
  }

  object() {
    this.i++;
    this.skip();
    if (this.text[this.i] === '}') {
      this.i++;
      return;
    }
    for (;;) {
      this.skip();
      if (this.text[this.i] !== '"') this.bad('looking for beginning of object key string');
      this.string();
      this.skip();
      if (this.text[this.i] !== ':') this.bad('after object key');
      this.i++;
      this.value();
      this.skip();
      if (this.text[this.i] === ',') {
        this.i++;
        continue;
      }
      if (this.text[this.i] === '}') {
        this.i++;
        return;
      }
      this.bad('after object key:value pair');
    }
  }

  array() {
    this.i++;
    this.skip();
    if (this.text[this.i] === ']') {
      this.i++;
      return;
    }
    for (;;) {
      this.value();
      this.skip();
      if (this.text[this.i] === ',') {
        this.i++;
        continue;
      }
      if (this.text[this.i] === ']') {
        this.i++;
        return;
      }
      this.bad('after array element');
    }
  }

  whole() {
    this.value();
    this.skip();
    if (this.i < this.text.length) this.bad('after top-level value');
  }
}

// Whether a number's text is past OPA's supported magnitude: an adjusted decimal exponent beyond ±30102
// (1e400 stands, 1e40000 does not), a zero of any exponent standing.
function outOfRange(text) {
  const m = /^-?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
  const intPart = m[1].replace(/^0+/, '');
  const frac = m[2] ?? '';
  if (intPart === '' && frac.replace(/^0+/, '') === '') return false;
  const expText = m[3] ?? '0';
  if (expText.replace(/^[+-]?0+/, '').length > 6) return true;
  const adjusted = intPart !== ''
    ? Number(expText) + intPart.length - 1
    : Number(expText) - frac.match(/^0*/)[0].length - 1;
  return adjusted > 30102 || adjusted < -30102;
}

// The first number in `value` past the supported range, or null.
function badNumber(value) {
  if (value instanceof RegoNumber) return outOfRange(value.text) ? value.text : null;
  const items = isArray(value) ? value : isObject(value) ? value.entries().map((e) => e[1]) : [];
  for (const item of items) {
    const found = badNumber(item);
    if (found !== null) return found;
  }
  return null;
}

/** unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`. */
export function unmarshal(name, text) {
  try {
    new Scanner(text).whole();
  } catch (err) {
    if (err instanceof BadText) throw builtinError(name, err.message);
    throw err;
  }
  let value;
  try {
    value = parseJSON(text);
  } catch (err) {
    if (err instanceof JsonSyntaxError) throw builtinError(name, 'unexpected end of JSON input');
    throw err;
  }
  const bad = badNumber(value);
  if (bad !== null) throw builtinError(name, `number ${bad} is out of range`);
  return value;
}

defineBuiltin('json.unmarshal', {
  fn: ([value]) => unmarshal('json.unmarshal', operandOf('json.unmarshal', 1, value, 'string')),
});

defineBuiltin('json.is_valid', {
  fn: ([value]) => {
    if (typeof value !== 'string') return false;
    try {
      new Scanner(value).whole();
      return true;
    } catch (err) {
      if (err instanceof BadText) return false;
      throw err;
    }
  },
});
