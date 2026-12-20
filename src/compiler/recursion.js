// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"). A rule set
// that reads its own document, directly or through other rule sets, is a compile error in
// OPA v1.23.0 (`rego_recursion_error`), whether the reference is ground (`is recursive`)
// or passes through a dynamic ref segment (`may be recursive`, with the values that would
// close it). The graph itself lives in ./recursion/graph.js; this file reads the program
// into it: every rule definition (default and else chains included) contributes the data
// refs it reads, resolved to data refs by the modules stage, function calls included
// through their fn ref. A document a `with` modifier replaces is not read inside that
// literal; the value it is replaced with is read in the outer context and does count.
// A variable head segment keeps its place in the set's pattern, so `p[x].foo` and
// `p[x].bar` are different sets and do not collide, as OPA has it.

import { children } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText, textOf } from '../core/text.js';
import { keyOf } from '../core/value.js';
import { treeNodeAt } from './modules.js';
import { edgeTo, recursiveNodes } from './recursion/graph.js';

// The pattern of a rule definition's document: the package and head name as values, then
// each head segment as {value} or {any, name} for a variable segment.
function patternOf(pkg, def) {
  const segs = [...pkg, def.ref.head.name].map((value) => ({ value }));
  for (const seg of def.ref.path) {
    segs.push(seg.kind === 'Scalar' ? { value: seg.value } : { any: true, name: seg.text ?? seg.name ?? '_' });
  }
  return segs;
}

function labelOf(pattern) {
  let label = 'data';
  for (const seg of pattern) {
    label += seg.any ? `[${seg.name}]` : refPathText([seg.value]).slice('data'.length);
  }
  return label;
}

// The rule sets of the program in first-definition order, each {pattern, label, edges},
// and the set each rule definition belongs to. Modules are read in file-name order, the
// order the modules stage built the tree in.
function ruleSets(program) {
  const ordered = program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((entry) => entry.mod);
  const sets = [];
  const byKey = new Map();
  const owner = new Map();
  for (const mod of ordered) {
    const pkg = mod.package.path.map((seg) => seg.value);
    for (const rule of mod.rules) {
      for (let def = rule; def; def = def.else) {
        const ground = [...pkg, def.ref.head.name];
        for (const seg of def.ref.path) {
          if (seg.kind !== 'Scalar') break;
          ground.push(seg.value);
        }
        if (treeNodeAt(program.tree, ground)?.rules == null) continue;
        const pattern = patternOf(pkg, def);
        const key = pattern.map((seg) => (seg.any ? '*' : keyOf(seg.value))).join('/');
        let set = byKey.get(key);
        if (set === undefined) {
          set = { pattern, label: labelOf(pattern), edges: [] };
          byKey.set(key, set);
          sets.push(set);
        }
        owner.set(def, set);
      }
    }
  }
  return { ordered, sets, owner };
}

function addEdge(set, target, may, explain) {
  const prev = set.edges.find((edge) => edge.to === target);
  if (prev === undefined) set.edges.push({ to: target, may, explain });
  else if (prev.may && !may) {
    prev.may = false;
    prev.explain = '';
  }
}

// The scalar values a term is known to take, or null: a scalar, or an array or set of
// scalars (`some name in ["test", "other"]`).
function knownValues(term) {
  if (term?.kind === 'Scalar') return [term.value];
  if (term?.kind === 'ArrayTerm' || term?.kind === 'SetTerm') {
    return term.items.every((item) => item.kind === 'Scalar')
      ? term.items.map((item) => item.value)
      : null;
  }
  return null;
}

// Variables of one definition narrowed to known scalar values by its top-level body:
// `some x in [...]`, `x := v`, `x = v` and `x in [...]`, intersected over bindings.
function narrowedVars(def) {
  const known = new Map();
  const narrow = (name, values) => {
    if (values === null) return;
    const prev = known.get(name);
    known.set(name, prev === undefined
      ? values
      : prev.filter((v) => values.some((w) => keyOf(v) === keyOf(w))));
  };
  for (const lit of def.body ?? []) {
    if (lit.kind === 'SomeIn' && lit.value?.kind === 'Var') {
      narrow(lit.value.name, knownValues(lit.domain));
    } else if (lit.kind === 'Expr' && lit.term.kind === 'Call') {
      const [a, b] = lit.term.args;
      const name = lit.term.target?.name;
      if ((name === 'assign' || name === 'eq' || name === 'internal.member_2') && a?.kind === 'Var') {
        narrow(a.name, knownValues(b));
      } else if (name === 'eq' && b?.kind === 'Var') {
        narrow(b.name, knownValues(a));
      }
    }
  }
  return known;
}

// Whether a replaced document path (ground values) overlaps a set's pattern, so a read
// of that set inside the `with` literal reads the replacement, not the rule.
function replacedCovers(replaced, pattern) {
  const shared = Math.min(replaced.length, pattern.length);
  for (let i = 0; i < shared; i += 1) {
    if (!pattern[i].any && keyOf(replaced[i]) !== keyOf(pattern[i].value)) return false;
  }
  return true;
}

// Every data read of one rule definition as an edge of its set: a data ref, or the bare
// `data` document, which reads every rule set there is. `replaced` holds the ground
// paths `with` modifiers around the current node replace.
function readEdges(def, set, sets) {
  const known = narrowedVars(def);
  const visit = (node, replaced) => {
    if (node === def.else) return;
    if (node === def.ref) {
      for (const seg of node.path) visit(seg, replaced);
      return;
    }
    const mods = node.with ?? [];
    if (mods.length > 0) {
      const inner = [...replaced];
      for (const mod of mods) {
        if (mod.target?.head?.name === 'data'
          && mod.target.path.every((seg) => seg.kind === 'Scalar')) {
          inner.push(mod.target.path.map((seg) => seg.value));
        }
        visit(mod.value, replaced);
      }
      for (const child of children(node)) {
        if (!mods.some((mod) => mod.target === child || mod.value === child)) visit(child, inner);
      }
      return;
    }
    if (node.kind === 'Var' && node.name === 'data') {
      for (const target of sets) {
        if (!replaced.some((path) => replacedCovers(path, target.pattern))) {
          addEdge(set, target, false, '');
        }
      }
    } else if (node.kind === 'Ref' && node.head.kind === 'Var' && node.head.name === 'data') {
      const segs = node.path.map((seg) => (seg.kind === 'Var' && known.has(seg.name)
        ? { ...seg, known: known.get(seg.name) }
        : seg));
      for (const target of sets) {
        if (replaced.some((path) => replacedCovers(path, target.pattern))) continue;
        const edge = edgeTo(segs, target.pattern, keyOf, textOf);
        if (edge === null) continue;
        const explain = edge.may && edge.bindings.length > 0
          ? ` (${node.text} refers to ${target.label} if ${edge.bindings.join(' and ')})`
          : '';
        addEdge(set, target, edge.may, explain);
      }
    }
    if (node.kind === 'Ref') {
      // The head var is not a bare `data` read; only the segments (and a computed
      // head term) can read further documents.
      if (node.head.kind !== 'Var') visit(node.head, replaced);
      for (const seg of node.path) visit(seg, replaced);
      return;
    }
    for (const child of children(node)) visit(child, replaced);
  };
  visit(def, []);
}

/**
 * The `recursion` compile stage: report every rule set on a dependency cycle, in reverse
 * definition order (OPA reports the later rule of a mutually recursive pair first), each
 * as `rule <ref> is|may be recursive: <ref> -> ... -> <ref>` with a may edge's values.
 */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const { ordered, sets, owner } = ruleSets(program);
  for (const mod of ordered) {
    for (const rule of mod.rules) {
      for (let def = rule; def; def = def.else) {
        const set = owner.get(def);
        if (set !== undefined) readEdges(def, set, sets);
      }
    }
  }
  const edgesOf = new Map(sets.map((set) => [set, set.edges]));
  const found = recursiveNodes([...sets].reverse(), edgesOf);
  if (found.size === 0) return;
  const errors = [...found].map(([set, hit]) => {
    const mayEdge = hit.edges.find((edge) => edge.may);
    const kind = mayEdge === undefined ? 'is recursive' : 'may be recursive';
    const chain = hit.cycle.map((node) => node.label).join(' -> ');
    return {
      code: CODES.recursion,
      message: `rule ${set.label} ${kind}: ${chain}${mayEdge?.explain ?? ''}`,
    };
  });
  throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The modules stage carries a reduced recursion check (the first short cycle only, in
// definition order) for the leaves that landed before this one. OPA reports every
// recursive rule, later definitions first, after safety; supersede the reduced error so
// the stages between run in OPA's order and this stage reports in full. The families the
// modules stage runs after its recursion check are the type checker's, whose stages run
// after this one, so nothing they would refuse is lost.
onStageError((stage, error, program) => stage === 'modules'
  && error?.code === CODES.recursion
  && program.tree !== null
  && program.tree !== undefined);
