// METADATA blocks: the characters of a text, as Go holds them and as the YAML reader takes them one by one.
//
// Strings as bytes and back, the way Go holds a string (DESIGN.md "Values"): a builtin that works on bytes (an
// encoding, a hash, a token) takes the UTF-8 bytes of a string, and what it makes of bytes becomes a string as Go
// reads bytes as text: well-formed UTF-8 as its characters, every other byte as one U+FFFD.
//
// The characters of a YAML text as go.yaml.in/yaml/v3 v3.0.6 reads them (readerc.go, the cursor helpers of
// scannerc.go and yamlprivateh.go), the library OPA v1.23.0 hands a METADATA block to. A character is a string of one
// code point; past the end of the text stands '' (the reader's NUL). The text is decoded as the scanner asks for it,
// 512 bytes of UTF-8 at a time, and a character YAML does not allow (a control character other than tab, line feed
// and carriage return, U+FFFE, U+FFFF) is refused when its part is reached.
//
// Ported from go.yaml.in/yaml/v3 (readerc.go, scannerc.go: files ported there from libyaml), Copyright (c) 2006-2011
// Kirill Simonov, under the MIT licence; the notes of the leaves that read METADATA blocks (docs/leaves) hold the
// notice.

import { quote } from '../text.js';

/** The UTF-8 bytes of `text`, an array of numbers. */
export function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text.toWellFormed()) {
    const c = ch.codePointAt(0);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return bytes;
}

// The length of the well-formed UTF-8 sequence at `i`, 0 when there is none (Go's utf8.DecodeRune).
function sequenceAt(bytes, i) {
  const lead = bytes[i];
  if (lead < 0x80) return 1;
  const length = lead >= 0xc2 && lead <= 0xdf ? 2 : lead >= 0xe0 && lead <= 0xef ? 3 : lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;
  const low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
  const high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
  for (let k = 1; k < length; k++) {
    const next = bytes[i + k];
    if (next === undefined || next < (k === 1 ? low : 0x80) || next > (k === 1 ? high : 0xbf)) return 0;
  }
  return length;
}

/** The string Go makes of the bytes `bytes`. */
export function utf8Text(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const length = sequenceAt(bytes, i);
    let point = length <= 1 ? bytes[i] : bytes[i] & (0xff >> (length + 1));
    for (let k = 1; k < length; k++) point = (point << 6) | (bytes[i + k] & 63);
    out += length === 0 ? '�' : String.fromCodePoint(point);
    i += Math.max(length, 1);
  }
  return out;
}

// How many bytes the UTF-8 sequence led by `byte` has.
const sequenceLength = (byte) => 1 + [0xc0, 0xe0, 0xf0].filter((lead) => byte >= lead).length;

/** quoteBytes(bytes): the bytes as Go's strconv.Quote writes them: a byte that is no part of a character is `\xNN`. */
export function quoteBytes(bytes) {
  let inner = '';
  for (let i = 0; i < bytes.length; ) {
    const sequence = bytes.slice(i, i + sequenceLength(bytes[i]));
    const read = utf8Text(sequence);
    const whole = Array.from(read).length === 1 && utf8Bytes(read).length === sequence.length;
    inner += whole ? quote(read).slice(1, -1) : `\\x${bytes[i].toString(16).padStart(2, '0')}`;
    i += whole ? sequence.length : 1;
  }
  return `"${inner}"`;
}

const SPACE = '[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]+';
const AT_ENDS = new RegExp(`^${SPACE}|${SPACE}$`, 'g');
const BETWEEN = new RegExp(SPACE);

/** `text` without the spaces at its ends: Go's strings.TrimSpace, whose spaces are unicode.IsSpace's. */
export const trimSpace = (text) => text.replace(AT_ENDS, '');

/** The words of `text` between such spaces: Go's strings.Fields. */
export const fieldsOf = (text) => text.split(BETWEEN).filter((word) => word !== '');

/** A METADATA block OPA refuses: what is wrong with it. */
export class YamlFault extends Error {}

const BOM = '\ufeff';
const RAW_BUFFER = 512;
const ALLOWED = /^[\t\n\r\x20-\x7e\x85\xa0-\ud7ff\ue000-�\u{10000}-\u{10ffff}]$/u;

export const isBlank = (c) => c === ' ' || c === '\t';
export const isBreak = (c) => c === '\n' || c === '\r' || c === '\x85' || c === '\u2028' || c === '\u2029';
export const isBreakZ = (c) => c === '' || isBreak(c);
export const isBlankZ = (c) => isBlank(c) || isBreakZ(c);
export const isDigit = (c) => /^[0-9]$/.test(c);
export const isAlpha = (c) => /^[0-9A-Za-z_-]$/.test(c);
export const isHex = (c) => /^[0-9A-Fa-f]$/.test(c);

/** The number of bytes the character `c` takes in UTF-8. */
export function widthOf(c) {
  const point = c.codePointAt(0);
  return point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
}

/** cursorOf(text): the reading state over `text`: its characters, the place reached, the line and the column there. */
export function cursorOf(text) {
  const chars = Array.from(text.toWellFormed());
  const marked = chars[0] === BOM;
  if (marked) chars.shift();
  return { chars, pos: 0, line: 0, col: 0, newlines: 0, loaded: 0, room: RAW_BUFFER - (marked ? 3 : 0), marked: chars[0] === BOM };
}

// One more raw buffer of the text decoded: the characters that fit it whole.
function load(S) {
  let room = S.room;
  S.room = RAW_BUFFER;
  while (S.loaded < S.chars.length && widthOf(S.chars[S.loaded]) <= room) {
    if (!ALLOWED.test(S.chars[S.loaded])) throw new YamlFault('control characters are not allowed');
    room -= widthOf(S.chars[S.loaded]);
    S.loaded += 1;
  }
}

/** at(S, k): the character `k` places after the one the cursor stands on, '' past the end. */
export function at(S, k = 0) {
  const i = S.pos + k;
  while (i >= S.loaded && S.loaded < S.chars.length) load(S);
  return S.chars[i] ?? '';
}

/** Past one character that is no line break. */
export function skip(S) {
  if (!isBlank(at(S))) S.newlines = 0;
  S.pos += 1;
  S.col += 1;
}

/** Past the line break the cursor stands on, if it stands on one. */
export function skipLine(S) {
  const c = at(S);
  if (!isBreak(c)) return;
  S.pos += c === '\r' && at(S, 1) === '\n' ? 2 : 1;
  [S.col, S.line, S.newlines] = [0, S.line + 1, S.newlines + 1];
}

/** The character the cursor stands on, taken. */
export function read(S) {
  const c = at(S);
  skip(S);
  return c;
}

/** The line break the cursor stands on, taken: a line feed for all but the two Unicode separators, which stay. */
export function readLine(S) {
  const c = at(S);
  if (!isBreak(c)) return '';
  skipLine(S);
  return c === '\u2028' || c === '\u2029' ? c : '\n';
}

/** Whether a document marker (`---` or `...`, then a blank or the end) stands at the cursor, in column 0. */
export function atDocumentMarker(S) {
  if (S.col !== 0) return false;
  const three = at(S) + at(S, 1) + at(S, 2);
  return (three === '---' || three === '...') && isBlankZ(at(S, 3));
}

/** The scanner's refusal: a YamlFault of `problem`. */
export const fault = (problem) => new YamlFault(problem);
