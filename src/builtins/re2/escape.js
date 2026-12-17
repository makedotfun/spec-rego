// L073-re2: Go regexp escape sequences outside and inside character classes: C escapes,
// octal and hex rune escapes, Perl class escapes, and Unicode \p{...} properties.

import { perlClassContent, unicodeAtom } from './chars.js';

export const isHex = (c) => typeof c === 'string' && /^[0-9A-Fa-f]$/.test(c);
export const isOctal = (c) => typeof c === 'string' && c.length === 1 && c >= '0' && c <= '7';
export const isLetter = (c) => typeof c === 'string' && /^[A-Za-z]$/.test(c);

function parseProperty(p, start, negative) {
  p.i += 1;
  let name = '';
  if (p.peek() === '{') {
    p.i += 1;
    while (p.i < p.chars.length && p.peek() !== '}') {
      name += p.chars[p.i];
      p.i += 1;
    }
    if (p.peek() !== '}' || name.length === 0) {
      p.fail('invalid character class range', p.chars.slice(start, p.i + 1).join(''));
    }
    p.i += 1;
  } else if (p.peek() !== undefined) {
    name = p.chars[p.i];
    p.i += 1;
  } else {
    p.fail('invalid character class range', p.chars.slice(start, p.i).join(''));
  }
  const token = unicodeAtom(name, negative);
  if (token === null) p.fail('invalid character class range', p.chars.slice(start, p.i).join(''));
  return token;
}

export function parseHex(p, start) {
  p.i += 1;
  if (p.peek() === '{') {
    p.i += 1;
    let digits = '';
    while (true) {
      if (p.i >= p.chars.length) p.fail('invalid escape sequence', p.chars.slice(start, p.i).join(''));
      const ch = p.chars[p.i];
      p.i += 1;
      if (ch === '}') {
        if (digits.length === 0) p.fail('invalid escape sequence', p.chars.slice(start, p.i).join(''));
        return parseInt(digits, 16);
      }
      if (!isHex(ch)) p.fail('invalid escape sequence', p.chars.slice(start, p.i).join(''));
      digits += ch;
      if (parseInt(digits, 16) > 0x10ffff) {
        p.fail('invalid escape sequence', p.chars.slice(start, p.i).join(''));
      }
    }
  }
  const d1 = p.peek();
  const d2 = p.peek(1);
  if (!isHex(d1) || !isHex(d2)) {
    p.i += 1;
    p.fail('invalid escape sequence', p.chars.slice(start, p.i).join(''));
  }
  p.i += 2;
  return parseInt(d1 + d2, 16);
}

export function parseOctal(p, start, c) {
  if (c !== '0' && !isOctal(p.peek(1))) {
    p.i += 1;
    p.fail('invalid escape sequence', p.chars.slice(start, p.i).join(''));
  }
  let r = 0;
  let count = 0;
  while (count < 3 && isOctal(p.peek())) {
    r = r * 8 + (p.peek().charCodeAt(0) - 48);
    p.i += 1;
    count += 1;
  }
  return r;
}

export function escapeSpecial(p, start, c) {
  if (['d', 'D', 's', 'S', 'w', 'W'].includes(c)) {
    p.i += 1;
    const content = perlClassContent(c);
    return { content, atom: `[${content}]` };
  }
  if (c === 'p' || c === 'P') {
    const token = parseProperty(p, start, c === 'P');
    return { content: token, atom: token };
  }
  const simple = { a: 7, f: 12, n: 10, r: 13, t: 9, v: 11 };
  if (Object.hasOwn(simple, c)) {
    p.i += 1;
    return { cp: simple[c] };
  }
  return null;
}
