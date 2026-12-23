// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"): rules and
// functions that depend on themselves, reported as OPA v1.23.0's checkRecursion reports
// them over its rule graph (v1/ast/compile.go). A cycle through a ref's variable term is
// only possible, so it is `may be recursive` with the cause of its first dynamic edge;
// a variable a body binds ahead of the ref to known constant values narrows the ref, and
// a variable the ref reaches first enumerates like a wildcard, so that cycle is certain.

import { clone } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { compareStrings, equal } from '../core/value.js';
import { expandSegments, knownBefore, orderedBindings, varOrigins } from './recursion/bindings.js';
import { dynamicCause, selectsRule } from './recursion/cause.js';
import { constantValue, dataRefText, refsIn, varsIn } from './recursion/terms.js';

const scalar = (value) => ({ kind: 'Scalar', value, text: '' });

// Rule bodies as they stood before the safety stage reordered them, keyed by the
// program's modules array, captured when an earlier stage's refusal passes through
// the review below. OPA builds its graph before safety reorders, so a binding that
// stood after a ref does not narrow it however safety later moves it.
const snapshots = new WeakMap();

function snapshotRules(program) {
  if (snapshots.has(program.modules)) return;
  const snapshot = new Map();
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let current = rule; current !== null && current !== undefined; current = current.else) {
        snapshot.set(current, {
          body: clone(current.body), args: clone(current.args), key: clone(current.key),
          value: clone(current.value), ref: { path: clone(current.ref.path) },
        });
      }
    }
  }
  snapshots.set(program.modules, snapshot);
}

// Every rule definition of the program, each `else` its own entry, in file-name order
// of the modules and then source order: the order OPA's sorted errors come out in.
function ruleEntries(modules, snapshot) {
  const ordered = modules
    .map((mod, index) => ({ mod, name: `module-${index}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name));
  const entries = [];
  for (const { mod } of ordered) {
    const pkg = mod.package.path.map((seg) => scalar(seg.value));
    for (const rule of mod.rules) {
      let base = null;
      for (let current = rule; current !== null && current !== undefined; current = current.else) {
        const view = snapshot?.get(current) ?? {
          body: current.body, args: current.args, key: current.key,
          value: current.value, ref: { path: current.ref.path },
        };
        const refSegments = [...pkg, scalar(current.ref.head.name), ...view.ref.path];
        const entry = {
          rule: current,
          view,
          refSegments,
          refText: dataRefText(refSegments),
          order: entries.length,
          base: null,
          chain: [],
          edges: new Set(),
          causes: new Map(),
        };
        if (base === null) base = entry;
        entry.base = base;
        base.chain.push(entry);
        entries.push(entry);
      }
    }
  }
  return entries;
}

// Whether a ref with `segments` may select the rule at `target`: every position where
// both are constant agrees, as OPA's GetRulesDynamic walks the rule tree.
function maySelect(segments, target) {
  const count = Math.min(segments.length, target.length);
  for (let i = 0; i < count; i += 1) {
    const value = constantValue(segments[i]);
    const targetValue = constantValue(target[i]);
    if (value !== undefined && targetValue !== undefined && !equal(value, targetValue)) return false;
  }
  return true;
}

// The variables that may have a value when the body expression at `at` is evaluated:
// those in the rule's head and in the expressions ahead of it.
function varsBefore(rule, at) {
  const vars = new Set();
  for (const seg of rule.ref.path) varsIn(seg, vars);
  for (const arg of rule.args ?? []) varsIn(arg, vars);
  varsIn(rule.key, vars);
  varsIn(rule.value, vars);
  for (const literal of rule.body.slice(0, Math.min(at, rule.body.length))) varsIn(literal, vars);
  return vars;
}

// The data refs of a rule with the body index each sits at: the body in order, then the
// head (evaluated after the body), as OPA's walkRuleDependencies visits them.
function ruleRefs(rule) {
  const refs = [];
  rule.body.forEach((literal, at) => {
    for (const ref of refsIn(literal)) refs.push({ ref, at });
  });
  const head = [...rule.ref.path, ...(rule.args ?? []), rule.key, rule.value];
  for (const term of head) {
    if (term !== null && term !== undefined) {
      for (const ref of refsIn(term)) refs.push({ ref, at: rule.body.length });
    }
  }
  return refs;
}

// One rule's dependencies: [{srcId, srcSegments, selSegments, at, bound, target, static}]
// where target is a base entry and selSegments is the ref narrowed to a single ref
// when narrowing leaves exactly one, the ref as written otherwise.
function dependenciesOf(entry, bases) {
  const rule = entry.view;
  const bindings = orderedBindings(rule.body);
  const deps = [];
  ruleRefs(rule).forEach(({ ref, at }, srcId) => {
    if (ref.head.kind !== 'Var' || ref.head.name !== 'data') return;
    const srcSegments = ref.path;
    const hasVar = srcSegments.some((seg) => constantValue(seg) === undefined);
    const known = hasVar ? knownBefore(bindings, at) : new Map();
    const expanded = hasVar ? expandSegments(srcSegments, known) : [srcSegments];
    const selSegments = expanded.length === 1 ? expanded[0] : srcSegments;
    const bound = hasVar ? varsBefore(rule, at) : new Set();
    for (const segments of expanded) {
      for (const target of bases) {
        if (!maySelect(segments, target.refSegments)) continue;
        const staticEdge = !hasVar || selectsRule(selSegments, target.refSegments, bound);
        deps.push({ srcId, srcSegments, selSegments, at, bound, target, static: staticEdge });
      }
    }
  });
  return deps;
}

// The dynamic refs of one rule: the refs that may select a rule only through a variable
// term, leaving out rules another ref selects outright, grouped by ref in order.
function dynamicRefs(entry, deps) {
  if (!deps.some((dep) => !dep.static)) return [];
  const staticTargets = new Set(deps.filter((dep) => dep.static).map((dep) => dep.target));
  const groups = [];
  for (const dep of deps) {
    if (staticTargets.has(dep.target)) continue;
    if (groups.length === 0 || groups[groups.length - 1].srcId !== dep.srcId) {
      groups.push({
        srcId: dep.srcId,
        srcSegments: dep.srcSegments,
        selSegments: dep.selSegments,
        at: dep.at,
        bound: dep.bound,
        targets: [],
        origins: varOrigins(entry.view, dep.at, dep.selSegments),
      });
    }
    groups[groups.length - 1].targets.push(dep.target);
  }
  return groups;
}

function buildGraph(entries) {
  const bases = entries.filter((entry) => entry.base === entry);
  for (const entry of entries) {
    const deps = dependenciesOf(entry, bases);
    for (const dep of deps) {
      for (const node of dep.target.chain) entry.edges.add(node);
    }
    for (const group of dynamicRefs(entry, deps)) {
      for (const target of group.targets) {
        for (const node of target.chain) {
          if (!entry.causes.has(node)) entry.causes.set(node, group);
        }
      }
    }
  }
}

const sortedEdges = (entry, staticOnly) => [...entry.edges]
  .filter((node) => !staticOnly || !entry.causes.has(node))
  .sort((a, b) => compareStrings(a.refText, b.refText) || a.order - b.order);

// A path from `start` back to itself, depth first as OPA's util.DFSPath finds it, or null.
function cyclePath(start, staticOnly) {
  const visited = new Set();
  const search = (node, path) => {
    visited.add(node);
    for (const next of sortedEdges(node, staticOnly)) {
      if (next === start) return [...path, start];
      if (visited.has(next)) continue;
      const found = search(next, [...path, next]);
      if (found !== null) return found;
    }
    return null;
  };
  return search(start, [start]);
}

function recursionError(entry) {
  let path = cyclePath(entry, false);
  if (path === null) return null;
  let kind = 'is recursive';
  let cause = '';
  const dynamicAt = path.findIndex((node, i) => i > 0 && path[i - 1].causes.has(node));
  if (dynamicAt > 0) {
    const staticPath = cyclePath(entry, true);
    if (staticPath !== null) path = staticPath;
    else {
      kind = 'may be recursive';
      const edge = path[dynamicAt - 1].causes.get(path[dynamicAt]);
      cause = dynamicCause(edge, path[dynamicAt - 1], path[dynamicAt], dynamicAt > 1);
    }
  }
  const chain = path.map((node) => node.refText).join(' -> ');
  return { code: CODES.recursion, message: `rule ${entry.refText} ${kind}: ${chain}${cause}` };
}

/** The `recursion` stage: every rule that depends on itself, in OPA's order. */
export function checkRecursion(program) {
  const entries = ruleEntries(program.modules, snapshots.get(program.modules));
  buildGraph(entries);
  const errors = entries.map(recursionError).filter((error) => error !== null);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The core's modules stage reports a short cycle itself, before the stages OPA runs
// ahead of recursion (locals, conflicts, undefined functions, safety) and with a
// simplified cause; that refusal is this stage's to make, so it is set aside and the
// program compiles on to here, where narrowing may also clear the cycle entirely.
const BEFORE_SAFETY = new Set(['modules', 'locals', 'declarations', 'annotations', 'conflicts', 'functions']);

onStageError((stage, error, program) => {
  if (BEFORE_SAFETY.has(stage) && program.tree !== null) snapshotRules(program);
  return stage === 'modules' && error?.code === CODES.recursion && program.tree !== null;
});
