// L073-re2: Go regexp character classes translated to JavaScript class source. Handles POSIX
// named classes (including the negated [:^name:] form), Perl shorthands, \p properties, ranges,
// and the rule that ] is a literal only as the first class character.

import {
  POSIX_GROUPS,
  complementIntervals,
  intervalsSource,
  literalClassSource,
} from './chars.js';

function posixAt(p, at) {
  if (p.chars[at] !== '[' || p.chars[at + 1] !== ':') return null;
  let j = at + 2;
  while (j + 1 < p.chars.length && !(p.chars[j] === ':' && p.chars[j + 1] === ']')) j += 1;
  if (j + 1 >= p.chars.length) return null;
  return { inner: p.chars.slice(at + 2, j).join(''), end: j + 2 };
}

function posixContent(p, neg, name) {
  const base = POSIX_GROUPS.get(name);
  if (base === undefined) {
    p.fail('invalid character class range', `[:${neg ? '^' : ''}${name}:]`);
  }
  return intervalsSource(neg ? complementIntervals(base) : base);
}

function classItem(p) {
  if (p.chars[p.i] === '\\') return p.parseEscape(true);
  const cp = p.chars[p.i].codePointAt(0);
  p.i += 1;
  return { cp };
}

function classRange(p, lo, start) {
  if (lo === undefined) return null;
  if (p.chars[p.i] !== '-' || p.chars[p.i + 1] === ']' || p.chars[p.i + 1] === undefined) return null;
  p.i += 1;
  const hiStart = p.i;
  const hi = classItem(p);
  if (hi.cp === undefined) p.fail('invalid escape sequence', p.chars.slice(hiStart, hiStart + 2).join(''));
  if (hi.cp < lo) p.fail('invalid character class range', p.chars.slice(start, p.i).join(''));
  return hi.cp;
}

export function parseClass(p) {
  const start = p.i;
  p.i += 1;
  let negate = false;
  if (p.chars[p.i] === '^') {
    negate = true;
    p.i += 1;
  }
  const parts = [];
  let first = true;
  while (true) {
    if (p.i >= p.chars.length) p.fail('missing closing ]', p.chars.slice(start).join(''));
    if (p.chars[p.i] === ']' && !first) break;
    first = false;
    if (p.chars[p.i] === '[' && p.chars[p.i + 1] === ':') {
      const posix = posixAt(p, p.i);
      if (posix !== null) {
        p.i = posix.end;
        const inner = posix.inner.startsWith('^') ? posix.inner.slice(1) : posix.inner;
        parts.push(posixContent(p, posix.inner.startsWith('^'), inner));
        continue;
      }
    }
    const itemStart = p.i;
    const item = classItem(p);
    if (item.cp !== undefined) {
      const hi = classRange(p, item.cp, itemStart);
      if (hi === null) parts.push(literalClassSource(item.cp));
      else parts.push(`${literalClassSource(item.cp)}-${literalClassSource(hi)}`);
    } else {
      parts.push(item.content);
    }
  }
  p.i += 1;
  return { src: `[${negate ? '^' : ''}${parts.join('')}]`, repeat: true };
}
