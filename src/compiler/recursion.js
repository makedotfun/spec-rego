// L033-recursion: Recursion: rules and functions that depend on themselves, rego_recursion_error
// (DESIGN.md "Compile stages"), as OPA v1.23.0's checkRecursion over its rule graph: a node per
// rule definition (an else clause and a default rule are nodes of their own), an edge for every
// rule a `data` ref in the definition may select. A ref's variable terms are narrowed to the
// values the body ahead of it binds them to, so `some root in ["foo", "bar"]; data[root].r`
// depends on neither rule it cannot select. An edge a ref selects whatever its variable terms
// hold (a ground ref, a wildcard, a variable unbound where the ref stands) is static; a cycle
// through a dynamic edge is "may be recursive", and the error names the ref that closes it, the
// values its terms need, and where those values come from. Every rule on a cycle is reported,
// in source order; a static cycle is reported over a dynamic one.
//
// The seed's modules stage refuses the shortest cycles while it resolves names, before this
// stage can run, and without the narrowing above; the review below re-reads such a refusal with
// the whole graph, so a longer cycle, a fuller explanation, or no cycle at all is what stands.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { dynamicCause } from './recursion/cause.js';
import { buildGraph, dynamicEdgeOf, findCycle } from './recursion/graph.js';

// The body order OPA's graph is built on is the source order, before the safety stage
// reorders bodies. A stage failure ahead of safety is the one chance to snapshot it.
const bodyOrder = new WeakMap();

function snapshotBodies(program) {
  if (bodyOrder.has(program)) return;
  const bodies = new Map();
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let node = rule; node !== null && node !== undefined; node = node.else) {
        bodies.set(node, [...node.body]);
      }
    }
  }
  bodyOrder.set(program, bodies);
}

// Every recursion error of the program, in source order.
function recursionErrors(program) {
  const nodes = buildGraph(program, bodyOrder.get(program));
  const errors = [];
  for (const node of nodes) {
    let path = findCycle(node, false);
    if (path === null) continue;
    const dynamic = path.some((n, i) => i > 0 && dynamicEdgeOf(path[i - 1], n) !== undefined);
    let cause = '';
    if (dynamic) {
      const staticPath = findCycle(node, true);
      if (staticPath !== null) path = staticPath;
      else cause = dynamicCause(path);
    }
    const kind = cause === '' ? 'is recursive' : 'may be recursive';
    const cycle = path.map((n) => n.name).join(' -> ');
    errors.push({
      code: CODES.recursion,
      message: `rule ${node.name} ${kind}: ${cycle}${cause}`,
      moduleOrder: node.moduleOrder,
      line: node.line,
    });
  }
  errors.sort((a, b) => a.moduleOrder - b.moduleOrder || a.line - b.line);
  return errors.map(({ code, message }) => ({ code, message }));
}

/** checkRecursion(program): the `recursion` stage: every cycle of the rule graph reported. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const errors = recursionErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The seed's modules stage refuses a short cycle before this stage runs, without narrowing;
// read that refusal against the whole graph and report this leaf's errors instead, or let the
// program through when the graph holds no cycle.
onStageError((name, error, program) => {
  if (name !== 'safety' && name !== 'recursion' && name !== 'types') snapshotBodies(program);
  if (name !== 'modules' || error?.code !== CODES.recursion || program.tree === null) return false;
  const errors = recursionErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
  return true;
});
