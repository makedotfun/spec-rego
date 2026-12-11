// L035-type-check: inferring the type of a term or body. The context carries the error sink
// (null while signatures are still being computed) and the rule/function types known so far. An
// undefined ref through `data` is deferred to the end of its rule or query, as OPA reports it.

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES } from '../../core/errors.js';
import { textOf } from '../../core/text.js';
import { typeName } from '../../core/value.js';
import {
  ANY, arrayOf, dynamicObject, isAny, isUnion, scalar, setOf, staticArray, subtype, unionOf,
} from './subtype.js';

const BOOLEAN = scalar('boolean');

function report(ctx, message, deferred = false) {
  if (ctx.errors === null) return;
  (deferred ? ctx.deferred : ctx.errors).push({ code: CODES.type, message });
}

function segText(seg) {
  const dotted = seg.kind === 'Scalar' && typeof seg.value === 'string'
    && /^[A-Za-z_][A-Za-z0-9_]*$/.test(seg.value);
  return dotted ? `.${seg.value}` : `[${termText(seg)}]`;
}

function termText(node) {
  switch (node.kind) {
    case 'Scalar': return textOf(node.value);
    case 'Var': return node.name;
    case 'Ref': return refText(node);
    case 'ArrayTerm': return `[${node.items.map(termText).join(', ')}]`;
    case 'SetTerm': return node.items.length === 0 ? 'set()' : `{${node.items.map(termText).join(', ')}}`;
    case 'ObjectTerm':
      return `{${node.entries.map(([k, v]) => `${termText(k)}: ${termText(v)}`).join(', ')}}`;
    default: return node.text ?? '';
  }
}

function refText(node) {
  return termText(node.head) + node.path.map(segText).join('');
}

function undefinedRef(ctx, node, isData) {
  report(ctx, `undefined ref: ${refText(node)}`, isData);
  return ANY;
}

function indexArray(ctx, type, seg, node, isData) {
  if (type.static === null) return type.dynamic;
  if (seg.kind === 'Scalar' && seg.value !== null && typeof seg.value === 'object') {
    const i = Number(seg.value.text);
    if (Number.isInteger(i) && i >= 0 && i < type.static.length) return type.static[i];
    return undefinedRef(ctx, node, isData);
  }
  if (seg.kind === 'Scalar') return undefinedRef(ctx, node, isData);
  return unionOf(type.static);
}

function indexObject(ctx, type, seg, node, isData) {
  if (seg.kind === 'Scalar' && typeof seg.value === 'string') {
    const field = type.static?.find((f) => f.key === seg.value);
    if (field !== undefined) return field.value;
    if (type.dynamic !== null) return type.dynamic.value;
    return undefinedRef(ctx, node, isData);
  }
  if (seg.kind === 'Scalar') {
    if (type.dynamic !== null) return type.dynamic.value;
    return undefinedRef(ctx, node, isData);
  }
  const values = (type.static ?? []).map((f) => f.value);
  if (type.dynamic !== null) values.push(type.dynamic.value);
  return unionOf(values);
}

/** The type of `type[seg]`; `node` is the whole ref, for an undefined-ref message. */
export function indexType(ctx, type, seg, node, isData) {
  if (isAny(type)) return ANY;
  if (isUnion(type)) {
    const ok = [];
    for (const m of type.of) {
      const [savedErrors, savedDeferred] = [ctx.errors, ctx.deferred];
      ctx.errors = [];
      ctx.deferred = [];
      const out = indexType(ctx, m, seg, node, isData);
      if (ctx.errors.length === 0 && ctx.deferred.length === 0) ok.push(out);
      [ctx.errors, ctx.deferred] = [savedErrors, savedDeferred];
    }
    return ok.length > 0 ? unionOf(ok) : undefinedRef(ctx, node, isData);
  }
  if (type.kind === 'array') return indexArray(ctx, type, seg, node, isData);
  if (type.kind === 'object') return indexObject(ctx, type, seg, node, isData);
  if (type.kind === 'set') {
    if (seg.kind === 'Scalar') {
      const segKind = typeName(seg.value);
      const members = isUnion(type.of) ? type.of.of : [type.of];
      if (!members.some((m) => isAny(m) || m.kind === segKind)) return undefinedRef(ctx, node, isData);
    }
    return type.of;
  }
  return undefinedRef(ctx, node, isData);
}

/** Give the variables of pattern `term` the parts of `type` they stand for, in `env`. */
export function bindPattern(term, type, env, overwrite = false) {
  if (term.kind === 'Var') {
    if (overwrite || !env.has(term.name) || isAny(env.get(term.name))) env.set(term.name, type);
  } else if (term.kind === 'ArrayTerm') {
    term.items.forEach((item, i) => bindPattern(item, indexType(SILENT, type,
      { kind: 'Scalar', value: { text: String(i) } }, term, false), env, overwrite));
  } else if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) bindPattern(value, indexType(SILENT, type, key, term, false), env, overwrite);
  }
}

// The type of a key iterating `domain`: an array's index, a set's element, an object's key.
function keyTypeOf(domain) {
  if (isAny(domain)) return ANY;
  if (isUnion(domain)) return unionOf(domain.of.map(keyTypeOf));
  if (domain.kind === 'array') return scalar('number');
  if (domain.kind === 'set') return domain.of;
  if (domain.kind === 'object') return domain.dynamic !== null ? domain.dynamic.key : scalar('string');
  return ANY;
}

const SILENT = { errors: null, deferred: [] };

function inferRef(ctx, node, env) {
  const head = node.head;
  if (head.kind === 'Var' && head.name === 'data') {
    const { type, rest } = ctx.dataType(node.path);
    let out = type;
    for (const seg of rest) {
      inferTerm(ctx, seg, env);
      out = indexType(ctx, out, seg, node, true);
    }
    return out;
  }
  let out = inferTerm(ctx, head, env);
  for (const seg of node.path) {
    inferTerm(ctx, seg, env);
    out = indexType(ctx, out, seg, node, false);
  }
  return out;
}

function checkArgs(ctx, name, have, want) {
  if (have.some((t, i) => !subtype(t, want[i]))) report(ctx, `${name}: invalid argument(s)`);
}

function inferSpecial(ctx, node, env, name) {
  const [a, b] = node.args;
  if (name === 'assign') {
    bindPattern(a, inferTerm(ctx, b, env), env, true);
    return BOOLEAN;
  }
  if (name === 'eq') {
    const ta = inferTerm(ctx, a, env);
    const tb = inferTerm(ctx, b, env);
    bindPattern(a, tb, env);
    bindPattern(b, ta, env);
    return BOOLEAN;
  }
  // internal.member_2 / member_3: the value (and key) take the domain's element types.
  const domain = inferTerm(ctx, node.args[node.args.length - 1], env);
  const value = node.args[node.args.length - 2];
  bindPattern(value, indexType(SILENT, domain, { kind: 'Var', name: '_' }, node, false), env, true);
  if (node.args.length === 3) bindPattern(node.args[0], keyTypeOf(domain), env, true);
  return BOOLEAN;
}

function inferCall(ctx, node, env) {
  const { target } = node;
  if (target === null) {
    for (const arg of node.args) inferTerm(ctx, arg, env);
    return ANY;
  }
  if (target.kind === 'builtin'
    && ['eq', 'assign', 'internal.member_2', 'internal.member_3'].includes(target.name)) {
    return inferSpecial(ctx, node, env, target.name);
  }
  const entry = target.kind === 'builtin' ? catalogueEntry(target.name) : undefined;
  const sig = target.kind === 'function' ? ctx.functionSig(target.path) : undefined;
  const arity = entry !== undefined ? entry.arity : sig.params.length;
  const want = entry !== undefined ? entry.decl.args : sig.params;
  const result = entry !== undefined ? entry.decl.result : sig.result;
  const name = entry !== undefined ? target.name : ctx.pathName(target.path);
  const have = node.args.slice(0, arity).map((arg) => inferTerm(ctx, arg, env));
  if (node.args.length >= arity) checkArgs(ctx, name, have, want);
  // A variable inside a composite literal argument widens to any for what follows, as in OPA.
  const widen = (term, nested) => {
    if (!term || typeof term !== 'object') return;
    if (nested && term.kind === 'Var' && env.has(term.name)) env.set(term.name, ANY);
    const inner = nested || ['ArrayTerm', 'SetTerm', 'ObjectTerm'].includes(term.kind);
    for (const value of Object.values(term)) {
      if (Array.isArray(value)) for (const item of value) widen(item, inner);
      else if (value !== null && typeof value === 'object' && value.kind !== undefined) widen(value, inner);
    }
  };
  for (const arg of node.args.slice(0, arity)) widen(arg, false);
  const out = node.args[arity];
  if (out !== undefined) {
    if (out.kind === 'Var' || out.kind === 'ArrayTerm' || out.kind === 'ObjectTerm' || out.kind === 'SetTerm') {
      bindPattern(out, result, env);
    } else if (!subtype(result, inferTerm(ctx, out, env))) {
      report(ctx, `${name}: invalid argument(s)`);
    }
  }
  for (const arg of node.args.slice(arity + 1)) inferTerm(ctx, arg, env);
  return result;
}

function shadowedNames(node, out) {
  if (!node || typeof node !== 'object') return;
  if (['ArrayCompr', 'SetCompr', 'ObjectCompr'].includes(node.kind)) return;
  if (node.kind === 'Call' && node.target?.name === 'assign') {
    const grab = (t) => {
      if (t?.kind === 'Var') out.add(t.name);
      else if (t?.kind === 'ArrayTerm' || t?.kind === 'SetTerm') t.items.forEach(grab);
      else if (t?.kind === 'ObjectTerm') t.entries.forEach(([, val]) => grab(val));
    };
    grab(node.args[0]);
  }
  if (node.kind === 'Some') for (const v of node.vars) out.add(v.name);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const item of value) shadowedNames(item, out);
    else if (value !== null && typeof value === 'object' && value.kind !== undefined) shadowedNames(value, out);
  }
}

function inferCompr(ctx, node, env) {
  const inner = new Map(env);
  const shadowed = new Set();
  shadowedNames(node.body, shadowed);
  for (const name of shadowed) inner.delete(name);
  inferBody(ctx, node.body, inner);
  if (node.kind === 'ArrayCompr') return arrayOf(inferTerm(ctx, node.term, inner));
  if (node.kind === 'SetCompr') return setOf(inferTerm(ctx, node.term, inner));
  return dynamicObject(inferTerm(ctx, node.key, inner), inferTerm(ctx, node.value, inner));
}

/** The inferred type of `term` under variable types `env`; errors go to the context sink. */
export function inferTerm(ctx, node, env) {
  switch (node.kind) {
    case 'Scalar': return scalar(typeName(node.value));
    case 'Var': return env.get(node.name) ?? ANY;
    case 'ArrayTerm': return staticArray(node.items.map((item) => inferTerm(ctx, item, env)));
    case 'SetTerm': return setOf(unionOf(node.items.map((item) => inferTerm(ctx, item, env))));
    case 'ObjectTerm': return inferObject(ctx, node, env);
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': return inferCompr(ctx, node, env);
    case 'Template':
      for (const part of node.parts) if (typeof part !== 'string') inferTerm(ctx, part, env);
      return scalar('string');
    case 'Ref': return inferRef(ctx, node, env);
    case 'Call': return inferCall(ctx, node, env);
    default: return ANY;
  }
}
function inferObject(ctx, node, env) {
  const fields = [];
  let dynamic = null;

  for (const [key, value] of node.entries) {
    const valueType = inferTerm(ctx, value, env);
    if (key.kind === 'Scalar' && typeof key.value === 'string') {
      fields.push({ key: key.value, value: valueType });
    } else {
      const keyType = inferTerm(ctx, key, env);
      dynamic = dynamic === null
        ? { key: keyType, value: valueType }
        : { key: unionOf([dynamic.key, keyType]), value: unionOf([dynamic.value, valueType]) };
    }
  }
  return { kind: 'object', static: fields.length > 0 ? fields : null, dynamic };
}
function inferLiteral(ctx, lit, env) {
  switch (lit.kind) {
    case 'Expr': inferTerm(ctx, lit.term, env); break;
    case 'SomeIn': {
      const domain = inferTerm(ctx, lit.domain, env);
      bindPattern(lit.value, indexType(SILENT, domain, { kind: 'Var', name: '_' }, lit.domain, false), env, true);
      if (lit.key) bindPattern(lit.key, keyTypeOf(domain), env, true);
      break;
    }
    case 'Every': inferTerm(ctx, lit.domain, env); break;
    case 'And':
    case 'Or':
      inferBody(ctx, lit.left, new Map(env));
      inferBody(ctx, lit.right, new Map(env));
      break;
    default: break;
  }
  for (const mod of lit.with ?? []) inferTerm(ctx, mod.value, env);
}

/** Check a body under `env`, which gains the types of the variables it binds. */
export function inferBody(ctx, body, env) {
  for (const lit of body) inferLiteral(ctx, lit, env);
}
