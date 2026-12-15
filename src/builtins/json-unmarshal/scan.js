// L067-json-unmarshal: the syntax of a JSON text, checked the way OPA v1.23.0 reads it (util.UnmarshalJSON: one Go
// json.Decoder.Decode, then one Decoder.Token for what follows) so that a bad text fails with Go's own message:
// "EOF" for a text of blanks, "unexpected EOF" for one that stops inside a value, "invalid character ... <where>"
// at the first character that cannot follow, "exceeded max depth" past 10000 nested containers, and for a second
// value "error: invalid character '<token>' after top-level value" (a second `null` is let through, as OPA lets it).
// The values themselves are read by core/json.js.

import { parseJSON } from '../../core/json.js';
import { charText, escapeText, utf8 } from './quote.js';

/** A text Go's decoder refuses; `message` is Go's. */
export class GoJsonError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GoJsonError';
  }
}

const BLANK = new Set([' ', '\t', '\n', '\r']);
const ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't']);
const WORDS = { t: 'true', f: 'false', n: 'null' };
const HEX = /^[0-9a-fA-F]$/;
const MAX_DEPTH = 10000;

const isDigit = (c) => c !== undefined && c >= '0' && c <= '9';

class Scanner {
  constructor(text, at = 0) {
    this.text = text;
    this.i = at;
  }

  peek() {
    return this.text[this.i];
  }

  skip() {
    while (this.i < this.text.length && BLANK.has(this.text[this.i])) this.i += 1;
  }

  // Fails at the current character, or with "unexpected EOF" past the end of the text.
  fail(where) {
    if (this.i >= this.text.length) throw new GoJsonError('unexpected EOF');
    throw new GoJsonError(`invalid character ${charText(this.text.codePointAt(this.i))} ${where}`);
  }

  digits() {
    while (isDigit(this.peek())) this.i += 1;
  }

  number() {
    if (this.peek() === '-') this.i += 1;
    if (this.peek() === '0') this.i += 1;
    else if (isDigit(this.peek())) this.digits();
    else this.fail('in numeric literal');
    if (this.peek() === '.') {
      this.i += 1;
      if (!isDigit(this.peek())) this.fail('in numeric literal');
      this.digits();
    }
    if (this.peek() === 'e' || this.peek() === 'E') {
      this.i += 1;
      if (this.peek() === '+' || this.peek() === '-') this.i += 1;
      if (!isDigit(this.peek())) this.fail('in numeric literal');
      this.digits();
    }
  }

  literal() {
    const word = WORDS[this.peek()];
    for (const want of word) {
      if (this.peek() !== want) this.fail(`in literal ${word} (expecting '${want}')`);
      this.i += 1;
    }
    return word;
  }

  escape() {
    const next = this.text[this.i + 1];
    if (next === undefined) throw new GoJsonError('unexpected EOF');
    if (ESCAPES.has(next)) {
      this.i += 2;
      return;
    }
    if (next !== 'u') {
      const lead = utf8(String.fromCodePoint(this.text.codePointAt(this.i + 1)))[0];
      throw new GoJsonError(`invalid escape sequence ${escapeText([0x5c, lead])} in string`);
    }
    const window = utf8(this.text.slice(this.i + 2, this.i + 6)).slice(0, 4);
    const allHex = window.every((b) => HEX.test(String.fromCharCode(b)));
    if (allHex && window.length === 4) {
      this.i += 6;
      return;
    }
    if (allHex) throw new GoJsonError('unexpected EOF');
    throw new GoJsonError(`invalid escape sequence ${escapeText([0x5c, 0x75, ...window])} in string`);
  }

  string() {
    this.i += 1;
    for (;;) {
      const c = this.text.charCodeAt(this.i);
      if (Number.isNaN(c)) throw new GoJsonError('unexpected EOF');
      if (c === 0x22) break;
      if (c === 0x5c) this.escape();
      else if (c < 0x20) this.fail('in string');
      else this.i += 1;
    }
    this.i += 1;
  }

  key() {
    this.skip();
    if (this.peek() !== '"') this.fail('looking for beginning of object key string');
    this.string();
    this.skip();
    if (this.peek() !== ':') this.fail('after object key');
    this.i += 1;
  }

  // At the start of a value: reads a scalar (true: a value is complete) or opens a container (false: one is due).
  open(stack) {
    this.skip();
    const c = this.peek();
    if (c === '[' || c === '{') {
      if (stack.length >= MAX_DEPTH) throw new GoJsonError('exceeded max depth');
      const close = c === '[' ? ']' : '}';
      this.i += 1;
      this.skip();
      if (this.peek() === close) {
        this.i += 1;
        return true;
      }
      stack.push(close);
      if (close === '}') this.key();
      return false;
    }
    if (c === '"') this.string();
    else if (c === '-' || isDigit(c)) this.number();
    else if (WORDS[c] !== undefined) this.literal();
    else this.fail('looking for beginning of value');
    return true;
  }

  // After a value inside the innermost container: true when that container closed, false when a value is due.
  after(stack) {
    const close = stack[stack.length - 1];
    this.skip();
    if (this.peek() === close) {
      this.i += 1;
      stack.pop();
      return true;
    }
    if (this.peek() !== ',') this.fail(close === ']' ? 'after array element' : 'after object key:value pair');
    this.i += 1;
    if (close === '}') this.key();
    return false;
  }

  value() {
    const stack = [];
    let complete = this.open(stack);
    while (!complete || stack.length > 0) complete = complete ? this.after(stack) : this.open(stack);
  }
}

/** The index just past the first value of `text`, its syntax checked; throws GoJsonError. */
export function firstValueEnd(text) {
  const s = new Scanner(text);
  s.skip();
  if (s.i >= text.length) throw new GoJsonError('EOF');
  s.value();
  return s.i;
}

const second = (token) => new GoJsonError(`error: invalid character '${token}' after top-level value`);

/** Throws GoJsonError when anything but blanks (or one `null`) follows the first value, which ends at `end`. */
export function checkRest(text, end) {
  const s = new Scanner(text, end);
  s.skip();
  const c = s.peek();
  const start = s.i;
  if (c === undefined) return;
  if (c === '[' || c === '{') throw second(c);
  if (c === '"') {
    s.string();
    throw second(parseJSON(text.slice(start, s.i)));
  }
  if (c === '-' || isDigit(c)) {
    s.number();
    throw second(text.slice(start, s.i));
  }
  if (WORDS[c] === undefined) s.fail('looking for beginning of value');
  const word = s.literal();
  if (word !== 'null') throw second(`%!s(bool=${word})`);
}

/** Whether `text` is one JSON value with only blanks around it (Go's json.Valid). */
export function isValidJSON(text) {
  try {
    const s = new Scanner(text, firstValueEnd(text));
    s.skip();
    return s.i === text.length;
  } catch (err) {
    if (err instanceof GoJsonError) return false;
    throw err;
  }
}
