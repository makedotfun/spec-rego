// L035-type-check: inferring the type of a term or body. The context carries the error sink
// (null while signatures are still being computed) and the rule/function types known so far. An
// undefined ref through `data` is deferred to the end of its rule or query, as OPA reports it.

import { catalogueEntry } from '../../core/catalogue.js';
import { typeName } from '../../core/value.js';
import { SILENT, bindPattern, indexType, keyTypeOf, report } from './index-type.js';
import {
  ANY, arrayOf, dynamicObject, isAny, isNever, isUnion, overlaps, scalar, setOf, staticArray,
  subtype, unionOf,
} from './subtype.js';

export { bindPattern, indexType };

const BOOLEAN = scalar('boolean');


function inferRef(ctx, node, env) {
  const head = node.head;
  if (head.kind === 'Var' && head.name === 'data') {
    const { type, rest, indexAs } = ctx.dataType(node.path);
    let out = type;
    rest.forEach((seg, i) => {
      inferTerm(ctx, seg, env);
      out = indexType(ctx, i === 0 && indexAs !== undefined ? indexAs : out, seg, node, true);
    });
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
    if (!overlaps(ta, tb)) report(ctx, 'match error');
    bindPattern(a, tb, env);
    bindPattern(b, ta, env);
    return BOOLEAN;
  }
  // internal.member_2 / member_3: the value (and key) take the domain's element types, and a
  // value (or key) whose known type cannot be an element (or key) is a match error. A domain
  // that is no collection matches nothing and errors nothing, as OPA has it.
  const domain = inferTerm(ctx, node.args[node.args.length - 1], env);
  const value = node.args[node.args.length - 2];
  const elem = indexType(SILENT, domain, { kind: 'Var', name: '_' }, node, false);
  const valueType = inferTerm(ctx, value, env);
  if (['array', 'set', 'object'].includes(domain.kind) && !isNever(elem)
    && !overlaps(valueType, elem)) {
    report(ctx, 'match error');
  }
  bindPattern(value, isNever(elem) ? ANY : elem, env);
  const domainTerm = node.args[node.args.length - 1];
  if (domainTerm.kind === 'Var' && isAny(domain) && !isAny(valueType)) {
    const keyType = node.args.length === 3 ? inferTerm(ctx, node.args[0], env) : ANY;
    const shapes = [dynamicObject(keyType, valueType)];
    if (overlaps(keyType, scalar('number'))) shapes.push(arrayOf(valueType));
    if (overlaps(keyType, valueType)) shapes.push(setOf(valueType));
    env.set(domainTerm.name, unionOf(shapes));
  }
  if (node.args.length === 3) {
    const keyType = keyTypeOf(domain);
    const haveKey = inferTerm(ctx, node.args[0], env);
    if (['array', 'set', 'object'].includes(domain.kind) && !isNever(keyType)
      && !overlaps(haveKey, keyType)) {
      report(ctx, 'match error');
    }
    bindPattern(node.args[0], isNever(keyType) ? ANY : keyType, env);
  }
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
      const patternKind = { ArrayTerm: 'array', ObjectTerm: 'object', SetTerm: 'set' }[out.kind];
      if (patternKind !== undefined && !isAny(result) && !isUnion(result)
        && result.kind !== patternKind) {
        report(ctx, `${name}: invalid argument(s)`);
      }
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
  return { kind: 'object', static: fields, dynamic };
}
function inferLiteral(ctx, lit, env) {
  switch (lit.kind) {
    case 'Expr': inferTerm(ctx, lit.term, env); break;
    case 'SomeIn': {
      const domain = inferTerm(ctx, lit.domain, env);
      const elem = indexType(SILENT, domain, { kind: 'Var', name: '_' }, lit.domain, false);
      bindPattern(lit.value, isNever(elem) ? ANY : elem, env, true);
      if (lit.key) {
        const key = keyTypeOf(domain);
        bindPattern(lit.key, isNever(key) ? ANY : key, env, true);
      }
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
