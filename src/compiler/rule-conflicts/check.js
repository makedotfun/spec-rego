// L034-rule-conflicts: OPA v1.23.0's checkRuleConflicts (ast/compile.go) over the modules of a program. A pass over
// the rule tree finds the rules that a ground rule's extent holds, the functions in a rule's dynamic extent, rule
// kinds, arities and complete and partial rules mixed on one path, and several defaults; a pass over the package tree
// finds packages inside a ground rule. OPA records the errors as it meets them, up to its limit of ten, and reports
// them sorted by location, then by text.

import { CODES } from '../../core/errors.js';
import { compare, compareStrings } from '../../core/value.js';
import { writtenKey } from '../modules.js';
import {
  bareText, groundPrefix, hasPrefix, headParts, isGround, refCompare, refsOverlap, refText, ruleParts,
} from './refs.js';

const LIMIT = 10;

const fileOf = (index) => `module-${index}.rego`;

// A rule as the check reads it.
function entryOf(mod, index, rule) {
  const ref = ruleParts(mod, rule);
  const multi = rule.kind === 'set' || (rule.kind === 'ref' && rule.key != null && rule.value == null);
  return {
    ref, multi, file: fileOf(index), row: rule.line, isDefault: rule.default === true,
    arity: rule.args?.length ?? 0, ground: isGround(ref), headGround: isGround(headParts(rule)),
    loc: `${fileOf(index)}:${rule.line}`,
  };
}

const makeNode = (key) => ({ key, children: new Map(), rules: [], modules: [] });

function nodeAt(root, values) {
  let node = root;
  for (const value of values) {
    const k = writtenKey(value);
    if (!node.children.has(k)) node.children.set(k, makeNode(value));
    node = node.children.get(k);
  }
  return node;
}

/** The modules in file-name order, each with its index. */
function ordered(modules) {
  return modules.map((mod, index) => ({ mod, index })).sort((a, b) => compareStrings(fileOf(a.index), fileOf(b.index)));
}

// The rule tree: each rule at the ground prefix of its ref, in file-name order then source order; a package with no
// rules a node of its own.
function ruleTree(mods) {
  const root = makeNode(null);
  for (const { mod, index } of mods) {
    if (mod.rules.length === 0) nodeAt(root, mod.package.path.map((s) => s.value));
    for (const rule of mod.rules) {
      const entry = entryOf(mod, index, rule);
      nodeAt(root, groundPrefix(entry.ref).map((p) => p.value)).rules.push(entry);
    }
  }
  return root;
}

const sortedChildren = (node) => [...node.children.values()].sort((a, b) => compare(a.key, b.key));

function walk(node, visit) {
  if (visit(node)) return;
  for (const child of sortedChildren(node)) walk(child, visit);
}

// The rules under `node`'s children that `keep` takes, each kept only when no kept ref is a prefix of it, sorted by
// ref; null when none.
function flattenChildren(node, keep) {
  let set = [];
  for (const child of node.children.values()) {
    walk(child, (x) => {
      for (const r of x.rules.filter(keep)) {
        if (set.some((s) => hasPrefix(r.ref, s.ref))) continue;
        set = [r, ...set.filter((s) => !hasPrefix(s.ref, r.ref))];
      }
      return false;
    });
  }
  return set.length === 0 ? null : set.sort((a, b) => refCompare(a.ref, b.ref));
}

function extentConflicts(node) {
  if (node.children.size === 0) return null;
  const rules = node.rules;
  const conflicts = rules.some((r) => r.ground) ? flattenChildren(node, () => true) : null;
  if (conflicts !== null || !rules.some((r) => !r.ground)) return conflicts;
  return flattenChildren(node, (r) => r.arity > 0);
}

function mixedKindsOverlap(rules) {
  return rules.some((a, i) => rules.slice(i + 1).some((b) => a.multi !== b.multi && refsOverlap(a.ref, b.ref)));
}

function conflicting(rules) {
  const kinds = new Set(rules.map((r) => r.multi));
  const arities = new Set(rules.map((r) => r.arity));
  const complete = rules.filter((r) => !r.multi && r.headGround).length;
  const mvSet = rules.some((r) => r.multi && r.ground);
  const mvObject = rules.some((r) => r.multi && !r.ground);
  return (kinds.size > 1 && mixedKindsOverlap(rules)) || arities.size > 1
    || (complete >= 1 && complete < rules.length) || (mvSet && mvObject);
}

// The error of one rule tree node with rules, or null.
function nodeError(node, packageRow) {
  const rules = node.rules;
  const name = refText(rules[rules.length - 1].ref);
  const at = { file: rules[0].file, row: rules[0].row };
  const conflicts = extentConflicts(node);
  if (conflicts !== null) {
    const lines = conflicts.map((c) => `\n  rule ${refText(c.ref)} at ${c.loc}`).join('');
    return { ...at, message: `rule ${name} conflicts with:${lines}` };
  }
  if (conflicting(rules)) return { ...at, message: `conflicting rules ${name} found` };
  const defaults = rules.filter((r) => r.isDefault);
  if (defaults.length > 1) {
    const locs = defaults.map((r) => r.loc).join(', ');
    return { file: defaults[0].file, row: packageRow, message: `multiple default rules ${name} found at ${locs}` };
  }
  return null;
}

// OPA's packages: each module at the node of its package path.
function packageTree(mods) {
  const root = makeNode(null);
  for (const entry of mods) nodeAt(root, entry.mod.package.path.map((s) => s.value)).modules.push(entry);
  return root;
}

function packageErrors(mods, record) {
  const root = packageTree(mods);
  for (const { mod, index } of mods) {
    const home = nodeAt(root, mod.package.path.map((s) => s.value));
    for (const rule of mod.rules) {
      const head = headParts(rule);
      if (!isGround(head) || !head.every((p) => typeof p.value === 'string')) continue;
      const found = head.reduce((node, p) => node?.children.get(writtenKey(p.value)), home);
      for (const other of found?.modules ?? []) {
        if (other.mod === mod) continue;
        const pkg = `package ${bareText(other.mod.package.path.map((s) => ({ value: s.value })))}`;
        const message = `${pkg} conflicts with rule ${bareText(head)} defined at ${fileOf(index)}:${rule.line}`;
        if (!record({ file: fileOf(index), row: 0, message })) return;
      }
    }
  }
}

function byLocation(a, b) {
  return compareStrings(a.file, b.file) || Math.sign(a.row - b.row) || compareStrings(a.message, b.message);
}

/** Every rule conflict of `modules` (parsed, in the order given), as [{code, message}] in OPA's order; [] when none. */
export function findRuleConflicts(modules) {
  const mods = ordered(modules);
  const found = [];
  const record = (error) => {
    if (found.length >= LIMIT) return false;
    found.push(error);
    return true;
  };
  // A package is written above its rules: its location sorts before theirs in the same file.
  walk(ruleTree(mods), (node) => {
    if (node.rules.length === 0) return false;
    const error = nodeError(node, 0);
    return error !== null && !record(error);
  });
  packageErrors(mods, record);
  return found.sort(byLocation).map(({ message }) => ({ code: CODES.type, message }));
}
