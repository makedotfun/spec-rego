// L079-glob: the glob compiler: gobwas/glob v1.1.0's pattern syntax over code points, with the
// separators `*` and `?` never match. A pattern compiles to a small NFA (Thompson construction) and
// matching is a simulation over the subject's code points, so `**` crosses separators, `*` and `?`
// stop at them, character classes match any one code point (separators included, as gobwas
// documents), `{a,b}` tries each alternative, and `\c` is the literal c. A malformed pattern throws
// GlobSyntaxError, whose message is gobwas's `glob: syntax error at <byte offset>: <reason>`;
// src/builtins/glob.js turns it into the builtin's error.

// A malformed pattern's error (a plain Error, so no class is needed): its message is
// gobwas's `glob: syntax error at <byte offset>: <reason>`, and its name marks it.
export function globSyntaxError(offset, reason) {
  const err = new Error(`glob: syntax error at ${offset}: ${reason}`);
  err.name = 'GlobSyntaxError';
  err.offset = offset;
  return err;
}

/** The UTF-8 byte length of the code point `cp`. */
function byteLengthOf(cp) {
  if (cp < 0x80) return 1;
  if (cp < 0x800) return 2;
  if (cp < 0x10000) return 3;
  return 4;
}

/** The parser's state over the pattern's code points, with each code point's byte offset. */
function parserOf(pattern) {
  const chars = [...pattern];
  const bytes = [];
  let total = 0;
  for (const ch of chars) {
    bytes.push(total);
    total += byteLengthOf(ch.codePointAt(0));
  }
  return { chars, bytes, total, pos: 0 };
}

/** One character of a class, `\c` read as c; a missing one leaves the class unclosed. */
function readClassChar(p) {
  if (p.pos >= p.chars.length) throw globSyntaxError(p.total, 'unclosed `[`');
  let ch = p.chars[p.pos];
  if (ch === '\\') {
    p.pos += 1;
    if (p.pos >= p.chars.length) throw globSyntaxError(p.total, 'unclosed `[`');
    ch = p.chars[p.pos];
  }
  p.pos += 1;
  return ch.codePointAt(0);
}

/** A `[` class: `[` [`!`] items `]`, each item a character or a `lo-hi` range. */
function parseClass(p) {
  p.pos += 1;
  let neg = false;
  if (p.chars[p.pos] === '!') {
    neg = true;
    p.pos += 1;
  }
  const ranges = [];
  while (true) {
    if (p.pos >= p.chars.length) throw globSyntaxError(p.total, 'unclosed `[`');
    if (p.chars[p.pos] === ']') {
      if (ranges.length === 0) throw globSyntaxError(p.bytes[p.pos], 'empty character class');
      p.pos += 1;
      return { k: 'class', neg, ranges };
    }
    const lo = readClassChar(p);
    if (p.chars[p.pos] === '-' && p.chars[p.pos + 1] !== undefined && p.chars[p.pos + 1] !== ']') {
      p.pos += 1;
      const hi = readClassChar(p);
      if (hi < lo) throw globSyntaxError(p.bytes[p.pos - 1], 'invalid character range');
      ranges.push([lo, hi]);
    } else {
      ranges.push([lo, lo]);
    }
  }
}

/** A sequence of terms, up to the end, or up to `,` or `}` inside `{...}`. */
function parseSeq(p, inBraces) {
  const toks = [];
  while (p.pos < p.chars.length) {
    const ch = p.chars[p.pos];
    if (ch === '}') {
      if (inBraces) return toks;
      throw globSyntaxError(p.bytes[p.pos], 'unexpected `}`');
    }
    if (ch === ',' && inBraces) return toks;
    if (ch === '*') {
      if (p.chars[p.pos + 1] === '*') {
        toks.push({ k: 'super' });
        p.pos += 2;
      } else {
        toks.push({ k: 'any' });
        p.pos += 1;
      }
      continue;
    }
    if (ch === '?') {
      toks.push({ k: 'one' });
      p.pos += 1;
      continue;
    }
    if (ch === '[') {
      toks.push(parseClass(p));
      continue;
    }
    if (ch === '{') {
      p.pos += 1;
      const alts = [];
      while (true) {
        alts.push(parseSeq(p, true));
        if (p.chars[p.pos] === '}') {
          p.pos += 1;
          break;
        }
        p.pos += 1;
      }
      toks.push({ k: 'alt', alts });
      continue;
    }
    if (ch === '\\') {
      p.pos += 1;
      if (p.pos >= p.chars.length) throw globSyntaxError(p.total, 'unexpected end of input');
      toks.push({ k: 'lit', c: p.chars[p.pos] });
      p.pos += 1;
      continue;
    }
    toks.push({ k: 'lit', c: ch });
    p.pos += 1;
  }
  if (inBraces) throw globSyntaxError(p.total, 'unclosed `{`');
  return toks;
}

/** The tokens of `pattern`: literals, `*`, `**`, `?`, classes and alternatives. */
export function parsePattern(pattern) {
  return parseSeq(parserOf(pattern), false);
}

/** A fresh NFA state: `eps` edges and labelled transitions. */
function addState(states) {
  states.push({ eps: [], tr: [] });
  return states.length - 1;
}

/** One token wired from `start` to `end`: `*` and `**` loop on `start`, the rest move on. */
function buildToken(states, tok, start, end) {
  const at = states[start];
  if (tok.k === 'lit') {
    at.tr.push({ to: end, kind: 'lit', c: tok.c });
    return;
  }
  if (tok.k === 'one') {
    at.tr.push({ to: end, kind: 'any' });
    return;
  }
  if (tok.k === 'any') {
    at.eps.push(end);
    at.tr.push({ to: start, kind: 'any' });
    return;
  }
  if (tok.k === 'super') {
    at.eps.push(end);
    at.tr.push({ to: start, kind: 'super' });
    return;
  }
  if (tok.k === 'class') {
    at.tr.push({ to: end, kind: 'class', cls: tok });
    return;
  }
  for (const alt of tok.alts) {
    const a = addState(states);
    const b = addState(states);
    at.eps.push(a);
    buildSeq(states, alt, a, b);
    states[b].eps.push(end);
  }
}

/** A token list chained from `start` to `end`; an empty list is one epsilon edge. */
function buildSeq(states, tokens, start, end) {
  let cur = start;
  for (let i = 0; i < tokens.length; i++) {
    const next = i === tokens.length - 1 ? end : addState(states);
    buildToken(states, tokens[i], cur, next);
    cur = next;
  }
  if (tokens.length === 0) states[start].eps.push(end);
}

/** The NFA of `tokens`, with its start and accepting state. */
function buildNFA(tokens) {
  const states = [];
  const start = addState(states);
  const accept = addState(states);
  buildSeq(states, tokens, start, accept);
  return { states, start, accept };
}

/** Whether the code point `cp` is in the class `cls` (negated classes flip the answer). */
function classHas(cls, cp) {
  let hit = false;
  for (const [lo, hi] of cls.ranges) {
    if (cp >= lo && cp <= hi) {
      hit = true;
      break;
    }
  }
  return cls.neg ? !hit : hit;
}

/** Whether the transition `tr` takes the code point `ch` (`any` stops at a separator). */
function transitionMatches(tr, ch, separators) {
  if (tr.kind === 'lit') return tr.c === ch;
  if (tr.kind === 'super') return true;
  if (tr.kind === 'class') return classHas(tr.cls, ch.codePointAt(0));
  return !separators.has(ch);
}

/** `seeds` with every state their epsilon edges reach. */
function closure(states, seeds) {
  const seen = new Set(seeds);
  const stack = [...seeds];
  while (stack.length > 0) {
    const s = stack.pop();
    for (const t of states[s].eps) {
      if (!seen.has(t)) {
        seen.add(t);
        stack.push(t);
      }
    }
  }
  return seen;
}

/** Whether `subject` reaches the accepting state, one code point at a time. */
function runNFA(nfa, subject, separators) {
  let cur = closure(nfa.states, [nfa.start]);
  for (const ch of subject) {
    const next = new Set();
    for (const s of cur) {
      for (const tr of nfa.states[s].tr) {
        if (transitionMatches(tr, ch, separators)) next.add(tr.to);
      }
    }
    cur = closure(nfa.states, next);
    if (cur.size === 0) return false;
  }
  return cur.has(nfa.accept);
}

/** Whether `subject` matches `pattern`, with `separators` a Set of one-code-point strings. */
export function globMatch(pattern, separators, subject) {
  return runNFA(buildNFA(parsePattern(pattern)), subject, separators);
}
