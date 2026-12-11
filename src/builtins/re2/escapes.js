// One escape of a Go regexp: the character after a backslash. Returns a descriptor; the caller turns
// classes into class nodes. Errors are Go's regexp/syntax messages, letter for letter (probed on OPA v1.23.0).

import { CODES, regoError } from '../../core/errors.js';
import { MAX_CP, cpAt } from './runes.js';

/** The RegoError of a Go parse failure: `error parsing regexp: <code>: `<fragment>``. */
export function regexpError(code, fragment) {
  return regoError(CODES.evalBuiltin, `error parsing regexp: ${code}: \`${fragment}\``);
}

const SIMPLE = new Map([['a', 7], ['f', 12], ['t', 9], ['n', 10], ['r', 13], ['v', 11]]);
const PERL = new Set(['d', 'D', 's', 'S', 'w', 'W']);
const isHex = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const hexVal = (c) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c - 87);
const isOct = (c) => c >= 48 && c <= 55;
const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

/** `\xHH` or `\x{...}` at `i` (the char after `\x`): the code point and the index past the escape. */
function parseHex(text, i) {
  if (text[i] === '{') {
    let j = i + 1;
    let value = 0;
    let digits = 0;
    while (j < text.length && isHex(text.charCodeAt(j))) {
      value = value * 16 + hexVal(text.charCodeAt(j));
      digits += 1;
      j += 1;
    }
    if (digits === 0) throw regexpError('invalid escape sequence', '\\x{}');
    if (j >= text.length || text[j] !== '}') throw regexpError('invalid escape sequence', text.slice(i - 2, j));
    if (value > MAX_CP) throw regexpError('invalid escape sequence', text.slice(i - 2, j));
    return { cp: value, next: j + 1 };
  }
  let value = 0;
  let j = i;
  while (j < text.length && j < i + 2 && isHex(text.charCodeAt(j))) {
    value = value * 16 + hexVal(text.charCodeAt(j));
    j += 1;
  }
  if (j < i + 2) {
    const end = j >= text.length ? j : j + 1;
    throw regexpError('invalid escape sequence', text.slice(i - 2, end));
  }
  return { cp: value, next: j };
}

/** `\p` / `\P` at `i` (the char after `\p`): the name, or a RegoError of Go's message. */
function parseUnicode(text, i, neg, bs) {
  if (i >= text.length) throw regexpError('invalid character class range', '\\p');
  if (text[i] === '{') {
    let j = i + 1;
    while (j < text.length && text[j] !== '}') j += 1;
    if (j >= text.length) throw regexpError('invalid character class range', text.slice(bs));
    const name = text.slice(i + 1, j);
    if (name === '') throw regexpError('invalid character class range', '\\p{}');
    return { kind: 'uni', name, neg, next: j + 1, src: text.slice(bs, j + 1) };
  }
  const c = text.charCodeAt(i);
  if (!isLetter(c)) throw regexpError('invalid character class range', text.slice(bs, i + 1));
  return { kind: 'uni', name: text[i], neg, next: i + 1, src: text.slice(bs, i + 1) };
}

/** An octal escape at `i`: one digit 1-7 alone is a backreference, two or three digits are octal. */
function parseOctal(text, bs, i) {
  if (text.charCodeAt(i) !== 48) {
    const second = text.charCodeAt(i + 1);
    if (!(second >= 48 && second <= 55)) throw regexpError('invalid escape sequence', text.slice(bs, i + 1));
  }
  let value = 0;
  let j = i;
  while (j < text.length && j < i + 3 && isOct(text.charCodeAt(j))) {
    value = value * 8 + (text.charCodeAt(j) - 48);
    j += 1;
  }
  return { kind: 'lit', cp: value, next: j };
}

/** An anchor, a bad escape, or a literal punctuation escape at `i`. */
function parsePlain(text, bs, i, c, inClass) {
  if (c === 'A' || c === 'z' || c === 'B') {
    if (inClass) throw regexpError('invalid escape sequence', text.slice(bs, i + 1));
    return { kind: 'anchor', name: c === 'A' ? 'bot' : c === 'z' ? 'eot' : 'nwb', next: i + 1 };
  }
  if (c === 'b') {
    if (inClass) return { kind: 'lit', cp: 8, next: i + 1 };
    return { kind: 'anchor', name: 'wb', next: i + 1 };
  }
  if (isLetter(text.charCodeAt(i)) || (text.charCodeAt(i) >= 48 && text.charCodeAt(i) <= 57)) {
    throw regexpError('invalid escape sequence', text.slice(bs, i + 1));
  }
  const [cp, w] = cpAt(text, i);
  return { kind: 'lit', cp, next: i + w };
}

/**
 * The escape at `bs` (the backslash) in `text`, `inClass` for a class body. Returns {kind, ...} with
 * `next` the index past the escape: lit {cp}, perl {name, neg}, uni {name, neg, src}, anchor {name}.
 */
export function parseEscape(text, bs, inClass) {
  const i = bs + 1;
  if (i >= text.length) throw regexpError('trailing backslash at end of expression', '');
  const c = text[i];
  const simple = SIMPLE.get(c);
  if (simple !== undefined) return { kind: 'lit', cp: simple, next: i + 1 };
  if (c === 'x') return { kind: 'lit', ...parseHex(text, i + 1) };
  if (isOct(text.charCodeAt(i))) return parseOctal(text, bs, i);
  if (PERL.has(c)) return { kind: 'perl', name: c.toLowerCase(), neg: c === c.toUpperCase(), next: i + 1 };
  if (c === 'p' || c === 'P') return parseUnicode(text, i + 1, c === 'P', bs);
  return parsePlain(text, bs, i, c, inClass);
}
