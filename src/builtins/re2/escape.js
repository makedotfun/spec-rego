// Escape sequences of L073-re2's parser (parse.js): Go's parseEscape and parsePerlClass group parsing,
// shared by atoms and character classes. Each function takes the parser `p` of parse.js (its pattern,
// pos, rune(), peek() and make()) and advances it past the escape.

import { perlClass, unicodeGroup } from './groups.js';
import { fail } from './errors.js';

const MAX_RUNE = 0x10ffff;
const hexVal = (c) => (c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c >= 'a' && c <= 'f' ? c.charCodeAt(0) - 87 : c >= 'A' && c <= 'F' ? c.charCodeAt(0) - 55 : -1);

export function parseEscapeAtom(p, flags) {
  p.pos += 1;
  if (p.pos >= p.pattern.length) fail('trailing backslash at end of expression', '');
  const c = p.pattern[p.pos];
  if (c === 'A') return assertAtom(p, 'beginText');
  if (c === 'z') return assertAtom(p, 'endText');
  if (c === 'b') return assertAtom(p, 'wordBoundary');
  if (c === 'B') return assertAtom(p, 'noWordBoundary');
  if ('dDsSwW'.includes(c)) {
    p.pos += 1;
    return p.make('class', { cls: perlClass(c, flags.i) });
  }
  if (c === 'p' || c === 'P') {
    const item = parseUnicodeGroup(p);
    return p.make('class', { cls: { items: [item], negate: false, fold: flags.i } });
  }
  if (c === 'Q') return parseQuoted(p, flags);
  const ch = parseEscapeChar(p);
  return p.make('lit', { runes: [ch.cp], fold: flags.i });
}

function assertAtom(p, kind) {
  p.pos += 1;
  return p.make('assert', { kind });
}

function parseQuoted(p, flags) {
  p.pos += 1;
  const runes = [];
  for (;;) {
    if (p.pos >= p.pattern.length) break;
    if (p.pattern[p.pos] === '\\' && p.peekAt(1) === 'E') {
      p.pos += 2;
      break;
    }
    runes.push(p.rune().cp);
  }
  const node = p.make('lit', { runes, fold: flags.i });
  node.runLit = true;
  return node;
}

export function parseUnicodeGroup(p) {
  const letter = p.pattern[p.pos];
  p.pos += 1;
  let negated = letter === 'P';
  let name;
  let expr;
  if (p.peek() === '{') {
    const close = p.pattern.indexOf('}', p.pos);
    if (close < 0) fail('invalid character class range', `\\${letter}${p.rest()}`);
    name = p.pattern.slice(p.pos + 1, close);
    expr = `\\${letter}${p.pattern.slice(p.pos, close + 1)}`;
    p.pos = close + 1;
  } else {
    if (p.pos >= p.pattern.length) fail('invalid character class range', `\\${letter}`);
    const r = p.rune();
    name = r.text;
    expr = `\\${letter}${name}`;
  }
  if (name.startsWith('^')) {
    negated = !negated;
    name = name.slice(1);
  }
  const group = name === '' ? undefined : unicodeGroup(name);
  if (group === undefined) fail('invalid character class range', expr);
  return { ...group, neg: negated };
}

export function parseEscapeChar(p) {
  const start = p.pos;
  const c = p.pattern[p.pos];
  if (c === 'x') return parseHexEscape(p);
  if (c >= '0' && c <= '7') return parseOctalEscape(p);
  const simple = { a: 7, f: 12, t: 9, n: 10, r: 13, v: 11 };
  if (simple[c] !== undefined) {
    p.pos += 1;
    return { cp: simple[c], text: p.pattern.slice(start, p.pos) };
  }
  const r = p.rune();
  if (r.cp >= 128 || /[0-9A-Za-z]/.test(r.text)) fail('invalid escape sequence', `\\${r.text}`);
  return { cp: r.cp, text: p.pattern.slice(start, p.pos) };
}

function parseOctalEscape(p) {
  const start = p.pos;
  let value = 0;
  let digits = 0;
  for (let i = 0; i < 3 && p.pos < p.pattern.length; i++) {
    const c = p.pattern[p.pos];
    if (c < '0' || c > '7') break;
    value = value * 8 + (c.charCodeAt(0) - 48);
    digits += 1;
    p.pos += 1;
  }
  if (digits === 1 && value !== 0) fail('invalid escape sequence', `\\${p.pattern[start]}`);
  return { cp: value, text: p.pattern.slice(start, p.pos) };
}

function parseHexEscape(p) {
  p.pos += 1;
  if (p.peek() === '{') return parseHexBrace(p);
  const two = p.pattern.slice(p.pos, p.pos + 2);
  if (two.length < 2 || hexVal(two[0]) < 0 || hexVal(two[1]) < 0) fail('invalid escape sequence', `\\x${two}`);
  p.pos += 2;
  return { cp: hexVal(two[0]) * 16 + hexVal(two[1]), text: `x${two}` };
}

function parseHexBrace(p) {
  p.pos += 1;
  let value = 0;
  let digits = 0;
  let consumed = '';
  for (;;) {
    if (p.pos >= p.pattern.length) fail('invalid escape sequence', `\\x{${consumed}`);
    const c = p.pattern[p.pos];
    if (c === '}') {
      if (digits === 0) fail('invalid escape sequence', '\\x{}');
      p.pos += 1;
      return { cp: value, text: `x{${consumed}}` };
    }
    const d = hexVal(c);
    consumed += c;
    if (d < 0) fail('invalid escape sequence', `\\x{${consumed}`);
    value = value * 16 + d;
    digits += 1;
    p.pos += 1;
    if (value > MAX_RUNE) fail('invalid escape sequence', `\\x{${consumed}`);
  }
}

