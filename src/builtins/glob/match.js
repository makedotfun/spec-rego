// Backtracking matcher for L079-glob, ported from github.com/gobwas/glob v1.1.0 (match.go).
//
// Copyright (c) 2016 Sergey Kamardin (MIT License).
// Adapted to JavaScript for spec-rego; preserves gobwas/glob's dual-pile checkpoint walk (stars and alt stack)
// and starsFloor scoping.

import { M } from './parse.js';

const CK_STACK = 0;
const CK_STARS = 1;
const EMPTY_PATH = Object.freeze([]);

function branchPath(path, depth, idx) {
  const next = new Array(depth + 1).fill(0);
  const n = Math.min(path.length, depth);
  for (let i = 0; i < n; i += 1) next[i] = path[i];
  next[depth] = idx;
  return next;
}

function storeStar(state, path, depth, starsFloor, offset, reset) {
  let p = path;
  if (p.length < depth) {
    p = new Array(depth).fill(0);
    for (let i = 0; i < path.length; i += 1) p[i] = path[i];
  }
  if (reset) state.stars.length = starsFloor;
  state.stars.push({ offset, path: p });
}

function reachEnd(s, pos, sep) {
  if (sep === null) return s.length;
  let i = pos;
  while (i < s.length) {
    const cp = s.codePointAt(i);
    if (sep.has(cp)) return i;
    i += cp > 0xffff ? 2 : 1;
  }
  return s.length;
}

function noSep(s, start, end, sep) {
  if (sep === null) return true;
  let i = start;
  while (i < end) {
    const cp = s.codePointAt(i);
    if (sep.has(cp)) return false;
    i += cp > 0xffff ? 2 : 1;
  }
  return true;
}

function matchStar(m, s, pos, path, depth, state, starsFloor) {
  if (m.terminal) return reachEnd(s, pos, m.sep) - pos;
  if (pos >= s.length) return 0;
  if (m.next.length > 0) {
    const end = reachEnd(s, pos, m.sep);
    const j = s.indexOf(m.next, pos + 1);
    if (j !== -1 && j <= end) storeStar(state, path, depth, starsFloor, j, m.sep === null);
    return 0;
  }
  const cp = s.codePointAt(pos);
  if (m.sep === null || !m.sep.has(cp)) {
    const step = cp > 0xffff ? 2 : 1;
    storeStar(state, path, depth, starsFloor, pos + step, m.sep === null);
  }
  return 0;
}

function matchShaped(m, s, pos) {
  const rem = s.length - pos;
  if (m.kind === M.PREFIX) {
    if (s.startsWith(m.text, pos) && noSep(s, pos + m.text.length, s.length, m.sep)) return rem;
    return -1;
  }
  if (m.kind === M.SUFFIX) {
    if (rem >= m.text.length && s.endsWith(m.text) && noSep(s, pos, s.length - m.text.length, m.sep)) return rem;
    return -1;
  }
  if (m.kind === M.PREFIX_SUFFIX) {
    const ok = rem >= m.prefix.length + m.suffix.length
      && s.startsWith(m.prefix, pos)
      && s.endsWith(m.suffix)
      && noSep(s, pos + m.prefix.length, s.length - m.suffix.length, m.sep);
    return ok ? rem : -1;
  }
  return s.indexOf(m.text, pos) !== -1 ? rem : -1;
}

function matchSingleRune(m, s, pos) {
  if (pos >= s.length) return -1;
  const cp = s.codePointAt(pos);
  const w = cp > 0xffff ? 2 : 1;
  if (m.kind === M.CHAR) return m.sep !== null && m.sep.has(cp) ? -1 : w;
  if (m.kind === M.RANGE) return (m.lo <= cp && cp <= m.hi) !== m.not ? w : -1;
  return m.set.has(cp) !== m.not ? w : -1;
}

function matchMulti(m, s, pos, path, depth, state, kind, starsFloor) {
  let idx = depth < path.length ? path[depth] : 0;
  let curPath = path;
  let consumed = 0;
  for (let i = idx; i < m.items.length; i += 1) {
    if (i !== idx && state !== null) {
      curPath = branchPath(curPath, depth, i);
      idx = i;
    }
    const k = matchNode(m.items[i], s, pos + consumed, curPath, depth + 1, state, kind, starsFloor);
    if (k < 0) return -1;
    consumed += k;
  }
  return consumed;
}

function matchAlt(m, s, pos, path, depth, state, kind) {
  const i = depth < path.length ? path[depth] : 0;
  if (i + 1 < m.items.length) {
    const d = path.length;
    if (depth >= d || (depth === d - 1 && kind === CK_STACK)) {
      state.stack.push({ offset: pos, path: branchPath(path, depth, i + 1) });
    }
  }
  return matchNode(m.items[i], s, pos, path, depth + 1, state, kind, state.stars.length);
}

function matchTailAlt(m, s, pos, path, depth, state, kind, starsFloor) {
  const rem = s.length - pos;
  for (const child of m.items) {
    const n = matchNode(child, s, pos, path, depth, state, kind, starsFloor);
    if (n === rem) return n;
  }
  return -1;
}

function matchNode(m, s, pos, path, depth, state, kind, starsFloor) {
  switch (m.kind) {
    case M.VOID:
      return 0;
    case M.TEXT:
      return s.startsWith(m.text, pos) ? m.text.length : -1;
    case M.CHAR:
    case M.RANGE:
    case M.SET:
      return matchSingleRune(m, s, pos);
    case M.STAR:
      return matchStar(m, s, pos, path, depth, state, starsFloor);
    case M.MULTI:
      return matchMulti(m, s, pos, path, depth, state, kind, starsFloor);
    case M.ALT:
      return matchAlt(m, s, pos, path, depth, state, kind);
    case M.TAIL_ALT:
      return matchTailAlt(m, s, pos, path, depth, state, kind, starsFloor);
    default:
      return matchShaped(m, s, pos);
  }
}

/** Reports whether s matches the compiled glob pattern. */
export function matchGlob(pattern, s) {
  let state = null;
  if (pattern.state) {
    if (s.length < pattern.minLen || (pattern.suffix.length > 0 && !s.endsWith(pattern.suffix))) return false;
    state = { stars: [], stack: [] };
  }
  let offset = 0;
  let path = EMPTY_PATH;
  let kind = CK_STACK;
  for (;;) {
    const n = matchNode(pattern.m, s, offset, path, 0, state, kind, 0);
    if (n >= 0 && offset + n === s.length) return true;
    if (state === null) return false;
    let cp;
    if (state.stars.length > 0) {
      cp = state.stars.pop();
      kind = CK_STARS;
    } else if (state.stack.length > 0) {
      cp = state.stack.pop();
      kind = CK_STACK;
    } else {
      return false;
    }
    offset = cp.offset;
    path = cp.path;
  }
}
