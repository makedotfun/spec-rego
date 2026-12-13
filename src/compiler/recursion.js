// L033-recursion: Recursion: rules and functions that depend on themselves, rego_recursion_error
// (DESIGN.md "Compile stages"). The rule graph's nodes are the tree's rule sets; a definition
// depends on every rule set a `data` ref in it may read: the set at the ref's path, every set
// under it, and the set the ref extends past. A non-ground segment matches any one segment, so
// that edge is a may-be edge and the error says so, naming the ref and the segment values that
// would close the cycle. Every rule set on a cycle is reported, in source order.
//
// The seed's modules stage already refuses the shortest cycles while it resolves names, before
// this stage can run; the review below re-reads such a refusal with the whole graph, so a longer
// cycle earlier in the source, or a fuller explanation of a dynamic ref, is the error reported.
// A program holding a default rule is left to that refusal: a bad default is the parser's error
// in OPA, ahead of every compiler check, and its review is registered after this one.

import { walk } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { compareStrings } from '../core/value.js';
import { dotted, ruleSetsInOrder, segKey } from './modules/safety.js';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const isWildcard = (name) => name === '_' || name.startsWith('_$');

// The modules in file-name order, as the modules stage reads them.
function orderedModules(modules) {
  const order = modules.map((_, idx) => idx);
  order.sort((a, b) => compareStrings(`module-${a}.rego`, `module-${b}.rego`));
  return order.map((idx) => modules[idx]);
}

// A term as an explanation writes it: its source text, a wildcard as `_`.
function termText(term) {
  if (term.kind === 'Var') return isWildcard(term.name) ? '_' : term.name;
  return term.text ?? textOf(term.value);
}

// A resolved `data` ref as OPA writes it, whatever spelling the source used.
function refText(ref) {
  let out = 'data';
  for (const seg of ref.path) {
    if (seg.kind === 'Scalar' && typeof seg.value === 'string' && IDENT.test(seg.value)) out += `.${seg.value}`;
    else if (seg.kind === 'Scalar') out += `[${textOf(seg.value)}]`;
    else out += `[${termText(seg)}]`;
  }
  return out;
}

// Where a variable's values come from, when one literal of the body says: a collection it is
// drawn from, or the term it is assigned. Answers the parenthesised tail of a binding, or ''.
function provenanceOf(body) {
  const from = new Map();
  const note = (name, term) => {
    if (from.has(name) || isWildcard(name)) return;
    if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') from.set(name, ` (${name} is one of ${term.text})`);
    else if (term.kind !== 'Scalar' && term.kind !== 'Var') from.set(name, ` (${name} is ${termText(term)})`);
  };
  const noteCall = (term) => {
    const name = term.target?.kind === 'builtin' ? term.target.name : null;
    if ((name === 'assign' || name === 'eq') && term.args[0].kind === 'Var') note(term.args[0].name, term.args[1]);
    else if ((name === 'assign' || name === 'eq') && term.args[1].kind === 'Var') note(term.args[1].name, term.args[0]);
    else if (name === 'internal.member_2' && term.args[0].kind === 'Var') note(term.args[0].name, term.args[1]);
    else if (name === 'internal.member_3' && term.args[1].kind === 'Var') note(term.args[1].name, term.args[2]);
  };
  walk(body, (node) => {
    if (node.kind === 'Call') noteCall(node);
    else if (node.kind === 'SomeIn' && node.value.kind === 'Var') note(node.value.name, node.domain);
  });
  return from;
}

// The bindings a dynamic segment of `ref` needs to read the set at `target`, or null when a
// ground segment already rules that set out. `may` says a segment was not ground.
function matchRef(ref, target, from) {
  const bindings = [];
  let may = false;
  const n = Math.min(ref.path.length, target.length);
  for (let i = 0; i < n; i++) {
    const seg = ref.path[i];
    if (seg.kind === 'Scalar') {
      if (segKey(seg.value) !== segKey(target[i])) return null;
    } else {
      may = true;
      if (seg.kind === 'Var' && isWildcard(seg.name)) continue;
      const tail = seg.kind === 'Var' ? (from.get(seg.name) ?? '') : '';
      bindings.push(`${termText(seg)} is ${textOf(target[i])}${tail}`);
    }
  }
  return { may, bindings };
}

// Every edge `ref` makes from a definition whose variables come from `from`, into `out`. A
// ground edge to a set replaces a may-be edge to it: the cycle is then certain, not possible.
function refEdges(ref, sets, from, out) {
  for (const s of sets) {
    const matched = matchRef(ref, s.path, from);
    if (matched === null) continue;
    const at = out.findIndex((e) => e.to === s.node);
    if (at >= 0 && (matched.may || !out[at].may)) continue;
    const explain = matched.may
      ? ` (${refText(ref)} refers to ${dotted(s.path)}${matched.bindings.length > 0 ? ` if ${matched.bindings.join(' and ')}` : ''})`
      : '';
    const edge = { to: s.node, may: matched.may, explain };
    if (at >= 0) out[at] = edge;
    else out.push(edge);
  }
}

// The edges of one definition (its else chain is a definition of its own, with its own locals).
// A `with` target is replaced, not read, so it makes no edge; its segment terms still do.
function collectEdges(rule, sets, out) {
  const from = provenanceOf(rule.body);
  const targets = new Set();
  walk([rule], (node) => {
    for (const m of node.with ?? []) targets.add(m.target);
  });
  walk([rule], (node) => {
    if (node.kind === 'Rule' && node !== rule) return false;
    if (node.kind !== 'Ref' || targets.has(node)) return undefined;
    if (node.head.kind === 'Var' && node.head.name === 'data') refEdges(node, sets, from, out);
    return undefined;
  });
  if (rule.else) collectEdges(rule.else, sets, out);
}

// A cycle from `start` back to itself, depth first over the edges in the order they were
// collected, or null. The edges taken are kept beside the cycle for the may-be explanation.
// A set fully explored without closing the cycle is not entered again.
function findCycle(start, edgesOf) {
  const path = [start];
  const via = [];
  const explored = new Set();
  const visit = (node) => {
    for (const edge of edgesOf.get(node) ?? []) {
      if (edge.to === start) return { cycle: [...path, start], edges: [...via, edge] };
      if (explored.has(edge.to) || path.includes(edge.to)) continue;
      path.push(edge.to);
      via.push(edge);
      const found = visit(edge.to);
      if (found !== null) return found;
      path.pop();
      via.pop();
      explored.add(edge.to);
    }
    return null;
  };
  return visit(start);
}

// Every recursion error of the program, in source order of the rule sets reported.
function recursionErrors(program) {
  const ordered = orderedModules(program.modules);
  const sets = ruleSetsInOrder(ordered, program.tree);
  const byNode = new Map(sets.map((s) => [s.node, s]));
  const edgesOf = new Map(sets.map((s) => [s.node, []]));
  for (const s of sets) {
    const definitions = s.node.rules.default === null
      ? s.node.rules.rules
      : [...s.node.rules.rules, s.node.rules.default];
    for (const rule of definitions) collectEdges(rule, sets, edgesOf.get(s.node));
  }
  return sets.flatMap((s) => {
    const found = findCycle(s.node, edgesOf);
    if (found === null) return [];
    const mayEdge = found.edges.find((e) => e.may);
    const kind = mayEdge === undefined ? 'is recursive' : 'may be recursive';
    const cycle = found.cycle.map((n) => dotted(byNode.get(n).path)).join(' -> ');
    return [{ code: CODES.recursion, message: `rule ${dotted(s.path)} ${kind}: ${cycle}${mayEdge?.explain ?? ''}` }];
  });
}

/** checkRecursion(program): the `recursion` stage: every cycle of the rule graph reported. */
export function checkRecursion(program) {
  const errors = recursionErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The seed's modules stage refuses a short cycle before this stage runs; read that refusal
// against the whole graph and report this leaf's errors instead, unless a default rule is
// present, whose own refusal OPA puts first and whose review runs after this one.
onStageError((name, error, program) => {
  if (name !== 'modules' || error?.code !== CODES.recursion || program.tree === null) return false;
  if (program.modules.some((mod) => mod.rules.some((rule) => rule.default))) return false;
  const errors = recursionErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
  return false;
});
