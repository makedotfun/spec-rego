// A `some` declaration of a root document (see ../some.js): `some input; input = {"a": 1}; input.a` declares a
// local `input` shadowing the document from there on, as OPA's rewrite of locals reads it. The locals stage
// checks a copy and leaves names as written, so bare mentions of a declared root after its declaration are read
// as the variable here (a ref with a path already reads the local first; a `with` target names the document
// itself, so only its value is rewritten; a declaration in a nested body shadows only there and in its head).
// A declared root is a variable for safety too: reading it before anything binds it is OPA's `var input is
// unsafe`, where the safety stage, reading the name as the document, sees no variable. Each literal's root reads
// and bindings are therefore checked here: a root read by a ref's head or as a variable must be bound around the
// literal or by a ref of it that iterates over it; a unification binds it when its other side reads nothing unbound.

import { CODES, compileErrors } from '../../core/errors.js';
import { arityOf } from './hoist.js';

const ROOTS = new Set(['data', 'input']);
const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const isBareRoot = (term) => term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOTS.has(term.head.name);
const isAssignCall = (term) => term.kind === 'Call' && term.target?.kind === 'builtin'
  && term.target.name === 'assign' && term.args.length === 2;
const isEqCall = (term) => term.kind === 'Call' && term.target?.kind === 'builtin'
  && term.target.name === 'eq' && term.args.length === 2;

// The root variables a pattern declares: itself, or an array's items and an object's values.
function patternRoots(term, out) {
  if (!term || typeof term !== 'object') return out;
  if (isBareRoot(term)) out.add(term.head.name);
  else if (term.kind === 'Var' && ROOTS.has(term.name)) out.add(term.name);
  else if (term.kind === 'ArrayTerm') term.items.forEach((item) => patternRoots(item, out));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, value]) => patternRoots(value, out));
  return out;
}

// The root variables a ref segment binds when the ref iterates over it.
function segmentRoots(seg, out) {
  if (!seg || typeof seg !== 'object') return out;
  if (isBareRoot(seg)) out.add(seg.head.name);
  else if (seg.kind === 'Var' && ROOTS.has(seg.name)) out.add(seg.name);
  else if (seg.kind === 'ArrayTerm' || seg.kind === 'SetTerm') seg.items.forEach((item) => segmentRoots(item, out));
  else if (seg.kind === 'ObjectTerm') seg.entries.forEach(([k, v]) => { segmentRoots(k, out); segmentRoots(v, out); });
  else if (seg.kind === 'Ref') seg.path.forEach((inner) => segmentRoots(inner, out));
  return out;
}

const newInfo = () => ({ reads: new Set(), headReads: [], segBinders: new Set(), patternBinders: new Set(), refs: [] });

function mergeInfo(into, from) {
  for (const field of ['reads', 'segBinders', 'patternBinders']) from[field].forEach((name) => into[field].add(name));
  into.headReads.push(...from.headReads);
  into.refs.push(...from.refs);
  return into;
}

// The root reads and bindings of a pattern: its variables bind, its other terms read.
function patternInfo(term, program) {
  const info = newInfo();
  if (!term || typeof term !== 'object') return info;
  if (isBareRoot(term)) info.patternBinders.add(term.head.name);
  else if (term.kind === 'Var') { if (ROOTS.has(term.name)) info.patternBinders.add(term.name); }
  else if (term.kind === 'ArrayTerm') term.items.forEach((item) => mergeInfo(info, patternInfo(item, program)));
  else if (term.kind === 'ObjectTerm') {
    term.entries.forEach(([key, value]) => {
      mergeInfo(info, termInfo(key, program));
      mergeInfo(info, patternInfo(value, program));
    });
  } else mergeInfo(info, termInfo(term, program));
  return info;
}

// The root variables a comprehension reads from around it: read in its body or head, bound nowhere in it.
function freeRoots(node, program) {
  const info = newInfo();
  const declared = new Set();
  const collectBody = (body) => {
    for (const lit of body) {
      if (lit.kind === 'Some') lit.vars.forEach((v) => { if (ROOTS.has(v.name)) declared.add(v.name); });
      else if (lit.kind === 'SomeIn') {
        mergeInfo(info, termInfo(lit.domain, program));
        patternRoots(lit.key, declared);
        patternRoots(lit.value, declared);
      } else if (lit.kind === 'Every') {
        mergeInfo(info, termInfo(lit.domain, program));
        patternRoots(lit.key, declared);
        patternRoots(lit.value, declared);
        collectBody(lit.body);
      } else if (lit.kind === 'And' || lit.kind === 'Or') {
        collectBody(lit.left);
        collectBody(lit.right);
      } else if (lit.kind === 'Expr') mergeInfo(info, termInfo(lit.term, program));
    }
  };
  collectBody(node.body);
  mergeInfo(info, termInfo(node.kind === 'ObjectCompr' ? node.key : node.term, program));
  if (node.kind === 'ObjectCompr') mergeInfo(info, termInfo(node.value, program));
  const bound = new Set([...info.segBinders, ...info.patternBinders, ...declared]);
  const free = new Set([...info.reads, ...info.headReads.map((h) => h.name)].filter((name) => !bound.has(name)));
  return free;
}

// The root reads and bindings of a term: variable reads, ref-head reads, ref segment bindings, pattern bindings.
function termInfo(term, program) {
  const info = newInfo();
  if (!term || typeof term !== 'object') return info;
  switch (term.kind) {
    case 'Var':
      if (ROOTS.has(term.name)) info.reads.add(term.name);
      return info;
    case 'Ref': {
      const own = new Set();
      if (term.head.kind === 'Var') {
        if (ROOTS.has(term.head.name)) info.headReads.push({ ref: term, name: term.head.name });
      } else mergeInfo(info, termInfo(term.head, program));
      term.path.forEach((seg) => {
        segmentRoots(seg, own);
        if (seg.kind !== 'Var' && !isBareRoot(seg)) mergeInfo(info, termInfo(seg, program));
      });
      own.forEach((name) => info.segBinders.add(name));
      info.refs.push({ ref: term, segBinders: own });
      return info;
    }
    case 'Call': {
      if (isEqCall(term)) term.args.forEach((arg) => mergeInfo(info, patternInfo(arg, program)));
      else if (isAssignCall(term)) {
        mergeInfo(info, termInfo(term.args[1], program));
        mergeInfo(info, patternInfo(term.args[0], program));
      } else {
        const arity = arityOf(term, program);
        term.args.forEach((arg, i) => {
          if (arity !== undefined && i === arity && term.args.length === arity + 1) mergeInfo(info, patternInfo(arg, program));
          else mergeInfo(info, termInfo(arg, program));
        });
      }
      return info;
    }
    case 'ArrayTerm':
    case 'SetTerm':
      term.items.forEach((item) => mergeInfo(info, termInfo(item, program)));
      return info;
    case 'ObjectTerm':
      term.entries.forEach(([k, v]) => { mergeInfo(info, termInfo(k, program)); mergeInfo(info, termInfo(v, program)); });
      return info;
    case 'Template':
      term.parts.forEach((part) => {
        if (typeof part !== 'string') mergeInfo(info, termInfo(part, program));
      });
      return info;
    default:
      if (COMPREHENSIONS.has(term.kind)) freeRoots(term, program).forEach((name) => info.reads.add(name));
      return info;
  }
}

// The segment bindings of the refs of `info` other than `ref`.
function otherSegBinders(info, ref) {
  const out = new Set();
  for (const entry of info.refs) if (entry.ref !== ref) entry.segBinders.forEach((name) => out.add(name));
  return out;
}

const unsafe = (name) => compileErrors([{ code: CODES.unsafeVar, message: `var ${name} is unsafe` }]);

// Whether every root read of `info` is bound around the literal or by the literal itself; throws OPA's unsafe
// error for the first root of `roots` that is not.
function checkReads(info, roots, bound, negated) {
  const headOk = (h) => bound.has(h.name) || (!negated && otherSegBinders(info, h.ref).has(h.name));
  const eqBinds = (name) => info.patternBinders.has(name)
    && [...info.reads].every((n) => bound.has(n) || info.segBinders.has(n))
    && info.headReads.every(headOk);
  for (const name of roots) {
    const headBad = info.headReads.some((h) => h.name === name && !headOk(h));
    const varBad = info.reads.has(name) && !bound.has(name)
      && (negated || (!info.segBinders.has(name) && !eqBinds(name)));
    if (headBad || varBad) throw unsafe(name);
  }
}

// `term` with each bare mention of a root in `roots` read as the variable; a comprehension's head sees the
// roots its body declares, and its reads are checked against the roots bound around it.
function rewriteTerm(term, roots, bound, program) {
  if (!term || typeof term !== 'object') return term;
  if (isBareRoot(term)) {
    return roots.has(term.head.name) ? { kind: 'Var', name: term.head.name, text: term.text } : term;
  }
  switch (term.kind) {
    case 'Ref': {
      const head = term.head.kind === 'Var' ? term.head : rewriteTerm(term.head, roots, bound, program);
      return { ...term, head, path: term.path.map((seg) => rewriteTerm(seg, roots, bound, program)) };
    }
    case 'Call':
      return { ...term, args: term.args.map((arg) => rewriteTerm(arg, roots, bound, program)) };
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: term.items.map((item) => rewriteTerm(item, roots, bound, program)) };
    case 'ObjectTerm':
      return { ...term, entries: term.entries.map(([k, v]) => [rewriteTerm(k, roots, bound, program), rewriteTerm(v, roots, bound, program)]) };
    case 'ArrayCompr':
    case 'SetCompr': {
      const inner = rewriteBody(term.body, roots, bound, program);
      checkReads(termInfo(term.term, program), inner.roots, inner.bound, false);
      return { ...term, term: rewriteTerm(term.term, inner.roots, inner.bound, program) };
    }
    case 'ObjectCompr': {
      const inner = rewriteBody(term.body, roots, bound, program);
      checkReads(termInfo(term.key, program), inner.roots, inner.bound, false);
      checkReads(termInfo(term.value, program), inner.roots, inner.bound, false);
      return { ...term, key: rewriteTerm(term.key, inner.roots, inner.bound, program), value: rewriteTerm(term.value, inner.roots, inner.bound, program) };
    }
    case 'Template':
      return { ...term, parts: term.parts.map((part) => (typeof part === 'string' ? part : rewriteTerm(part, roots, bound, program))) };
    default:
      return term;
  }
}

// One literal rewritten and checked under `roots` and the roots `bound` around it; answers the roots bound after it.
function rewriteLiteral(lit, roots, bound, program) {
  for (const mod of lit.with ?? []) {
    checkReads(termInfo(mod.value, program), roots, bound, false);
    mod.value = rewriteTerm(mod.value, roots, bound, program);
  }
  if (lit.kind === 'Some') {
    for (const v of lit.vars) if (ROOTS.has(v.name)) { roots.add(v.name); bound.delete(v.name); }
    return bound;
  }
  if (lit.kind === 'SomeIn') {
    const info = termInfo(lit.domain, program);
    checkReads(info, roots, bound, lit.negated === true);
    lit.domain = rewriteTerm(lit.domain, roots, bound, program);
    if (lit.key) lit.key = rewriteTerm(lit.key, roots, bound, program);
    lit.value = rewriteTerm(lit.value, roots, bound, program);
    patternRoots(lit.key, roots);
    patternRoots(lit.value, roots);
    return new Set([...bound, ...info.segBinders, ...patternRoots(lit.key, new Set()), ...patternRoots(lit.value, new Set())]);
  }
  if (lit.kind === 'Every') {
    const info = termInfo(lit.domain, program);
    checkReads(info, roots, bound, lit.negated === true);
    lit.domain = rewriteTerm(lit.domain, roots, bound, program);
    const innerRoots = new Set(roots);
    patternRoots(lit.key, innerRoots);
    patternRoots(lit.value, innerRoots);
    const innerBound = new Set([...bound, ...info.segBinders, ...patternRoots(lit.key, new Set()), ...patternRoots(lit.value, new Set())]);
    rewriteBody(lit.body, innerRoots, innerBound, program);
    return new Set([...bound, ...info.segBinders]);
  }
  if (lit.kind === 'And' || lit.kind === 'Or') {
    rewriteBody(lit.left, roots, bound, program);
    rewriteBody(lit.right, roots, bound, program);
    return bound;
  }
  if (lit.kind === 'Expr') {
    const info = termInfo(lit.term, program);
    checkReads(info, roots, bound, lit.negated === true);
    const nested = new Set([...bound, ...info.segBinders, ...info.patternBinders]);
    lit.term = rewriteTerm(lit.term, roots, nested, program);
    if (isAssignCall(lit.term)) patternRoots(lit.term.args[0], roots);
    if (lit.negated === true) return bound;
    return nested;
  }
  return bound;
}

// `body` rewritten under the roots in scope around it; answers the roots declared and bound at its end.
function rewriteBody(body, inheritedRoots, inheritedBound, program) {
  const roots = new Set(inheritedRoots);
  let bound = new Set(inheritedBound);
  for (const lit of body) bound = rewriteLiteral(lit, roots, bound, program);
  return { roots, bound };
}

/** The program with each root document a `some` (or a `some … in` pattern) declares read as the variable it is. */
export function declareSomeRoots(program) {
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const { roots, bound } = rewriteBody(link.body, new Set(), new Set(), program);
        const headTerms = [...link.ref.path, link.key, link.value].filter((t) => t !== null && t !== undefined);
        const info = newInfo();
        headTerms.forEach((t) => mergeInfo(info, termInfo(t, program)));
        checkReads(info, roots, bound, false);
        const nested = new Set([...bound, ...info.segBinders, ...info.patternBinders]);
        link.ref.path = link.ref.path.map((seg) => rewriteTerm(seg, roots, nested, program));
        if (link.key !== null && link.key !== undefined) link.key = rewriteTerm(link.key, roots, nested, program);
        if (link.value !== null && link.value !== undefined) link.value = rewriteTerm(link.value, roots, nested, program);
      }
    }
  }
  rewriteBody(program.query, new Set(), new Set(), program);
}
