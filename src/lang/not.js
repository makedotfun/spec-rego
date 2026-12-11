// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). A negated literal holds
// under the envs where the inner one holds under none: `not x = 3` with x bound to 5 holds. The
// literal hook here parses the negated forms — a plain expression, a `{`-block of literals opened
// on a new line, and a parenthesized group — and folds the `and`/`or` keywords a module imported
// itself, because the group is the negated whole: `not (a or b)` is `not a` and `not b` together.
// The evaluation lives where every literal funnels through, in src/core/eval.js's evalNot.

import { ASSIGN, UNIFY } from '../core/syntax.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { evalLiteral } from '../core/eval.js';
import { makeBuiltinRef, parseTermImpl, tryCommaIn } from '../parser/expr.js';

/** Whether an `and`/`or` keyword the module imported is next. */
function atLogic(p) {
  const tok = p.peek();
  return tok.type === 'ident' && p.logic.has(tok.value);
}

/** The expression one unit of a negated group is: a term, an infix `=`/`:=` over one. */
function unitTerm(p, start) {
  const term = tryCommaIn(p, parseTermImpl(p, 0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = parseTermImpl(p, 0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    return {
      kind: 'Call',
      text: p.text(start),
      fn: makeBuiltinRef(fnName),
      args: [term, right],
      target: null,
      infix: op.value,
    };
  }
  return term;
}

/** One unit literal of a negated group: a nested `not`, or an expression. */
function unitLiteral(p) {
  const tok = p.peek();
  if (tok.type === 'keyword' && tok.value === 'not') return parseNotLiteral(p, p.next());
  const term = unitTerm(p, tok);
  return { kind: 'Expr', text: p.text(tok), term, negated: false, with: [] };
}

/** The units, whether an `or` joined any of them, and the group's closing consumed. */
function unitGroup(p, close) {
  const units = [];
  let or = false;
  for (;;) {
    units.push(unitLiteral(p));
    if (atLogic(p) && (p.peek().value === 'and' || p.peek().value === 'or')) {
      if (p.next().value === 'or') or = true;
    } else if (p.at(close)) {
      p.next();
      return { units, or };
    } else if (p.accept(';')) {
      if (p.at(close)) p.fail('unexpected trailing semicolon');
    } else if (!p.peek().nl) {
      p.fail(`expected ${JSON.stringify(close)}, got ${JSON.stringify(p.peek().text || p.peek().type)}`);
    }
  }
}

/** The whole group as one literal: an `and` chain negates whole, an `or` chain splits. */
function foldUnits(p, units, or, start, negated) {
  const text = p.text(start);
  if (or) {
    // not (a or b or …) is not-a and not-b and not-…: one negated literal per unit.
    const [left, ...right] = units.map((lit) => ({ ...lit, negated: true }));
    return { kind: 'And', text, left: [left], right, negated: false, with: [] };
  }
  const [left, ...right] = units;
  return { kind: 'And', text, left: [left], right, negated, with: [] };
}

/** The `and`/`or` chain after the first unit, folded (a bare chain, no group). */
function logicChain(p, units, start, negated) {
  let or = false;
  while (atLogic(p) && (p.peek().value === 'and' || p.peek().value === 'or')) {
    if (p.next().value === 'or') or = true;
    units.push(unitLiteral(p));
  }
  return foldUnits(p, units, or, start, negated);
}

/** A parenthesized group negated whole, its `=`/`:=` and logic chain included. */
function parenGroup(p, tok) {
  p.next();
  const { units, or } = unitGroup(p, ')');
  const single = units.length === 1 && units[0].kind === 'Expr' ? units[0].term : null;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = parseTermImpl(p, 0);
    const eq = {
      kind: 'Call',
      text: p.text(tok),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [single, right],
      target: null,
      infix: op.value,
    };
    const first = { kind: 'Expr', text: p.text(tok), term: eq, negated: false, with: [] };
    if (atLogic(p)) return logicChain(p, [first], tok, true);
    return { kind: 'Expr', text: p.text(tok), term: eq, negated: true, with: [] };
  }
  if (atLogic(p)) return logicChain(p, units, tok, true);
  if (or || single === null) return foldUnits(p, units, or, tok, true);
  return { kind: 'Expr', text: p.text(tok), term: single, negated: true, with: [] };
}

/** A `{`-block of literals opened on a new line: the negated conjunction. */
function braceBlock(p, tok) {
  p.next();
  const { units, or } = unitGroup(p, '}');
  return foldUnits(p, units, or, tok, true);
}

/** The `not` literal: the negated whole of what follows. */
export function parseNotLiteral(p, tok) {
  if (p.at('{') && p.peek(1).nl) return braceBlock(p, tok);
  if (p.at('(')) return parenGroup(p, tok);
  const term = unitTerm(p, tok);
  if (atLogic(p)) {
    return logicChain(p, [{ kind: 'Expr', text: p.text(tok), term, negated: false, with: [] }], tok, true);
  }
  return { kind: 'Expr', text: p.text(tok), term, negated: true, with: [] };
}

/** The Not node: the negated whole of its `literal` (the parser's own negated literals carry the flag). */
function* evalNotNode(node, env) {
  const inner = node.literal ?? node;
  const it = evalLiteral({ ...inner, negated: false }, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineSyntax('literal', 'not', parseNotLiteral);
defineNode('Not', evalNotNode);
