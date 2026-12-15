// L033-recursion: the `recursion` compile stage (DESIGN.md "Compile stages"). No rule or
// function may depend on itself, directly or through other rules: every cycle of the dependency
// graph is reported as `rego_recursion_error`, one error a rule on it, in OPA's words. A cycle
// that passes through a dynamic part of a ref is only possible, so it reads "may be recursive"
// and names the ref that closes it, the values its terms would need, and where they come from;
// a variable the ref itself enumerates is no such part, and a variable bound ahead of the ref
// to known constants narrows it before the graph is built (recursion/graph.js).
//
// Adapted from OPA v1.23.0's checkRecursion (v1/ast/compile.go), Copyright 2016 The OPA
// Authors, Apache License 2.0; see docs/leaves/L033-recursion.md.

import { catalogueEntry } from '../core/catalogue.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { compare, typeName } from '../core/value.js';
import { buildGraph, dynamicCauseOf, refSelectsRule } from './recursion/graph.js';
import {
  constantValue, refText, termKey, termText, valueMembers,
} from './recursion/terms.js';

// How many term conditions a message spells out, how many values of a collection it lists, and
// how many errors one compilation records: OPA's own bounds.
const MAX_CONDITIONS = 2;
const MAX_MEMBERS = 5;
const MAX_ERRORS = 10;

const ruleText = (entry) => refText(entry.terms);

// A path from `start` back to itself over `edgesOf`, depth first, or null.
function cycleFrom(edgesOf, start) {
  const visited = new Set();
  const visit = (u) => {
    if (visited.has(u)) return null;
    visited.add(u);
    for (const v of edgesOf(u)) {
      if (v === start) return [u, start];
      const path = visit(v);
      if (path !== null) return [u, ...path];
    }
    return null;
  };
  return visit(start);
}

// The terms of `ref` at `positions`, each with the value the rule's ref needs there, once a
// term. A term needing two values cannot select the rule, so there is no condition to give.
function causeConditions(ref, target, positions) {
  const conds = [];
  for (const pos of positions) {
    const seen = conds.find((c) => termKey(c.term) === termKey(ref[pos]));
    if (seen === undefined) conds.push({ pos, term: ref[pos], value: target.terms[pos] });
    else if (compare(constantValue(seen.value), constantValue(target.terms[pos])) !== 0) return null;
  }
  return conds;
}

function typeAdmits(type, kind) {
  if (type.kind === 'any') return type.of.length === 0 || type.of.some((t) => typeAdmits(t, kind));
  return type.kind === kind;
}

// Whether the builtin's declared result type admits a scalar of `value`'s type. Anything the
// catalogue cannot tell is admitted.
function builtinMayReturn(name, value) {
  const entry = catalogueEntry(name);
  const kind = typeName(value);
  if (entry === undefined || !['null', 'boolean', 'number', 'string'].includes(kind)) return true;
  return typeAdmits(entry.decl.result, kind);
}

// A condition on a variable that cannot hold the value: one from a collection that does not
// hold it, or one computed by a builtin whose result type rules it out.
function unchecked(edge, conds) {
  return conds.some((cond) => {
    const term = edge.ref[cond.pos];
    const origin = term.kind === 'Var' ? edge.origins.get(term.name) : undefined;
    if (origin === undefined) return false;
    const value = constantValue(cond.value);
    if (origin.kind === 'collection') {
      return !valueMembers(origin.collection).some((m) => compare(m, value) === 0);
    }
    return origin.kind === 'builtin' && !builtinMayReturn(origin.builtin, value);
  });
}

function originNote(edge, from, cond) {
  const term = edge.ref[cond.pos];
  const shown = termText(cond.term);
  if (term.kind === 'Ref') {
    return term.head.kind === 'Var' && term.head.name === 'data'
      ? "rule values aren't known at compile time" : '';
  }
  const origin = term.kind === 'Var' ? edge.origins.get(term.name) : undefined;
  if (origin === undefined) return '';
  switch (origin.kind) {
    case 'input': return `${shown} comes from ${refText(origin.ref)}`;
    case 'rule':
      return `${shown} comes from rule ${refText(origin.ref)}, whose value isn't known at compile time`;
    case 'collection': {
      const members = valueMembers(origin.collection);
      return members.length > MAX_MEMBERS
        ? `${shown} is one of ${members.length} values` : `${shown} is one of ${textOf(origin.collection)}`;
    }
    case 'builtin': return `${shown} is computed by ${origin.builtin}`;
    case 'headKey': return `${shown} is a key of ${ruleText(from)}`;
    default: return `${shown} is an argument of ${ruleText(from)}`;
  }
}

// The first dynamic edge on `path`, described: the ref that closes the cycle and, where short
// enough, the values its terms need for that.
function dynamicCause(graph, path) {
  for (let i = 1; i < path.length; i += 1) {
    const edge = dynamicCauseOf(graph, path[i - 1], path[i]);
    if (edge === null) continue;
    const target = path[i];
    // Past the target's length, the ref only reads from the rule's value.
    const ref = edge.ref.slice(0, Math.min(edge.ref.length, target.terms.length));
    let text = ` (${refText(ref)}`;
    if (i > 1) text += ` in ${ruleText(path[i - 1])}`;
    const positions = [];
    refSelectsRule(edge.sel, target, edge.bound, positions);
    const conds = causeConditions(ref, target, positions);
    if (conds === null || conds.length === 0 || conds.length > MAX_CONDITIONS || unchecked(edge, conds)) {
      text += ` could refer to ${ruleText(target)}`;
    } else {
      text += ` refers to ${ruleText(target)}`;
      conds.forEach((cond, j) => {
        text += `${j === 0 ? ' if ' : ' and '}${termText(cond.term)} is ${termText(cond.value)}`;
        const note = originNote(edge, path[i - 1], cond);
        if (note !== '') text += ` (${note})`;
      });
    }
    return `${text})`;
  }
  return '';
}

function errorOf(graph, entry) {
  const edgesOf = (u) => [...graph.edges.get(u) ?? []];
  let path = cycleFrom(edgesOf, entry);
  if (path === null) return null;
  let kind = 'is recursive';
  let cause = '';
  const dynamic = path.some((node, i) => i > 0 && dynamicCauseOf(graph, path[i - 1], node) !== null);
  if (dynamic) {
    // The search above may have found a dynamic cycle ahead of a static one.
    const outright = cycleFrom((u) => edgesOf(u).filter((v) => dynamicCauseOf(graph, u, v) === null), entry);
    if (outright !== null) path = outright;
    else {
      kind = 'may be recursive';
      cause = dynamicCause(graph, path);
    }
  }
  const chain = path.map(ruleText).join(' -> ');
  return { entry, message: `rule ${ruleText(entry)} ${kind}: ${chain}${cause}` };
}

// OPA orders a compilation's errors by location, then by the error's own text.
function byLocation(a, b) {
  const place = (e) => [e.entry.file, e.entry.line, e.entry.col];
  const [x, y] = [place(a), place(b)];
  for (let i = 0; i < x.length; i += 1) {
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  }
  const text = (e) => `${e.entry.file}:${e.entry.line}: ${CODES.recursion}: ${e.message}`;
  return text(a) < text(b) ? -1 : text(a) > text(b) ? 1 : 0;
}

/**
 * The `recursion` stage: every rule and function that depends on itself, an else clause a rule
 * of its own, reported in one RegoError of `rego_recursion_error`s.
 */
export function checkRecursion(program) {
  if ((program.modules ?? []).length === 0) return;
  const graph = buildGraph(program.modules);
  const errors = [];
  for (const entry of graph.entries) {
    if (errors.length >= MAX_ERRORS) break;
    const error = errorOf(graph, entry);
    if (error !== null) errors.push(error);
  }
  if (errors.length > 0) {
    throw compileErrors(errors.sort(byLocation).map((e) => ({ code: CODES.recursion, message: e.message })));
  }
}

defineStage('recursion', checkRecursion);

// The core this leaf lands over checks short cycles itself, in its `modules` stage, before the
// stages OPA runs first and without narrowing a dynamic ref or naming where its terms come from.
// That refusal is none of OPA's to keep: the compile goes on, and this stage decides recursion
// in its own place, after conflicts, undefined functions and safety.
onStageError((stage, error, program) => stage === 'modules'
  && error?.code === CODES.recursion && program.tree !== null);
