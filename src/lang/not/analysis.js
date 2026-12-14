// The variable analysis negation safety needs (L021-not): the names a
// literal names, declares, binds, and needs bound before it. A
// comprehension's own locals stay inside it; its captured names are the
// ones it names. Inside `not { … }` a variable the outer body also names
// is captured and must be bound outside; one named nowhere else is the
// body's own, bound or declared inside it, and a name neither captured
// nor bound inside is required, which is to say unsafe.

import { nodeAt } from '../../compiler/modules/safety.js';
import { walk } from '../../core/ast-walk.js';
import { catalogueEntry } from '../../core/catalogue.js';

const ROOTS = new Set(['data', 'input']);

function patternCollect(term, out, pick) {
  if (!term || typeof term !== 'object') return out;
  if (term.kind === 'Var') out.add(pick(term));
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    term.items.forEach((t) => patternCollect(t, out, pick));
  } else if (term.kind === 'ObjectTerm') {
    term.entries.forEach(([, v]) => patternCollect(v, out, pick));
  }
  return out;
}

export const patternNames = (term, out = new Set()) => patternCollect(term, out, (v) => v.name);
const patternTexts = (term, out = new Set()) => patternCollect(term, out, (v) => v.text ?? v.name);

export const isAssign = (lit) => lit.kind === 'Expr' && lit.term.kind === 'Call'
  && (lit.term.target?.name === 'assign' || lit.term.infix === ':=');
const isEq = (term) => term.kind === 'Call' && (term.target?.name === 'eq' || term.infix === '=');

// The names a body declares, by name and by the text written (a declaration
// the locals stage has renamed apart keeps its source text).
export function declared(body, byText = false) {
  const out = new Set();
  const take = byText ? patternTexts : patternNames;
  for (const lit of body) {
    if (isAssign(lit)) take(lit.term.args[0], out);
    else if (lit.kind === 'Some') lit.vars.forEach((v) => out.add(byText ? (v.text ?? v.name) : v.name));
    else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      take(lit.key, out);
      take(lit.value, out);
    }
  }
  return out;
}

// Every variable name under `node`, a comprehension's captured names alone,
// a called function's name never.
export function namesIn(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach((item) => namesIn(item, out));
    return out;
  }
  switch (node.kind) {
    case 'Var':
      if (!ROOTS.has(node.name)) out.add(node.name);
      break;
    case 'Ref':
      if (node.head.kind !== 'Var' || !ROOTS.has(node.head.name)) namesIn(node.head, out);
      namesIn(node.path, out);
      break;
    case 'Call':
      namesIn(node.fn.path, out);
      namesIn(node.args, out);
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': {
      const own = new Set([...declared(node.body), ...boundNames(node.body, null)]);
      for (const name of namesIn([node.term, node.key, node.value, node.body], new Set())) {
        if (!own.has(name)) out.add(name);
      }
      break;
    }
    case 'Every': {
      const own = new Set([...patternNames(node.key), ...patternNames(node.value)]);
      namesIn(node.domain, out);
      for (const name of namesIn(node.body, new Set())) if (!own.has(name)) out.add(name);
      break;
    }
    default:
      walk([node], (inner) => {
        if (inner === node) return true;
        namesIn(inner, out);
        return false;
      });
      break;
  }
  return out;
}

function callArity(call, tree) {
  const name = call.target?.kind === 'builtin' ? call.target.name : null;
  if (name !== null) return catalogueEntry(name)?.arity;
  if (call.target?.kind === 'function' && tree) {
    const rules = nodeAt(tree, call.target.path)?.rules;
    return rules?.rules[0]?.args?.length ?? rules?.default?.args?.length;
  }
  return undefined;
}

// The names evaluating `term` binds: pattern variables of `=` and `:=`, a
// ref's iterating segments, a call's output argument.
export function termBinds(term, tree, out = new Set()) {
  if (!term || typeof term !== 'object') return out;
  switch (term.kind) {
    case 'Ref':
      if (term.head.kind !== 'Var') termBinds(term.head, tree, out);
      for (const seg of term.path) {
        if (seg.kind === 'Var') out.add(seg.name);
        else {
          patternNames(seg, out);
          termBinds(seg, tree, out);
        }
      }
      break;
    case 'Call': {
      const name = term.target?.name;
      if (name === 'assign' || term.infix === ':=') patternNames(term.args[0], out);
      else if (isEq(term)) {
        patternNames(term.args[0], out);
        patternNames(term.args[1], out);
      } else if (name === 'internal.member_2' || name === 'internal.member_3') {
        patternNames(term.args[0], out);
        if (name === 'internal.member_3') patternNames(term.args[1], out);
      } else {
        const arity = callArity(term, tree);
        if (arity !== undefined && term.args.length === arity + 1) patternNames(term.args[arity], out);
      }
      term.args.forEach((arg) => termBinds(arg, tree, out));
      break;
    }
    case 'ArrayTerm':
    case 'SetTerm':
      term.items.forEach((item) => termBinds(item, tree, out));
      break;
    case 'ObjectTerm':
      term.entries.forEach(([k, v]) => {
        termBinds(k, tree, out);
        termBinds(v, tree, out);
      });
      break;
    case 'Template':
      term.parts.forEach((part) => termBinds(part, tree, out));
      break;
    default:
      break;
  }
  return out;
}

// The names a literal binds for the literals after it. A negated literal
// binds nothing of its own; its `with` values still bind theirs.
export function litBinds(lit, tree) {
  const out = new Set();
  for (const mod of lit.with ?? []) termBinds(mod.value, tree, out);
  if (lit.negated) return out;
  if (lit.kind === 'Expr') termBinds(lit.term, tree, out);
  else if (lit.kind === 'SomeIn') {
    patternNames(lit.key, out);
    patternNames(lit.value, out);
    termBinds(lit.domain, tree, out);
  } else if (lit.kind === 'Every') termBinds(lit.domain, tree, out);
  else if (lit.kind === 'And') {
    for (const side of [lit.left, lit.right]) boundNames(side, tree).forEach((n) => out.add(n));
  } else if (lit.kind === 'Or') {
    const right = boundNames(lit.right, tree);
    for (const name of boundNames(lit.left, tree)) if (right.has(name)) out.add(name);
  }
  return out;
}

export function boundNames(body, tree) {
  const out = new Set();
  for (const lit of body) litBinds(lit, tree).forEach((n) => out.add(n));
  return out;
}

// The names that must be bound outside the negated literal `lit`, whose
// body around it names `outer`.
export function requiredNames(lit, outer, tree, someDeclared = new Set()) {
  const out = new Set();
  for (const mod of lit.with ?? []) namesIn(mod.value, out);
  if (!lit.notBody) {
    namesIn(lit.term, out);
    return out;
  }
  const own = new Set([...declared(lit.left), ...boundNames(lit.left, tree)]);
  for (const name of namesIn(lit.left, new Set())) {
    if (outer.has(name) && !declared(lit.left).has(name) && !someDeclared.has(name)) out.add(name);
    else if (!own.has(name)) out.add(name);
  }
  return out;
}

// Whether `term` can be evaluated with `bound` bound: a variable must be
// bound, a ref's segments may bind by iterating, a call's output argument
// may bind, a comprehension's captured names must be bound.
export function termSafe(term, bound, tree) {
  if (!term || typeof term !== 'object') return true;
  switch (term.kind) {
    case 'Scalar':
      return true;
    case 'Var':
      return bound.has(term.name) || ROOTS.has(term.name);
    case 'Ref': {
      const head = term.head.kind === 'Var'
        ? ROOTS.has(term.head.name) || bound.has(term.head.name)
        : termSafe(term.head, bound, tree);
      const segSafe = (seg) => seg.kind === 'Var'
        || ((seg.kind === 'ArrayTerm' || seg.kind === 'SetTerm') && seg.items.every(segSafe))
        || (seg.kind === 'ObjectTerm' && seg.entries.every(([k, v]) => segSafe(k) && segSafe(v)))
        || termSafe(seg, bound, tree);
      return head && term.path.every(segSafe);
    }
    case 'Call': {
      const name = term.target?.name;
      if (name === 'internal.member_2') return termSafe(term.args[1], bound, tree);
      if (name === 'internal.member_3') return termSafe(term.args[2], bound, tree);
      const arity = callArity(term, tree);
      const args = arity !== undefined && term.args.length === arity + 1
        ? term.args.slice(0, arity) : term.args;
      return args.every((arg) => termSafe(arg, bound, tree));
    }
    case 'ArrayTerm':
    case 'SetTerm':
      return term.items.every((item) => termSafe(item, bound, tree));
    case 'ObjectTerm':
      return term.entries.every(([k, v]) => termSafe(k, bound, tree) && termSafe(v, bound, tree));
    case 'Template':
      return term.parts.every((part) => typeof part === 'string' || termSafe(part, bound, tree));
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      return [...namesIn(term, new Set())].every((name) => bound.has(name));
    default:
      return true;
  }
}

// Whether `lit` can run with `bound` bound, its body around it naming
// `outer`. An `=` needs one side safe, and then binds the other's pattern.
export function litReady(lit, bound, outer, tree, someDeclared) {
  if (!(lit.with ?? []).every((mod) => termSafe(mod.value, bound, tree))) return false;
  if (lit.negated) return [...requiredNames(lit, outer, tree, someDeclared)].every((name) => bound.has(name));
  switch (lit.kind) {
    case 'Expr':
      if (isEq(lit.term) || lit.term.target?.name === 'equal') {
        return termSafe(lit.term.args[0], bound, tree) || termSafe(lit.term.args[1], bound, tree);
      }
      if (isAssign(lit)) return termSafe(lit.term.args[1], bound, tree);
      return termSafe(lit.term, bound, tree);
    case 'Some':
      return true;
    case 'SomeIn':
    case 'Every':
      return termSafe(lit.domain, bound, tree);
    case 'And': {
      const inner = new Set(bound);
      for (const side of [lit.left, lit.right]) {
        if (!side.every((inner2) => litReady(inner2, inner, outer, tree))) return false;
        boundNames(side, tree).forEach((n) => inner.add(n));
      }
      return true;
    }
    case 'Or':
      return [lit.left, lit.right].every((side) => side.every((inner) => litReady(inner, bound, outer, tree)));
    default:
      return true;
  }
}
