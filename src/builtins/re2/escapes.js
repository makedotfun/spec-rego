// L073-re2: backslash escapes, Go's regexp rules (DESIGN.md "Leaves").
//
// parseEscape reads one escape at the cursor and answers what it is:
//   {kind: 'cp', cp}          one literal code point (\n, \x41, \101, \*, ...)
//   {kind: 'class', add}      a class element (\d, \p{Greek}); add(cls) puts it in a class
//   {kind: 'assert', assert}  a zero-width assertion (\A, \b, \B, \z), never inside [...]
//   {kind: 'quote', cps}      \Q...\E, the literal code points between the markers
// Anything else Go refuses is its parse error here: a backreference (\1 alone), \e, \u, \k, \C,
// \G, \Z and every other letter escape Go does not define. An escaped ASCII punctuation character
// (or space, or _) is itself. Octal is up to three digits, but a single non-zero digit is a
// backreference and refused; \0, \01, \12 and \123 are code points.

import { addPerl, addUnicode } from './classes.js';
import { ERR, syntaxError } from './errors.js';

const SIMPLE = Object.freeze({ a: 7, f: 12, t: 9, n: 10, r: 13, v: 11 });
const ASSERTS = Object.freeze({ A: 'bot', b: 'wb', B: 'nwb', z: 'eot' });
const isHex = (ch) => /^[0-9a-fA-F]$/.test(ch);
const isOctal = (ch) => ch >= '0' && ch <= '7';
const isAsciiAlnum = (cp) => cp < 128 && /[0-9A-Za-z]/.test(String.fromCodePoint(cp));

function parseUnicode(sc, start, letter) {
  let name;
  if (sc.eat('{')) {
    const close = sc.src.indexOf('}', sc.pos);
    if (close < 0) throw syntaxError(ERR.charRange, sc.src.slice(start));
    name = sc.src.slice(sc.pos, close);
    sc.pos = close + 1;
  } else if (sc.eof) {
    throw syntaxError(ERR.charRange, sc.src.slice(start));
  } else {
    name = String.fromCodePoint(sc.next());
  }
  const written = sc.src.slice(start, sc.pos);
  return { kind: 'class', add: (cls) => addUnicode(cls, name, letter === 'P', written) };
}

function parseHex(sc, start) {
  if (sc.eat('{')) {
    const close = sc.src.indexOf('}', sc.pos);
    const digits = close < 0 ? '' : sc.src.slice(sc.pos, close);
    if (close < 0 || digits === '' || ![...digits].every(isHex)) {
      throw syntaxError(ERR.escape, sc.src.slice(start, close < 0 ? sc.src.length : close + 1));
    }
    sc.pos = close + 1;
    const cp = parseInt(digits, 16);
    if (cp > 0x10ffff) throw syntaxError(ERR.escape, sc.src.slice(start, sc.pos));
    return { kind: 'cp', cp };
  }
  const digits = sc.src.slice(sc.pos, sc.pos + 2);
  if (digits.length < 2 || ![...digits].every(isHex)) {
    throw syntaxError(ERR.escape, sc.src.slice(start, sc.pos + digits.length));
  }
  sc.pos += 2;
  return { kind: 'cp', cp: parseInt(digits, 16) };
}

function parseOctal(sc, first) {
  if (first !== '0' && !isOctal(sc.peekChar())) throw syntaxError(ERR.escape, `\\${first}`);
  let digits = first;
  while (digits.length < 3 && isOctal(sc.peekChar())) digits += String.fromCodePoint(sc.next());
  return { kind: 'cp', cp: parseInt(digits, 8) };
}

function parseQuote(sc) {
  const cps = [];
  while (!sc.eof && !sc.startsWith('\\E')) cps.push(sc.next());
  sc.eat('\\E');
  return { kind: 'quote', cps };
}

/** One escape at the cursor (which stands on the backslash); `inClass` inside a [...]. */
export function parseEscape(sc, inClass) {
  const start = sc.pos;
  sc.next();
  if (sc.eof) throw syntaxError(ERR.trailingBackslash, '');
  const cp = sc.next();
  const ch = String.fromCodePoint(cp);
  if (Object.hasOwn(SIMPLE, ch)) return { kind: 'cp', cp: SIMPLE[ch] };
  if (Object.hasOwn(ASSERTS, ch)) {
    if (inClass) throw syntaxError(ERR.escape, `\\${ch}`);
    return { kind: 'assert', assert: ASSERTS[ch] };
  }
  if ('dDsSwW'.includes(ch)) return { kind: 'class', add: (cls) => addPerl(cls, ch) };
  if (ch === 'p' || ch === 'P') return parseUnicode(sc, start, ch);
  if (ch === 'Q') {
    if (inClass) throw syntaxError(ERR.escape, '\\Q');
    return parseQuote(sc);
  }
  if (ch === 'x') return parseHex(sc, start);
  if (isOctal(ch)) return parseOctal(sc, ch);
  if (cp < 128 && !isAsciiAlnum(cp)) return { kind: 'cp', cp };
  throw syntaxError(ERR.escape, `\\${ch}`);
}
