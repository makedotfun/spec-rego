// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"): a rule set that
// depends on itself, directly or through any number of other rule sets, is OPA's
// rego_recursion_error, reported whether or not the query ever demands the rule. The dependency
// graph is the one the modules stage already reads for the short cycles it refuses early: an edge
// from a rule set to every rule set a `data` ref in its rules may read (a set at or under the
// ref's path, or the set the ref extends past), a variable segment making the edge a may-be edge
// explained as OPA explains it. This stage reports a cycle of any length through the first rule
// set, in module file-name then source order, that lies on one.

import { walk } from '../core/ast-walk.js';
import { CODES, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { compareStrings, isNumber } from '../core/value.js';
import { groundPrefix, nodeAt, ruleSetsInOrder, segKey } from './modules/safety.js';

// The modules in file-name order, as OPA sorts them (`module-10.rego` before `module-2.rego`).
function orderedModules(modules) {
  return modules
    .map((mod, index) => ({ mod, file: `module-${index}.rego` }))
    .sort((a, b) => compareStrings(a.file, b.file))
    .map(({ mod }) => mod);
}

const segText = (v) => (isNumber(v) ? v.text : JSON.stringify(v));

// The edges one `data` ref adds to `out`: to every rule set it may read. A ground segment must
// match the set's segment as written; any other segment may match it, and a variable one is
// named in the explanation (`data[x].p refers to data.test.p if x is "test"`).
function refEdges(ref, sets, out) {
  for (const s of sets) {
    const n = Math.min(ref.path.length, s.path.length);
    let may = false;
    let matches = true;
    const bindings = [];
    for (let i = 0; i < n; i += 1) {
      const seg = ref.path[i];
      if (seg.kind === 'Scalar') {
        if (segKey(seg.value) !== segKey(s.path[i])) {
          matches = false;
          break;
        }
      } else {
        may = true;
        if (seg.kind === 'Var') bindings.push(`${seg.name} is ${segText(s.path[i])}`);
      }
    }
    if (!matches) continue;
    const explain = may && bindings.length > 0
      ? ` (${ref.text} refers to ${refPathText(s.path)} if ${bindings.join(' and ')})`
      : '';
    const existing = out.find((e) => e.to === s.node);
    if (existing === undefined) out.push({ to: s.node, may, explain });
    else if (existing.may && !may) {
      existing.may = false;
      existing.explain = '';
    }
  }
}

// The `data` refs a rule reads: in its head segments, key, value and body, and its `else` chain.
// A function's argument patterns and a `with` modifier's target are not reads of the document.
function collectEdges(rule, sets, out) {
  const skipped = new Set();
  for (let r = rule; r !== null && r !== undefined; r = r.else) {
    walk(r.args ?? [], (node) => skipped.add(node));
  }
  walk([rule], (node) => {
    for (const modifier of node.with ?? []) skipped.add(modifier.target);
  });
  walk([rule], (node) => {
    if (skipped.has(node)) return false;
    if (node.kind === 'Ref' && node.head.kind === 'Var' && node.head.name === 'data') {
      refEdges(node, sets, out);
    }
    return true;
  });
}

// A cycle through `start` in the graph `edgesOf` (node -> [{to, may, explain}]), as
// {cycle: [start, ..., start], edges}, or null. Depth-first in edge order, as the modules
// stage's own short-cycle search walks it, so a short cycle is reported in the same words.
function findCycle(start, edgesOf) {
  const path = [start];
  const via = [];
  const onPath = new Set([start]);
  const safe = new Set();
  const frames = [{ node: start, idx: 0 }];
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    const edges = edgesOf.get(frame.node) ?? [];
    if (frame.idx >= edges.length) {
      frames.pop();
      safe.add(frame.node);
      if (frame.node !== start) {
        path.pop();
        via.pop();
        onPath.delete(frame.node);
      }
      continue;
    }
    const edge = edges[frame.idx];
    frame.idx += 1;
    if (edge.to === start) return { cycle: [...path, start], edges: [...via, edge] };
    if (onPath.has(edge.to) || safe.has(edge.to)) continue;
    path.push(edge.to);
    via.push(edge);
    onPath.add(edge.to);
    frames.push({ node: edge.to, idx: 0 });
  }
  return null;
}

/** The `recursion` stage over `program`: throws the rego_recursion_error of the first cycle. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const ordered = orderedModules(program.modules);
  const sets = ruleSetsInOrder(ordered, program.tree);
  const byNode = new Map(sets.map((s) => [s.node, s]));
  const edgesOf = new Map(sets.map((s) => [s.node, []]));
  for (const mod of ordered) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      const headPath = [rule.ref.head.name, ...groundPrefix(rule.ref)];
      const node = nodeAt(program.tree, [...pkg, ...headPath]);
      const set = node === undefined ? undefined : byNode.get(node);
      if (set !== undefined) collectEdges(rule, sets, edgesOf.get(set.node));
    }
  }
  for (const s of sets) {
    const found = findCycle(s.node, edgesOf);
    if (found === null) continue;
    const mayEdge = found.edges.find((e) => e.may);
    const kind = mayEdge === undefined ? 'is recursive' : 'may be recursive';
    const chain = found.cycle.map((n) => refPathText(byNode.get(n).path)).join(' -> ');
    throw regoError(
      CODES.recursion,
      `rule ${refPathText(s.path)} ${kind}: ${chain}${mayEdge?.explain ?? ''}`,
    );
  }
}

defineStage('recursion', checkRecursion);
