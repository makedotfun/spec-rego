// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds, once and
// binding nothing of its own, exactly when the expression it negates has no solution under the bindings
// around it: its term is undefined, every value it takes is `false`, or its explicit body has no way to
// hold. What OPA's compiler takes out of a negated expression is evaluated outside it first
// (core/negation.js, which this leaf's evaluator stands behind); in a module that imports the keyword
// (`future.keywords.not`, all of `future.keywords`, `rego.v2`) all of it is evaluated inside instead,
// and `not { ... }` / `not (...)` read as an explicit body or a group, which the logic leaf parses
// (its `logic` table's `not` entry, handed over to below). Without that import a `{` or `(` after
// `not` is a negated set, object or parenthesised term, as in plain Rego v1.

import { evalLiteral, intercept } from '../core/eval.js';
import { evalNot as evalNegated } from '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

const KEYWORD_IMPORT = /(?:^| )import (future \. keywords(?: \. not)?|rego \. v2)(?=$| )/g;

// Which keyword imports the module being read declares, as a set of dotted paths. The parser's tokens
// are the module's own (a query declares none, and there a brace after `not` stays a term); only the
// imports that change how `not` reads are picked out of the token stream, where a token that is no
// name or punctuation stands as a blank so a string's contents can never spell an import.
function keywordImports(p) {
  const stream = (p.tokens ?? [])
    .map((tok) => (tok.type === 'ident' || tok.type === 'keyword' || tok.type === 'punct' ? tok.value : ''))
    .join(' ');
  const found = new Set();
  for (const match of stream.matchAll(KEYWORD_IMPORT)) found.add(match[1].replaceAll(' ', ''));
  return found;
}

// A negated expression is the core negation's to answer, lifts and all. It is registered here, at the
// first `not` read, rather than as this module loads: the membership leaf's older intercept for a
// negated member call loads after this module and would otherwise answer first, without the lifts
// that make `not 1 in input.xs` undefined when `input.xs` is.
let answering = false;
function answerNegated() {
  if (answering) return;
  answering = true;
  intercept('literal', 'Not', (literal, env, next) => (literal.kind === 'Expr' ? evalNegated(literal, env) : next()));
}

// The negated literal at the `not` token the parser core consumed. Where the module imports the
// keyword, a `{` or `(` next is a body or a group and the logic leaf reads it; a bare
// `future.keywords` also enables `and` and `or` after the literal, which the parser core does not
// record. Otherwise the plain expression literal that follows is negated. A `with` after it is the
// parser core's, kept on the literal returned.
function parseNot(p, token) {
  answerNegated();
  const imports = keywordImports(p);
  if (imports.has('future.keywords')) {
    p.logic.add('and');
    p.logic.add('or');
  }
  const logicNot = syntaxOf('logic', 'not');
  if (imports.size > 0 && logicNot !== undefined && (p.at('{') || p.at('('))) {
    return logicNot(p, null, token);
  }
  const left = tryCommaIn(p, p.parseTerm(0));
  const op = p.accept('=') ?? p.accept(':=');
  const term = op === null ? left : {
    kind: 'Call',
    text: p.text(token),
    fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
    args: [left, p.parseTerm(0)],
    target: null,
    infix: op.value,
  };
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The envs under which a negated literal holds, for a kind no intercept answers: the env around it,
// once, when the literal without its `not` has no solution there. A negated expression and a negated
// group or body are answered in front of this (core/negation.js, the logic leaf).
function* evalNot(literal, env) {
  for (const _solution of evalLiteral({ ...literal, negated: false }, env)) return;
  yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
