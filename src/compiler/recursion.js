// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"). A rule set is
// recursive when its rule graph has a cycle; OPA reports one error for every set that starts a
// cycle, in the compiler's rule order, whether or not the query would ever evaluate it. The
// modules stage reports only the first cycle it sees and only for explicit data refs, so this
// stage reviews that error away and reports the whole graph itself.

import { CODES, RegoError } from '../core/errors.js';
import { onStageError } from '../core/compile.js';
import { defineStage } from '../core/registry.js';
import { compareStrings } from '../core/value.js';
import {
  dotted, patternVars, ruleSetsInOrder, segKey,
} from './modules/safety.js';

const DATA = 'data';
const INPUT = 'input';

function orderedModules(modules) {
  return modules
    .map((mod, index) => ({ mod, name: `module-${index}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

function pathKey(path) {
  return path.map((value) => segKey(value)).join('\u0000');
}

function packageOf(modules, rule) {
  const mod = modules[rule.module];
  return mod === undefined ? [] : mod.package.path.map((seg) => seg.value);
}

function addLocal(term, locals) {
  const names = [];
  patternVars(term, names);
  for (const name of names) locals.add(name);
}

// Every name a rule body declares locally: `:=` patterns here, function args at the call site.
// `some`, `every` and comprehensions belong to leaves that have not landed, so their bodies
// cannot appear in this leaf's cases.
function gatherLocals(node, locals, seen = new Set()) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) gatherLocals(item, locals, seen);
    return;
  }
  if (node.kind === 'Call' && node.target?.name === 'assign') addLocal(node.args?.[0], locals);
  if (node.kind === 'Var' || node.kind === 'Ref') return;
  for (const value of Object.values(node)) gatherLocals(value, locals, seen);
}

// Every Var and Ref in a term, stopping at the two: a Ref's path is read as a whole by the
// visitor, so its dynamic segments are not mistaken for bare rule names.
function eachTerm(node, visit, seen = new Set()) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) eachTerm(item, visit, seen);
    return;
  }
  if (node.kind === 'Var' || node.kind === 'Ref') {
    visit(node);
    return;
  }
  for (const value of Object.values(node)) eachTerm(value, visit, seen);
}

function addEdge(edges, to, may, explain) {
  const old = edges.find((edge) => edge.to === to);
  if (old === undefined) {
    edges.push({ to, may, explain });
  } else if (old.may && !may) {
    old.may = false;
    old.explain = '';
  }
}

function prefixMatches(prefix, path, dynamic) {
  if (dynamic) {
    if (prefix.length > path.length) return false;
    for (let i = 0; i < prefix.length; i += 1) {
      if (segKey(prefix[i]) !== segKey(path[i])) return false;
    }
    return true;
  }
  const n = Math.min(prefix.length, path.length);
  for (let i = 0; i < n; i += 1) {
    if (segKey(prefix[i]) !== segKey(path[i])) return false;
  }
  return true;
}

function addRefEdges(ref, pkg, locals, sets, edges) {
  const head = ref.head;
  let base = null;
  if (head.kind === 'Var' && head.name === DATA) base = [];
  else if (head.kind === 'Var' && head.name !== INPUT && !locals.has(head.name)) {
    base = [...pkg, head.name];
  }
  if (base === null) return;
  let dynamic = false;
  const prefix = [...base];
  for (const seg of ref.path) {
    if (seg.kind === 'Scalar') prefix.push(seg.value);
    else {
      // A local picks the document; it is not a rule name that can close a cycle.
      if (seg.kind === 'Var' && locals.has(seg.name)) return;
      dynamic = true;
      break;
    }
  }
  for (const target of sets) {
    if (!prefixMatches(prefix, target.path, dynamic)) continue;
    addEdge(edges, target.node, dynamic, '');
  }
}

function ruleEdges(rule, modules, sets, byPath, edges) {
  const pkg = packageOf(modules, rule);
  const locals = new Set();
  if (rule.args !== null && rule.args !== undefined) {
    for (const arg of rule.args) addLocal(arg, locals);
  }
  gatherLocals(rule.body, locals);
  if (rule.key) gatherLocals(rule.key, locals);
  if (rule.value) gatherLocals(rule.value, locals);
  const visit = (node) => {
    if (node.kind === 'Ref') {
      addRefEdges(node, pkg, locals, sets, edges);
      return;
    }
    if (node.kind !== 'Var' || locals.has(node.name)) return;
    if (node.name === DATA || node.name === INPUT) return;
    const target = byPath.get(pathKey([...pkg, node.name]));
    if (target !== undefined) addEdge(edges, target.node, false, '');
  };
  for (const literal of rule.body ?? []) eachTerm(literal, visit);
  if (rule.key) eachTerm(rule.key, visit);
  if (rule.value) eachTerm(rule.value, visit);
  if (rule.else) ruleEdges(rule.else, modules, sets, byPath, edges);
}

function findCycle(start, edgesOf, path, used) {
  const last = path[path.length - 1];
  for (const edge of edgesOf.get(last) ?? []) {
    if (edge.to === start) return { cycle: [...path, start], used: [...used, edge] };
    if (path.includes(edge.to)) continue;
    const found = findCycle(start, edgesOf, [...path, edge.to], [...used, edge]);
    if (found !== null) return found;
  }
  return null;
}

function cycleError(set, found, paths) {
  const may = found.used.find((edge) => edge.may);
  const kind = may === undefined ? 'is recursive' : 'may be recursive';
  const path = found.cycle.map((node) => dotted(paths.get(node))).join(' -> ');
  return {
    code: CODES.recursion,
    message: `rule ${dotted(set.path)} ${kind}: ${path}${may === undefined ? '' : may.explain}`,
  };
}

/** checkRecursion(program): the `recursion` stage: every cycle of the rule graph reported. */
export function checkRecursion(program) {
  const modules = orderedModules(program.modules);
  const sets = ruleSetsInOrder(modules, program.tree);
  const byPath = new Map(sets.map((set) => [pathKey(set.path), set]));
  const paths = new Map(sets.map((set) => [set.node, set.path]));
  const edgesOf = new Map(sets.map((set) => [set.node, []]));
  for (const set of sets) {
    const edges = edgesOf.get(set.node);
    const rules = [...(set.node.rules?.rules ?? []), ...(set.node.rules?.defaults ?? [])];
    for (const rule of rules) ruleEdges(rule, modules, sets, byPath, edges);
  }
  const errors = [];
  for (const set of sets) {
    const found = findCycle(set.node, edgesOf, [set.node], []);
    if (found !== null) errors.push(cycleError(set, found, paths));
  }
  if (errors.length > 0) throw new RegoError(errors);
}

onStageError((stage, error) => {
  if (stage !== 'modules') return false;
  const errors = error?.errors;
  if (!Array.isArray(errors) || errors.length === 0) return false;
  return errors.every((item) => item.code === CODES.recursion);
});

defineStage('recursion', checkRecursion);
