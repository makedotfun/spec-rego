// JavaScript implementation of OPA v1.23.0 JSON behavior.
// OPA copyright The OPA Authors. Apache-2.0, see NOTICE.md.
// Only malformed inputs take this path. A cursor recognizes the broken
// token and its context without relying on V8's version-specific errors.
import { builtinError } from '../../core/operands.js';
import { parseJSON } from '../../core/json.js';
import { quote } from '../../core/text.js';

function describe(ch) {
  if (ch === '"') return ch;
  if (ch === "'") return "\\'";
  return quote(ch).slice(1, -1);
}

// The diagnostic spans two bytes for an ordinary escape and six bytes
// for a Unicode escape. A partial final rune is printed byte by byte.
function showEscape(text, bytes) {
  let prefix = '';
  for (const ch of text) {
    if (!bytes) break;
    const hex = ch.codePointAt(0) < 128 ? null : encodeURIComponent(ch).toLowerCase();
    const size = hex ? hex.length / 3 : 1;
    if (size > bytes) {
      const tail = hex.slice(0, 3 * bytes).replaceAll('%', '\\x');
      return quote(prefix).slice(0, -1) + tail + '"';
    }
    prefix += ch;
    bytes -= size;
  }
  if (/^[\p{L}\p{N}\p{M}\p{P}\p{S}]+$/u.test(prefix) && !prefix.includes('\x60')) {
    return '\x60' + prefix + '\x60';
  }
  return quote(prefix);
}

class Cursor {
  constructor(name, text) {
    this.name = name;
    this.text = text;
    this.pos = 0;
  }

  fail(detail) {
    throw builtinError(this.name, detail);
  }

  bad(context) {
    const point = this.text.codePointAt(this.pos);
    if (point === undefined) this.fail('unexpected EOF');
    const token = describe(String.fromCodePoint(point));
    this.fail("invalid character '" + token + "' " + context);
  }

  peek() {
    while (/[ \t\n\r]/u.test(this.text[this.pos] ?? '')) this.pos++;
    return this.text[this.pos];
  }

  take(token) {
    if (this.peek() !== token) return false;
    this.pos++;
    return true;
  }

  escape() {
    const start = this.pos++;
    const kind = this.text[this.pos++];
    if (kind === undefined) this.fail('unexpected EOF');
    if ('"\\/bfnrt'.includes(kind)) return;
    if (kind === 'u') {
      const digits = this.text.slice(this.pos, this.pos + 4);
      if (/^[\da-fA-F]*$/u.test(digits)) {
        if (digits.length !== 4) this.fail('unexpected EOF');
        this.pos += 4;
        return;
      }
      this.pos += digits.length;
    }
    const source = this.text.slice(start, this.pos + 1).toWellFormed();
    this.fail('invalid escape sequence ' + showEscape(source, kind === 'u' ? 6 : 2) + ' in string');
  }

  string() {
    const start = this.pos++;
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos];
      if (ch === '"') return this.text.slice(start, ++this.pos);
      if (ch < ' ') this.bad('in string');
      if (ch === '\\') this.escape();
      else this.pos++;
    }
    this.fail('unexpected EOF');
  }

  literal(word) {
    for (const ch of word) {
      if (this.text[this.pos] !== ch) this.bad('in literal ' + word + " (expecting '" + ch + "')");
      this.pos++;
    }
    return word;
  }

  digits() {
    const start = this.pos;
    while (/\d/u.test(this.text[this.pos] ?? '')) this.pos++;
    if (this.pos === start) this.bad('in numeric literal');
  }

  number() {
    const start = this.pos;
    if (this.text[this.pos] === '-') this.pos++;
    if (this.text[this.pos] === '0') this.pos++;
    else this.digits();
    if (this.text[this.pos] === '.') {
      this.pos++;
      this.digits();
    }
    if (/[eE]/u.test(this.text[this.pos] ?? '')) {
      this.pos++;
      if (/[+-]/u.test(this.text[this.pos] ?? '')) this.pos++;
      this.digits();
    }
    return this.text.slice(start, this.pos);
  }

  token() {
    const ch = this.peek();
    if (ch === '[' || ch === '{') {
      this.pos++;
      return ch;
    }
    if (ch === '"') return this.string();
    if (ch === 'n') return this.literal('null');
    if (ch === 't') return this.literal('true');
    if (ch === 'f') return this.literal('false');
    if (/[-0-9]/u.test(ch ?? '')) return this.number();
    this.bad('looking for beginning of value');
  }

  key() {
    if (this.peek() !== '"') this.bad('looking for beginning of object key string');
    this.string();
    if (!this.take(':')) this.bad('after object key');
  }

  // A frame holds the delimiter required after the current value. There
  // is no recursion, even for a broken prefix with thousands of arrays.
  first() {
    const frames = [];
    if (this.peek() === undefined) this.fail('EOF');
    for (;;) {
      const token = this.token();
      if (token === '{' || token === '[') {
        const end = token === '{' ? '}' : ']';
        if (!this.take(end)) {
          frames.push(end);
          if (end === '}') this.key();
          continue;
        }
      }
      while (frames.length && this.take(frames.at(-1))) frames.pop();
      if (!frames.length) return this.pos;
      const object = frames.at(-1) === '}';
      if (!this.take(',')) this.bad(object ? 'after object key:value pair' : 'after array element');
      if (object) this.key();
    }
  }
}

// OPA checks for one more decoder token. A trailing null yields a nil
// token, unlike the grammar-only predicate which rejects any second value.
export function diagnose(name, text) {
  const cursor = new Cursor(name, text);
  const end = cursor.first();
  const token = cursor.token();
  if (token === 'null') return parseJSON(text.slice(0, end));
  let shown = token.startsWith('"') ? parseJSON(token) : token;
  if (token === 'true' || token === 'false') shown = '%!s(bool=' + token + ')';
  cursor.fail("error: invalid character '" + shown + "' after top-level value");
}
