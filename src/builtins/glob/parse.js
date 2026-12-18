// Parser and compiler for L079-glob, ported from github.com/gobwas/glob v1.1.0 (parse.go).
//
// Copyright (c) 2016 Sergey Kamardin (MIT License).
// Adapted to JavaScript for spec-rego; implements parsing, simplification, tail specialization, star annotation,
// tail-alt folding, and match-time preconditions (minLen and required suffix).

import { TOK, createLexer } from './lexer.js';

export const M = Object.freeze({
  VOID: 0, TEXT: 1, CHAR: 2, STAR: 3, RANGE: 4, SET: 5, MULTI: 6, ALT: 7, TAIL_ALT: 8,
  PREFIX: 9, SUFFIX: 10, PREFIX_SUFFIX: 11, CONTAINS: 12,
});

const VOID = Object.freeze({ kind: M.VOID });
const OP_TERMS = 0;
const OP_LIST = 1;

function syntaxError(offset, reason) {
  return { error: `glob: syntax error at ${offset}: ${reason}` };
}

function parseRange(lex) {
  let not = false;
  let lo = -1;
  let hi = -1;
  let chars = null;
  for (;;) {
    const tok = lex.next();
    if (tok.type === TOK.EOF) return syntaxError(lex.offset(), 'unclosed `[`');
    if (tok.type === TOK.ERROR) return syntaxError(lex.offset(), tok.data);
    if (tok.type === TOK.NOT) not = true;
    else if (tok.type === TOK.RANGE_LO) lo = tok.data;
    else if (tok.type === TOK.RANGE_HI) {
      hi = tok.data;
      if (hi < lo) return syntaxError(lex.offset(), 'range hi character is less than lo');
    } else if (tok.type === TOK.TEXT) {
      chars = new Set();
      for (const ch of tok.data) chars.add(ch.codePointAt(0));
    } else if (tok.type === TOK.RANGE_CLOSE) {
      const isRange = lo >= 0 && hi >= 0;
      const isChars = chars !== null;
      if (isChars === isRange) return syntaxError(lex.offset(), 'could not parse range');
      if (isRange) return { matcher: { kind: M.RANGE, lo, hi, not } };
      return { matcher: { kind: M.SET, set: chars, not } };
    }
  }
}

function pushNormalized(out, m) {
  if (m.kind === M.MULTI) {
    for (const c of m.items) pushNormalized(out, c);
    return;
  }
  if (m.kind === M.VOID) return;
  if (m.kind === M.TEXT && out.length > 0 && out[out.length - 1].kind === M.TEXT) {
    out[out.length - 1] = { kind: M.TEXT, text: out[out.length - 1].text + m.text };
    return;
  }
  if (m.kind === M.STAR && out.length > 0 && out[out.length - 1].kind === M.STAR) {
    if (out[out.length - 1].sep !== null && m.sep === null) out[out.length - 1] = m;
    return;
  }
  out.push(m);
}

function simplify(m) {
  if (m.kind !== M.MULTI && m.kind !== M.ALT) return m;
  let items = m.items.map(simplify);
  if (m.kind === M.MULTI) {
    const out = [];
    for (const c of items) pushNormalized(out, c);
    items = out;
  }
  if (items.length === 0) return VOID;
  if (items.length === 1) return items[0];
  return { kind: m.kind, items };
}

function tryFoldPair(prev, last) {
  if (last.kind === M.STAR && prev.kind === M.TEXT) {
    return { kind: M.PREFIX, text: prev.text, sep: last.sep };
  }
  if (last.kind === M.TEXT && prev.kind === M.STAR) {
    return { kind: M.SUFFIX, text: last.text, sep: prev.sep };
  }
  if (last.kind === M.PREFIX) {
    if (prev.kind === M.TEXT) return { kind: M.PREFIX, text: prev.text + last.text, sep: last.sep };
    if (prev.kind === M.STAR && prev.sep === null && last.sep === null) {
      return { kind: M.CONTAINS, text: last.text };
    }
  }
  if (last.kind === M.SUFFIX && prev.kind === M.TEXT) {
    return { kind: M.PREFIX_SUFFIX, prefix: prev.text, suffix: last.text, sep: last.sep };
  }
  if (last.kind === M.CONTAINS && prev.kind === M.STAR && prev.sep === null) return last;
  return null;
}

function foldTail(items) {
  const ms = items.slice();
  while (ms.length >= 2) {
    const folded = tryFoldPair(ms[ms.length - 2], ms[ms.length - 1]);
    if (folded === null) break;
    ms.pop();
    ms[ms.length - 1] = folded;
  }
  return ms;
}

function specialize(m, tail) {
  if (m.kind === M.ALT) return { kind: M.ALT, items: m.items.map((c) => specialize(c, tail)) };
  if (m.kind === M.MULTI) {
    const last = m.items.length - 1;
    const mapped = m.items.map((c, i) => specialize(c, tail && i === last));
    if (!tail) return { kind: M.MULTI, items: mapped };
    const folded = foldTail(mapped);
    return folded.length === 1 ? folded[0] : { kind: M.MULTI, items: folded };
  }
  return m;
}

function leadingLiteral(m) {
  if (m.kind === M.TEXT || m.kind === M.PREFIX) return m.text;
  if (m.kind === M.PREFIX_SUFFIX) return m.prefix;
  return '';
}

function annotateStars(m, tail) {
  if (m.kind === M.MULTI) {
    const last = m.items.length - 1;
    for (let i = 0; i <= last; i += 1) {
      const c = m.items[i];
      if (c.kind === M.STAR) {
        c.terminal = tail && i === last;
        if (i < last) c.next = leadingLiteral(m.items[i + 1]);
      } else {
        annotateStars(c, tail && i === last);
      }
    }
  } else if (m.kind === M.ALT) {
    for (const c of m.items) annotateStars(c, tail);
  } else if (m.kind === M.STAR) {
    m.terminal = tail;
  }
}

function needsState(m) {
  if (m.kind === M.ALT) return true;
  if (m.kind === M.MULTI) return m.items.some(needsState);
  if (m.kind === M.STAR) return !m.terminal;
  return false;
}

function foldTailAlts(m, tail) {
  if (m.kind === M.MULTI) {
    const last = m.items.length - 1;
    for (let i = 0; i <= last; i += 1) m.items[i] = foldTailAlts(m.items[i], tail && i === last);
    return m;
  }
  if (m.kind === M.ALT) {
    for (let i = 0; i < m.items.length; i += 1) m.items[i] = foldTailAlts(m.items[i], tail);
    if (tail && !m.items.some(needsState)) return { kind: M.TAIL_ALT, items: m.items };
  }
  return m;
}

function minLength(m) {
  if (m.kind === M.TEXT || m.kind === M.PREFIX || m.kind === M.SUFFIX || m.kind === M.CONTAINS) return m.text.length;
  if (m.kind === M.PREFIX_SUFFIX) return m.prefix.length + m.suffix.length;
  if (m.kind === M.CHAR || m.kind === M.RANGE || m.kind === M.SET) return 1;
  if (m.kind === M.MULTI) return m.items.reduce((acc, c) => acc + minLength(c), 0);
  if (m.kind === M.ALT || m.kind === M.TAIL_ALT) {
    let n = minLength(m.items[0]);
    for (let i = 1; i < m.items.length; i += 1) n = Math.min(n, minLength(m.items[i]));
    return n;
  }
  return 0;
}

function commonSuffix(a, b) {
  let i = a.length;
  let j = b.length;
  while (i > 0 && j > 0) {
    const ca = a.charCodeAt(i - 1);
    const cb = b.charCodeAt(j - 1);
    if (ca !== cb) break;
    if (ca >= 0xdc00 && ca <= 0xdfff && i >= 2 && j >= 2) {
      if (a.charCodeAt(i - 2) !== b.charCodeAt(j - 2)) break;
      i -= 2;
      j -= 2;
    } else {
      i -= 1;
      j -= 1;
    }
  }
  return a.slice(i);
}

function requiredSuffix(m) {
  if (m.kind === M.TEXT || m.kind === M.SUFFIX) return m.text;
  if (m.kind === M.PREFIX_SUFFIX) return m.suffix;
  if (m.kind === M.MULTI) return requiredSuffix(m.items[m.items.length - 1]);
  if (m.kind === M.ALT || m.kind === M.TAIL_ALT) {
    let s = requiredSuffix(m.items[0]);
    for (let i = 1; i < m.items.length && s.length > 0; i += 1) s = commonSuffix(s, requiredSuffix(m.items[i]));
    return s;
  }
  return '';
}

function handleTermSep(stack, operators, offset) {
  if (operators.length === 0) return syntaxError(offset, 'unexpected `,`');
  const top = operators[operators.length - 1];
  if (top.kind === OP_LIST) operators.pop();
  const i = top.index;
  if (i === stack.length) stack.push(VOID);
  else {
    stack[i] = { kind: M.MULTI, items: stack.slice(i) };
    stack.length = i + 1;
  }
  operators.push({ kind: OP_LIST, index: stack.length });
  return null;
}

function handleTermsClose(stack, operators, offset) {
  for (;;) {
    if (operators.length === 0) return syntaxError(offset, 'unexpected `}`');
    const top = operators.pop();
    const i = top.index;
    const node = { kind: top.kind === OP_TERMS ? M.ALT : M.MULTI, items: stack.slice(i) };
    if (i === stack.length) stack.push(node);
    else {
      stack.length = i + 1;
      stack[i] = node;
    }
    if (top.kind === OP_TERMS) return null;
  }
}

function parseTokens(pattern, sep) {
  const stack = [];
  const operators = [];
  const lex = createLexer(pattern);
  for (;;) {
    const tok = lex.next();
    if (tok.type === TOK.EOF) break;
    if (tok.type === TOK.ERROR) return syntaxError(lex.offset(), tok.data);
    if (tok.type === TOK.SINGLE) stack.push({ kind: M.CHAR, sep });
    else if (tok.type === TOK.TEXT) stack.push({ kind: M.TEXT, text: tok.data });
    else if (tok.type === TOK.ANY) stack.push({ kind: M.STAR, sep, next: '', terminal: false });
    else if (tok.type === TOK.SUPER) stack.push({ kind: M.STAR, sep: null, next: '', terminal: false });
    else if (tok.type === TOK.RANGE_OPEN) {
      const r = parseRange(lex);
      if (r.error) return r;
      stack.push(r.matcher);
    } else if (tok.type === TOK.TERMS_OPEN) {
      operators.push({ kind: OP_TERMS, index: stack.length }, { kind: OP_LIST, index: stack.length });
    } else if (tok.type === TOK.TERM_SEP) {
      const err = handleTermSep(stack, operators, lex.offset());
      if (err) return err;
    } else if (tok.type === TOK.TERMS_CLOSE) {
      const err = handleTermsClose(stack, operators, lex.offset());
      if (err) return err;
    }
  }
  if (operators.length !== 0) return syntaxError(lex.offset(), 'unclosed `{`');
  return { root: { kind: M.MULTI, items: stack } };
}

/** Compiles a glob pattern with optional Set of separator code points. Returns `{ pattern }` or `{ error }`. */
export function compileGlob(source, sepCodes) {
  const sep = sepCodes && sepCodes.length > 0 ? new Set(sepCodes) : null;
  const parsed = parseTokens(source, sep);
  if (parsed.error) return parsed;
  let m = simplify(parsed.root);
  m = specialize(m, true);
  annotateStars(m, true);
  m = foldTailAlts(m, true);
  const state = needsState(m);
  return {
    pattern: {
      m,
      state,
      minLen: state ? minLength(m) : 0,
      suffix: state ? requiredSuffix(m) : '',
    },
  };
}
