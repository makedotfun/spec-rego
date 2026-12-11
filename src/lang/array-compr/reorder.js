// Bodies in safety order (DESIGN.md "Compile stages": a body runs in source order until L031-safety lands).
// OPA evaluates a body reordered so every variable is bound before it is read, so a comprehension reads a
// captured variable bound by a literal written after it (`a = [y | y = x]; x = 3` is [3]). This leaf reorders
// the bodies of comprehension scopes whose source order is not already a safe order, into the order the safety
// fixed point joins them — the order OPA's reordering reaches. A body already in a safe order is left as
// written, so nothing that evaluates correctly in source order moves.

import { analyzeBody, capturedIn, joinsOrder, literalSafety, outsideVarsOf, termSafety } from './safety.js';
import { headSafety, ruleScope, walkLiteral } from './scopes.js';
import { declarationsOf } from './vars.js';
import { comprehensionsIn, containsComprehension, headTermsOf } from './kinds.js';

function sourceOrder(body) {
  return [...body].sort((a, b) => ((a.loc?.row ?? 0) - (b.loc?.row ?? 0)) || ((a.loc?.col ?? 0) - (b.loc?.col ?? 0)));
}

function reorderBody(body, scope, initial) {
  const ordered = sourceOrder(body);
  scope.captureBound = new Set(initial);
  for (const literal of ordered) for (const name of declarationsOf(literal)) scope.captureBound.add(name);
  let produced = new Set(initial);
  let sourceSafe = true;
  for (const literal of ordered) {
    const safety = literalSafety(literal, produced, scope);
    if (!joinsOrder(safety, produced, scope.captureBound)) {
      sourceSafe = false;
      break;
    }
    produced = safety.produced;
  }
  if (sourceSafe) return ordered;
  produced = new Set(initial);
  const out = [];
  let remaining = ordered;
  for (let progress = true; progress && remaining.length > 0;) {
    progress = false;
    const left = [];
    for (const literal of remaining) {
      const safety = literalSafety(literal, produced, scope);
      if (joinsOrder(safety, produced, scope.captureBound)) {
        out.push(literal);
        produced = safety.produced;
        progress = true;
      } else left.push(literal);
    }
    remaining = left;
  }
  return [...out, ...remaining];
}

function reorderComprehension(node, scope, producedFinal) {
  const outside = outsideVarsOf(node, scope);
  const captured = capturedIn(node, scope);
  const inner = { outsideVars: outside, scopeNodes: [...headTermsOf(node), ...node.body], tree: scope.tree };
  const initial = new Set([...captured].filter((name) => producedFinal.has(name)));
  node.body = reorderBody(node.body, inner, initial);
  const produced = new Set(analyzeBody(node.body, inner, initial).produced);
  const required = [];
  inner.bindRefSegs = true;
  for (const head of headTermsOf(node)) termSafety(head, produced, required, inner);
  inner.bindRefSegs = false;
  for (const nested of comprehensionsIn(headTermsOf(node))) reorderComprehension(nested, inner, produced);
  reorderNested(node.body, inner, initial);
}

function reorderTerms(terms, scope, producedFinal) {
  for (const node of comprehensionsIn(terms)) reorderComprehension(node, scope, producedFinal);
  return null;
}

function reorderNested(body, scope, initial) {
  const analysis = analyzeBody(body, scope, initial);
  for (const literal of body) {
    walkLiteral(literal, scope, analysis.produced, {
      terms: reorderTerms,
      body: (inner, innerScope, innerInitial) => {
        const reordered = reorderBody(inner, innerScope, innerInitial);
        reorderNested(reordered, innerScope, innerInitial);
        return { body: reordered, bad: null };
      },
    });
  }
}

function reorderRule(rule, tree) {
  const { scope, initial, headTerms } = ruleScope(rule, tree);
  rule.body = reorderBody(rule.body, scope, initial);
  const { produced } = headSafety(rule, scope, analyzeBody(rule.body, scope, initial).produced);
  reorderTerms(headTerms, scope, produced);
  reorderNested(rule.body, scope, initial);
}

/** Every comprehension scope's body of `program` in safety order. */
export function reorderProgram(program) {
  const { tree } = program;
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let link = rule; link !== null; link = link.else) {
        const nodes = [...(link.args ?? []), ...link.ref.path, link.key, link.value, ...link.body];
        if (containsComprehension(nodes)) reorderRule(link, tree);
      }
    }
  }
  if (containsComprehension(program.query)) {
    const scope = { outsideVars: new Set(), scopeNodes: program.query, tree };
    program.query = reorderBody(program.query, scope, new Set());
    reorderNested(program.query, scope, new Set());
  }
}
