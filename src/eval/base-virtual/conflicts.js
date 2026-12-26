// OPA's `conflicting rule for data path a/b/p found`: the data may hold nothing where a rule, or a function, is
// defined, nor anything but an object right above one. A rule's path is its package and the constant keys of its name,
// up to the first key that is no string: no key of a data path is anything else, so nothing under it can conflict.

import { CODES, regoError } from '../../core/errors.js';
import { isObject, isString } from '../../core/value.js';
import { baseStep } from '../eval/lookup.js';

// Whether the document `data` holds something at `path`, or a value that is no object at the last place on the way.
function isTaken(data, path) {
  let above = data;
  for (const key of path) {
    const value = baseStep(above, key);
    if (value === undefined) return !isObject(above);
    above = value;
  }
  return true;
}

// The first rule under `node` of the tree, by source, that the data conflicts with, as {path, rule}, or undefined.
function* takenRules(node, path, data) {
  for (const child of node.children.values()) {
    if (!isString(child.key)) continue;
    const at = [...path, child.key];
    if (child.rules === null) yield* takenRules(child, at, data);
    else if (isTaken(data, at)) yield { path: at, rule: child.rules.rules[0] ?? child.rules.default };
    else yield* takenRules(child, at, data);
  }
}

const bySource = (a, b) => a.rule.module - b.rule.module || (a.rule.line ?? 0) - (b.rule.line ?? 0);

/** Refuses the program of the new context `ctx` when its rules conflict with its data, then for what its compile kept. */
export function checkDataConflicts({ program, data }) {
  const [first] = program.tree === null ? [] : [...takenRules(program.tree, [], data)].sort(bySource);
  if (first !== undefined) throw regoError(CODES.compile, `conflicting rule for data path ${first.path.join('/')} found`);
  if (program.refusal) throw program.refusal;
}
