// L033-recursion: Recursion: rules and functions that depend on themselves, rego_recursion_error
// (DESIGN.md "Compile stages" and "Errors"). The `recursion` stage builds the dependency graph of
// the rule sets the modules stage put in the tree -- a set depends on every set a `data` ref in
// one of its definitions may read, a function call's ref included -- and refuses the program when
// a set can reach itself, in OPA v1.23.0's words: `rule data.test.p is recursive: data.test.p ->
// data.test.q -> data.test.p`, or `may be recursive` with the ref that only may read the set
// explained, `(data.test[x] refers to data.test.p if x is "p")`. A function is a rule of the
// graph like any other, so a recursive function is named the same way. The first cycle found, in
// the order the rule sets are first defined (modules in file-name order, then source order), is
// the one reported; a case compares the first error OPA reports.
//
// The modules stage already refuses the shortest cycles (a set reading itself, two sets reading
// each other) before this stage runs, because the landed leaves' cases need that much; what
// reaches here is every longer cycle, and this stage's graph reads a definition the same way, so
// the cycle it names is the one that stage would have named without its length limit.

import { walk } from '../core/ast-walk.js';
import { CODES, RegoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { nodeAt } from '../core/rule-tree.js';
import { refPathText } from '../core/text.js';
import { compareStrings, isNumber, keyOf } from '../core/value.js';

// The key a path segment is matched by: a number by its text as written, anything else by value.
const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));

// A segment's text in a may-be explanation: a number as written, a string quoted, the rest as JSON.
const segText = (v) => (isNumber(v) ? v.text : JSON.stringify(v));

// The modules in file-name order (`module-10.rego` before `module-2.rego`), as the modules stage
// reads them: that order decides which definition, and so which rule set, comes first.
function orderedModules(program) {
  return program.modules
    .map((mod, index) => [mod, `module-${index}.rego`])
    .sort((a, b) => compareStrings(a[1], b[1]))
    .map(([mod]) => mod);
}

// Where a rule sits in the tree: its package's path, its name, then the ground prefix of its head
// ref (`p.q[x] := v` in package a.b sits at a.b.p.q).
function rulePath(mod, rule) {
  const path = [...mod.package.path.map((seg) => seg.value), rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
}

// Every rule set of the tree, in the order a definition of it first appears, each with the edges
// collectEdges fills in. `byNode` finds a set from its tree node.
function ruleSets(program, ordered) {
  const sets = [];
  const byNode = new Map();
  for (const mod of ordered) {
    for (const rule of mod.rules) {
      const node = nodeAt(program.tree, rulePath(mod, rule));
      if (node?.rules && !byNode.has(node)) {
        const set = { node, path: node.path, edges: [] };
        byNode.set(node, set);
        sets.push(set);
      }
    }
  }
  return { sets, byNode };
}

// The parts of a definition a dependency can hide in, in reading order: the head ref's segments,
// the key, the value and the body, then the else chain's the same. The argument patterns are not
// read: they match a call's arguments, they do not read a document.
function definitionRoots(rule, roots) {
  roots.push(...rule.ref.path);
  if (rule.key) roots.push(rule.key);
  if (rule.value) roots.push(rule.value);
  roots.push(...rule.body);
  if (rule.else) definitionRoots(rule.else, roots);
  return roots;
}

// Whether the data ref `ref` may read the set at `target`, and if the reading is only possible
// for some values of the ref's variable segments, the explanation of that. A ref reads a set at
// or under its own path, and a set whose path it extends past (`data.test.p.q` reads the set at
// data.test.p, `data.test` reads every set under it). A segment that is not a constant matches
// any one segment and makes the edge a may-be edge; a variable segment is explained, any other
// term is not. Null when a constant segment disagrees.
function readingOf(ref, target) {
  const shared = Math.min(ref.path.length, target.length);
  let may = false;
  const bindings = [];
  for (let i = 0; i < shared; i++) {
    const seg = ref.path[i];
    if (seg.kind === 'Scalar') {
      if (segKey(seg.value) !== segKey(target[i])) return null;
    } else {
      may = true;
      if (seg.kind === 'Var') bindings.push(`${seg.name} is ${segText(target[i])}`);
    }
  }
  const explain = may && bindings.length > 0
    ? ` (${ref.text} refers to ${refPathText(target)} if ${bindings.join(' and ')})`
    : '';
  return { may, explain };
}

// One edge of `set` for every set a data ref under `roots` may read, in the order the refs are
// met and, within one ref, the order of the sets. A `with` target is replaced, not read, so its
// ref makes no edge; the replacement value does. An edge to a set already reached stands as
// first met, unless a later ref reads that set for certain: then it is no may-be edge.
function collectEdges(roots, sets, set) {
  const replaced = new Set();
  walk(roots, (node) => {
    for (const mod of node.with ?? []) replaced.add(mod.target);
  });
  walk(roots, (node) => {
    if (replaced.has(node)) return false;
    if (node.kind !== 'Ref' || node.head.kind !== 'Var' || node.head.name !== 'data') return true;
    for (const target of sets) {
      const reading = readingOf(node, target.path);
      if (reading === null) continue;
      const edge = set.edges.find((e) => e.to === target);
      if (edge === undefined) set.edges.push({ to: target, ...reading });
      else if (edge.may && !reading.may) Object.assign(edge, reading);
    }
    return true;
  });
}

// The first cycle through `start` a depth-first walk of the edges finds, as the sets of the cycle
// (start at both ends) with the edge taken at each step, or null. A set whose edges are walked
// without reaching start again is safe and not walked twice for this start.
function cycleThrough(start) {
  const path = [start];
  const taken = [];
  const onPath = new Set([start]);
  const safe = new Set();
  const stack = [{ set: start, next: 0 }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.next >= frame.set.edges.length) {
      stack.pop();
      safe.add(frame.set);
      if (frame.set !== start) {
        path.pop();
        taken.pop();
        onPath.delete(frame.set);
      }
      continue;
    }
    const edge = frame.set.edges[frame.next];
    frame.next += 1;
    if (edge.to === start) return { cycle: [...path, start], edges: [...taken, edge] };
    if (onPath.has(edge.to) || safe.has(edge.to)) continue;
    path.push(edge.to);
    taken.push(edge);
    onPath.add(edge.to);
    stack.push({ set: edge.to, next: 0 });
  }
  return null;
}

/** checkRecursion(program): the `recursion` stage: the first cycle of the rule graph reported. */
export function checkRecursion(program) {
  if (!program.tree) return;
  const ordered = orderedModules(program);
  const { sets, byNode } = ruleSets(program, ordered);
  for (const mod of ordered) {
    for (const rule of mod.rules) {
      const set = byNode.get(nodeAt(program.tree, rulePath(mod, rule)));
      if (set !== undefined) collectEdges(definitionRoots(rule, []), sets, set);
    }
  }
  for (const set of sets) {
    const found = cycleThrough(set);
    if (found === null) continue;
    const mayEdge = found.edges.find((edge) => edge.may);
    const kind = mayEdge === undefined ? 'is recursive' : 'may be recursive';
    const explain = mayEdge === undefined ? '' : mayEdge.explain;
    const cycle = found.cycle.map((s) => refPathText(s.path)).join(' -> ');
    throw new RegoError([{
      code: CODES.recursion,
      message: `rule ${refPathText(set.path)} ${kind}: ${cycle}${explain}`,
    }]);
  }
}

defineStage('recursion', checkRecursion);
