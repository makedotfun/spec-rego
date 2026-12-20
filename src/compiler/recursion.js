// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"): a rule or function that
// depends on itself, directly or through other rules, is `rego_recursion_error`, as OPA v1.23.0 reports
// it. The dependency graph's nodes are rule sets; a data ref in a rule is an edge to every rule set it
// may read (a dynamic segment makes the edge a may-be edge, explained in the message), and a call of a
// user function is an edge to that function. Every rule set on a cycle is reported, in reverse order of
// first appearance, each with a cycle through itself; a cycle through a may-be edge is "may be
// recursive", a definite cycle is preferred when a rule has both. A dynamic segment a local binding
// narrows to known values only edges to the rule sets those values can name.

import { walk } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { quote, refPathText, textOf } from '../core/text.js';
import { isNumber } from '../core/value.js';
import { treeNodeAt } from './modules.js';

// Modules in file-name order, as OPA sorts them (module-10.rego before module-2.rego).
function orderedModules(modules) {
  return modules
    .map((mod, index) => [mod, `module-${index}.rego`])
    .sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([mod]) => mod);
}

// The ground segments a rule head starts with, after its name.
function headPrefix(ref) {
  const out = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

// Every rule set of the program, in order of its first rule's appearance, with its rules.
function ruleSets(program) {
  const sets = [];
  const byNode = new Map();
  for (const mod of orderedModules(program.modules)) {
    const pkg = mod.package.path.map((seg) => seg.value);
    for (const rule of mod.rules) {
      const node = treeNodeAt(program.tree, [...pkg, ...headPrefix(rule.ref)]);
      if (node === undefined || node.rules === null) continue;
      let set = byNode.get(node);
      if (set === undefined) {
        set = { node, path: node.path, rules: [], edges: [] };
        byNode.set(node, set);
        sets.push(set);
      }
      set.rules.push(rule);
    }
  }
  return sets;
}

// The JS value of a ground literal term, or undefined when the term is not one.
function groundValue(term) {
  if (term.kind === 'Scalar') return term.value;
  if (term.kind === 'ArrayTerm') {
    const items = term.items.map(groundValue);
    return items.includes(undefined) ? undefined : items;
  }
  return undefined;
}

// Whether two segment values are the same segment: numbers by their exact text, as written.
function sameSegment(a, b) {
  if (isNumber(a) || isNumber(b)) return isNumber(a) && isNumber(b) && a.text === b.text;
  return a === b;
}

// The text of a segment value in a may-be explanation: a string quoted, a number as written.
function segmentText(value) {
  return isNumber(value) ? value.text : quote(value);
}

// The finite values a rule body binds a variable to, from `x := <literal>`, `x = <literal>` and
// `some x in [<literals>]`: a Map of name to {values, listed}, `listed` when the binding is membership
// of a written list, which the explanation names.
function localBindings(rule) {
  const bound = new Map();
  const note = (name, values, listed) => {
    if (!bound.has(name)) bound.set(name, { values, listed });
  };
  const listed = (name, domain) => {
    if (domain?.kind !== 'ArrayTerm') return;
    const values = domain.items.map(groundValue);
    if (!values.includes(undefined)) note(name, values, true);
  };
  const roots = [rule.key, rule.value, ...rule.body].filter((n) => n !== null && n !== undefined);
  walk(roots, (node) => {
    if (node.kind === 'SomeIn' && node.value?.kind === 'Var') listed(node.value.name, node.domain);
    if (node.kind !== 'Call') return;
    const [left, right] = node.args;
    if (left?.kind !== 'Var') return;
    if (node.target?.name === 'assign' || node.infix === '=') {
      const value = right === undefined ? undefined : groundValue(right);
      if (value !== undefined) note(left.name, [value], false);
    }
    if (node.target?.name === 'internal.member_2') listed(left.name, right);
  });
  return bound;
}

// How a dynamic segment reads in an explanation, and the values it is narrowed to (null: any value).
function dynamicSegment(seg, bindings) {
  if (seg.kind === 'Var') {
    const bound = bindings.get(seg.name);
    if (bound !== undefined) return { text: seg.name, values: bound.values, listed: bound.listed };
  }
  const value = groundValue(seg);
  if (value !== undefined) return { text: seg.text, values: [value], listed: false };
  return { text: seg.text, values: null, listed: false };
}

// The explanation of one may-be edge: the ref, the rule set it may name, and the segment values that
// would make it name that set (with the written list a variable is drawn from, when there is one).
function explain(ref, target, conditions) {
  const parts = conditions.map(({ text, value, listed, values }) => {
    const head = `${text} is ${segmentText(value)}`;
    return listed ? `${head} (${text} is one of [${values.map((v) => textOf(v)).join(', ')}])` : head;
  });
  return ` (${ref.text} refers to ${refPathText(target.path)} if ${parts.join(' and ')})`;
}

// The edge a data ref makes to `target`, or null when the ref cannot read that rule set: the ref's
// ground segments must agree with the target's path where they overlap, a dynamic segment that a
// binding narrows must be able to name the target's segment, and any other dynamic segment is a
// may-be condition. A ref that stops above the target, or runs past it, reads it whole.
function refEdge(ref, target, bindings) {
  const conditions = [];
  const overlap = Math.min(ref.path.length, target.path.length);
  for (let i = 0; i < overlap; i += 1) {
    const seg = ref.path[i];
    if (seg.kind === 'Scalar') {
      if (!sameSegment(seg.value, target.path[i])) return null;
      continue;
    }
    const dynamic = dynamicSegment(seg, bindings);
    if (dynamic.values !== null && !dynamic.values.some((v) => sameSegment(v, target.path[i]))) return null;
    conditions.push({ ...dynamic, value: target.path[i] });
  }
  const may = conditions.length > 0;
  return { to: target, may, why: may ? explain(ref, target, conditions) : '' };
}

// Adds `edge` to `set`'s edges, keeping a definite edge over a may-be one to the same rule set.
function addEdge(set, edge) {
  const prev = set.edges.find((e) => e.to === edge.to);
  if (prev === undefined) set.edges.push(edge);
  else if (prev.may && !edge.may) Object.assign(prev, edge);
}

// The rule set at a function target's path, by matching path segments.
function setAtPath(sets, path) {
  return sets.find(
    (set) => set.path.length === path.length && set.path.every((seg, i) => sameSegment(seg, path[i])),
  );
}

// Every dependency edge of one rule: the data refs it reads and the user functions it calls. A `with`
// target is a replacement, not a read, so only its value counts.
function ruleEdges(set, rule, sets) {
  const bindings = localBindings(rule);
  const roots = [...rule.ref.path, ...(rule.args ?? []), rule.key, rule.value, ...rule.body]
    .filter((n) => n !== null && n !== undefined);
  const replaced = new Set();
  walk(roots, (node) => {
    for (const mod of node.with ?? []) replaced.add(mod.target);
  });
  walk(roots, (node) => {
    if (replaced.has(node)) return false;
    if (node.kind === 'Call' && node.target?.kind === 'function') {
      const target = setAtPath(sets, node.target.path);
      if (target !== undefined) addEdge(set, { to: target, may: false, why: '' });
    }
    if (node.kind === 'Ref' && node.head.kind === 'Var' && node.head.name === 'data') {
      for (const target of sets) {
        const edge = refEdge(node, target, bindings);
        if (edge !== null) addEdge(set, edge);
      }
    }
    return undefined;
  });
  if (rule.else) ruleEdges(set, rule.else, sets);
}

// A cycle through `start` following only edges `allow` accepts, as {sets, edges} closing back to
// `start`, or null. Depth-first in edge order, definite edges first.
function cycleThrough(start, allow) {
  const path = [start];
  const via = [];
  const onPath = new Set([start]);
  const done = new Set();
  const visit = (set) => {
    const edges = set.edges.filter(allow).sort((a, b) => Number(a.may) - Number(b.may));
    for (const edge of edges) {
      if (edge.to === start) return [...via, edge];
      if (onPath.has(edge.to) || done.has(edge.to)) continue;
      path.push(edge.to);
      via.push(edge);
      onPath.add(edge.to);
      const found = visit(edge.to);
      if (found !== null) return found;
      path.pop();
      via.pop();
      onPath.delete(edge.to);
    }
    done.add(set);
    return null;
  };
  const edges = visit(start);
  return edges === null ? null : { sets: [...path], edges };
}

// The recursion error of one cyclic rule set: a definite cycle when one exists, else a may-be cycle
// with the first may-be edge's explanation.
function cycleError(set) {
  const found = cycleThrough(set, (edge) => !edge.may) ?? cycleThrough(set, () => true);
  if (found === null) return null;
  const mayEdge = found.edges.find((edge) => edge.may);
  const kind = mayEdge === undefined ? 'is recursive' : 'may be recursive';
  const chain = [...found.sets, set].map((s) => refPathText(s.path)).join(' -> ');
  return {
    code: CODES.recursion,
    message: `rule ${refPathText(set.path)} ${kind}: ${chain}${mayEdge?.why ?? ''}`,
  };
}

/** The `recursion` stage: every rule set that depends on itself, reported in reverse appearance order. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const sets = ruleSets(program);
  for (const set of sets) for (const rule of set.rules) ruleEdges(set, rule, sets);
  const errors = sets.map(cycleError).filter((e) => e !== null).reverse();
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The modules stage's reduced check reports a short cycle before the stages OPA runs first; with this
// leaf landed the cycle is this stage's to report, after safety, in full.
onStageError((stage, error) => stage === 'modules' && error?.code === CODES.recursion);
