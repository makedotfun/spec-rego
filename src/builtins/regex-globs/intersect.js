// L078-regex-globs: the yashtewari/glob-intersection v0.2.0 matching and
// intersection decision, ported from match.go, simplify.go and non_empty.go.

import { FLAG_NONE, FLAG_PLUS, FLAG_STAR, tokenize } from './tokenize.js';

function tokenMatch(a, b) {
  let x = a;
  let y = b;
  if (x.type > y.type) {
    const tmp = x;
    x = y;
    y = tmp;
  }
  if (x.type === 0) {
    if (y.type === 0) return x.rune === y.rune;
    if (y.type === 1) return true;
    return y.set.has(x.rune);
  }
  if (x.type === 1) return true;
  for (const r of x.set) if (y.set.has(r)) return true;
  return false;
}

function trimGlobs(g1, g2) {
  let l = 0;
  while (l < g1.length && l < g2.length && g1[l].flag === FLAG_NONE && g2[l].flag === FLAG_NONE) {
    if (!tokenMatch(g1[l], g2[l])) return { ok: false };
    l += 1;
  }
  if (l > 0) l -= 1;
  let r1 = g1.length - 1;
  let r2 = g2.length - 1;
  while (r1 >= 0 && r1 >= l && r2 >= 0 && r2 >= l && g1[r1].flag === FLAG_NONE && g2[r2].flag === FLAG_NONE) {
    if (!tokenMatch(g1[r1], g2[r2])) return { ok: false };
    r1 -= 1;
    r2 -= 1;
  }
  if (r1 < g1.length - 1) {
    r1 += 1;
    r2 += 1;
  }
  return { ok: true, a: g1.slice(l, r1 + 1), b: g2.slice(l, r2 + 1) };
}

function intersectNormal(g1, g2) {
  let i = 0;
  let j = 0;
  for (; i < g1.length && j < g2.length; i += 1, j += 1) {
    if (g1[i].flag === FLAG_NONE && g2[j].flag === FLAG_NONE) {
      if (!tokenMatch(g1[i], g2[j])) return false;
    } else {
      return intersectSpecial(g1.slice(i), g2.slice(j));
    }
  }
  return i === g1.length && j === g2.length;
}

function intersectSpecial(g1, g2) {
  if (g1[0].flag !== FLAG_NONE) {
    if (g1[0].flag === FLAG_PLUS) return intersectPlus(g1, g2);
    if (g1[0].flag === FLAG_STAR) return intersectStar(g1, g2);
  } else if (g2[0].flag === FLAG_PLUS) return intersectPlus(g2, g1);
  else if (g2[0].flag === FLAG_STAR) return intersectStar(g2, g1);
  return false;
}

function intersectPlus(plussed, other) {
  if (!tokenMatch(plussed[0], other[0])) return false;
  if (intersectStar(plussed, other.slice(1))) return true;
  return other[0].flag !== FLAG_NONE && intersectNormal(plussed.slice(1), other);
}

function intersectStar(starred, other) {
  const starToken = starred[0];
  const nextToken = starred.length > 1 ? starred[1] : null;
  for (let i = 0; i < other.length; i += 1) {
    const t = other[i];
    if (nextToken !== null && tokenMatch(t, nextToken)) {
      if (intersectNormal(starred.slice(1), other.slice(i))) return true;
      if (!tokenMatch(t, starToken)) return false;
    } else if (!tokenMatch(t, starToken)) return false;
  }
  return nextToken === null;
}

export function nonEmpty(lhs, rhs) {
  const g1 = tokenize(lhs);
  const g2 = tokenize(rhs);
  const trimmed = trimGlobs(g1, g2);
  if (!trimmed.ok) return false;
  return intersectNormal(trimmed.a, trimmed.b);
}
