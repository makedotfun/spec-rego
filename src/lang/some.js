// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "The parser", "Compile stages" and
// "Evaluation"). The declaration itself always holds and binds nothing: what it does is make each name a local of
// the body it stands in (and of that rule's head), so the name no longer reads a rule, an import or a function of
// the package. That renaming is the `locals` stage's (L012-assign), whose checks also refuse a name declared or
// assigned above, an argument redeclared and a declared variable nothing uses; the compiler's resolution already
// keeps a declared name from resolving to the package. Two parts of the scope are this leaf's own, because the
// core this leaf lands over reads a local by its source name:
//
//   - a declared `input` or `data` is the local from the declaration on, not the root document: a bare mention
//     becomes the variable it is, and a ref under it reads the local's value (nothing, while it is unbound);
//   - a comparison in the declared scope whose one side needs a declared variable the other side's ref generates
//     (`some foo; foo == input.foos[foo]`) runs the generating side first, as OPA's safety order does, instead of
//     reading the still-unbound variable and giving up.
//
// `some` directly followed by `.` is no declaration: it is the head of a ref (`some.foo == 1`), read as the
// plain literal it is. A `some … in` is L024-some-in's: when its entry is real the whole literal is handed to it
// from the `some` token; until then the variable forms are read here into the `SomeIn` node the core evaluates,
// as the seed's fallback did, and a pattern form is the parse error it was.

import { children } from '../core/ast-walk.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, ROOT_DOCUMENTS, UNIFY } from '../core/syntax.js';
import { compare } from '../core/value.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';
import { generating, localRoots } from './some/scope.js';
import './some/review.js';

// ---- parsing ----

// The literal that starts at `start`, the parser just past it, as the parser reads one of no leaf's: the ref
// `some.foo` and whatever operator follows it.
function plainLiteral(p, start) {
  const term = tryCommaIn(p, p.parseTerm());
  if (!p.at('=') && !p.at(':=')) return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
  const op = p.next();
  const args = [term, p.parseTerm()];
  const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
  const call = { kind: 'Call', text: p.text(start), fn, args, target: null, infix: op.value };
  return { kind: 'Expr', text: p.text(start), term: call, negated: false, with: [] };
}

// The parser back at the `some` token just consumed, for a literal another reader owns.
function rewind(p) {
  const here = p.mark();
  p.reset({ ...here, pos: here.pos - 1 });
}

// The whole literal handed to the `some … in` entry, or null while that leaf is a stub. The entry
// (L024-some-in, landed) takes the `some` token and the key/value terms already read, with the parser
// standing before the comma or the `in`; a form this reader has only peeked at (a pattern, a member
// term continuing past its first variable) is handed over from just after the `some` token instead,
// for the entry to read whole.
function handOver(p, start, afterSome, vars) {
  const entry = syntaxOf('literal', 'some in');
  if (entry === undefined || entry.name === 'stub') return null;
  if (vars !== undefined) return entry(p, start, vars);
  p.reset(afterSome);
  return entry(p, start);
}

function parseVar(p) {
  const tok = p.peek();
  if (tok.type !== 'ident') p.fail('expected variable');
  p.next();
  // Each `_` is its own variable, as everywhere else, so `some _, _` declares two.
  const name = tok.value === '_' ? p.freshWildcard() : tok.value;
  return { kind: 'Var', name, text: tok.text };
}

// The `SomeIn` node of `vars` (one variable, or a key and a value) over the domain after the `in` just read.
function someIn(p, start, vars) {
  const domain = p.parseTerm();
  const [key, value] = vars.length === 2 ? vars : [null, vars[0]];
  return { kind: 'SomeIn', text: p.text(start), key, value, domain, negated: false, with: [] };
}

function parseSome(p, start) {
  const afterSome = p.mark();
  if (p.at('.') && p.adjacent()) {
    rewind(p);
    return plainLiteral(p, start);
  }
  // A pattern first (`some {"a": x} in …`) is the membership leaf's form, never a declaration's.
  if (p.peek().type !== 'ident') return handOver(p, start, afterSome) ?? p.fail('expected variable');
  const vars = [parseVar(p)];
  for (;;) {
    if (p.at('in')) {
      const handed = handOver(p, start, afterSome, vars);
      if (handed !== null) return handed;
      p.next();
      return someIn(p, start, vars);
    }
    // A member term continuing past its first variable (`some input.x in …`,
    // `some count(xs) in …`, `some x + 1 in …`) is the membership leaf's form.
    if ((p.at('.') || p.at('[') || p.at('(')) && p.adjacent()) {
      return handOver(p, start, afterSome) ?? p.fail('expected variable');
    }
    if (['+', '-', '*', '/', '%', '==', '!=', '<', '>', '<=', '>=', '=', '|', '&'].includes(p.peek().value)) {
      return handOver(p, start, afterSome) ?? p.fail('expected variable');
    }
    if (!p.accept(',')) break;
    if (p.peek().type !== 'ident') {
      // `some y, {"c": x} in …`: a pattern after the comma is likewise the membership leaf's.
      const handed = handOver(p, start, afterSome);
      if (handed !== null) return handed;
      p.fail('expected variable');
    }
    vars.push(parseVar(p));
    if (vars.length > 2 && p.at('in')) p.fail('expected variable');
  }
  // A declared `_` names no local anything can read back (each `_` is its own
  // variable), so it is no declaration the stages need to see: the landed
  // declarations stage would otherwise report it unused.
  const declared = vars.filter((v) => !v.name.startsWith('_$'));
  return { kind: 'Some', text: p.text(start), vars: declared, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// ---- evaluation ----

// A declaration holds under every env and binds nothing; the binding is the rest of the body's work.
function* evalSome(_literal, env) {
  yield env;
}

defineNode('Some', evalSome);
// The core answers a `Some` literal itself before it looks in the registry, so this leaf's evaluator stands in
// front of it. A `with` modifier or a negation is stripped by the core first and reaches here as the plain node.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// ---- the declared scope at evaluation (marked in some/scope.js) ----

// A ref under a declared root document reads the local: unbound, it is undefined, never the document.
intercept('node', 'Ref', (ref, env, next) => {
  if (localRoots.has(ref) && env.lookup(ref.head.name) === undefined) return [];
  return next();
});

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

// The names `term` needs bound before it can take a value: a variable itself, a local ref's head, and whatever
// its parts need, a ref's segments aside (a variable segment is generated by the ref, not needed by it).
function needed(term, env, out = new Set()) {
  if (term === null || typeof term !== 'object' || COMPREHENSIONS.has(term.kind)) return out;
  if (term.kind === 'Var') {
    if (!env.isBound(term.name)) out.add(term.name);
    return out;
  }
  if (term.kind === 'Ref') {
    if (term.head.kind === 'Var') {
      if (!ROOT_DOCUMENTS.includes(term.head.name) && !env.isBound(term.head.name)) out.add(term.head.name);
    } else {
      needed(term.head, env, out);
    }
    for (const segment of term.path) if (segment.kind !== 'Var') needed(segment, env, out);
    return out;
  }
  for (const child of children(term)) {
    if (term.kind === 'Call' && child === term.fn) continue;
    needed(child, env, out);
  }
  return out;
}

// The names a ref segment of `term` generates as it iterates.
function generated(term, out = new Set()) {
  if (term === null || typeof term !== 'object' || COMPREHENSIONS.has(term.kind)) return out;
  if (term.kind === 'Ref') {
    if (term.head.kind !== 'Var') generated(term.head, out);
    for (const segment of term.path) {
      if (segment.kind === 'Var') out.add(segment.name);
      else generated(segment, out);
    }
    return out;
  }
  for (const child of children(term)) {
    if (term.kind === 'Call' && child === term.fn) continue;
    generated(child, out);
  }
  return out;
}

const PREDICATES = {
  equal: (sign) => sign === 0,
  neq: (sign) => sign !== 0,
  lt: (sign) => sign < 0,
  lte: (sign) => sign <= 0,
  gt: (sign) => sign > 0,
  gte: (sign) => sign >= 0,
};

// A marked comparison: the side that generates a variable the other side needs runs first, so
// `foo == input.foos[foo]` iterates the ref and compares each key it binds, as OPA does. Either side may
// generate; when neither needs the other's variable the written order stands.
function* evalComparison(call, env) {
  const [a, b, output] = call.args;
  const needsA = needed(a, env);
  const needsB = needed(b, env);
  const swap = [...needsA].some((name) => generated(b).has(name))
    && ![...needsB].some((name) => generated(a).has(name));
  const [first, second] = swap ? [b, a] : [a, b];
  for (const [firstValue, e1] of evaluate(first, env)) {
    for (const [secondValue, e2] of evaluate(second, e1)) {
      const [left, right] = swap ? [secondValue, firstValue] : [firstValue, secondValue];
      const holds = PREDICATES[call.target.name](compare(left, right));
      if (output === undefined) yield [holds, e2];
      else for (const e3 of match(output, holds, e2)) yield [true, e3];
    }
  }
}

intercept('node', 'Call', (call, env, next) => {
  if (!generating.has(call) || call.args.length < 2 || call.args.length > 3) return next();
  return evalComparison(call, env);
});
