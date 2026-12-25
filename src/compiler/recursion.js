// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"): rules and functions
// that depend on themselves, directly or through other rules, reported as OPA v1.23.0's
// checkRecursion reports them -- one `rego_recursion_error` per rule on a cycle, in definition
// order, `rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p`, or
// `may be recursive` with the dynamic ref that may close the cycle explained in parentheses.
// The graph itself (nodes, edges, narrowing of dynamic segments) is recursion/graph.js.
//
// The modules stage carries a reduced short-cycle check for the leaves before this one; where it
// fires, this stage's verdict replaces it -- its labels for general refs are this stage's to
// write, and a cycle it sees through a narrowed dynamic segment is none of OPA's.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage, stageOf } from '../core/registry.js';
import { buildEdges, buildNodes, findCycle } from './recursion/graph.js';

function cycleError(start, found) {
  const may = found.edges.find((edge) => edge.kind === 'may');
  const chain = found.cycle.map((node) => node.label).join(' -> ');
  if (may === undefined) return `rule ${start.label} is recursive: ${chain}`;
  const owner = may.owner === start ? '' : ` in ${may.owner.label}`;
  const target = may.to.label;
  return `rule ${start.label} may be recursive: ${chain} (${may.refText}${owner} refers to ${target} if ${may.explain})`;
}

/** Every recursion error of the program's modules, in OPA's order. */
export function recursionErrors(program) {
  const nodes = buildNodes(program.modules);
  buildEdges(nodes);
  const errors = [];
  for (const node of nodes) {
    const found = findCycle(node);
    if (found !== null) errors.push({ code: CODES.recursion, message: cycleError(node, found) });
  }
  return errors;
}

/** checkRecursion(program): the `recursion` stage. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const errors = recursionErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The modules stage's reduced check stops at self and mutual cycles and cannot narrow a dynamic
// segment; answer for it with this stage's full verdict.
onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.recursion) return false;
  if (program.tree === null || program.tree === undefined) return false;
  // Declarations run before recursion in OPA's order; their errors stand first, an unused
  // declaration's aside: OPA reports the recursion before that one.
  try {
    stageOf('declarations')?.(program);
  } catch (ours) {
    if (!(ours.errors ?? []).every((e) => /^declared var .* unused$/.test(e.message))) throw ours;
  }
  const errors = recursionErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
  return true;
});
