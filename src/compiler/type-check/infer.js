// The rule-type table for L035-type-check: every rule set's inferred type, computed by a fixed
// point over its definitions. All types start as `any`; each round re-checks every definition
// (silently) with the current table and recomputes its type, until no type changes. A complete
// rule is the union of its definitions' value types (including the default's); a partial set is a
// set of its elements' union; a partial object is a purely dynamic object; a function keeps its
// per-definition parameter types (combined with `any` winning) and the union of its return types.
// Types stored in the table are closed: an unbound type variable is `any`.

import { compareStrings } from '../../core/value.js';
import { ruleSetsInOrder } from '../modules/safety.js';
import { ANY, FN, closeType, combineTypes, typeKey, unionOf } from './ty.js';
import { newCtx } from './term-helpers.js';
import { checkRule } from './bodies.js';

/** The modules in the order the compiler visits them: by `module-<index>.rego` file name. The
 *  file name is the module's index, so the order is the index order under a lexicographic
 *  comparison of those names (`module-10.rego` before `module-2.rego`). */
export function sortedModules(modules) {
  const names = modules.map((_, idx) => `module-${idx}.rego`);
  return modules.map((_, idx) => idx)
    .sort((a, b) => compareStrings(names[a], names[b]))
    .map((idx) => modules[idx]);
}

/** A definition's info plus its else chain's, flattened in order. */
function flattenDefs(info) {
  const out = [info];
  let cur = info.elseInfo;
  while (cur) {
    out.push(cur);
    cur = cur.elseInfo;
  }
  return out;
}

/** The per-position parameter types of a function's definitions, combined with `any` winning. */
function combineParams(defs) {
  const arity = defs[0]?.params.length ?? 0;
  return Array.from({ length: arity }, (_, i) =>
    closeType(combineTypes(defs.map((d) => d.params[i] ?? ANY))));
}

/** The inferred table entry for one rule-set node, from its definitions checked silently. */
function inferSet(node, ctx) {
  const set = node.rules;
  const defs = [];
  for (const rule of set.rules) defs.push(...flattenDefs(checkRule(rule, ctx)));
  if (set.default) defs.push(...flattenDefs(checkRule(set.default, ctx)));
  const kind = set.kind;
  if (kind === 'function') {
    return {
      kind,
      params: combineParams(defs),
      result: closeType(unionOf(defs.map((d) => d.valueType ?? ANY))),
      type: FN,
    };
  }
  if (kind === 'set') {
    return {
      kind,
      params: null,
      result: null,
      type: { kind: 'set', of: closeType(unionOf(defs.map((d) => d.keyType ?? ANY))) },
    };
  }
  if (kind === 'object' || kind === 'ref') {
    return {
      kind,
      params: null,
      result: null,
      type: {
        kind: 'object',
        static: null,
        dynamic: {
          key: closeType(unionOf(defs.map((d) => d.keyType ?? ANY))),
          value: closeType(unionOf(defs.map((d) => d.valueType ?? ANY))),
        },
      },
    };
  }
  return {
    kind,
    params: null,
    result: null,
    type: closeType(unionOf(defs.map((d) => d.valueType ?? ANY))),
  };
}

/** A table entry's key for change detection: the closed types, compared by text. */
function entryKey(entry) {
  const params = entry.params ? entry.params.map((p) => typeKey(p)).join(',') : '';
  const result = entry.result ? typeKey(entry.result) : '';
  return `${typeKey(entry.type)}|${params}|${result}`;
}

/** Build the rule-type table for a program by fixed-point iteration. */
export function buildTable(program, rounds = 20) {
  const sets = ruleSetsInOrder(sortedModules(program.modules), program.tree);
  const table = new Map();
  for (const { node } of sets) {
    table.set(node, { kind: node.rules.kind, params: null, result: null, type: ANY });
  }
  for (let round = 0; round < rounds; round += 1) {
    let changed = false;
    const ctx = newCtx(program, table, 'silent');
    for (const { node } of sets) {
      const info = inferSet(node, ctx);
      if (entryKey(info) !== entryKey(table.get(node))) {
        table.set(node, info);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return table;
}
