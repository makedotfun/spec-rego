// L067-json-unmarshal: json.unmarshal and json.is_valid, with Go's encoding/json messages for a bad text.
// Numbers keep their text; a number whose exponent is beyond 10000 in magnitude is refused, as OPA refuses it.
// json.is_valid is Go's json.Valid: a non-string is false, and the exponent limit is not its business.

import { RegoNumber } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, objectOf } from '../core/value.js';

class BadJSON extends Error {}

function quoteChar(ch) {
  if (ch === "'") return "'\\''";
  if (ch === '"') return '\'\\"\'';
  const cp = ch.codePointAt(0);
  if (cp >= 0x20 && cp !== 0x7f) return `'${ch}'`;
  const short = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' }[cp];
  if (short !== undefined) return `'${short}'`;
  return `'\\u${cp.toString(16).padStart(4, '0')}'`;
}

const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

class Reader {
  constructor(text, checkExponent) {
    this.text = text;
    this.i = 0;
    this.depth = 0;
    this.checkExponent = checkExponent;
  }

  fail(message) {
    throw new BadJSON(message);
  }

  badChar(ch, context) {
    this.fail(`invalid character ${quoteChar(ch)} ${context}`);
  }

  peek() {
    return this.text[this.i];
  }

  skip() {
    while (this.i < this.text.length && ' \t\n\r'.includes(this.text[this.i])) this.i++;
  }

  expect(ch, context) {
    this.skip();
    if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
    if (this.peek() !== ch) this.badChar(this.peek(), context);
    this.i++;
  }

  value() {
    this.skip();
    if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
    const ch = this.peek();
    if (ch === '{') return this.object();
    if (ch === '[') return this.array();
    if (ch === '"') return this.string();
    if (ch === '-' || (ch >= '0' && ch <= '9')) return this.number();
    if (ch === 't') return this.literal('true', true);
    if (ch === 'f') return this.literal('false', false);
    if (ch === 'n') return this.literal('null', null);
    return this.badChar(ch, 'looking for beginning of value');
  }

  literal(word, result) {
    for (let j = 0; j < word.length; j++) {
      if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
      if (this.peek() !== word[j]) {
        this.badChar(this.peek(), `in literal ${word} (expecting '${word[j]}')`);
      }
      this.i++;
    }
    return result;
  }

  string() {
    this.i++;
    let out = '';
    for (;;) {
      if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
      const ch = this.text[this.i++];
      if (ch === '"') return out.toWellFormed();
      if (ch === '\\') out += this.escape();
      else if (ch < ' ') this.badChar(ch, 'in string literal');
      else out += ch;
    }
  }

  escape() {
    if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
    const ch = this.text[this.i++];
    if (ESCAPES[ch] !== undefined) return ESCAPES[ch];
    if (ch !== 'u') this.badChar(ch, 'in string escape code');
    let code = 0;
    for (let j = 0; j < 4; j++) {
      if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
      const digit = '0123456789abcdef'.indexOf(this.text[this.i].toLowerCase());
      if (digit < 0) this.badChar(this.text[this.i], 'in \\u hexadecimal character escape');
      code = code * 16 + digit;
      this.i++;
    }
    return String.fromCharCode(code);
  }

  digits() {
    while (this.peek() >= '0' && this.peek() <= '9') this.i++;
  }

  needDigit(context) {
    if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
    if (this.peek() < '0' || this.peek() > '9') this.badChar(this.peek(), context);
  }

  number() {
    const start = this.i;
    if (this.peek() === '-') {
      this.i++;
      this.needDigit('in numeric literal');
    }
    if (this.peek() === '0') this.i++;
    else this.digits();
    if (this.peek() === '.') {
      this.i++;
      this.needDigit('after decimal point in numeric literal');
      this.digits();
    }
    if (this.peek() === 'e' || this.peek() === 'E') {
      this.i++;
      if (this.peek() === '+' || this.peek() === '-') this.i++;
      this.needDigit('in exponent of numeric literal');
      const expStart = this.i;
      this.digits();
      if (this.checkExponent) this.checkExp(this.text.slice(expStart, this.i));
    }
    return new RegoNumber(this.text.slice(start, this.i));
  }

  checkExp(digits) {
    let value = 0;
    for (const ch of digits) {
      value = value * 10 + (ch.charCodeAt(0) - 48);
      if (value > 10000) this.fail('number exponent too large');
    }
  }

  enter(ch) {
    this.depth++;
    if (this.depth > 10000) this.badChar(ch, 'exceeded max depth');
  }

  array() {
    this.enter('[');
    this.i++;
    const items = [];
    this.skip();
    if (this.peek() === ']') {
      this.i++;
      this.depth--;
      return arrayOf(items);
    }
    for (;;) {
      items.push(this.value());
      this.skip();
      if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
      if (this.peek() === ']') {
        this.i++;
        break;
      }
      if (this.peek() !== ',') this.badChar(this.peek(), 'after array element');
      this.i++;
    }
    this.depth--;
    return arrayOf(items);
  }

  object() {
    this.enter('{');
    this.i++;
    const pairs = [];
    this.skip();
    if (this.peek() === '}') {
      this.i++;
      this.depth--;
      return objectOf(pairs);
    }
    for (;;) {
      this.skip();
      if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
      if (this.peek() !== '"') this.badChar(this.peek(), 'looking for beginning of object key string');
      const key = this.string();
      this.expect(':', 'after object key');
      pairs.push([key, this.value()]);
      this.skip();
      if (this.i >= this.text.length) this.fail('unexpected end of JSON input');
      if (this.peek() === '}') {
        this.i++;
        break;
      }
      if (this.peek() !== ',') this.badChar(this.peek(), 'after object key:value pair');
      this.i++;
    }
    this.depth--;
    return objectOf(pairs);
  }
}

function parse(text, checkExponent) {
  const reader = new Reader(text, checkExponent);
  const value = reader.value();
  reader.skip();
  if (reader.i < text.length) reader.badChar(text[reader.i], 'after top-level value');
  return value;
}

/** unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`. */
export function unmarshal(name, text) {
  try {
    return parse(text, true);
  } catch (err) {
    if (err instanceof BadJSON) throw builtinError(name, err.message);
    throw err;
  }
}

function jsonUnmarshal(text) {
  operandOf('json.unmarshal', 1, text, 'string');
  return unmarshal('json.unmarshal', text);
}

function jsonIsValid(text) {
  if (typeof text !== 'string') return false;
  try {
    parse(text, false);
    return true;
  } catch (err) {
    if (err instanceof BadJSON) return false;
    throw err;
  }
}

defineBuiltin('json.unmarshal', { fn: ([text]) => jsonUnmarshal(text) });
defineBuiltin('json.is_valid', { fn: ([text]) => jsonIsValid(text) });
