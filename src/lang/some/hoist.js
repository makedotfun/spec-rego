// The refs a call needs evaluated before it (see ../some.js). OPA's RewriteDynamicTerms takes a ref in a call's
// arguments out of the call, so it binds its segment variables before the call reads them: `foo == input.foos[foo]`
// runs as `__local__ = input.foos[foo]; foo == __local__`. Safety already reads such a call that way; the
// evaluator reads arguments left to right, so a read before the ref that binds it would leave the call undefined.
// A term's events are its reads and bindings in evaluation order; an unbound read a ref of the term binds by
// iterating names that ref to evaluate first.

import { treeNodeAt } from '../../compiler/modules.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { evaluate } from '../../core/eval.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const isWildcard = (name) => name.startsWith('_$');
const isRoot = (name) => name === 'data' || name === 'input';

/** The argument count of a call's inputs, or undefined when the call is no resolved builtin or function. */
export function arityOf(call, program) {
  if (call.target?.kind === 'builtin') return catalogueEntry(call.target.name)?.arity;
  if (call.target?.kind === 'function') {
    const rules = treeNodeAt(program.tree, call.target.path)?.rules;
    return rules?.rules?.[0]?.args?.length ?? rules?.default?.args?.length;
  }
  return undefined;
}

// The variables a pattern binds: itself, or an array's items and an object's values.
function patternVars(term, out) {
  if (!term || typeof term !== 'object') return out;
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'ArrayTerm') term.items.forEach((item) => patternVars(item, out));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, value]) => patternVars(value, out));
  return out;
}

// The variables a ref segment binds when the ref iterates over it.
function segmentVars(seg, out) {
  if (!seg || typeof seg !== 'object') return out;
  if (seg.kind === 'Var') out.add(seg.name);
  else if (seg.kind === 'ArrayTerm' || seg.kind === 'SetTerm') seg.items.forEach((item) => segmentVars(item, out));
  else if (seg.kind === 'ObjectTerm') seg.entries.forEach(([k, v]) => { segmentVars(k, out); segmentVars(v, out); });
  else if (seg.kind === 'Ref' && seg.path.length === 0 && seg.head.kind === 'Var') out.add(seg.head.name);
  else if (seg.kind === 'Ref') seg.path.forEach((inner) => segmentVars(inner, out));
  return out;
}

// The reads and bindings of a term or body, for a comprehension's free variables.
function collect(term, acc, program) {
  if (!term || typeof term !== 'object') return;
  if (Array.isArray(term)) {
    term.forEach((item) => collect(item, acc, program));
    return;
  }
  switch (term.kind) {
    case 'Var':
      if (!isWildcard(term.name)) acc.reads.add(term.name);
      return;
    case 'Ref':
      collectRef(term, acc, program);
      return;
    case 'Call':
      collectCall(term, acc, program);
      return;
    case 'Some':
      term.vars.forEach((v) => acc.binds.add(v.name));
      return;
    case 'SomeIn':
      collect(term.domain, acc, program);
      collectPattern(term.key, acc, program);
      collectPattern(term.value, acc, program);
      return;
    case 'Every': {
      collect(term.domain, acc, program);
      const inner = { reads: acc.reads, binds: new Set(acc.binds) };
      if (term.key) patternVars(term.key, inner.binds);
      patternVars(term.value, inner.binds);
      collect(term.body, inner, program);
      return;
    }
    case 'And':
    case 'Or':
      collect(term.left, acc, program);
      collect(term.right, acc, program);
      return;
    case 'Expr': {
      if (term.negated) {
        const inner = { reads: acc.reads, binds: new Set(acc.binds) };
        collect(term.term, inner, program);
      } else collect(term.term, acc, program);
      return;
    }
    default:
      if (COMPREHENSIONS.has(term.kind)) {
        freeVars(term, program).forEach((name) => acc.reads.add(name));
        return;
      }
      for (const field of ['items', 'entries', 'parts', 'body', 'term', 'key', 'value', 'domain', 'with']) {
        if (term[field] !== undefined) collect(term[field], acc, program);
      }
  }
}

function collectRef(term, acc, program) {
  if (term.head.kind === 'Var') {
    if (!isRoot(term.head.name)) acc.reads.add(term.head.name);
  } else collect(term.head, acc, program);
  term.path.forEach((seg) => { segmentVars(seg, acc.binds); collect(seg, acc, program); });
}

function collectCall(term, acc, program) {
  const name = term.target?.kind === 'builtin' ? term.target.name : null;
  if (name === 'eq') term.args.forEach((arg) => collectPattern(arg, acc, program));
  else if (name === 'assign') {
    collect(term.args[1], acc, program);
    collectPattern(term.args[0], acc, program);
  } else {
    const arity = arityOf(term, program);
    term.args.forEach((arg, i) => {
      if (arity !== undefined && i === arity && term.args.length === arity + 1) collectPattern(arg, acc, program);
      else collect(arg, acc, program);
    });
  }
}

function collectPattern(term, acc, program) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Var') {
    if (!isWildcard(term.name)) acc.binds.add(term.name);
  } else if (term.kind === 'ArrayTerm') term.items.forEach((item) => collectPattern(item, acc, program));
  else if (term.kind === 'ObjectTerm') {
    term.entries.forEach(([key, value]) => {
      collect(key, acc, program);
      collectPattern(value, acc, program);
    });
  } else collect(term, acc, program);
}

// The variables a comprehension reads from around it: read in its body or head and bound nowhere in it.
function freeVars(node, program) {
  const acc = { reads: new Set(), binds: new Set() };
  collect(node.body, acc, program);
  collect(node.kind === 'ObjectCompr' ? [node.key, node.value] : [node.term], acc, program);
  return [...acc.reads].filter((name) => !acc.binds.has(name));
}

// The events of `term`: reads, bindings and refs in evaluation order. A ref's event carries the variables it
// binds by iterating and the variables it reads.
function eventsOf(term, program) {
  const events = [];
  const refs = [];
  const read = (name) => {
    if (!isWildcard(name)) events.push({ read: name });
  };
  const bind = (name) => events.push({ bind: name });
  const walkPattern = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.kind === 'Var') bind(node.name);
    else if (node.kind === 'ArrayTerm') node.items.forEach(walkPattern);
    else if (node.kind === 'ObjectTerm') {
      node.entries.forEach(([key, value]) => {
        walk(key);
        walkPattern(value);
      });
    } else walk(node);
  };
  const walkSegment = (seg, refEvent) => {
    const before = events.length;
    if (seg.kind === 'Var') bind(seg.name);
    else if (seg.kind === 'Ref' && seg.path.length === 0 && seg.head.kind === 'Var') bind(seg.head.name);
    else if (seg.kind === 'ArrayTerm' || seg.kind === 'SetTerm') seg.items.forEach((item) => walkSegment(item, refEvent));
    else if (seg.kind === 'ObjectTerm') seg.entries.forEach(([k, v]) => { walkSegment(k, refEvent); walkSegment(v, refEvent); });
    else walk(seg);
    for (let i = before; i < events.length; i++) {
      if (events[i].bind !== undefined) refEvent.binds.add(events[i].bind);
      if (events[i].read !== undefined) refEvent.reads.add(events[i].read);
      if (events[i].ref !== undefined) events[i].binds.forEach((name) => refEvent.binds.add(name));
    }
  };
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    switch (node.kind) {
      case 'Var':
        read(node.name);
        return;
      case 'Ref': {
        const refEvent = { ref: node, binds: new Set(), reads: new Set() };
        refs.push(refEvent);
        if (node.head.kind === 'Var') {
          if (!isRoot(node.head.name)) {
            read(node.head.name);
            refEvent.reads.add(node.head.name);
          }
        } else {
          const before = events.length;
          walk(node.head);
          for (let i = before; i < events.length; i++) {
            if (events[i].read !== undefined) refEvent.reads.add(events[i].read);
            if (events[i].bind !== undefined) refEvent.binds.add(events[i].bind);
          }
        }
        node.path.forEach((seg) => walkSegment(seg, refEvent));
        events.push(refEvent);
        return;
      }
      case 'Call': {
        const name = node.target?.kind === 'builtin' ? node.target.name : null;
        if (name === 'eq') node.args.forEach(walkPattern);
        else if (name === 'assign') {
          walk(node.args[1]);
          walkPattern(node.args[0]);
        } else {
          const arity = arityOf(node, program);
          node.args.forEach((arg, i) => {
            if (arity !== undefined && i === arity && node.args.length === arity + 1) walkPattern(arg);
            else walk(arg);
          });
        }
        return;
      }
      case 'ArrayTerm':
      case 'SetTerm':
        node.items.forEach(walk);
        return;
      case 'ObjectTerm':
        node.entries.forEach(([key, value]) => {
          walk(key);
          walk(value);
        });
        return;
      case 'Template':
        node.parts.forEach((part) => {
          if (typeof part !== 'string') walk(part);
        });
        return;
      default:
        if (COMPREHENSIONS.has(node.kind)) freeVars(node, program).forEach(read);
    }
  };
  walk(term);
  return { events, refs };
}
const cache = new WeakMap();

function analyzed(term, program) {
  if (!cache.has(term)) cache.set(term, eventsOf(term, program));
  return cache.get(term);
}
// The ref to evaluate first for the variable `need`: one that binds it and reads nothing unbound, or one that
// binds a variable such a ref reads.
function pickRef(need, bound, refs, hoisted) {
  const candidates = refs.filter((r) => !hoisted.has(r.ref) && r.binds.has(need));
  const unmet = (r) => [...r.reads].filter((name) => !bound.has(name) && !r.binds.has(name));
  for (const cand of candidates) if (unmet(cand).length === 0) return cand;
  for (const cand of candidates) {
    for (const name of unmet(cand)) {
      const sub = pickRef(name, bound, refs, hoisted);
      if (sub !== null) return sub;
    }
  }
  return null;
}

/**
 * The refs of `term` to evaluate under `env` before the term itself, in order: each binds a variable the term
 * reads before anything in it binds that variable, as OPA's RewriteDynamicTerms takes them out.
 */
export function hoistsFor(term, env) {
  const { events, refs } = analyzed(term, env.ctx.program);
  if (refs.length === 0) return [];
  const bound = new Set(env.names().filter((name) => env.lookup(name) !== undefined));
  const hoists = [];
  const hoisted = new Set();
  for (let round = 0; round < 32; round++) {
    const sim = new Set(bound);
    let need = null;
    for (const ev of events) {
      if (ev.read !== undefined && !sim.has(ev.read)) {
        need = ev.read;
        break;
      }
      if (ev.bind !== undefined) sim.add(ev.bind);
      if (ev.ref !== undefined) ev.binds.forEach((name) => sim.add(name));
    }
    if (need === null) break;
    const cand = pickRef(need, bound, refs, hoisted);
    if (cand === null) break;
    hoists.push(cand.ref);
    hoisted.add(cand.ref);
    cand.binds.forEach((name) => bound.add(name));
  }
  return hoists;
}

/** The envs of evaluating each ref of `refs` in turn under `env`: each binds its segment variables. */
export function* withHoists(refs, env, at = 0) {
  if (at === refs.length) {
    yield env;
    return;
  }
  for (const [, e] of evaluate(refs[at], env)) yield* withHoists(refs, e, at + 1);
}
