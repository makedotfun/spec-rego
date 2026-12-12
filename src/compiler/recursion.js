// L033-recursion: rules and functions that depend on themselves, rego_recursion_error. The `recursion`
// stage reports every rule definition on a cycle of the dependency graph, in rule-tree order, as OPA
// v1.23.0's checkRecursion does: a cycle through a ref's variable term is only a possible one, and the
// error says what the variable would have to hold to close it. The seed's modules stage already reports
// the first short cycle it finds; a review of that failure replaces its one error with the full list.

import { onStageError } from '../core/compile.js';
import { CODES, RegoError, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { dynamicCause, dynamicCauseOf } from './recursion/cause.js';
import { buildGraph, hasCycle, reportOrder, ruleNodes, selfPath } from './recursion/graph.js';

function recursionErrors(program) {
  const nodes = buildGraph(ruleNodes(program));
  if (!hasCycle(nodes)) return [];
  const errors = [];
  for (const node of reportOrder(nodes)) {
    let path = selfPath(node, () => true);
    if (path === null) continue;
    let kind = 'is recursive';
    let cause = '';
    const dynamic = path.some((from, i) => i > 0 && dynamicCauseOf(path[i - 1], from) !== null);
    if (dynamic) {
      // The first cycle found may pass through a variable term ahead of an outright one.
      const outright = selfPath(node, (from, to) => dynamicCauseOf(from, to) === null);
      if (outright !== null) {
        path = outright;
      } else {
        kind = 'may be recursive';
        cause = dynamicCause(path);
      }
    }
    errors.push({
      code: CODES.recursion,
      message: `rule ${node.text} ${kind}: ${path.map((n) => n.text).join(' -> ')}${cause}`,
    });
  }
  return errors;
}

// checkRecursion(program): the `recursion` stage: every cycle of the rule graph reported.
export function checkRecursion(program) {
  const errors = recursionErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The seed's modules stage stops at the first cycle of fewer than three rule sets. When it fails that
// way, the full list OPA reports stands in its place; any other failure is left as it is.
onStageError((name, error, program) => {
  if (name !== 'modules' || !(error instanceof RegoError)) return false;
  if (!error.errors.some((e) => e.code === CODES.recursion)) return false;
  const errors = recursionErrors(program);
  if (errors.length === 0) return false;
  throw compileErrors(errors);
});
