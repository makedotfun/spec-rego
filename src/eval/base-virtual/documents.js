// The documents of L020-base-virtual: what the base document and the rules at and below a node of the rule tree come
// to together, and the keys of both.

import { writtenKey } from '../../compiler/modules.js';
import { evaluate } from '../../core/eval.js';
import { compare, isObject, objectOf } from '../../core/value.js';
import { num } from '../../core/number.js';
import { baseStep } from '../eval/lookup.js';

export const constant = (value) => ({ kind: 'Scalar', value, text: '' });
export const childOf = (node, key) => node.children.get(writtenKey(key));
export const stepBase = (base, key) => (base === undefined ? undefined : baseStep(base, key));

// The children that have a document, in the order of their keys: a function has none.
const childrenOf = (node) => [...node.children.values()]
  .filter(({ rules }) => rules?.kind !== 'function')
  .sort((a, b) => compare(a.key, b.key));

function baseKeys(base) {
  if (Array.isArray(base)) return base.map((_, index) => num(index));
  return isObject(base) ? [...base.entries()].map(([key]) => key) : [];
}

/** The keys under a node: the base document's, then those only the rules have, each in order. */
export function keysOf(base, node) {
  const own = baseKeys(base);
  const isOwn = (key) => own.some((other) => compare(other, key) === 0);
  return [...own, ...childrenOf(node).map((child) => child.key).filter((key) => !isOwn(key))];
}

function merged(base, virtual) {
  if (!isObject(base) || !isObject(virtual)) return base;
  const pairs = [...base.entries()].map(([key, value]) => {
    const other = virtual.get(key);
    return [key, other === undefined ? value : merged(value, other)];
  });
  return objectOf([...pairs, ...[...virtual.entries()].filter(([key]) => base.get(key) === undefined)]);
}

function ruleValue(path, env) {
  const ref = { kind: 'Ref', text: '', head: { kind: 'Var', name: 'data', text: 'data' }, path: path.map(constant) };
  for (const [value] of evaluate(ref, env)) return value;
  return undefined;
}

// The values of the rules below a node, under the keys that lead to them.
function virtualDocument(node, path, env) {
  const pairs = [];
  for (const child of childrenOf(node)) {
    const at = [...path, child.key];
    const value = child.rules === null ? virtualDocument(child, at, env) : ruleValue(at, env);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  return objectOf(pairs);
}

/** The document at a node without rules of its own: the base document there and the rules' values, merged. */
export function documentAt(node, base, env) {
  const virtual = virtualDocument(node, node.path, env);
  return base === undefined ? virtual : merged(base, virtual);
}
