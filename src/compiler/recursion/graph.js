// The dependency graph of a program's rules: every rule (an else clause a rule of its own), the
// rules each data ref in it may select, and, for an edge no ref selects outright, the ref behind
// it. A variable term bound ahead of a ref to known constant values narrows the ref first, so
// `x = ["foo", "bar"][_]; data[x].p` does not depend on every rule under data.
//
// Adapted from OPA v1.23.0's ast.Graph and GetRulesDynamicWithOpts (v1/ast/compile.go),
// Copyright 2016 The OPA Authors, Apache License 2.0; see docs/leaves/L033-recursion.md.

import { headLocals, keptSegment } from '../../core/head-locals.js';
import { textOf } from '../../core/text.js';
import { compare, isNumber } from '../../core/value.js';
import { expandRef, knownBefore, orderedBindings, varOrigins } from './bindings.js';
import {
  constantValue, isConstant, refTerms, refsIn, scalarTerm, varTerm, varsIn,
} from './terms.js';

/** The file name of module `i`, as OPA is given it. */
export const fileOf = (i) => `module-${i}.rego`;

function fileOrder(modules) {
  return modules.map((_, i) => i)
    .sort((a, b) => (fileOf(a) < fileOf(b) ? -1 : fileOf(a) > fileOf(b) ? 1 : a - b));
}

// A body in source order: the graph OPA builds is built before safety reorders a body, and only
// a binding ahead of a ref counts, so the order a rule was written in is the one read here.
function sourceBody(rule) {
  const at = (literal) => {
    const i = typeof literal.text === 'string' ? (rule.text ?? '').indexOf(literal.text) : -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return (rule.body ?? []).map((literal, i) => [at(literal), i, literal])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , literal]) => literal);
}

function locationOf(module, rule, parent) {
  const line = rule.line ?? parent?.line ?? 1;
  const text = (module.text ?? '').split('\n')[line - 1] ?? '';
  const col = text.indexOf((rule.text ?? '').split('\n')[0]);
  return { line, col: col < 0 ? 1 : col + 1 };
}

function entryOf(modules, i, rule, parent, locals) {
  const module = modules[i];
  const pkg = module.package.path.map((seg) => seg.value);
  const path = rule.ref.path.map((seg) => (keptSegment(seg) ? seg : varTerm(locals.get(seg) ?? '__local0__')));
  const ground = [...pkg, rule.ref.head.name];
  for (const seg of path) {
    if (seg.kind !== 'Scalar') break;
    ground.push(seg.value);
  }
  return {
    rule,
    module: i,
    file: fileOf(i),
    ...locationOf(module, rule, parent),
    terms: [varTerm('data'), ...pkg.map(scalarTerm), scalarTerm(rule.ref.head.name), ...path],
    ground,
    body: sourceBody(rule),
    chain: [],
  };
}

const childKey = (value) => (isNumber(value) ? `n:${value.text}` : `${typeof value}:${textOf(value)}`);
const newNode = () => ({ children: new Map(), values: [] });

function insert(root, entry) {
  let node = root;
  for (const value of entry.ground) {
    const key = childKey(value);
    if (!node.children.has(key)) node.children.set(key, { value, node: newNode() });
    node = node.children.get(key).node;
  }
  node.values.push(entry);
}

function depthFirst(node, visit) {
  visit(node);
  const children = [...node.children.values()].sort((a, b) => compare(a.value, b.value));
  for (const child of children) depthFirst(child.node, visit);
}

function mayIntersect(a, b, from) {
  for (let i = from; i < a.length && i < b.length; i += 1) {
    const x = constantValue(a[i]);
    const y = constantValue(b[i]);
    if (x !== undefined && y !== undefined && compare(x, y) !== 0) return false;
  }
  return true;
}

// The rules a data ref could refer to: a constant part looks its child up, a dynamic part tries
// every child, and the end of the ref collects everything under it. A rule stored at the ground
// prefix of a general ref is kept only where the parts past the prefix can still intersect.
function rulesFor(root, terms) {
  const set = new Set();
  const intersecting = (rules, i) => {
    for (const rule of rules) if (mayIntersect(rule.terms, terms, i)) set.add(rule);
  };
  const walk = (node, i) => {
    if (i >= terms.length) {
      depthFirst(node, (n) => n.values.forEach((rule) => set.add(rule)));
    } else if (isConstant(terms[i])) {
      const child = node.children.get(childKey(constantValue(terms[i])));
      if (child === undefined) return;
      intersecting(child.node.values, i + 1);
      walk(child.node, i + 1);
    } else {
      for (const child of node.children.values()) {
        intersecting(child.node.values, i + 1);
        walk(child.node, i + 1);
      }
    }
  };
  walk(root, 1);
  return [...set];
}

/**
 * Whether `terms` selects `target` whatever its variable terms hold. A variable not in `bound`
 * that occurs once has no value when the ref is evaluated, so it enumerates every child like a
 * wildcard; any other dynamic term may or may not select the rule. `positions`, when given,
 * collects the terms that must equal the rule's ref for the ref to select it.
 */
export function refSelectsRule(terms, target, bound, positions = null) {
  let staticEdge = true;
  const end = Math.min(terms.length, target.terms.length);
  for (let i = 1; i < end; i += 1) {
    if (!isConstant(target.terms[i])) continue;
    const seg = terms[i];
    const once = terms.filter((t) => t.kind === 'Var' && t.name === seg.name).length === 1;
    if (seg.kind === 'Var' && !bound.has(seg.name) && once) continue;
    if (isConstant(seg)) {
      if (compare(constantValue(seg), constantValue(target.terms[i])) !== 0) return false;
      continue;
    }
    if (positions === null) return false;
    staticEdge = false;
    positions.push(i);
  }
  return staticEdge;
}

const headNodes = (rule) => [rule.args ?? [], rule.key, rule.value, rule.ref.path]
  .filter((n) => n !== null && n !== undefined);

function varsBefore(entry, index) {
  const vars = new Set();
  for (const node of headNodes(entry.rule)) varsIn(node, vars);
  for (const literal of entry.body.slice(0, Math.min(index, entry.body.length))) varsIn(literal, vars);
  return vars;
}

function walkDependencies(entry, root, add) {
  let bindings = null;
  let known = new Map();
  let knownAt = -1;
  let bound = new Set();
  let boundAt = -1;
  const visit = (ref, at) => {
    const terms = refTerms(ref);
    if (ref.head.kind !== 'Var' || ref.head.name !== 'data') return;
    const hasVar = terms.slice(1).some((t) => !isConstant(t));
    if (boundAt !== at) {
      bound = varsBefore(entry, at);
      boundAt = at;
    }
    const select = (sel, concrete) => {
      for (const rule of rulesFor(root, concrete)) add({ src: terms, sel, at, bound, rule, hasVar });
    };
    if (!hasVar) {
      select(terms, terms);
      return;
    }
    bindings ??= orderedBindings(entry.body);
    if (knownAt !== at) {
      known = knownBefore(bindings, at);
      knownAt = at;
    }
    if (known.size === 0) {
      select(terms, terms);
      return;
    }
    const expanded = expandRef(terms, known);
    const sel = expanded.length === 1 ? expanded[0] : terms;
    for (const concrete of expanded) select(sel, concrete);
  };
  entry.body.forEach((literal, i) => refsIn(literal).forEach((ref) => visit(ref, i)));
  for (const node of headNodes(entry.rule)) refsIn(node).forEach((ref) => visit(ref, entry.body.length));
}

function dynamicRefs(entry, deps) {
  const outright = new Set(deps.filter((d) => d.static).map((d) => d.rule));
  const refs = [];
  for (const dep of deps) {
    if (outright.has(dep.rule)) continue;
    if (refs.length === 0 || refs[refs.length - 1].ref !== dep.src) {
      refs.push({
        ref: dep.src,
        sel: dep.sel,
        at: dep.at,
        bound: dep.bound,
        origins: varOrigins(entry.rule, entry.body, dep.at, dep.sel),
        rules: [],
      });
    }
    refs[refs.length - 1].rules.push(dep.rule);
  }
  return refs;
}

/**
 * The graph of `modules`: {entries, tops, edges, dynamic}, the rules in the order OPA's rule
 * tree walks them, each rule's dependencies, and the dynamic refs behind its edges.
 */
export function buildGraph(modules) {
  const { names } = headLocals(modules);
  const root = newNode();
  const tops = [];
  for (const i of fileOrder(modules)) {
    for (const rule of modules[i].rules) {
      const chain = [];
      for (let r = rule; r !== null && r !== undefined; r = r.else) {
        chain.push(entryOf(modules, i, r, chain[0]?.rule, names));
      }
      chain.forEach((entry) => {
        entry.chain = chain;
      });
      tops.push(chain[0]);
      insert(root, chain[0]);
    }
  }
  const entries = [];
  depthFirst(root, (node) => node.values.forEach((top) => entries.push(...top.chain)));
  const edges = new Map(entries.map((entry) => [entry, new Set()]));
  const dynamic = new Map();
  for (const entry of entries) {
    const deps = [];
    walkDependencies(entry, root, (dep) => {
      for (const node of dep.rule.chain) edges.get(entry).add(node);
      const staticEdge = !dep.hasVar || refSelectsRule(dep.sel, dep.rule, dep.bound);
      deps.push({ ...dep, static: staticEdge });
    });
    if (deps.some((d) => !d.static)) dynamic.set(entry, dynamicRefs(entry, deps));
  }
  return { entries, tops, edges, dynamic };
}

/** The ref that may make `from` depend on `to`, or null where the edge is static. */
export function dynamicCauseOf(graph, from, to) {
  for (const ref of graph.dynamic.get(from) ?? []) {
    if (ref.rules.some((rule) => rule.chain.includes(to))) return ref;
  }
  return null;
}
