// L034-rule-conflicts: Rule conflicts at compile time (DESIGN.md "Compile stages" and "Leaves").
//
// OPA v1.23.0's checkRuleConflicts refuses, with rego_type_error `conflicting rules <ref> found`, every rule
// set that cannot be one document or one function:
//
//   - rule kinds mixed on one path: a complete rule, a `contains` set, a partial object and a function are
//     four different shapes for the value at a path, and no two of them may define it (a `default`, itself
//     complete or a function, counts as its kind, so a default beside a set or an object conflicts too);
//   - several `default` definitions of one rule or function, whatever values they give;
//   - function definitions of differing arity, the default's arity included;
//   - a complete, set or function rule set with rules or a package below it: `p := 1` beside `p.q := 2`, or
//     beside `package test.p`, makes data.test.p both a value and a document holding q. A partial object
//     (and a general ref head) is the exception: it builds an object entry by entry, so ground entries
//     below it, `p[k] := 1` beside `p.q := 2`, merge into the same object.
//
// What it does not refuse: several definitions of one kind (a complete rule defined twice by `:=` is
// eval_conflict_error when both give values, as DESIGN.md notes), one default beside definitions of its
// own kind and arity, and entries below a partial object.
//
// The modules stage already reports mixed kinds while it builds the tree (L004's stopgap for this stage);
// this stage reports the rest, in the order the conflicting definitions first appear, modules in file-name
// order as OPA sorts them. The core also runs later checks (undefined functions, safety, recursion, types)
// inside that stage, so a refusal from one of those is reviewed here first: OPA runs this stage before
// them, and a conflict in such a program is OPA's error, not theirs.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { isNumber, keyOf } from '../core/value.js';

// The kinds whose value is an object built entry by entry, so rules below them merge instead of conflict.
const OBJECT_LIKE = new Set(['object', 'ref']);

// The tree child map key for a segment value, as the modules stage writes it: numbers by their text.
const segKey = (value) => (isNumber(value) ? `n:${value.text}` : keyOf(value));

// The nodes on the way to `path` in `tree`, root first, stopping where the tree does.
function nodesAlong(tree, path) {
  const nodes = [tree];
  let node = tree;
  for (const seg of path) {
    node = node.children.get(segKey(seg));
    if (node === undefined) break;
    nodes.push(node);
  }
  return nodes;
}

// The ground segments of a rule head's ref: where its rule set sits below the rule's name.
function groundPrefix(ref) {
  const stop = ref.path.findIndex((seg) => seg.kind !== 'Scalar');
  return (stop === -1 ? ref.path : ref.path.slice(0, stop)).map((seg) => seg.value);
}

// Whether any rule set sits at or below `node`. An empty package below a rule is no document at all.
function holdsRules(node) {
  if (node.rules !== null) return true;
  for (const child of node.children.values()) {
    if (holdsRules(child)) return true;
  }
  return false;
}

// The ref OPA names for a conflicting rule set: its path, and for a partial object the variable key of
// its first object definition, as in `conflicting rules data.test.p[k] found`.
function conflictRef(ruleSet) {
  const text = refPathText(ruleSet.path);
  if (!ruleSet.kinds.has('object')) return text;
  const keyed = ruleSet.rules
    .map((rule) => rule.ref.path.find((seg) => seg.kind === 'Var'))
    .find((seg) => seg !== undefined);
  return keyed === undefined ? text : `${text}[${keyed.name}]`;
}

// The arity of every function definition of `ruleSet`, its default included.
function aritiesOf(ruleSet) {
  const arities = new Set();
  for (const rule of [...ruleSet.rules, ...ruleSet.defaults]) {
    if (rule.args !== null) arities.add(rule.args.length);
  }
  return arities;
}

// Whether the rule set at `node` conflicts, in any of the four ways above.
function conflictsAt(node) {
  const ruleSet = node.rules;
  if (ruleSet === null) return false;
  if (ruleSet.kinds.size > 1) return true;
  if (ruleSet.defaults.length > 1) return true;
  if (aritiesOf(ruleSet).size > 1) return true;
  if (OBJECT_LIKE.has(ruleSet.kind)) return false;
  for (const child of node.children.values()) {
    if (holdsRules(child)) return true;
  }
  return false;
}

// The modules in file-name order (module-10.rego before module-2.rego), as OPA sorts them.
function orderedModules(modules) {
  const order = modules.map((_, idx) => idx);
  order.sort((a, b) => (`module-${a}.rego` < `module-${b}.rego` ? -1 : 1));
  return order.map((idx) => modules[idx]);
}

/**
 * checkRuleConflicts(program): the `conflicts` stage. Every conflicting rule set is reported, in the
 * order its first definition (or the first definition below it) appears; a program with none passes.
 */
export function checkRuleConflicts(program) {
  if (program.tree === null || program.tree === undefined) return;
  const errors = [];
  const checked = new Set();
  for (const mod of orderedModules(program.modules)) {
    const pkgPath = mod.package.path.map((seg) => seg.value);
    for (const rule of mod.rules) {
      const path = [...pkgPath, rule.ref.head.name, ...groundPrefix(rule.ref)];
      for (const node of nodesAlong(program.tree, path)) {
        if (checked.has(node)) continue;
        checked.add(node);
        if (conflictsAt(node)) {
          errors.push({ code: CODES.type, message: `conflicting rules ${conflictRef(node.rules)} found` });
        }
      }
    }
  }
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('conflicts', checkRuleConflicts);

// A refusal by a check OPA runs after this stage (undefined functions, safety, recursion, types), which
// the core runs inside the modules stage: a conflict in the program is reported instead. A conflicting
// rules refusal of the modules stage itself, and every earlier refusal (shadowed names, declarations),
// stands as it is.
const LATER = new Set([CODES.type, CODES.unsafeVar, CODES.recursion]);

onStageError((name, error, program) => {
  const later = name === 'modules' && LATER.has(error?.code) && program.tree !== null;
  if (later && !error.message.startsWith('conflicting rules ')) checkRuleConflicts(program);
  return false;
});
