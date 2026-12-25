// L033-recursion graph: the rule dependency graph OPA's checkRecursion builds (v1.23.0), as this
// program's AST gives it. A node is one rule head ref (package, name, and its path segments, a
// variable segment keeping its name: `p[x].foo` and `p[x].bar` are different nodes, `p[x]` and
// `p[y]` too). An edge runs from a rule to every node a `data` ref in it may read -- the node at
// the ref's path, a node under it (`data.test.p` reads `p.q`), or the node it extends past
// (`data.test.p.q` reads the complete rule `p`) -- and to the function a call targets.
//
// A dynamic segment makes a may-be edge, explained as OPA explains it, unless narrowed by the
// body (`x := "other"`, `x = "other"`, `some x in ["other"]` leave no edge to `data.test.p`;
// `x := "test"` a must edge). An unbound variable in a body iterates every document (a must
// edge); in a head it is a may-be edge. A node's own variable segment matches any ref segment.

import { children, walk } from '../../core/ast-walk.js';
import { headLocals, keptSegment } from '../../core/head-locals.js';
import { refPathText, textOf } from '../../core/text.js';
import { compareStrings, isNumber, keyOf } from '../../core/value.js';

const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));
const isDataRef = (n) => n.kind === 'Ref' && n.head.kind === 'Var' && n.head.name === 'data';
const COMPR = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

/** Modules in file-name order, as OPA sorts them and the modules stage does. */
export function orderedModules(modules) {
  return modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

// One head segment as a node segment: {scalar} | {varName} | {local}.
function nodeSegment(seg, locals) {
  if (seg.kind === 'Scalar') return { scalar: seg.value };
  if (seg.kind === 'Var') return { varName: seg.text ?? seg.name };
  return { local: locals.names.get(seg) ?? '__local0__' };
}

function segmentKey(seg) {
  if ('scalar' in seg) return `s:${segKey(seg.scalar)}`;
  return 'varName' in seg ? `v:${seg.varName}` : `l:${seg.local}`;
}

function nodeLabel(pkg, name, segments) {
  let label = refPathText([...pkg, name]);
  for (const seg of segments) {
    if ('scalar' in seg) label += refPathText([seg.scalar]).slice(4);
    else label += `[${'varName' in seg ? seg.varName : seg.local}]`;
  }
  return label;
}

/** The graph nodes of `modules`, in first-definition order, each with its rule definitions. */
export function buildNodes(modules) {
  const locals = headLocals(modules);
  const nodes = [];
  const byKey = new Map();
  for (const mod of orderedModules(modules)) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      const segments = rule.ref.path.map((seg) => nodeSegment(seg, locals));
      const key = [...pkg, rule.ref.head.name].map(segKey).concat(segments.map(segmentKey)).join('/');
      let node = byKey.get(key);
      if (node === undefined) {
        node = {
          pkg, name: rule.ref.head.name, segments,
          label: nodeLabel(pkg, rule.ref.head.name, segments),
          defs: [], edges: [],
        };
        byKey.set(key, node);
        nodes.push(node);
      }
      node.defs.push(rule);
    }
  }
  return nodes;
}

// The scalar values a term certainly is, as a Map segKey -> value, or null when not known.
function knownValues(term, bindings) {
  if (term.kind === 'Scalar') return new Map([[segKey(term.value), term.value]]);
  if (term.kind === 'Var') return bindings.get(term.name)?.values ?? null;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const out = new Map();
    for (const item of term.items) {
      if (item.kind !== 'Scalar') return null;
      out.set(segKey(item.value), item.value);
    }
    return out;
  }
  return null;
}

// What a binding term says about a variable: its known values, or where it comes from.
function bindingOf(term, bindings) {
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const items = term.items.map((item) => (item.kind === 'Scalar' ? item.value : undefined));
    return items.includes(undefined) ? { bound: true } : { bound: true, items };
  }
  const values = knownValues(term, bindings);
  if (values !== null) return { values };
  if (term.kind === 'Var') return bindings.get(term.name) ?? { bound: true };
  if (term.kind === 'Ref') return { bound: true, suffix: (name) => `${name} comes from ${term.text}` };
  if (term.kind === 'Call') return { bound: true, suffix: (name) => `${name} is computed by ${term.fn.text}` };
  return { bound: true };
}

// Every variable of a pattern term is bound by it, with nothing known of its value.
function markBound(term, bindings) {
  walk([term], (n) => {
    if (n.kind === 'Var' && !bindings.has(n.name)) bindings.set(n.name, { bound: true });
  });
}

const callName = (lit) => (lit.kind === 'Expr' && lit.term.kind === 'Call' ? lit.term.target?.name : undefined);

// The bindings a body literal makes, recorded into `bindings` (name -> bindingOf record).
function bindLiteral(lit, bindings) {
  if (lit.kind === 'SomeIn' && lit.key?.kind === 'Var' && !bindings.has(lit.key.name)) {
    bindings.set(lit.key.name, { bound: true });
  }
  if (lit.kind === 'SomeIn' && lit.value.kind === 'Var') {
    const values = knownValues(lit.domain, bindings);
    if (values !== null && lit.key === null) {
      bindings.set(lit.value.name, { values, oneOf: [...values.values()] });
    } else if (lit.domain.kind === 'Ref') {
      const from = lit.domain.text;
      bindings.set(lit.value.name, { bound: true, suffix: (name) => `${name} comes from ${from}` });
    } else bindings.set(lit.value.name, { bound: true });
    return;
  }
  const name = callName(lit);
  if (name === 'internal.member_2' || name === 'internal.member_3') {
    for (const arg of lit.term.args) markBound(arg, bindings);
    return;
  }
  if (name !== 'assign' && name !== 'eq') return;
  const [a, b] = lit.term.args;
  if (a.kind === 'Var') bindings.set(a.name, bindingOf(b, bindings));
  else if (name === 'eq' && b.kind === 'Var') bindings.set(b.name, bindingOf(a, bindings));
  else if (name === 'eq') {
    markBound(a, bindings);
    markBound(b, bindings);
  }
}

// One dynamic ref segment against a node's scalar segment: 'must' | 'may' | null (no edge),
// with the explanation fragment OPA writes for a may-be edge.
function dynamicVerdict(seg, target, ctx) {
  const shown = seg.kind === 'Var' ? (seg.text ?? seg.name) : seg.text;
  const explain = (suffix) => `${shown} is ${textOf(target)}${suffix ? ` (${suffix})` : ''}`;
  if (seg.kind === 'Ref' && seg.head.kind === 'Var' && seg.path.length === 1
    && seg.path[0].kind === 'Scalar' && isNumber(seg.path[0].value)) {
    const items = ctx.bindings.get(seg.head.name)?.items;
    const item = items?.[Number(seg.path[0].value.text)];
    if (item !== undefined) return segKey(item) === segKey(target) ? { kind: 'must' } : null;
  }
  if (seg.kind !== 'Var') return { kind: 'may', explain: explain(null) };
  const binding = ctx.bindings.get(seg.name);
  if (binding?.values !== undefined) {
    if (!binding.values.has(segKey(target))) return null;
    if (binding.values.size === 1) return { kind: 'must' };
    const list = binding.oneOf.map((v) => textOf(v)).join(', ');
    return { kind: 'may', explain: explain(`${shown} is one of [${list}]`) };
  }
  if (binding !== undefined) {
    return { kind: 'may', explain: explain(binding.suffix ? binding.suffix(shown) : null) };
  }
  if (ctx.inBody) return { kind: 'must' };
  return { kind: 'may', explain: explain(null) };
}

// Whether `ref` may read `node`, and how: {kind, explain} or null. `ctx` is the ref's context.
function refVerdict(ref, node, ctx) {
  const path = [...node.pkg, node.name];
  const target = [...path.map((v) => ({ scalar: v })), ...node.segments];
  let verdict = { kind: 'must' };
  const explains = [];
  const n = Math.min(ref.path.length, target.length);
  for (let i = 0; i < n; i += 1) {
    const seg = ref.path[i];
    const want = target[i];
    if (!('scalar' in want)) continue; // the node's own variable segment matches anything
    if (seg.kind === 'Scalar') {
      if (segKey(seg.value) !== segKey(want.scalar)) return null;
      continue;
    }
    const dyn = dynamicVerdict(seg, want.scalar, ctx);
    if (dyn === null) return null;
    if (dyn.kind === 'may') {
      verdict = { kind: 'may' };
      explains.push(dyn.explain);
    }
  }
  if (verdict.kind === 'may') verdict.explain = explains.join(' and ');
  return verdict;
}

// The ref as OPA names it in an explanation: the prefix that reaches the node.
function refPrefixText(ref, count) {
  let text = 'data';
  for (const seg of ref.path.slice(0, count)) {
    text += seg.kind === 'Scalar' ? refPathText([seg.value]).slice(4) : `[${seg.text}]`;
  }
  return text;
}

function addEdge(from, to, verdict, refText) {
  const prev = from.edges.find((e) => e.to === to);
  if (prev === undefined) from.edges.push({ to, ...verdict, refText, owner: from });
  else if (prev.kind === 'may' && verdict.kind === 'must') {
    prev.kind = 'must';
    delete prev.explain;
  }
}

// The edges one definition contributes. Refs are walked in source order; a call's own fn ref is
// the call edge, never a ref edge. Comprehension and `every` bodies start with no bindings: OPA
// does not narrow through them.
function defEdges(node, rule, nodes) {
  const args = new Map();
  for (const arg of rule.args ?? []) {
    if (arg.kind === 'Var') {
      args.set(arg.name, { bound: true, suffix: (name) => `${name} is an argument of ${node.label}` });
    }
  }
  const visit = (roots, bindings, inBody) => {
    const fnRefs = new Set();
    walk(roots, (n) => {
      if (n.kind === 'Call') fnRefs.add(n.fn);
    });
    walk(roots, (n) => {
      if (COMPR.has(n.kind) || n.kind === 'Every') {
        visit(children(n), new Map(), n.kind === 'Every');
        return false;
      }
      if (n.kind === 'Call' && n.target?.kind === 'function') {
        const to = nodes.find((cand) => cand.segments.length === 0
          && [...cand.pkg, cand.name].join('/') === n.target.path.join('/'));
        if (to !== undefined) addEdge(node, to, { kind: 'must' }, n.fn.text);
      }
      if (isDataRef(n) && !fnRefs.has(n)) {
        for (const to of nodes) {
          const verdict = refVerdict(n, to, { bindings, inBody });
          if (verdict !== null) {
            const count = Math.min(n.path.length, to.pkg.length + 1 + to.segments.length);
            addEdge(node, to, verdict, refPrefixText(n, count));
          }
        }
      }
      return true;
    });
  };
  for (let def = rule; def !== null && def !== undefined; def = def.else) {
    const bindings = new Map(args);
    for (const lit of def.body) bindLiteral(lit, bindings);
    visit(def.ref.path.filter((seg) => !keptSegment(seg)), bindings, false);
    visit([def.key, def.value].filter((t) => t !== null && t !== undefined), bindings, false);
    const running = new Map(args);
    for (const lit of def.body) {
      visit([lit], running, true);
      bindLiteral(lit, running);
    }
  }
}

/** Every node's edges, filled in place. */
export function buildEdges(nodes) {
  for (const node of nodes) for (const rule of node.defs) defEdges(node, rule, nodes);
}

/** The first cycle from `start` back to itself, {cycle, edges}, or null. */
export function findCycle(start) {
  const path = [start];
  const via = [];
  const onPath = new Set([start]);
  const safe = new Set();
  const frames = [{ node: start, idx: 0 }];
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    if (frame.idx >= frame.node.edges.length) {
      frames.pop();
      safe.add(frame.node);
      if (frame.node !== start) {
        path.pop();
        via.pop();
        onPath.delete(frame.node);
      }
      continue;
    }
    const edge = frame.node.edges[frame.idx];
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
