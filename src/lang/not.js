// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Evaluation").
//
// A negated literal holds exactly when the literal under it does not: its expression
// is undefined, or every value it takes is `false`. What OPA's compiler takes out of
// the expression (a nested call, a ref argument) is evaluated outside the negation
// by the landed core negation (core/negation.js), so a builtin error there leaves
// the whole literal undefined when not strict and is the query's error when strict;
// a builtin error inside what stays in (a rule whose value errors) makes the inner
// expression undefined and the negation hold. It binds nothing: the environment it
// yields is the one it was given, however the inner expression would have bound
// variables. A conflict, a `with` merge error and every other error OPA reports stop
// the query through a negation as they do outside one.
//
// The forms are OPA's: `not expr` (a term, a call, a unification, `k, v in xs`), an
// explicit body `not { … }`, and a parenthesised body `not (… or …)`, the last two
// holding `and`/`or` operands as OPA's explicit bodies do. An explicit body is an
// And literal with `negated` and `group` set (its body in `left`, a scope of its
// own for the landed declarations stage), a parenthesised `or` an Or
// one, so the compiler stages that walk And/Or bodies resolve the names inside.
// Safety (which variables must be bound outside, and reordering a body so they are)
// is ./not/safety.js. A keyword right before `.` is a name, so `not.foo` at the
// start of a literal is a ref, not a negation.

import { CODES, RegoError } from '../core/errors.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, INFIX, UNIFY } from '../core/syntax.js';
import './not/safety.js';

const builtinRef = (name) => ({ kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] });
const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

// The envs under which an And/Or literal (an explicit body's operand) holds. The
// core's own Or answers only its left side until the logic-ops leaf lands, so a
// negation walks its compound itself; anything else goes through evalLiteral.
function* compoundEnvs(literal, env) {
  if (literal.kind === 'And') yield* innerBody([...literal.left, ...literal.right], env, 0);
  else {
    yield* innerBody(literal.left, env, 0);
    yield* innerBody(literal.right, env, 0);
  }
}

function* innerBody(body, env, index) {
  if (index === body.length) {
    yield env;
    return;
  }
  const literal = body[index];
  const compound = (literal.kind === 'And' || literal.kind === 'Or') && !literal.negated
    && (literal.with ?? []).length === 0;
  const envs = compound ? compoundEnvs(literal, env) : evalLiteral(literal, env);
  for (const e of envs) yield* innerBody(body, e, index + 1);
}

// A negated literal: the inner literal is asked for one env, no more. A builtin
// error escaping it is the inner expression being undefined: set aside and the
// negation holds, unless strict, when it is the query's error as anywhere else.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  let holds = false;
  try {
    const envs = inner.kind === 'And' || inner.kind === 'Or'
      ? compoundEnvs(inner, env)
      : evalLiteral(inner, env);
    const it = envs[Symbol.iterator]();
    holds = !it.next().done;
    it.return?.();
  } catch (err) {
    if (!isBuiltinError(err) || env.ctx.strict) throw err;
    if (!env.ctx.builtinErrors.includes(err)) env.ctx.builtinErrors.push(err);
  }
  if (!holds) yield env;
}

defineNode('Not', evalNot);
// No literal intercept of our own: the landed core negation (core/negation.js, in
// front of this leaf in the intercept chain) answers a negated Expr with OPA's
// lifted reading, and the landed logic-ops leaf answers a negated And/Or.

// ---- parsing ----

// `term` continued as a literal's expression: `k, v in xs`, then `=` or `:=`.
function finishExpr(p, start, term) {
  let expr = term;
  if (p.at(',')) {
    const mark = p.mark();
    p.next();
    const second = p.parseTerm(INFIX.in.power + 1);
    if (p.accept('in')) {
      const domain = p.parseTerm(INFIX.in.power + 1);
      expr = {
        kind: 'Call', text: p.text(start), fn: builtinRef('internal.member_3'),
        args: [term, second, domain], target: null, infix: 'in',
      };
    } else {
      p.reset(mark);
    }
  }
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    expr = {
      kind: 'Call', text: p.text(start), fn: builtinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [expr, right], target: null, infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(start), term: expr, negated: false, with: [] };
}

// A term the parser core did not read (the `not.foo` ref below) continued over the
// infix operators, as parseTerm would have read it.
function continueTerm(p, start, term) {
  let left = term;
  for (;;) {
    const tok = p.peek();
    const info = tok.type === 'punct' || tok.type === 'keyword' ? INFIX[tok.value] : undefined;
    if (info === undefined) return left;
    p.next();
    const right = p.parseTerm(info.power + 1);
    left = {
      kind: 'Call', text: p.text(start), fn: builtinRef(info.builtin),
      args: [left, right], target: null, infix: tok.value,
    };
  }
}

// `not.foo(1).bar`: the keyword as a ref head, with its suffixes and calls.
function keywordRef(p, start, name = 'not') {
  let term = p.parseRef({ kind: 'Var', name, text: start.text });
  while (p.at('(') && p.adjacent()) {
    p.next();
    const args = [];
    if (!p.accept(')')) {
      for (;;) {
        args.push(p.parseTerm(0));
        if (p.accept(')')) break;
        p.expect(',');
        if (p.accept(')')) break;
      }
    }
    term = { kind: 'Call', text: p.text(start), fn: term, args, target: null, infix: null };
    if ((p.at('.') || p.at('[')) && p.adjacent()) term = p.parseRef(term);
  }
  return term;
}

// One literal of an explicit body, with the module's `and`/`or` held back from the
// parser core (its logic entry is another leaf's stub): the operands are read here.
function plainLiteral(p) {
  const logic = [...p.logic];
  p.logic.clear();
  try {
    return p.parseLiteral();
  } finally {
    logic.forEach((word) => p.logic.add(word));
  }
}

const isLogicWord = (p) => {
  const tok = p.peek();
  if (tok.type !== 'ident' || (tok.value !== 'and' && tok.value !== 'or')) return false;
  const after = p.peek(1);
  // `and.foo`, `and(1)`, `and := 1` on the next line name a rule or a variable.
  return !(tok.nl && (after.value === '.' || after.value === '(' || after.value === ':=' || after.value === '='));
};

// An operand of `and`/`or`: a braced body, a parenthesised body, or one literal.
// Answers the operand's body and whether it was written in braces (its own scope).
function operand(p) {
  if (p.accept('{')) return { body: innerBodyOf(p, '}'), explicit: true };
  if (p.at('(')) {
    const mark = p.mark();
    try {
      p.next();
      const body = innerBodyOf(p, ')');
      if (body.length > 0) return { body, explicit: true };
    } catch (err) {
      if (err?.code !== CODES.parse) throw err;
    }
    p.reset(mark);
  }
  return { body: [plainLiteral(p)], explicit: false };
}

function combine(kind, left, right) {
  return {
    kind, text: '', left: left.body, right: right.body, negated: false, with: [],
    explicitLeft: left.explicit, explicitRight: right.explicit,
  };
}

// `a and b or c`: `and` binds tighter, each operand a body of its own.
function logicLiteral(p) {
  const andChain = (first) => {
    let acc = first;
    while (isLogicWord(p) && p.peek().value === 'and') {
      p.next();
      acc = { body: [combine('And', acc, operand(p))], explicit: false };
    }
    return acc;
  };
  let left = andChain(operand(p));
  while (isLogicWord(p) && p.peek().value === 'or') {
    p.next();
    left = { body: [combine('Or', left, andChain(operand(p)))], explicit: false };
  }
  return left.body[0];
}

// The literals of an explicit body up to `close` (consumed), separated as a body's are.
function innerBodyOf(p, close) {
  const body = [];
  if (p.accept(close)) return body;
  for (;;) {
    body.push(logicLiteral(p));
    if (p.at(close)) break;
    if (p.accept(';')) {
      if (p.at(close)) p.fail('unexpected trailing semicolon');
    } else if (!p.peek().nl) {
      p.fail('expected ";" or newline between expressions');
    }
  }
  p.expect(close);
  return body;
}

const negated = (p, start, literal) => ({ ...literal, negated: true, text: p.text(start) });

// `not (… )`: a parenthesised body when what is inside is one (several literals, or
// an `and`/`or`), a plain negated expression otherwise (`not (input.a) == true`).
function parenNot(p, start) {
  const mark = p.mark();
  try {
    p.next();
    const body = innerBodyOf(p, ')');
    const after = p.peek();
    const continues = INFIX[after.value] !== undefined || after.value === '=' || after.value === ':='
      || after.value === ',' || ((after.value === '.' || after.value === '[') && p.adjacent());
    if (body.length === 0 || continues) p.fail('plain expression');
    if (body.length === 1 && body[0].kind === 'Expr' && !body[0].negated) return negated(p, start, body[0]);
    if (body.length === 1 && body[0].kind !== 'And' && body[0].kind !== 'Or') p.fail('plain expression');
    return negated(p, start, {
      kind: 'And', text: '', left: body, right: [], negated: false, with: [], explicitLeft: true, group: true,
    });
  } catch (err) {
    if (err?.code !== CODES.parse) throw err;
    p.reset(mark);
    return negated(p, start, finishExpr(p, start, p.parseTerm(0)));
  }
}

function parseNot(p, start) {
  if (p.at('.') && p.adjacent()) return finishExpr(p, start, continueTerm(p, start, keywordRef(p, start)));
  if (p.accept('{')) {
    const body = innerBodyOf(p, '}');
    return negated(p, start, {
      kind: 'And', text: '', left: body, right: [], negated: false, with: [], explicitLeft: true, group: true,
    });
  }
  if (p.at('(')) return parenNot(p, start);
  const tok = p.peek();
  const scalarKeyword = tok.type === 'keyword' && ['true', 'false', 'null'].includes(tok.value);
  if (scalarKeyword && p.peek(1).value === '.' && p.peek(1).start === tok.end) {
    p.next();
    return negated(p, start, finishExpr(p, start, continueTerm(p, start, keywordRef(p, tok, tok.value))));
  }
  return negated(p, start, finishExpr(p, start, p.parseTerm(0)));
}

defineSyntax('literal', 'not', parseNot);
