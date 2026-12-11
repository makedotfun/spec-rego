// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta.
// Reimplements gobwas/glob in plain JavaScript; OPA's delimiter rules: null means none, [] defaults to ["."].
import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
const META = new Set(['*', '?', '\\', '[', ']', '{', '}']);
const TEXT_BREAK = new Set(['?', '*', '[', '{']);
const TERMS_BREAK = new Set(['?', '*', '[', '{', '}', ',']);
/** UTF-8 byte length of a code point (Go's SyntaxError offset is a byte offset). */
const utf8len = (c) => (c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4);
/** A glob SyntaxError, worded as Go's gobwas/glob does (offset is a UTF-8 byte offset). */
function syntaxError(offset, reason) {
  return new Error(`glob: syntax error at ${offset}: ${reason}`);
}
/** Lexer over the pattern's code points (gobwas/glob syntax/lexer.go). */
class Lexer {
  constructor(source) {
    this.cps = Array.from(source);
    this.pos = 0;
    this.bytePos = 0;
    this.queue = [];
    this.terms = 0;
    this.err = null;
  }
  peek() { return this.pos < this.cps.length ? this.cps[this.pos] : null; }
  read() {
    if (this.pos >= this.cps.length) return null;
    const cp = this.cps[this.pos];
    this.pos += 1;
    this.bytePos += utf8len(cp.codePointAt(0));
    return cp;
  }
  unread() { this.pos -= 1; this.bytePos -= utf8len(this.cps[this.pos].codePointAt(0)); }
  fail(reason) { this.err = syntaxError(this.bytePos, reason); }
  next() {
    if (this.err) return { type: 'error', data: this.err.message };
    if (this.queue.length > 0) return this.queue.shift();
    this.fetchItem();
    return this.next();
  }
  fetchItem() {
    const r = this.read();
    if (r === null) { this.queue.push({ type: 'eof', data: '' }); return; }
    if (r === '{') { this.terms += 1; this.queue.push({ type: 'termsOpen', data: r }); return; }
    if (r === ',' && this.terms > 0) { this.queue.push({ type: 'termSep', data: r }); return; }
    if (r === '}' && this.terms > 0) { this.queue.push({ type: 'termsClose', data: r }); this.terms -= 1; return; }
    if (r === '[') { this.queue.push({ type: 'rangeOpen', data: r }); this.fetchRange(); return; }
    if (r === '?') { this.queue.push({ type: 'single', data: r }); return; }
    if (r === '*') {
      const n = this.read();
      if (n === '*') this.queue.push({ type: 'super', data: '**' });
      // At EOF read() consumed nothing, so unread only when a rune was read.
      else { if (n !== null) this.unread(); this.queue.push({ type: 'any', data: r }); }
      return;
    }
    this.unread();
    this.fetchText(this.terms > 0 ? TERMS_BREAK : TEXT_BREAK);
  }
  fetchRange() {
    let wantHi = false;
    let wantClose = false;
    let seenNot = false;
    for (;;) {
      const r = this.read();
      if (r === null) { this.fail('unexpected end of input'); return; }
      if (wantClose) {
        if (r !== ']') this.fail('expected close range character');
        else this.queue.push({ type: 'rangeClose', data: r });
        return;
      }
      if (wantHi) { this.queue.push({ type: 'rangeHi', data: r }); wantClose = true; continue; }
      if (!seenNot && r === '!') { this.queue.push({ type: 'not', data: r }); seenNot = true; continue; }
      if (this.peek() === '-') {
        this.read(); this.queue.push({ type: 'rangeLo', data: r }, { type: 'rangeBetween', data: '-' }); wantHi = true; continue;
      }
      this.unread();
      this.fetchText(new Set([']']));
      wantClose = true;
    }
  }
  fetchText(breakers) {
    const data = [];
    let escaped = false;
    for (;;) {
      const r = this.read();
      if (r === null) { if (escaped) this.fail('trailing backslash'); break; }
      if (!escaped) {
        if (r === '\\') { escaped = true; continue; }
        if (breakers.has(r)) { this.unread(); break; }
      }
      escaped = false;
      data.push(r);
    }
    if (data.length > 0) this.queue.push({ type: 'text', data: data.join('') });
  }
}
/** Parse a character class after its `[` (gobwas/glob parseRange). */
function parseRange(lex) {
  let not = false;
  let lo = null;
  let hi = null;
  let chars = null;
  for (;;) {
    const token = lex.next();
    if (token.type === 'eof') throw syntaxError(lex.bytePos, 'unclosed `[`');
    if (token.type === 'error') throw new Error(token.data);
    if (token.type === 'not') { not = true; continue; }
    if (token.type === 'rangeLo') { lo = token.data; continue; }
    if (token.type === 'rangeBetween') continue;
    if (token.type === 'rangeHi') {
      hi = token.data;
      if (hi.codePointAt(0) < lo.codePointAt(0)) throw syntaxError(lex.bytePos, 'range hi character is less than lo');
      continue;
    }
    if (token.type === 'text') { chars = new Set(Array.from(token.data)); continue; }
    if (token.type === 'rangeClose') {
      const isRange = lo !== null && hi !== null;
      if ((chars !== null) === isRange) throw syntaxError(lex.bytePos, 'could not parse range');
      if (isRange) return { kind: 'range', lo, hi, not };
      return { kind: 'set', set: chars, not };
    }
  }
}
/** Simplify a matcher tree (gobwas/glob simplify + normalizeSequence). */
function simplify(m) {
  if (m.kind === 'multi' || m.kind === 'alt') {
    m.children = m.children.map(simplify);
    if (m.kind === 'multi') m.children = normalize(m.children);
    if (m.children.length === 0) return { kind: 'void' };
    if (m.children.length === 1) return m.children[0];
  }
  return m;
}
function normalize(ms) {
  const out = [];
  const push = (m) => {
    if (m.kind === 'multi') { for (const c of m.children) push(c); return; }
    if (m.kind === 'void') return;
    const prev = out[out.length - 1];
    if (m.kind === 'text' && prev?.kind === 'text') { prev.text += m.text; return; }
    if (m.kind === 'star' && prev?.kind === 'star') {
      if (prev.sep !== null && m.sep === null) out[out.length - 1] = m;
      return;
    }
    out.push(m);
  };
  for (const m of ms) push(m);
  return out;
}
/** Collapse the current alternative on `,` (gobwas/glob TermsSeparator). */
function separateTerms(stack, ops, bytePos) {
  if (ops.length === 0) throw syntaxError(bytePos, 'unexpected `,`');
  const x = ops[ops.length - 1];
  if (x.kind === 'list') ops.pop();
  const i = x.index;
  if (i === stack.length) stack.push({ kind: 'void' });
  else { stack[i] = { kind: 'multi', children: stack.slice(i) }; stack.length = i + 1; }
  ops.push({ kind: 'list', index: stack.length });
}
/** Collapse the alternatives on `}` into one altMatcher (gobwas/glob TermsClose). */
function closeTerms(stack, ops, bytePos) {
  for (;;) {
    if (ops.length === 0) throw syntaxError(bytePos, 'unexpected `}`');
    const x = ops.pop();
    const i = x.index;
    const m = x.kind === 'terms'
      ? { kind: 'alt', children: stack.slice(i) }
      : { kind: 'multi', children: stack.slice(i) };
    if (i === stack.length) stack.push(m);
    else { stack.length = i + 1; stack[i] = m; }
    if (x.kind === 'terms') break;
  }
}
/** Compile a pattern into a matcher tree (gobwas/glob Compiler.Compile). */
function compilePattern(pattern, sep) {
  const sepSet = sep.length > 0 ? new Set(sep) : null;
  const lex = new Lexer(pattern);
  const stack = [];
  const ops = [];
  for (;;) {
    const token = lex.next();
    if (token.type === 'eof') break;
    if (token.type === 'error') throw new Error(token.data);
    if (token.type === 'single') { stack.push({ kind: 'char', sep: sepSet }); continue; }
    if (token.type === 'text') { stack.push({ kind: 'text', text: token.data }); continue; }
    if (token.type === 'rangeOpen') { stack.push(parseRange(lex)); continue; }
    if (token.type === 'any') { stack.push({ kind: 'star', sep: sepSet }); continue; }
    if (token.type === 'super') { stack.push({ kind: 'star', sep: null }); continue; }
    if (token.type === 'termsOpen') { ops.push({ kind: 'terms', index: stack.length }, { kind: 'list', index: stack.length }); continue; }
    if (token.type === 'termSep') { separateTerms(stack, ops, lex.bytePos); continue; }
    if (token.type === 'termsClose') { closeTerms(stack, ops, lex.bytePos); continue; }
    throw syntaxError(lex.bytePos, `unexpected token ${token.type}`);
  }
  if (ops.length !== 0) throw syntaxError(lex.bytePos, 'unclosed `{`');
  return simplify({ kind: 'multi', children: stack });
}
/** End positions a literal text node can match from `pos`. */
function matchText(node, cps, pos) {
  const ends = new Set();
  const t = Array.from(node.text);
  if (cps.slice(pos, pos + t.length).join('') === node.text) ends.add(pos + t.length);
  return ends;
}
/** End positions a `*`/`**` node can match from `pos` (up to its reach). */
function matchStar(node, cps, pos) {
  const ends = new Set();
  let reach = cps.length - pos;
  if (node.sep !== null) {
    reach = 0;
    while (pos + reach < cps.length && !node.sep.has(cps[pos + reach])) reach += 1;
  }
  for (let l = 0; l <= reach; l += 1) ends.add(pos + l);
  return ends;
}
/** End positions a sequence node can match from `pos` (fold over children). */
function matchMulti(node, cps, pos, memo) {
  let cur = new Set([pos]);
  for (const child of node.children) {
    const next = new Set();
    for (const p of cur) for (const e of matchNode(child, cps, p, memo)) next.add(e);
    cur = next;
    if (cur.size === 0) break;
  }
  return cur;
}
/** The set of end positions `node` can match from `pos` (memoised). */
function matchNode(node, cps, pos, memo) {
  const key = `${node.id}:${pos}`;
  if (memo.has(key)) return memo.get(key);
  let ends;
  if (node.kind === 'void') ends = new Set([pos]);
  else if (node.kind === 'text') ends = matchText(node, cps, pos);
  else if (node.kind === 'char') {
    ends = new Set();
    if (pos < cps.length && (node.sep === null || !node.sep.has(cps[pos]))) ends.add(pos + 1);
  } else if (node.kind === 'star') ends = matchStar(node, cps, pos);
  else if (node.kind === 'range' || node.kind === 'set') {
    ends = new Set();
    if (pos < cps.length) {
      const c = cps[pos];
      const ok = node.kind === 'range'
        ? node.lo.codePointAt(0) <= c.codePointAt(0) && c.codePointAt(0) <= node.hi.codePointAt(0)
        : node.set.has(c);
      if (ok !== node.not) ends.add(pos + 1);
    }
  } else if (node.kind === 'multi') ends = matchMulti(node, cps, pos, memo);
  else { // alt
    ends = new Set();
    for (const child of node.children) for (const e of matchNode(child, cps, pos, memo)) ends.add(e);
  }
  memo.set(key, ends);
  return ends;
}
let nextId = 1;
function tagIds(node) {
  node.id = nextId++;
  if (node.children) for (const c of node.children) tagIds(c);
  return node;
}
/** Whether the whole `value` matches the compiled pattern. */
function globMatch(root, value) {
  const cps = Array.from(value);
  return matchNode(root, cps, 0, new Map()).has(cps.length);
}
/** Escape the glob meta characters (gobwas/glob QuoteMeta). */
function quoteMeta(s) {
  return Array.from(s).map((ch) => (META.has(ch) ? `\\${ch}` : ch)).join('');
}
/** OPA's delimiter rules (topdown/glob.go): null means none; [] defaults to ["."]. */
function delimitersOf(name, value) {
  if (value === null) return [];
  if (Array.isArray(value)) {
    const runes = [];
    for (const el of value) {
      if (typeof el !== 'string') throw operandElementError(name, 2, value, el, 'string');
      const cps = Array.from(el);
      if (cps.length !== 1) throw operandElementError(name, 2, value, el, 'rune');
      runes.push(cps[0]);
    }
    return runes.length === 0 ? ['.'] : runes;
  }
  return operandOf(name, 2, value, 'array', 'null');
}
function globMatchBuiltin(vals) {
  const pattern = operandOf('glob.match', 1, vals[0], 'string');
  const sep = delimitersOf('glob.match', vals[1]);
  const value = operandOf('glob.match', 3, vals[2], 'string');
  let root;
  try {
    root = tagIds(compilePattern(pattern, sep));
  } catch (err) {
    throw builtinError('glob.match', err.message);
  }
  return globMatch(root, value);
}
function globQuoteMetaBuiltin(vals) {
  const pattern = operandOf('glob.quote_meta', 1, vals[0], 'string');
  return quoteMeta(pattern);
}
defineBuiltin('glob.match', { fn: globMatchBuiltin });
defineBuiltin('glob.quote_meta', { fn: globQuoteMetaBuiltin });
