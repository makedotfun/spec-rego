// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"): rules and functions that depend
// on themselves, as OPA v1.23.0's checkRuleRecursion reports them over its rule graph.
//
// The graph's nodes are the rule sets of the rule tree. A rule set depends on every rule set a `data` ref in
// its rules (head, arguments, key, value, body and `else` chains, the default rule included) may read: the
// set at the ref's path, every set under it (a ref that stops above rules reads their extent), and the set the
// ref extends past. A call of a function depends on the function's set. A ref segment that is no constant
// makes the edge a may-be edge, explained as OPA explains it (`data.test.p[x] refers to data.test.q if x is
// "a"`). A `with` target is replaced, not read, so it makes no edge; its replacement value is read and does.
//
// A cycle through a complete rule or a function is `rego_recursion_error`: `rule data.test.p is recursive:
// data.test.p -> data.test.q -> data.test.p`, or `may be recursive` when a cycle edge is a may-be edge. A
// cycle of partial rules alone (sets, objects, ref heads) is permitted, as OPA permits recursive partial
// rules; a cycle that reaches a complete rule or a function through partial rules is still that rule's
// recursion. Errors are reported for each complete or function set on a cycle, in file-name order of modules
// and source order of rules, the cycle found by depth-first search in edge order.

import { walk } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { KEYWORDS } from '../core/syntax.js';
import { refPathText, textOf } from '../core/text.js';
import { compareStrings, isNumber, keyOf } from '../core/value.js';
import { treeNodeAt } from './modules.js';

const IDENT_SEG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);

// The rule-tree key of a segment value: numbers by their text, as the tree is keyed (DESIGN.md "Rules").
const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));

// The ground prefix of a rule head ref: its leading constant segments' values.
function groundPrefix(ref) {
  const out = [];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

// The modules in file-name order, as OPA sorts them (`module-10.rego` before `module-2.rego`).
function orderedModules(modules) {
  return modules
    .map((mod, i) => ({ mod, name: `module-${i}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

// The rule sets of `program`, in file-name and source order: {node, path, rs, edges, byTarget}.
function ruleSets(program) {
  const sets = [];
  const seen = new Set();
  for (const mod of orderedModules(program.modules)) {
    const pkg = mod.package.path.map((seg) => seg.value);
    for (const rule of mod.rules) {
      const node = treeNodeAt(program.tree, [...pkg, rule.ref.head.name, ...groundPrefix(rule.ref)]);
      if (node?.rules && !seen.has(node)) {
        seen.add(node);
        sets.push({ node, path: node.path, rs: node.rules, edges: [], byTarget: new Map() });
      }
    }
  }
  return sets;
}

// Whether a cycle through this set is recursion: complete rules and functions may not be recursive.
function isStrict(rs) {
  const kinds = rs.kinds ?? new Set([rs.kind]);
  return kinds.has('complete') || kinds.has('function');
}

// Records an edge of `set` to `to`; a definite edge replaces a may-be edge to the same set.
function addEdge(set, to, may, explain) {
  const existing = set.byTarget.get(to);
  if (existing === undefined) {
    const edge = { to, may, explain };
    set.byTarget.set(to, edge);
    set.edges.push(edge);
  } else if (existing.may && !may) {
    existing.may = false;
    existing.explain = '';
  }
}

// A ref segment as OPA's ast.Ref String() writes it, for a may-be edge's explanation.
function segmentText(seg) {
  if (seg.kind === 'Var') return `[${seg.name}]`;
  if (seg.kind !== 'Scalar') return `[${seg.text}]`;
  if (typeof seg.value === 'string' && IDENT_SEG.test(seg.value) && !KEYWORD_SET.has(seg.value)) {
    return `.${seg.value}`;
  }
  return `[${textOf(seg.value)}]`;
}

const refText = (ref) => `data${ref.path.map(segmentText).join('')}`;

// How a ref's segments meet a set's path: null when a constant segment rules the set out, else the may-be
// bindings of its variable segments (empty when every shared segment is constant).
function refMatch(ref, path) {
  const bindings = [];
  let may = false;
  for (let i = 0; i < Math.min(ref.path.length, path.length); i += 1) {
    const seg = ref.path[i];
    if (seg.kind === 'Scalar' && segKey(seg.value) !== segKey(path[i])) return null;
    if (seg.kind !== 'Scalar') {
      may = true;
      if (seg.kind === 'Var') bindings.push(`${seg.name} is ${textOf(path[i])}`);
    }
  }
  return { may, bindings };
}

// The edges a `data` ref makes: every set at, under or above the ref's path that its segments may name.
function refEdges(ref, sets, set) {
  for (const target of sets) {
    const match = refMatch(ref, target.path);
    if (match === null) continue;
    const explain = match.may && match.bindings.length > 0
      ? ` (${refText(ref)} refers to ${refPathText(target.path)} if ${match.bindings.join(' and ')})`
      : '';
    addEdge(set, target.node, match.may, explain);
  }
}

// The edges of one rule of `set`: its `data` refs and function calls, `with` targets aside.
function collectEdges(rule, program, sets, set) {
  const targets = new Set();
  walk([rule], (node) => {
    for (const modifier of node.with ?? []) targets.add(modifier.target);
    if (node.kind === 'Call' && node.target?.kind === 'function') {
      const node2 = treeNodeAt(program.tree, node.target.path);
      if (node2?.rules) addEdge(set, node2, false, '');
    }
    if (node.kind === 'Ref' && node.head.kind === 'Var' && node.head.name === 'data' && !targets.has(node)) {
      refEdges(node, sets, set);
    }
  });
}

// A cycle from `start` back to `start` over `edgesOf`, as {cycle, edges}, or null: depth-first in edge
// order over an explicit stack, each entered node remembering the edge that reached it, so a closing edge
// rebuilds the cycle by walking those parents back to `start`.
function findCycle(start, edgesOf) {
  const reachedBy = new Map();
  const entered = new Set([start]);
  const nextEdge = new Map([[start, 0]]);
  const stack = [start];
  while (stack.length > 0) {
    const node = stack[stack.length - 1];
    const edges = edgesOf.get(node) ?? [];
    const at = nextEdge.get(node);
    if (at >= edges.length) {
      stack.pop();
      continue;
    }
    nextEdge.set(node, at + 1);
    const edge = edges[at];
    if (edge.to === start) {
      const chain = [];
      for (let cur = node; cur !== start; cur = reachedBy.get(cur).from) chain.unshift(reachedBy.get(cur).edge);
      return { cycle: [start, ...chain.map((e) => e.to), start], edges: [...chain, edge] };
    }
    if (entered.has(edge.to)) continue;
    entered.add(edge.to);
    reachedBy.set(edge.to, { from: node, edge });
    nextEdge.set(edge.to, 0);
    stack.push(edge.to);
  }
  return null;
}

/** The `recursion` stage: throws the rego_recursion_error of each complete rule or function on a cycle. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const sets = ruleSets(program);
  const byNode = new Map(sets.map((s) => [s.node, s]));
  for (const set of sets) {
    const rules = set.rs.default ? [...set.rs.rules, set.rs.default] : set.rs.rules;
    for (const rule of rules) collectEdges(rule, program, sets, set);
  }
  const edgesOf = new Map(sets.map((s) => [s.node, s.edges]));
  const errors = [];
  for (const set of sets) {
    if (!isStrict(set.rs)) continue;
    const found = findCycle(set.node, edgesOf);
    if (found === null) continue;
    const mayEdge = found.edges.find((e) => e.may);
    const kind = mayEdge !== undefined ? 'may be recursive' : 'is recursive';
    const chain = found.cycle.map((n) => refPathText(byNode.get(n).path)).join(' -> ');
    errors.push({
      code: CODES.recursion,
      message: `rule ${refPathText(set.path)} ${kind}: ${chain}${mayEdge?.explain ?? ''}`,
    });
  }
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The core this leaf lands over checks recursion inside its `modules` stage, refusing every short cycle,
// partial rules included, before the stages OPA runs first. When that stage fails with a recursion error,
// this stage's verdict stands in its place: its own error when a complete rule or function is recursive, and
// no error when the cycle is partial rules alone, which OPA permits.
onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.recursion || program.tree === null) return false;
  checkRecursion(program);
  return true;
});
