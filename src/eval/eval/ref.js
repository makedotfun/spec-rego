// The ref evaluator (L005-eval): refs into data, input, a local, or any
// term's value. A ref into `data` walks the rule tree from its root, segment
// by segment: a node holding rules gives its rule set's value (through its
// `rule` entry), a ground segment with no child falls back to the base
// document at that path, and a ref ending at a node with no rules is that
// node's extent (the base document there, when the node has no children). A
// ref into `input` walks the input document. A ref whose head is a local, or
// any other term, walks the value. Two lookups: a program value is indexed as
// OPA's ast.Value Get (an array index is a number of integer value written
// with no exponent, never a string; a set's member is the key it was asked
// by), while the base document under `data` is read as OPA's store reads a
// path (an array index may be "1" or "01", a number finds the object key of
// its text, a boolean or null key finds nothing). A ref with an unbound
// variable yields once per key, the variable bound in each env.

import { mapKey } from '../../compiler/modules/tree.js';
import { notImplemented } from '../../core/errors.js';
import { evaluate, first } from '../../core/eval.js';
import { isInteger, num, toBigInt } from '../../core/number.js';
import { ruleOf } from '../../core/registry.js';
import { textOf } from '../../core/text.js';
import { EMPTY_OBJECT, isNumber, isObject, isSet } from '../../core/value.js';

/** OPA's ast.Value Get of `key` in the program value `value`, or undefined. */
function getProgram(value, key) {
  if (Array.isArray(value)) {
    if (!isNumber(key) || !isInteger(key) || /[eE]/.test(key.text)) return undefined;
    const idx = toBigInt(key);
    if (idx === null || idx < 0n || idx >= BigInt(value.length)) return undefined;
    return value[Number(idx)];
  }
  if (isObject(value)) return value.get(key);
  if (isSet(value)) return value.has(key) ? key : undefined;
  return undefined;
}

/** OPA's store read of `key` in the base-document value `value`, or undefined. */
function getBase(value, key) {
  if (Array.isArray(value)) {
    if (typeof key === 'string') {
      if (!/^[+-]?[0-9]+$/.test(key)) return undefined;
      const idx = parseInt(key, 10);
      return idx >= 0 && idx < value.length ? value[idx] : undefined;
    }
    if (isNumber(key) && isInteger(key) && !/[eE]/.test(key.text)) {
      const idx = toBigInt(key);
      if (idx === null || idx < 0n || idx >= BigInt(value.length)) return undefined;
      return value[Number(idx)];
    }
    return undefined;
  }
  if (isObject(value)) {
    if (typeof key === 'string') return value.get(key);
    if (isNumber(key)) return value.get(key.text);
    return undefined;
  }
  if (isSet(value)) return value.has(key) ? key : undefined;
  return undefined;
}

/** The keys of a Rego value, in compare() order: array indices, object keys, set elements. */
function valueKeys(value) {
  if (Array.isArray(value)) return value.map((_, i) => num(i));
  if (isObject(value)) return value.keys();
  if (isSet(value)) return value.values();
  return [];
}

/** The base document at the path `keys`, or undefined. */
function baseAt(ctx, keys) {
  let value = ctx.data;
  for (const key of keys) {
    value = getBase(value, key);
    if (value === undefined) return undefined;
  }
  return value;
}

/** The value of a rule set: its `rule` entry's value, or undefined when the rule is undefined. */
function ruleValue(ruleSet, env) {
  const evaluator = ruleOf(ruleSet.kind);
  if (evaluator !== undefined && typeof evaluator.value === 'function') {
    return evaluator.value(ruleSet, env.ctx);
  }
  if (typeof evaluator === 'function') return evaluator(ruleSet, env.ctx);
  return notImplemented('L007-complete');
}

/** The extent of a tree node: the base document at its path, or {} when there is none and no children. */
function extentOf(node, env) {
  if (node.children.size > 0) return notImplemented('L019-virtual-docs');
  const base = baseAt(env.ctx, node.path);
  return base === undefined ? EMPTY_OBJECT : base;
}

/** The keys of the current place, for an unbound variable's iteration. */
function keysOf(current, env) {
  if (current.tree !== undefined) {
    if (current.tree.children.size > 0) return notImplemented('L019-virtual-docs');
    const base = baseAt(env.ctx, current.tree.path);
    return base === undefined ? [] : valueKeys(base);
  }
  return valueKeys(current.value);
}

/** The place under `current` at `key`: a tree child, a base value, or a program value; null when undefined. */
function step(current, key, env) {
  if (current.tree !== undefined) {
    const child = current.tree.children.get(mapKey(key));
    if (child !== undefined) return { tree: child };
    const base = baseAt(env.ctx, [...current.tree.path, key]);
    if (base === undefined) return null;
    return { value: base, base: true };
  }
  const value = current.base ? getBase(current.value, key) : getProgram(current.value, key);
  if (value === undefined) return null;
  return { value, base: current.base };
}

/** The [value, env] pairs of the ref's remaining `segments` from `current`. */
function* walk(current, segments, env) {
  if (current.tree !== undefined && current.tree.rules !== null) {
    const value = ruleValue(current.tree.rules, env);
    if (value === undefined) return;
    current = { value, base: false };
  }
  if (segments.length === 0) {
    if (current.tree !== undefined) yield [extentOf(current.tree, env), env];
    else yield [current.value, env];
    return;
  }
  const [seg, ...rest] = segments;
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    for (const key of keysOf(current, env)) {
      const next = step(current, key, env);
      if (next === null) continue;
      yield* walk(next, rest, env.bind(seg.name, key));
    }
    return;
  }
  if (seg.kind === 'Var') {
    const next = step(current, env.lookup(seg.name), env);
    if (next === null) return;
    yield* walk(next, rest, env);
    return;
  }
  if (seg.kind === 'Scalar') {
    const next = step(current, seg.value, env);
    if (next === null) return;
    yield* walk(next, rest, env);
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    const next = step(current, key, e);
    if (next === null) continue;
    yield* walk(next, rest, e);
  }
}

/** The Ref evaluator: the [value, env] pairs of the ref `term` under `env`. */
export function* refEval(term, env) {
  const head = term.head;
  if (head.kind === 'Var') {
    if (env.isBound(head.name)) {
      yield* walk({ value: env.lookup(head.name), base: false }, term.path, env);
      return;
    }
    if (head.name === 'data') {
      yield* walk({ tree: env.ctx.program.tree }, term.path, env);
      return;
    }
    if (head.name === 'input') {
      if (env.ctx.input === undefined) return;
      yield* walk({ value: env.ctx.input, base: false }, term.path, env);
      return;
    }
    return;
  }
  for (const [value, e] of evaluate(head, env)) {
    yield* walk({ value, base: false }, term.path, e);
  }
}

/** The whole data document (the tree root's extent) under `env`. */
export function dataDocument(env) {
  return extentOf(env.ctx.program.tree, env);
}

/** dataAt(path, env): the value at the ground `data` path `path` (keys), rules evaluated, or undefined. */
export function dataAt(path, env) {
  const ref = {
    kind: 'Ref',
    head: { kind: 'Var', name: 'data', text: 'data' },
    path: path.map((key) => ({ kind: 'Scalar', value: key, text: textOf(key) })),
    text: `data${path.map((key) => `[${textOf(key)}]`).join('')}`,
  };
  const pair = first(ref, env);
  return pair === undefined ? undefined : pair[0];
}
