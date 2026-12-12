// Escapes and character classes of Go's regexp syntax, for re2/parse.js. Each char node also records its
// character terms (ranges or a predicate, with negation) so regex.globs_match can intersect languages.

import {
  anyPred, foldPred, foldRanges, literalPred, notPred, perlPred, perlTerms, posixRanges, rangesPred, unicodePred,
} from './classes.js';

const ESCAPED_CHARS = { a: 7, f: 12, t: 9, n: 10, r: 13, v: 11 };
const isHex = (ch) => ch !== undefined && /[0-9A-Fa-f]/.test(ch);
export const isAlnum = (ch) => ch !== undefined && /[0-9A-Za-z]/.test(ch);
export const cpOf = (ch) => {
  const cp = ch.codePointAt(0);
  return cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
};
export const charNode = (pred, terms, negated = false) => ({ t: 'char', pred, terms, negated });
export const EMPTY = Object.freeze({ t: 'empty' });
export const concatOf = (parts) => (parts.length === 0 ? EMPTY
  : parts.length === 1 ? parts[0] : { t: 'concat', parts });

const foldTerms = (terms, fold) => (fold
  ? terms.map((term) => (term.ranges === undefined ? term : { ...term, ranges: foldRanges(term.ranges) }))
  : terms);

function quotedText(p) {
  const out = [];
  while (p.pos < p.chars.length) {
    if (p.chars[p.pos] === '\\' && p.chars[p.pos + 1] === 'E') {
      p.pos += 2;
      break;
    }
    out.push(cpOf(p.chars[p.pos++]));
  }
  return out;
}

function hexEscape(p, start) {
  if (p.peek() === '{') {
    p.pos++;
    let digits = '';
    while (isHex(p.peek())) digits += p.chars[p.pos++];
    if (p.peek() !== '}' || digits === '') p.error('invalid escape sequence', p.slice(start));
    p.pos++;
    const cp = parseInt(digits, 16);
    if (cp > 0x10ffff) p.error('invalid escape sequence', p.slice(start));
    return cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
  }
  const digits = p.slice(p.pos, p.pos + 2);
  if (digits.length < 2 || ![...digits].every(isHex)) {
    p.error('invalid escape sequence', p.slice(start, p.pos + digits.length));
  }
  p.pos += 2;
  return parseInt(digits, 16);
}

function octalEscape(p, first) {
  let value = first.charCodeAt(0) - 48;
  for (let i = 0; i < 2; i++) {
    const ch = p.peek();
    if (ch === undefined || ch < '0' || ch > '7') break;
    value = value * 8 + (ch.charCodeAt(0) - 48);
    p.pos++;
  }
  return value;
}

function unicodeClass(p, negated, start) {
  let name;
  let innerNegated = false;
  if (p.peek() === '{') {
    p.pos++;
    if (p.peek() === '^') { innerNegated = true; p.pos++; }
    const nameStart = p.pos;
    while (p.pos < p.chars.length && p.peek() !== '}') p.pos++;
    if (p.peek() !== '}') p.error('invalid character class range', p.slice(start));
    name = p.slice(nameStart);
    p.pos++;
  } else if (p.pos < p.chars.length) {
    name = p.chars[p.pos++];
  } else {
    p.error('invalid character class range', p.slice(start));
  }
  const pred = unicodePred(name, negated !== innerNegated);
  if (pred === null) p.error('invalid character class range', p.slice(start));
  return pred;
}

// An escape after the backslash at p.pos: {cp} one character, {pred, terms} a class, {assert} a zero-width
// assertion, or {literal} the code points of \Q...\E. In a class \b is a backspace and assertions are barred.
function parseEscape(p, inClass) {
  const start = p.pos;
  p.pos++;
  if (p.pos >= p.chars.length) p.error('trailing backslash at end of expression', '\\');
  const ch = p.chars[p.pos++];
  if (Object.hasOwn(ESCAPED_CHARS, ch)) return { cp: ESCAPED_CHARS[ch] };
  if (ch === 'b' && inClass) return { cp: 8 };
  if (!inClass && (ch === 'A' || ch === 'z' || ch === 'b' || ch === 'B')) {
    return { assert: { A: 'bot', z: 'eot', b: 'wordB', B: 'notWordB' }[ch] };
  }
  const perl = perlPred(ch);
  if (perl !== null) return { pred: perl, terms: [perlTerms(ch)] };
  if (ch === 'p' || ch === 'P') {
    const pred = unicodeClass(p, ch === 'P', start);
    return { pred, terms: [{ pred, negated: false }] };
  }
  if (ch === 'Q' && !inClass) return { literal: quotedText(p) };
  if (ch === 'x') return { cp: hexEscape(p, start) };
  if (ch >= '0' && ch <= '7') return { cp: octalEscape(p, ch) };
  if (!isAlnum(ch)) return { cp: cpOf(ch) };
  p.error('invalid escape sequence', p.slice(start));
}

/** The AST node of an escape outside a character class. */
export function escapeAtom(p, flags) {
  const esc = parseEscape(p, false);
  if (esc.assert !== undefined) return { t: 'assert', kind: esc.assert };
  if (esc.pred !== undefined) {
    return charNode(flags.i ? foldPred(esc.pred) : esc.pred, foldTerms(esc.terms, flags.i));
  }
  const cps = esc.literal ?? [esc.cp];
  return concatOf(cps.map((cp) => charNode(
    literalPred(cp, flags.i),
    foldTerms([{ ranges: [[cp, cp]], negated: false }], flags.i),
  )));
}

function posixAt(p) {
  if (p.chars[p.pos] !== '[' || p.chars[p.pos + 1] !== ':') return null;
  let i = p.pos + 2;
  while (i + 1 < p.chars.length && !(p.chars[i] === ':' && p.chars[i + 1] === ']')) i++;
  if (i + 1 >= p.chars.length) return null;
  return { text: p.slice(p.pos, i + 2), name: p.slice(p.pos + 2, i), end: i + 2 };
}

function classElement(p) {
  const start = p.pos;
  const posix = posixAt(p);
  if (posix !== null) {
    p.pos = posix.end;
    const negated = posix.name.startsWith('^');
    const ranges = posixRanges(negated ? posix.name.slice(1) : posix.name);
    if (ranges === null) p.error('invalid character class range', posix.text);
    const pred = rangesPred(ranges);
    return { pred: negated ? notPred(pred) : pred, terms: [{ ranges, negated }], start };
  }
  if (p.peek() === '\\') return { ...parseEscape(p, true), start };
  return { cp: cpOf(p.chars[p.pos++]), start };
}

/** The AST node of a [...] character class at p.pos. */
export function parseClass(p, flags) {
  const start = p.pos;
  p.pos++;
  let negated = false;
  if (p.peek() === '^') { negated = true; p.pos++; }
  const ranges = [];
  const preds = [];
  const terms = [];
  let first = true;
  while (p.pos < p.chars.length) {
    if (p.peek() === ']' && !first) {
      p.pos++;
      if (ranges.length > 0) terms.push({ ranges, negated: false });
      let pred = anyPred([rangesPred(ranges), ...preds]);
      if (flags.i) pred = foldPred(pred);
      return charNode(negated ? notPred(pred) : pred, foldTerms(terms, flags.i), negated);
    }
    const lo = classElement(p);
    first = false;
    if (p.peek() === '-' && p.chars[p.pos + 1] !== undefined && p.chars[p.pos + 1] !== ']') {
      p.pos++;
      const hi = classElement(p);
      if (lo.cp === undefined || hi.cp === undefined || lo.cp > hi.cp) {
        p.error('invalid character class range', p.slice(lo.start));
      }
      ranges.push([lo.cp, hi.cp]);
    } else if (lo.cp !== undefined) {
      ranges.push([lo.cp, lo.cp]);
    } else {
      preds.push(lo.pred);
      terms.push(...lo.terms);
    }
  }
  p.error('missing closing ]', p.slice(start));
}
