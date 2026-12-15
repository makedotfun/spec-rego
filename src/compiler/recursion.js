// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"), as OPA v1.23.0's
// checkRuleRecursion reports it. The graph's nodes are the rules themselves (a default rule is no node: it
// can hold no ref or call), in file-name then rule order; an edge runs from a rule to every rule a data ref
// or a function call in its head, body or else chain may read: a ref meets a rule whose path it extends, is
// extended by, or matches up to a variable segment, and that last meeting is a may-be edge, explained as OPA
// explains it. Every rule a cycle returns to is reported, in rule order, with the cycle a depth-first walk
// from it finds first. The core this leaf lands over reports only short cycles, and inside its `modules`
// stage; that refusal is suppressed here so this stage, after safety and before types, is the one that speaks.

import { walk } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { headLocals } from '../core/head-locals.js';
import { defineStage } from '../core/registry.js';
import { refPathText, textOf } from '../core/text.js';
import { compareStrings, isNumber, keyOf } from '../core/value.js';

// The modules in the order OPA reads their files, module-<i>.rego by name.
const inFileOrder = (modules) => modules
  .map((module, i) => [`module-${i}.rego`, module])
  .sort((a, b) => compareStrings(a[0], b[0]))
  .map(([, module]) => module);

// A rule's place and name: `path`, the data path of the node it sits at (package, name, then the head's
// constant segments up to the first variable), and `name`, its whole ref under data as OPA writes it,
// variables by name and a replaced head segment by its local.
function placeOf(module, rule, locals) {
  const base = [...module.package.path.map((seg) => seg.value), rule.ref.head.name];
  const tail = rule.ref.path.map((seg) => {
    if (seg.kind === 'Scalar') return refPathText([seg.value]).slice(4);
    return `[${seg.kind === 'Var' ? seg.name : locals.get(seg) ?? seg.text ?? textOf(seg.value)}]`;
  });
  const constants = [];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    constants.push(seg.value);
  }
  return { path: [...base, ...constants], name: refPathText(base) + tail.join('') };
}

const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));
const segText = (v) => (isNumber(v) ? v.text : JSON.stringify(v));

// The bindings a data ref needs to read the rule at `path`, or null when a constant segment rules it
// out: one entry per segment the ref and the path share, the text a variable segment would have to take
// (null for a segment that is neither constant nor variable). No entries: the ref certainly reads it.
function bindingsFor(ref, path) {
  const shared = ref.path.slice(0, path.length);
  const clash = shared.some((seg, i) => seg.kind === 'Scalar' && segKey(seg.value) !== segKey(path[i]));
  if (clash) return null;
  return shared.flatMap((seg, i) => {
    if (seg.kind === 'Scalar') return [];
    return [seg.kind === 'Var' ? `${seg.name} is ${segText(path[i])}` : null];
  });
}

// Records `edge` among `edges`, a certain edge to a rule replacing a may-be edge to it.
function record(edges, edge) {
  const at = edges.findIndex((e) => e.to === edge.to);
  if (at === -1) edges.push(edge);
  else if (edges[at].may && !edge.may) edges[at] = edge;
}

// Every edge a data ref or a function call in `ast` makes, recorded into `edges`.
function edgesOf(ast, nodes, edges) {
  if (ast.kind === 'Call') {
    if (ast.target?.kind !== 'function') return;
    const wanted = ast.target.path.map(segKey).join('/');
    nodes.filter((n) => n.path.map(segKey).join('/') === wanted)
      .forEach((to) => record(edges, { to, may: false, explain: '' }));
    return;
  }
  if (ast.kind !== 'Ref' || ast.head.kind !== 'Var' || ast.head.name !== 'data') return;
  for (const to of nodes) {
    const bindings = bindingsFor(ast, to.path);
    if (bindings === null) continue;
    const named = bindings.filter((b) => b !== null);
    record(edges, {
      to,
      may: bindings.length > 0,
      explain: named.length === 0
        ? ''
        : `${ast.text} refers to ${refPathText(to.path)} if ${named.join(' and ')}`,
    });
  }
}

// The nodes of the graph: each non-default rule, named, with the edges its head, body and else chain make.
function graphOf(modules) {
  const { names: locals } = headLocals(modules);
  const nodes = inFileOrder(modules).flatMap((module) => module.rules
    .filter((rule) => !rule.default)
    .map((rule) => ({ rule, ...placeOf(module, rule, locals), edges: [] })));
  for (const node of nodes) {
    const roots = [];
    for (let r = node.rule; r !== null && r !== undefined; r = r.else) roots.push(r);
    walk(roots, (ast) => edgesOf(ast, nodes, node.edges));
  }
  return nodes;
}

// The first cycle a depth-first walk from `start`, following edges in order, returns to it by: the
// nodes of the cycle (start at both ends) with the edge taken into each, or null when no walk returns.
function findCycle(start) {
  const settled = new Set();
  const search = (node, trail, taken) => {
    for (const edge of node.edges) {
      if (edge.to === start) return { cycle: [...trail, start], edges: [...taken, edge] };
      if (settled.has(edge.to) || trail.includes(edge.to)) continue;
      const hit = search(edge.to, [...trail, edge.to], [...taken, edge]);
      if (hit !== null) return hit;
    }
    settled.add(node);
    return null;
  };
  return search(start, [start], []);
}

function cycleError(start, found) {
  const mayAt = found.edges.findIndex((e) => e.may);
  const chain = found.cycle.map((n) => n.name).join(' -> ');
  if (mayAt === -1) {
    return { code: CODES.recursion, message: `rule ${start.name} is recursive: ${chain}` };
  }
  const edge = found.edges[mayAt];
  const owner = found.cycle[mayAt];
  const where = owner === start ? '' : ` in ${owner.name}`;
  const explain = edge.explain === ''
    ? ''
    : ` (${edge.explain.replace(' refers to', `${where} refers to`)})`;
  return { code: CODES.recursion, message: `rule ${start.name} may be recursive: ${chain}${explain}` };
}

/** checkRecursion(program): the `recursion` stage: every cycle of the rule graph reported. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const errors = [];
  for (const node of graphOf(program.modules)) {
    const found = findCycle(node);
    if (found !== null) errors.push(cycleError(node, found));
  }
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The `modules` stage's reduced recursion check speaks too early (before safety) and names a rule by its
// node, not its ref; OPA's recursion stage is this one, so its refusal stands aside for it. The same stage
// also type-checks calls, and the declarations stage reports an unused variable, both of which OPA reports
// only after recursion (undefined functions, arity and conflicts are OPA's earlier stages, and stand).
const EARLIER = /^(undefined function|conflicting rules|multiple default rules) |arity/;

onStageError((stage, error, program) => {
  if (stage === 'modules' && error?.code === CODES.recursion) return true;
  const later = (stage === 'modules' && error?.code === CODES.type && !EARLIER.test(error.message))
    || /^declared var .* unused$/.test(error?.message ?? '');
  if (later && program.tree !== null && program.tree !== undefined) checkRecursion(program);
  return false;
});
