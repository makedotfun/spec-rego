// L035-type-check: indexing a type by a segment, and binding a pattern's variables to the parts
// of a type. An undefined ref through `data` is deferred to the end of its rule or query, as OPA
// reports it; internal indexing (a pattern, a member domain) reports nothing.

import { CODES } from '../../core/errors.js';
import { textOf } from '../../core/text.js';
import { typeName } from '../../core/value.js';
import { ANY, isAny, isNever, isUnion, scalar, unionOf } from './subtype.js';

export const SILENT = { errors: null, deferred: [] };

export function report(ctx, message, deferred = false) {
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
    case 'Call': {
      const name = node.target?.kind === 'function'
        ? `data.${node.target.path.join('.')}` : termText(node.fn);
      return `${name}(${node.args.map(termText).join(', ')})`;
    }
    default: return node.text ?? '';
  }
}

function refText(node) {
  return termText(node.head) + node.path.map(segText).join('');
}

function undefinedRef(ctx, node, isData) {
  // Internal indexing (a pattern, a member domain) has no ref to name and reports nothing;
  // a silent context must not build the message either.
  if (ctx.errors === null || node?.kind !== 'Ref') return ANY;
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
    if (isNever(type.of)) return undefinedRef(ctx, node, isData);
    if (seg.kind === 'Scalar') {
      const segKind = seg.value?.text !== undefined ? 'number' : typeName(seg.value);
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
    if (overwrite || !env.has(term.name)) env.set(term.name, type);
  } else if (term.kind === 'ArrayTerm') {
    term.items.forEach((item, i) => bindPattern(item, indexType(SILENT, type,
      { kind: 'Scalar', value: { text: String(i) } }, term, false), env, overwrite));
  } else if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) bindPattern(value, indexType(SILENT, type, key, term, false), env, overwrite);
  }
}

// The type of a key iterating `domain`: an array's index, a set's element, an object's key.
export function keyTypeOf(domain) {
  if (isAny(domain)) return ANY;
  if (isUnion(domain)) return unionOf(domain.of.map(keyTypeOf));
  if (domain.kind === 'array') return scalar('number');
  if (domain.kind === 'set') return domain.of;
  if (domain.kind === 'object') return domain.dynamic !== null ? domain.dynamic.key : scalar('string');
  return ANY;
}
