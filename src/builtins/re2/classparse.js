// Character classes of L073-re2's parser (parse.js): Go's parseCharClass, POSIX classes included.

import { perlClass, posixRanges } from './groups.js';
import { fail } from './errors.js';
import { parseEscapeChar, parseUnicodeGroup } from './escape.js';

export function parseClass(p, flags) {
  const start = p.pos;
  p.pos += 1;
  let negate = false;
  if (p.peek() === '^') {
    negate = true;
    p.pos += 1;
  }
  const items = [];
  let first = true;
  for (;;) {
    if (p.pos >= p.pattern.length) fail('missing closing ]', p.pattern.slice(start));
    if (p.peek() === ']' && !first) {
      p.pos += 1;
      break;
    }
    first = false;
    const posix = tryPosix(p);
    if (posix !== null) {
      items.push(posix);
      continue;
    }
    const lo = parseClassChar(p);
    if (lo.item !== undefined) {
      items.push(lo.item);
      continue;
    }
    if (p.peek() === '-' && p.peekAt(1) !== '' && p.peekAt(1) !== ']') {
      p.pos += 1;
      const hi = parseClassRangeEnd(p);
      if (hi.cp < lo.cp) fail('invalid character class range', `${lo.text}-${hi.text}`);
      items.push({ ranges: [[lo.cp, hi.cp]], neg: false });
    } else {
      items.push({ ranges: [[lo.cp, lo.cp]], neg: false });
    }
  }
  return { items, negate, fold: flags.i };
}

function tryPosix(p) {
  if (p.peek() !== '[' || p.peekAt(1) !== ':') return null;
  const close = p.pattern.indexOf(':]', p.pos + 2);
  if (close < 0) return null;
  const raw = p.pattern.slice(p.pos + 2, close);
  const negated = raw.startsWith('^');
  const name = negated ? raw.slice(1) : raw;
  if (name === '') fail('invalid character class range', `[:${raw}:]`);
  const ranges = posixRanges(name);
  if (ranges === undefined) fail('invalid character class range', `[:${raw}:]`);
  p.pos = close + 2;
  return { ranges, neg: negated };
}

function parseClassRangeEnd(p) {
  if (p.peek() === '\\') {
    const letter = p.peekAt(1);
    if (letter !== '' && 'dDsSwWpP'.includes(letter)) fail('invalid escape sequence', `\\${letter}`);
  }
  const ch = parseClassChar(p);
  return ch;
}

function parseClassChar(p) {
  if (p.peek() !== '\\') {
    const r = p.rune();
    return { cp: r.cp, text: r.text };
  }
  p.pos += 1;
  if (p.pos >= p.pattern.length) fail('trailing backslash at end of expression', '');
  const c = p.pattern[p.pos];
  if ('dDsSwW'.includes(c)) {
    p.pos += 1;
    return { item: perlClass(c, false).items[0] };
  }
  if (c === 'p' || c === 'P') return { item: parseUnicodeGroup(p) };
  const ch = parseEscapeChar(p);
  return { cp: ch.cp, text: `\\${ch.text}` };
}
