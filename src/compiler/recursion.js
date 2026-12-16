// L033-recursion: Recursion: rules and functions that depend on themselves, rego_recursion_error
// (DESIGN.md "Compile stages"). OPA v1.23.0's dependency graph: a rule depends on every rule
// a data ref in its body or head may select, a ref through a variable term only possibly,
// narrowed by the values the body ahead of it binds that variable to (recursion/origins.js).
// Every rule on a cycle is reported, in location order, a cycle closing only through a
// variable term as "may be recursive" with its cause (recursion/cause.js). The algorithm
// follows OPA's v1/ast/compile.go, Copyright 2016 The OPA Authors, Apache License 2.0.
//
// The core's modules stage reports a short cycle itself, by a reduced check, before the
// stages OPA runs ahead of recursion. That refusal is superseded here: the program is
// snapshotted as the modules stage left it (OPA builds its graph before safety reorders a
// body, so binding order is the written order), the compile goes on, and this stage reports
// the cycle itself.

import { clone, walk } from '../core/ast-walk.js';
import { onBeforeStage, onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { headLocals } from '../core/head-locals.js';
import { defineStage } from '../core/registry.js';
import { compare, equal } from '../core/value.js';
import { causeText } from './recursion/cause.js';
import { expandSegments, knownBefore, orderedBindings, varOrigins } from './recursion/origins.js';
import { collectRefs } from './recursion/refs.js';
import { recursionReview } from './recursion/review.js';
import { countVar, refText, segmentOf } from './recursion/terms.js';

/** The most errors one compile reports, as OPA's error limit. */
const MAX_ERRORS = 10;

const snapshots = new WeakMap();
// One graph entry a rule: an else clause is an entry of its own, named by the same ref and
// taking the head rule's arguments. `ground` is its ref's ground-prefix length.
function entriesOf(modules) {
  const { names } = headLocals(modules);
  const entries = [];
  modules.forEach((mod, moduleIndex) => {
    const pkg = mod.package.path.map((seg) => ({ kind: 'const', value: seg.value, node: seg }));
    mod.rules.forEach((rule, index) => {
      const chain = [];
      for (let r = rule; r !== null && r !== undefined; r = r.else) {
        const segs = [
          { kind: 'var', name: 'data', node: null },
          ...pkg,
          { kind: 'const', value: r.ref.head.name, node: r.ref.head },
          ...r.ref.path.map(segmentOf),
        ];
        const shown = segs.map((seg) => (seg.kind === 'term' && names.has(seg.node)
          ? { kind: 'var', name: names.get(seg.node), node: seg.node }
          : seg));
        let ground = segs.length;
        for (let i = 1; i < segs.length; i += 1) {
          if (segs[i].kind !== 'const') {
            ground = i;
            break;
          }
        }
        const entry = {
          rule: r,
          args: r.args ?? rule.args,
          segs,
          ground,
          name: refText(shown),
          file: `module-${r.module ?? moduleIndex}.rego`,
          line: r.line ?? rule.line ?? 1,
          index,
          top: r === rule,
          chain,
          edges: [],
          dynamic: [],
          bounds: new Map(),
        };
        chain.push(entry);
        entries.push(entry);
      }
    });
  });
  return entries;
}

// The generation order of the errors, before sorting by location: OPA walks its rule tree
// depth first, children in value order, a node's rules before everything below it, each rule
// followed by its else chain: ground prefixes lexicographically, ties by file and place.
function generationOrder(entries) {
  const tops = entries.filter((e) => e.top);
  tops.sort((a, b) => {
    const n = Math.min(a.ground, b.ground);
    for (let i = 1; i < n; i += 1) {
      const c = compare(a.segs[i].value, b.segs[i].value);
      if (c !== 0) return c;
    }
    if (a.ground !== b.ground) return a.ground - b.ground;
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    return a.index - b.index;
  });
  return tops.flatMap((e) => e.chain);
}

// The variables that may have a value at body literal `at`: the head's, which a caller can
// bind, and those of the literals ahead of it.
function boundVars(entry, at) {
  const cached = entry.bounds.get(at);
  if (cached !== undefined) return cached;
  const bound = new Set();
  const head = [...(entry.args ?? []), entry.rule.key, entry.rule.value, ...entry.rule.ref.path]
    .filter((n) => n !== null && n !== undefined);
  walk(head, (node) => {
    if (node.kind === 'Var') bound.add(node.name);
  });
  const body = entry.rule.body ?? [];
  walk(body.slice(0, Math.min(at, body.length)), (node) => {
    if (node.kind === 'Var') bound.add(node.name);
  });
  entry.bounds.set(at, bound);
  return bound;
}

const withoutShadowed = (set, shadowed) => (shadowed.size === 0
  ? set
  : new Set([...set].filter((name) => !shadowed.has(name))));

const knownWithoutShadowed = (known, shadowed) => (shadowed.size === 0
  ? known
  : new Map([...known].filter(([name]) => !shadowed.has(name))));

// Whether the ref `segs` may select `target`: it matches the ground prefix wherever it is
// ground itself, and past the prefix no ground segments disagree, so sibling leaves under a
// variable do not collide.
function selects(segs, target) {
  const shared = Math.min(segs.length, target.ground);
  for (let i = 1; i < shared; i += 1) {
    if (segs[i].kind === 'const' && !equal(segs[i].value, target.segs[i].value)) return false;
  }
  const n = Math.min(segs.length, target.segs.length);
  for (let i = target.ground; i < n; i += 1) {
    if (segs[i].kind === 'const' && target.segs[i].kind === 'const'
      && !equal(segs[i].value, target.segs[i].value)) return false;
  }
  return true;
}

// Whether the ref `segs` selects `target` whatever its variable terms hold. A variable not
// in `bound` occurring once has no value yet, so it enumerates like a wildcard; any other
// non-ground term may or may not select the rule, its position collected when asked.
function selectsOutright(segs, target, bound, positions) {
  let outright = true;
  const n = Math.min(segs.length, target.segs.length);
  for (let i = 1; i < n; i += 1) {
    if (target.segs[i].kind !== 'const') continue;
    const seg = segs[i];
    if (seg.kind === 'var' && !bound.has(seg.name) && countVar(segs, seg.name) === 1) continue;
    if (seg.kind === 'const') {
      if (!equal(seg.value, target.segs[i].value)) return false;
      continue;
    }
    if (positions === null) return false;
    outright = false;
    positions.push(i);
  }
  return outright;
}

function buildGraph(entries) {
  const tops = entries.filter((e) => e.top);
  for (const entry of entries) {
    const bindings = orderedBindings(entry.rule.body ?? []);
    const deps = [];
    for (const ref of collectRefs(entry)) {
      const known = knownWithoutShadowed(knownBefore(bindings, ref.at), ref.shadowed);
      const expanded = expandSegments(ref.segs, known);
      const sel = expanded.length === 1 ? expanded[0] : ref.segs;
      const bound = withoutShadowed(boundVars(entry, ref.at), ref.shadowed);
      const dynamic = ref.segs.slice(1).some((seg) => seg.kind !== 'const');
      for (const concrete of expanded) {
        for (const target of tops) {
          if (!selects(concrete, target)) continue;
          deps.push({
            src: ref.segs,
            srcNode: ref.node,
            sel,
            at: ref.at,
            bound,
            shadowed: ref.shadowed,
            rule: target,
            outright: !dynamic || selectsOutright(sel, target, bound, null),
          });
          for (const member of target.chain) {
            if (!entry.edges.includes(member)) entry.edges.push(member);
          }
        }
      }
    }
    entry.dynamic = dynamicGroups(entry, deps);
  }
}

// The refs of `entry` selecting a rule only through a variable term, grouped by ref,
// leaving out a rule another ref selects outright.
function dynamicGroups(entry, deps) {
  if (!deps.some((d) => !d.outright)) return [];
  const outright = new Set(deps.filter((d) => d.outright).map((d) => d.rule));
  const groups = [];
  for (const dep of deps) {
    if (outright.has(dep.rule)) continue;
    const last = groups[groups.length - 1];
    if (last === undefined || last.srcNode !== dep.srcNode) {
      groups.push({
        src: dep.src,
        srcNode: dep.srcNode,
        sel: dep.sel,
        at: dep.at,
        bound: dep.bound,
        shadowed: dep.shadowed,
        rules: [],
        origins: varOrigins(entry, dep.at, dep.sel, dep.shadowed),
      });
    }
    groups[groups.length - 1].rules.push(dep.rule);
  }
  return groups;
}

// The first dynamic ref of `entry` that may make it depend on `target`, if any.
function dynamicCauseOf(entry, target) {
  return entry.dynamic.find((g) => g.rules.some((top) => top.chain.includes(target)));
}

// The first path from `start` back to itself, depth first in written order, or null.
function findCycle(start, outrightOnly) {
  const visited = new Set();
  const search = (entry) => {
    if (visited.has(entry)) return null;
    visited.add(entry);
    for (const next of entry.edges) {
      if (outrightOnly && dynamicCauseOf(entry, next) !== undefined) continue;
      if (next === start) return [entry, start];
      const path = search(next);
      if (path !== null) return [entry, ...path];
    }
    return null;
  };
  return search(start);
}

function cycleError(start) {
  let path = findCycle(start, false);
  if (path === null) return null;
  const dynamicAt = path.findIndex((entry, i) => i > 0
    && dynamicCauseOf(path[i - 1], entry) !== undefined);
  let cause = '';
  let kind = 'is recursive';
  if (dynamicAt > 0) {
    const outright = findCycle(start, true); // a dynamic cycle may hide an outright one
    if (outright !== null) {
      path = outright;
    } else {
      kind = 'may be recursive';
      const edge = dynamicCauseOf(path[dynamicAt - 1], path[dynamicAt]);
      const positions = [];
      selectsOutright(edge.sel, path[dynamicAt], edge.bound, positions);
      cause = causeText(edge, path[dynamicAt - 1], path[dynamicAt], positions, dynamicAt > 1);
    }
  }
  const chain = path.map((e) => e.name).join(' -> ');
  const message = `rule ${start.name} ${kind}: ${chain}${cause}`;
  return { file: start.file, line: start.line, code: CODES.recursion, message };
}

/** The `recursion` compile stage: every cycle of the rule graph reported. */
export function checkRecursion(program) {
  const modules = snapshots.get(program.modules) ?? program.modules;
  if (!Array.isArray(modules) || modules.length === 0) return;
  const entries = entriesOf(modules);
  if (entries.length === 0) return;
  buildGraph(entries);
  const errors = [];
  for (const start of generationOrder(entries)) {
    const error = cycleError(start);
    if (error !== null) errors.push(error);
    if (errors.length >= MAX_ERRORS) break;
  }
  if (errors.length === 0) return;
  errors.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1
    : a.line - b.line || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0)));
  const reported = errors.map(({ code, message }) => ({ code, message }));
  if (errors.length >= MAX_ERRORS) reported.push({ code: CODES.compile, message: 'error limit reached' });
  throw compileErrors(reported);
}

defineStage('recursion', checkRecursion);

// The graph is read from the program as written, before safety reorders a body.
function snapshot(program) {
  if (!Array.isArray(program.modules) || snapshots.has(program.modules)) return;
  try {
    snapshots.set(program.modules, clone(program.modules));
  } catch { /* checked as it stands at this stage */ }
}
onBeforeStage('safety', snapshot);
onStageError(recursionReview(checkRecursion, snapshot), 1);
