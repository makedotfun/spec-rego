// Ref types of L035-type-check: what a ref means, and the two errors a ref alone can raise. A ref
// into a document the tree knows is the rule's inferred type, navigated segment by segment; a ref
// into `input`, `data` past the tree, or a variable of type `any` is `any` and never an error. A
// segment that cannot resolve in a known value is `undefined ref: <the whole ref>`; a ref that
// lands on (or steps through) a function is `function <ref> used as reference, not called`. The
// ref's text is OPA's ast.Ref String(): an identifier-like string segment dotted, the rest bracketed.

import { CODES } from '../../core/errors.js';
import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';
import { dotted, segKey } from '../modules/safety.js';
import { ANY, compatible, isAny, join } from './types.js';

const IDENT_SEG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);
const joinAll = (ts) => ts.reduce((a, t) => (a === null ? t : join(a, t)), null) ?? ANY;

/** The OPA text of a resolved ref: its head, then each segment dotted or bracketed. */
export function refText(ref) {
  let out = ref.head.kind === 'Var' ? ref.head.name : (ref.head.text ?? '?');
  for (const seg of ref.path) {
    if (seg.kind === 'Scalar') {
      const v = seg.value;
      out += (typeof v === 'string' && IDENT_SEG.test(v) && !KEYWORD_SET.has(v)) ? `.${v}` : `[${textOf(v)}]`;
    } else if (seg.kind === 'Var') {
      out += `[${seg.name}]`;
    } else {
      out += `[${seg.text ?? '?'}]`;
    }
  }
  return out;
}

/** The key type a ref segment must have to step into `t` (a string for an object, a number for an array). */
function keyTypeOf(t) {
  if (t === null || t === undefined) return ANY;
  if (t.kind === 'object') return { kind: 'string' };
  if (t.kind === 'array') return { kind: 'number' };
  if (t.kind === 'set') return t.of;
  return ANY;
}

/** Report the error of ref node `ref` once, with OPA's message. */
function reportRef(ctx, ref, message) {
  if (ctx.checked.has(ref)) return;
  ctx.checked.add(ref);
  ctx.errors.push({ code: CODES.type, message });
}

/** Step into an object: a static field, or `any` for a dynamic step; null when the step fails. */
function stepIntoObject(cur, seg, env, ctx, ref, termType) {
  if (cur.dynamic !== null) return cur.dynamic.value;
  if (seg.kind === 'Var') {
    return cur.static !== null ? joinAll(cur.static.map((f) => f.value)) : ANY;
  }
  if (seg.kind === 'Scalar' && typeof seg.value === 'string' && cur.static !== null) {
    const f = cur.static.find((x) => x.key === seg.value);
    if (f !== undefined) return f.value;
  }
  if (seg.kind !== 'Scalar' && seg.kind !== 'Var') {
    const st = termType(seg, env, ctx);
    if (st.kind !== 'number' && cur.static !== null) return joinAll(cur.static.map((f) => f.value));
    if (st.kind !== 'number') return ANY;
  }
  return null;
}

/** Step into an array: a static index in bounds, or `any` for a dynamic step; null on failure. */
function stepIntoArray(cur, seg, env, ctx, ref, termType) {
  if (seg.kind === 'Var') return cur.dynamic !== null ? cur.dynamic : ANY;
  if (seg.kind === 'Scalar' && typeof seg.value === 'string') return null;
  if (seg.kind === 'Scalar' && cur.static !== null) {
    const raw = seg.value !== null && typeof seg.value === 'object' ? seg.value.text : seg.value;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 0 && n < cur.static.length) return cur.static[n];
    return null;
  }
  if (seg.kind !== 'Scalar' && seg.kind !== 'Var') {
    const st = termType(seg, env, ctx);
    if (st.kind === 'string') return null;
  }
  return cur.dynamic !== null ? cur.dynamic : ANY;
}

/** Step into a set: its element type when the segment could be one; null otherwise. */
function stepIntoSet(cur, seg, env, ctx, ref, termType) {
  if (seg.kind !== 'Var') {
    const st = termType(seg, env, ctx);
    if (!compatible(st, cur.of)) return null;
  }
  return cur.of;
}

/** Step one ref segment into `cur`: a field, an element, or `any` when the step is dynamic. */
function stepInto(cur, seg, env, ctx, ref, termType) {
  if (isAny(cur)) return ANY;
  if (cur.kind === 'function') {
    reportRef(ctx, ref, `function ${refText(ref)} used as reference, not called`);
    return cur;
  }
  if (seg.kind === 'Var') {
    if (!compatible(env.get(seg.name) ?? ANY, keyTypeOf(cur))) {
      reportRef(ctx, ref, `undefined ref: ${refText(ref)}`);
      return ANY;
    }
    if (!env.has(seg.name)) env.set(seg.name, keyTypeOf(cur));
  }
  let next = null;
  if (cur.kind === 'object') next = stepIntoObject(cur, seg, env, ctx, ref, termType);
  else if (cur.kind === 'array') next = stepIntoArray(cur, seg, env, ctx, ref, termType);
  else if (cur.kind === 'set') next = stepIntoSet(cur, seg, env, ctx, ref, termType);
  if (next === null) {
    reportRef(ctx, ref, `undefined ref: ${refText(ref)}`);
    return ANY;
  }
  return next;
}

/** Walk `segments` into `base`, one step at a time; a failed step is an `undefined ref` error. */
function navigate(base, segments, env, ctx, ref, termType) {
  let cur = base;
  for (const seg of segments) {
    cur = stepInto(cur, seg, env, ctx, ref, termType);
    if (isAny(cur)) return ANY;
  }
  return cur;
}

/** The object type of a tree node with no rule set: its children as static fields. */
function nodeObjectType(node, ctx) {
  const fields = [];
  for (const child of node.children.values()) {
    if (typeof child.key !== 'string') continue;
    fields.push({ key: child.key, value: nodeType(child, ctx) });
  }
  return { kind: 'object', static: fields, dynamic: null };
}

/** The type of the document at tree `node`: its rule set's type, or its children as an object. */
export function nodeType(node, ctx) {
  if (node.rules !== null) {
    const sig = ctx.sigs.get(dotted(node.path));
    if (sig === undefined) return ANY;
    return sig.params !== undefined
      ? { kind: 'function', args: sig.params, result: sig.result }
      : sig.result;
  }
  return nodeObjectType(node, ctx);
}

/** The type of a `data` ref: the deepest rule set on its ground prefix, then the rest by navigation. */
function dataRefType(ref, env, ctx, termType) {
  let node = ctx.tree;
  for (let i = 0; i < ref.path.length; i++) {
    const seg = ref.path[i];
    if (seg.kind !== 'Scalar') {
      if (seg.kind === 'Var' && !env.has(seg.name)) env.set(seg.name, { kind: 'string' });
      return navigate(nodeType(node, ctx), ref.path.slice(i), env, ctx, ref, termType);
    }
    const child = node === undefined ? undefined : node.children.get(segKey(seg.value));
    if (child === undefined) return ANY;
    node = child;
    if (node.rules !== null) {
      const sig = ctx.sigs.get(dotted(node.path));
      const base = sig === undefined ? ANY
        : (sig.params !== undefined
          ? { kind: 'function', args: sig.params, result: sig.result }
          : sig.result);
      return navigate(base, ref.path.slice(i + 1), env, ctx, ref, termType);
    }
  }
  return nodeType(node, ctx);
}

/**
 * The type of a ref: `input` and unknown documents are `any`; a rule's type comes from its
 * signature. A ref that is a function is its function type — and the `used as reference` error.
 */
export function refType(ref, env, ctx, termType) {
  if (ref.head.kind === 'Var' && ref.head.name === 'data') {
    const name = refText(ref);
    for (const shadowed of ctx.shadow) {
      if (name === shadowed || name.startsWith(`${shadowed}.`)) return ANY;
    }
  }
  if (ref.head.kind === 'Var' && ref.head.name === 'input') return ANY;
  let type;
  if (ref.head.kind === 'Var' && ref.head.name === 'data') {
    type = dataRefType(ref, env, ctx, termType);
  } else {
    const base = ref.head.kind === 'Var' ? (env.get(ref.head.name) ?? ANY) : termType(ref.head, env, ctx);
    type = navigate(base, ref.path, env, ctx, ref, termType);
  }
  if (type !== null && type !== undefined && type.kind === 'function') {
    reportRef(ctx, ref, `function ${refText(ref)} used as reference, not called`);
  }
  return type;
}

/** True when `term` is a ref that resolves to a function rule set. */
export function isFunctionRef(term, ctx) {
  if (term === null || term === undefined || term.kind !== 'Ref') return false;
  if (term.head.kind !== 'Var' || term.head.name !== 'data') return false;
  if (!term.path.every((s) => s.kind === 'Scalar')) return false;
  let node = ctx.tree;
  for (const seg of term.path) {
    node = node === undefined ? undefined : node.children.get(segKey(seg.value));
    if (node === undefined) return false;
  }
  return node.rules !== null && node.rules.kind === 'function';
}
