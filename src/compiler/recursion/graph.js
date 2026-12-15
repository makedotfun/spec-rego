// L033-recursion: the rule graph of the recursion stage (see ../recursion.js): a node per
// rule definition, an edge for every rule a `data` ref in it may select, narrowed by the
// bindings ahead of the ref.

import { segKey } from '../modules/safety.js';
import { orderedModules } from '../safety/program.js';
import {
  knownBefore, MAX_EXPANSION, orderedBindings, refText, scalarSeg, termValues, varsIn,
} from './values.js';

function ruleNodes(program) {
  const nodes = [];
  orderedModules(program.modules).forEach(({ mod }, moduleOrder) => {
    const pkgPath = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      for (let node = rule; node !== null && node !== undefined; node = node.else) {
        const segs = [...pkgPath.map(scalarSeg), scalarSeg(node.ref.head.name), ...node.ref.path];
        nodes.push({
          rule: node,
          segs,
          name: refText(segs),
          moduleOrder,
          line: node.line ?? rule.line ?? 0,
          edges: [],
          dynamic: [],
        });
      }
    }
  });
  return nodes;
}

// The `data` refs of a term, each with the variables an inner scope (a comprehension or an
// every body) binds around it. A nested ref inside a segment is a ref of its own.
function refsIn(term, inner, out) {
  if (!term || typeof term !== 'object') return;
  if (Array.isArray(term)) {
    for (const item of term) refsIn(item, inner, out);
    return;
  }
  switch (term.kind) {
    case 'ArrayCompr':
    case 'SetCompr': {
      const bound = new Set(inner);
      for (const name of varsIn(term.term)) bound.add(name);
      for (const expr of term.body) refsInExpr(expr, bound, out);
      return;
    }
    case 'ObjectCompr': {
      const bound = new Set(inner);
      for (const name of varsIn(term.key)) bound.add(name);
      for (const name of varsIn(term.value)) bound.add(name);
      for (const expr of term.body) refsInExpr(expr, bound, out);
      return;
    }
    case 'Ref': {
      if (term.head.kind === 'Var' && term.head.name === 'data') out.push({ ref: term, inner });
      refsIn(term.head, inner, out);
      refsIn(term.path, inner, out);
      return;
    }
    default:
      for (const [key, value] of Object.entries(term)) {
        if (key === 'target') continue;
        refsIn(value, inner, out);
      }
  }
}

function refsInExpr(expr, inner, out) {
  if (expr.kind === 'Every') {
    refsIn(expr.domain, inner, out);
    const bound = new Set(inner);
    if (expr.key?.kind === 'Var') bound.add(expr.key.name);
    if (expr.value?.kind === 'Var') bound.add(expr.value.name);
    for (const innerExpr of expr.body) refsInExpr(innerExpr, bound, out);
    return;
  }
  refsIn(expr, inner, out);
}

// The refs of one rule definition with the body index each stands at: the head's refs stand
// after the whole body.
function ruleRefs(rule, body) {
  const out = [];
  body.forEach((expr, index) => {
    const found = [];
    refsInExpr(expr, new Set(), found);
    for (const item of found) out.push({ ...item, at: index });
  });
  const head = [];
  refsIn([rule.key, rule.value, ...(rule.args ?? [])], new Set(), head);
  for (const item of head) out.push({ ...item, at: body.length });
  return out;
}

// The variables that may have a value when the body expression at index is evaluated: the
// head's, and those of the expressions ahead of it.
function varsBefore(rule, body, index) {
  const vars = new Set();
  for (const seg of rule.ref.path) for (const name of varsIn(seg)) vars.add(name);
  for (const name of varsIn(rule.key)) vars.add(name);
  for (const arg of rule.args ?? []) for (const name of varsIn(arg)) vars.add(name);
  for (const expr of body.slice(0, index)) for (const name of varsIn(expr)) vars.add(name);
  return vars;
}

// Whether ref (by segment terms) selects the target rule whatever its variable terms hold,
// collecting into positions the segment indices that must match for it to select it.
export function refSelectsRule(segs, target, bound, positions) {
  let staticEdge = true;
  const n = Math.min(segs.length, target.segs.length);
  for (let i = 0; i < n; i += 1) {
    const targetSeg = target.segs[i];
    if (targetSeg.kind !== 'Scalar') continue;
    const seg = segs[i];
    if (seg.kind === 'Var' && !bound.has(seg.name)
      && segs.filter((s) => s.kind === 'Var' && s.name === seg.name).length === 1) {
      continue;
    }
    if (seg.kind === 'Scalar') {
      if (segKey(seg.value) !== segKey(targetSeg.value)) return false;
      continue;
    }
    if (positions === null) return false;
    staticEdge = false;
    positions.push(i);
  }
  return staticEdge;
}

// Whether a ref may select a rule at all: no ground segment rules it out.
function maySelect(segs, target) {
  const n = Math.min(segs.length, target.segs.length);
  for (let i = 0; i < n; i += 1) {
    if (segs[i].kind === 'Scalar' && target.segs[i].kind === 'Scalar'
      && segKey(segs[i].value) !== segKey(target.segs[i].value)) return false;
  }
  return true;
}

// The concrete refs a ref narrows to, replacing each variable term whose values are known.
function expandRef(segs, known) {
  let expanded = [segs];
  for (let i = 0; i < segs.length; i += 1) {
    if (segs[i].kind === 'Scalar') continue;
    const values = termValues(segs[i], known);
    if (values === null || values.length === 0) continue;
    if (expanded.length * values.length > MAX_EXPANSION) continue;
    const next = [];
    for (const prefix of expanded) {
      for (const value of values) {
        const copy = [...prefix];
        copy[i] = scalarSeg(value);
        next.push(copy);
      }
    }
    expanded = next;
  }
  return expanded;
}

// The body order OPA's graph is built on is the source order, before the safety stage
// reorders bodies. A stage failure ahead of safety is the one chance to snapshot it.
export function buildGraph(program, bodies) {
  const nodes = ruleNodes(program);
  for (const node of nodes) {
    const { rule } = node;
    const body = bodies?.get(rule) ?? rule.body;
    node.body = body;
    const bindings = orderedBindings(body);
    const deps = [];
    for (const { ref, inner, at } of ruleRefs(rule, body)) {
      const known = knownBefore(bindings, at);
      const bound = varsBefore(rule, body, at);
      const expanded = expandRef(ref.path, known);
      const sel = expanded.length === 1 ? expanded[0] : ref.path;
      for (const concrete of expanded) {
        for (const target of nodes) {
          if (!maySelect(concrete, target)) continue;
          if (!node.edges.includes(target)) node.edges.push(target);
          const isStatic = refSelectsRule(sel, target, bound, null);
          deps.push({ src: ref.path, sel, at, bound, inner, target, isStatic });
        }
      }
    }
    const staticTargets = new Set(deps.filter((d) => d.isStatic).map((d) => d.target));
    for (const dep of deps) {
      if (staticTargets.has(dep.target)) continue;
      let record = node.dynamic.find((d) => d.src === dep.src && d.at === dep.at);
      if (record === undefined) {
        record = { ...dep, targets: [] };
        node.dynamic.push(record);
      }
      if (!record.targets.includes(dep.target)) record.targets.push(dep.target);
    }
  }
  return nodes;
}

export const dynamicEdgeOf = (node, target) => node.dynamic.find((d) => d.targets.includes(target));

// A cycle from start back to itself, depth first over edges in order, or null.
export function findCycle(start, staticOnly) {
  const visited = new Set();
  const path = [start];
  const visit = (node) => {
    for (const target of node.edges) {
      if (staticOnly && dynamicEdgeOf(node, target) !== undefined) continue;
      if (target === start) return [...path, start];
      if (visited.has(target) || path.includes(target)) continue;
      visited.add(target);
      path.push(target);
      const found = visit(target);
      if (found !== null) return found;
      path.pop();
    }
    return null;
  };
  return visit(start);
}

// The parenthesised cause of a dynamic cycle: the first dynamic edge on the path.
