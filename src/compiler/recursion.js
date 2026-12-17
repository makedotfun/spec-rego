// L033-recursion: the `recursion` stage (DESIGN.md "Compile stages"): rules and functions that depend on
// themselves, directly or through other rules, as OPA v1.23.0's checkRecursion reports them. The graph's nodes
// are rule sets (every definition at one path, its `default` and `else` chain included); an edge runs from a
// definition to every rule set a `data` ref in it may read -- the set at the ref, under it, or above it --
// through heads, bodies, comprehensions, `every`, negation and `with` values and targets alike, a function
// call's name being such a ref. A ref segment that is not ground makes the edge a may-be edge, unless what is
// known of it rules the target out: a variable bound in the body to known values (`x = "q"`,
// `some x in ["q"]`), a ground composite segment, or a builtin call whose result type cannot be the segment.
// Every rule set on a cycle is reported, in reverse definition order (OPA reports the later of two mutually
// recursive rules first), a certain cycle in preference to a may-be one:
// `rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.p`, or `may be recursive` with the dynamic ref
// that closes the cycle explained, `(data.t[x] refers to data.t.p if x is "p")`, a variable known to range
// over a list carrying its list, `(x is one of ["p", "q"])` as OPA writes it.
//
// The core's `modules` stage checks a part of this itself, before the stages OPA runs first, and reports only
// the first short cycle it finds. When it refuses a program for recursion, the intervening stages are run here
// in their order (a refusal of theirs stands, as OPA's would), then this stage's own errors are thrown in the
// core's place -- or, where the core's may-be edge is one the known values rule out, the refusal is lifted and
// the pipeline goes on.

import { catalogueEntry } from '../core/catalogue.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage, stageOf } from '../core/registry.js';
import { KEYWORDS } from '../core/syntax.js';
import { refPathText, textOf } from '../core/text.js';
import { arrayOf, typeName } from '../core/value.js';
import { bindDomain, bindLiteral, groundValue, isWildcard, segKey } from './recursion/known.js';
import { treeNodeAt } from './modules.js';

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);
// The ref `ref` as OPA writes it in an explanation: ground segments dotted or bracketed, a dynamic segment
// in brackets as written.
function refText(ref) {
  const seg = (s) => {
    if (s.kind !== 'Scalar') return `[${s.text}]`;
    return typeof s.value === 'string' && IDENT.test(s.value) && !KEYWORD_SET.has(s.value)
      ? `.${s.value}`
      : `[${textOf(s.value)}]`;
  };
  return `data${ref.path.map(seg).join('')}`;
}

// Whether the dynamic segment `seg` may be the target segment `value`, and the condition that states it:
// [may, condition] with condition null where nothing can be stated, or null where it cannot be `value` at all.
function dynamicSeg(seg, value, env) {
  if (seg.kind === 'Var') {
    const known = env.get(seg.name);
    if (known !== undefined && known.values.length > 0 && !known.values.some((v) => segKey(v) === segKey(value))) return null;
    if (isWildcard(seg.name)) return [true, null];
    const listed = known?.listed && known.values.length > 0 ? ` (${seg.name} is one of ${textOf(arrayOf(known.values))})` : '';
    return [true, `${seg.name} is ${textOf(value)}${listed}`];
  }
  const ground = groundValue(seg);
  if (ground !== null) return segKey(ground[0]) === segKey(value) ? [false, null] : null;
  if (seg.kind === 'Call' && seg.target?.kind === 'builtin') {
    const result = catalogueEntry(seg.target.name)?.decl.result;
    if (result !== undefined && result.kind !== 'any' && result.kind !== typeName(value)) return null;
  }
  if (seg.kind === 'Template' && typeof value !== 'string') return null;
  if (['ArrayTerm', 'SetTerm', 'ObjectTerm'].includes(seg.kind)) return null;
  return [true, `${seg.text} is ${textOf(value)}`];
}

// The edge a `data` ref makes to the rule set at `path`, or null where the ref cannot read that set.
function refEdge(ref, path, env) {
  let may = false;
  const conds = [];
  const n = Math.min(ref.path.length, path.length);
  for (let i = 0; i < n; i += 1) {
    const seg = ref.path[i];
    if (seg.kind === 'Scalar') {
      if (segKey(seg.value) !== segKey(path[i])) return null;
    } else {
      const matched = dynamicSeg(seg, path[i], env);
      if (matched === null) return null;
      may = may || matched[0];
      if (matched[1] !== null) conds.push(matched[1]);
    }
  }
  const explain = may && conds.length > 0
    ? ` (${refText(ref)} refers to ${refPathText(path)} if ${conds.join(' and ')})`
    : '';
  return { may, explain };
}

function addEdge(from, to, edge) {
  const existing = from.edges.find((e) => e.to === to);
  if (existing === undefined) from.edges.push({ to, ...edge });
  else if (existing.may && !edge.may) Object.assign(existing, edge);
  else if (existing.explain === '' && edge.explain !== '') existing.explain = edge.explain;
}

function visitTerm(term, env, ctx) {
  if (term === null || term === undefined || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Ref': {
      if (term.head.kind === 'Var' && term.head.name === 'data') {
        for (const set of ctx.sets) {
          const edge = refEdge(term, set.path, env);
          if (edge !== null) addEdge(ctx.from, set, edge);
        }
      } else visitTerm(term.head, env, ctx);
      for (const seg of term.path) visitTerm(seg, env, ctx);
      return;
    }
    case 'Call':
      visitTerm(term.fn, env, ctx);
      for (const arg of term.args) visitTerm(arg, env, ctx);
      return;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) visitTerm(item, env, ctx);
      return;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        visitTerm(k, env, ctx);
        visitTerm(v, env, ctx);
      }
      return;
    case 'ArrayCompr':
    case 'SetCompr':
      visitTerm(term.term, visitBody(term.body, new Map(env), ctx), ctx);
      return;
    case 'ObjectCompr': {
      const inner = visitBody(term.body, new Map(env), ctx);
      visitTerm(term.key, inner, ctx);
      visitTerm(term.value, inner, ctx);
      return;
    }
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') visitTerm(part, env, ctx);
      return;
    default:
      return;
  }
}

function visitLiteral(lit, env, ctx) {
  for (const mod of lit.with ?? []) {
    visitTerm(mod.target, env, ctx);
    visitTerm(mod.value, env, ctx);
  }
  switch (lit.kind) {
    case 'Expr':
      visitTerm(lit.term, env, ctx);
      return;
    case 'SomeIn':
      visitTerm(lit.domain, env, ctx);
      return;
    case 'Every': {
      visitTerm(lit.domain, env, ctx);
      const inner = new Map(env);
      bindDomain(inner, lit.key, lit.value, lit.domain);
      visitBody(lit.body, inner, ctx);
      return;
    }
    case 'And':
    case 'Or': {
      const inner = new Map(env);
      visitBody(lit.left, inner, ctx);
      visitBody(lit.right, inner, ctx);
      return;
    }
    default:
      return;
  }
}

function visitBody(body, env, ctx) {
  for (const lit of body) {
    visitLiteral(lit, lit.negated ? new Map(env) : env, ctx);
    bindLiteral(env, lit);
  }
  return env;
}

// The rule sets of `program` in definition order (modules in file-name order, as OPA sorts them) and every
// definition with the set it belongs to, `else` links counted as definitions of their own.
function collect(program) {
  const ordered = program.modules
    .map((mod, i) => [`module-${i}.rego`, mod])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([, mod]) => mod);
  const sets = [];
  const byNode = new Map();
  const definitions = [];
  for (const mod of ordered) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      for (let r = rule; r !== null && r !== undefined; r = r.else) {
        const prefix = [r.ref.head.name];
        for (const seg of r.ref.path) {
          if (seg.kind !== 'Scalar') break;
          prefix.push(seg.value);
        }
        const node = treeNodeAt(program.tree, [...pkg, ...prefix]);
        if (node?.rules === null || node?.rules === undefined) continue;
        if (!byNode.has(node)) {
          byNode.set(node, { node, path: node.path, edges: [] });
          sets.push(byNode.get(node));
        }
        definitions.push({ rule: r, set: byNode.get(node) });
      }
    }
  }
  return { sets, definitions };
}

function visitDefinition({ rule, set }, sets) {
  const ctx = { sets, from: set };
  const headEnv = new Map();
  for (const lit of rule.body) bindLiteral(headEnv, lit);
  for (const seg of rule.ref.path) visitTerm(seg, headEnv, ctx);
  visitTerm(rule.key, headEnv, ctx);
  visitTerm(rule.value, headEnv, ctx);
  // The body in order, a binding counting only for the refs behind it -- save a head term the safety stage
  // hoisted into the body (`__local_r0__ = <head>`), whose refs the whole body stands ahead of.
  const env = new Map();
  for (const lit of rule.body) {
    const hoisted = lit.kind === 'Expr' && lit.term.kind === 'Call'
      && lit.term.args[0]?.kind === 'Var' && /^__local_r[0-9]+__$/.test(lit.term.args[0].name);
    visitLiteral(lit, hoisted ? headEnv : (lit.negated ? new Map(env) : env), ctx);
    bindLiteral(env, lit);
  }
}

// A cycle from `start` back to itself following edges in the order they were found, certain edges only where
// `certainOnly`: {cycle, edges}, or null.
function findCycle(start, certainOnly) {
  const path = [start];
  const via = [];
  const onPath = new Set([start]);
  const done = new Set();
  const dfs = (cur) => {
    for (const edge of cur.edges) {
      if (certainOnly && edge.may) continue;
      if (edge.to === start) return { cycle: [...path, start], edges: [...via, edge] };
      if (onPath.has(edge.to) || done.has(edge.to)) continue;
      path.push(edge.to);
      via.push(edge);
      onPath.add(edge.to);
      const hit = dfs(edge.to);
      if (hit !== null) return hit;
      path.pop();
      via.pop();
      onPath.delete(edge.to);
    }
    done.add(cur);
    return null;
  };
  return dfs(start);
}

/** The `recursion` stage: throws the rego_recursion_error of every rule set that depends on itself. */
export function checkRecursion(program) {
  if (program?.tree === null || program?.tree === undefined) return;
  const { sets, definitions } = collect(program);
  for (const definition of definitions) visitDefinition(definition, sets);
  const errors = [];
  for (const set of [...sets].reverse()) {
    const found = findCycle(set, true) ?? findCycle(set, false);
    if (found === null) continue;
    const mayEdge = found.edges.find((e) => e.may);
    const kind = mayEdge === undefined ? 'is recursive' : 'may be recursive';
    const chain = found.cycle.map((s) => refPathText(s.path)).join(' -> ');
    errors.push({ code: CODES.recursion, message: `rule ${refPathText(set.path)} ${kind}: ${chain}${mayEdge?.explain ?? ''}` });
  }
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The stages between `modules` and `recursion`, in their order: when the core's `modules` stage refuses a
// program for recursion, these are run first, as OPA runs them, and this stage's answer stands in the core's
// place (or lifts the refusal, where the known values rule the core's may-be edge out). The core's type
// checks likewise run in `modules`, before this stage: a type refusal of a program with a cycle is this
// stage's to answer first, OPA's recursion standing before its types, so the same review runs there and
// lets the refusal stand only where no cycle is found.
const BEFORE = ['locals', 'declarations', 'annotations', 'conflicts', 'functions', 'safety'];

onStageError((stage, error, program) => {
  if (stage !== 'modules' || program.tree === null || program.tree === undefined) return false;
  if (error?.code !== CODES.recursion && error?.code !== CODES.type) return false;
  for (const name of BEFORE) stageOf(name)?.(program);
  checkRecursion(program);
  return error.code === CODES.recursion;
});
