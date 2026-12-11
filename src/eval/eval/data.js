// L005-eval (data): walking documents (DESIGN.md "Documents", "Evaluation"). walkValue walks a value with the
// value lookups (an array index must be a number, integer-valued, with no exponent; a set member is the key as
// asked; an object by value equality); walkBase walks base data with the store lookups (an array index may be a
// string of digits, "01" included, or a number of integer text; a number finds an object key of its text; a
// boolean or null key finds nothing); walkData walks the data document through the rule tree, the base data, and
// the extent of a node. extentOf is the `extent` hook when a leaf has registered one, else the base value at the
// node overlaid with the extents of its children (a child holding rules has no extent this leaf can compute, so
// it throws the not-implemented error and a later leaf's hook answers instead). An unbound variable enumerates
// an object's keys, an array's indices, a set's elements, all in compare() order; a string has no keys.

import { CODES, InternalError, RegoError } from '../../core/errors.js';
import { evaluate } from '../../core/eval.js';
import { RegoNumber, isInteger } from '../../core/number.js';
import { hookOf, ruleOf } from '../../core/registry.js';
import { EMPTY_OBJECT, isArray, isObject, isSet, objectOf } from '../../core/value.js';
import { mapKey } from '../../compiler/modules.js';

/** The integer index the text `text` names, or undefined when it names none. */
function arrayKeyText(text) {
  if (!/^-?[0-9]+$/.test(text)) return undefined;
  const n = Number(text);
  return Number.isInteger(n) ? n : undefined;
}

/** The value at the ground base-data path `path` (key values), or undefined. */
export function basePathValue(data, path) {
  let value = data;
  for (const key of path) {
    value = baseGet(value, key);
    if (value === undefined) return undefined;
  }
  return value;
}

/** baseGet(value, key): the base-data (store) lookup of `key` in `value`, or undefined. */
export function baseGet(value, key) {
  if (isObject(value)) {
    if (key === null || typeof key === 'boolean') return undefined;
    if (key instanceof RegoNumber) return value.get(key.text);
    if (typeof key === 'string') return value.get(key);
    return undefined;
  }
  if (isArray(value)) {
    if (typeof key === 'string') {
      const n = arrayKeyText(key);
      return n === undefined ? undefined : value[n];
    }
    if (key instanceof RegoNumber && isInteger(key) && !/[eE]/.test(key.text)) {
      const n = Number(key.text);
      if (Number.isInteger(n)) return value[n];
    }
    return undefined;
  }
  return undefined;
}

/** valueGet(value, key): the value (ast.Value Get) lookup of `key` in `value`, or undefined. */
export function valueGet(value, key) {
  if (isObject(value)) return value.get(key);
  if (isArray(value)) {
    if (key instanceof RegoNumber && isInteger(key) && !/[eE]/.test(key.text)) {
      const n = Number(key.text);
      if (Number.isInteger(n) && n >= 0 && n < value.length) return value[n];
    }
    return undefined;
  }
  if (isSet(value)) return value.has(key) ? key : undefined;
  return undefined;
}

/** The keys of `value` for an unbound variable's enumeration, in compare() order. */
function enumKeys(value) {
  if (isObject(value)) return value.keys();
  if (isArray(value)) {
    const keys = [];
    for (let i = 0; i < value.length; i++) keys.push(new RegoNumber(String(i)));
    return keys;
  }
  if (isSet(value)) return value.values();
  return [];
}

/** walkInto(value, segments, env, get): the [value, env] pairs of walking `segments` into `value` with the lookup
 * `get` (valueGet for a value, baseGet for base data). */
function* walkInto(value, segments, env, get) {
  if (segments.length === 0) {
    yield [value, env];
    return;
  }
  const [segment, ...rest] = segments;
  if (segment.kind === 'Var') {
    const bound = env.lookup(segment.name);
    if (bound !== undefined) {
      const next = get(value, bound);
      if (next !== undefined) yield* walkInto(next, rest, env, get);
      return;
    }
    for (const key of enumKeys(value)) {
      const next = get(value, key);
      if (next !== undefined) yield* walkInto(next, rest, env.bind(segment.name, key), get);
    }
    return;
  }
  for (const [key, e1] of evaluate(segment, env)) {
    const next = get(value, key);
    if (next !== undefined) yield* walkInto(next, rest, e1, get);
  }
}

/** walkValue(value, segments, env): the [value, env] pairs of walking `segments` into `value`. */
export function* walkValue(value, segments, env) {
  yield* walkInto(value, segments, env, valueGet);
}

/** walkBase(value, segments, env): the [value, env] pairs of walking `segments` into base data `value`. */
export function* walkBase(value, segments, env) {
  yield* walkInto(value, segments, env, baseGet);
}

/** The value of the rule set `ruleSet` under `ctx`, or undefined when the rule is undefined. */
function ruleValue(ruleSet, ctx) {
  const run = ruleOf(ruleSet.kind);
  if (run === undefined) throw new InternalError(`no evaluator for rule ${ruleSet.kind}`);
  return run(ruleSet, ctx);
}

/** extentOf(node, ctx): the document at the tree node `node` — its base value overlaid with its children. */
export function extentOf(node, ctx) {
  const hook = hookOf('extent');
  if (hook !== undefined) {
    try {
      return hook(node, ctx);
    } catch (e) {
      if (!(e instanceof RegoError) || e.code !== CODES.notImplemented) throw e;
    }
  }
  if (node.rules !== null) return ruleValue(node.rules, ctx);
  const base = basePathValue(ctx.data, node.path);
  if (node.children.size === 0) return base === undefined ? EMPTY_OBJECT : base;
  if (base === undefined) {
    const pairs = [];
    for (const child of node.children.values()) pairs.push([child.key, extentOf(child, ctx)]);
    return objectOf(pairs);
  }
  if (!isObject(base)) return base;
  const pairs = [...base.entries()];
  for (const child of node.children.values()) pairs.push([child.key, extentOf(child, ctx)]);
  return objectOf(pairs);
}

/** The [key, env] pairs of the segment `segment` under `env` (a bound variable, or a term's values). */
function segmentKeys(segment, env) {
  if (segment.kind === 'Var') {
    const bound = env.lookup(segment.name);
    if (bound === undefined) return [];
    return [[bound, env]];
  }
  return evaluate(segment, env);
}

/** The walk from the tree `node` at the segment index `i`, with `path` the key values so far. */
function* walkFrom(node, i, segments, env, path) {
  const ctx = env.ctx;
  if (i === segments.length) {
    if (node.rules !== null) {
      const value = ruleValue(node.rules, ctx);
      if (value !== undefined) yield [value, env];
      return;
    }
    yield [extentOf(node, ctx), env];
    return;
  }
  const segment = segments[i];
  if (node.rules !== null) {
    const value = ruleValue(node.rules, ctx);
    if (value === undefined) return;
    yield* walkValue(value, segments.slice(i), env);
    return;
  }
  if (segment.kind === 'Var' && env.lookup(segment.name) === undefined) {
    yield* walkValue(extentOf(node, ctx), segments.slice(i), env);
    return;
  }
  for (const [key, e1] of segmentKeys(segment, env)) {
    const child = node.children.get(mapKey(key));
    if (child !== undefined) {
      yield* walkFrom(child, i + 1, segments, e1, [...path, key]);
      continue;
    }
    const base = basePathValue(ctx.data, [...path, key]);
    if (base !== undefined) yield* walkBase(base, segments.slice(i + 1), e1);
  }
}

/** walkData(segments, env): the [value, env] pairs of walking `segments` into the data document. */
export function* walkData(segments, env) {
  yield* walkFrom(env.ctx.program.tree, 0, segments, env, []);
}

/** dataAt(path, env): the value at the ground `data` path `path` (keys), rules evaluated, or undefined. */
export function dataAt(path, env) {
  const segments = path.map((key) => ({ kind: 'Scalar', text: '', value: key }));
  const it = walkData(segments, env)[Symbol.iterator]();
  const step = it.next();
  if (step.done) return undefined;
  it.return?.();
  return step.value[0];
}
