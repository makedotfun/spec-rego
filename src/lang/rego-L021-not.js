// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves").
//
// Parses `not <expr>`, `not { <body> }` and `not (<expr|logic>)`, rejecting illegal direct
// negations (`not not`, `not some`, `not every`) and forbidden group heads (`not (some ...)`,
// `not (every ...)`). Inside `not { ... }` and `not (...)`, also handles `and`/`or` logic
// expressions (as enabled by `import future.keywords`) by compiling them into standard nested
// `Not` body literals so every compile stage traverses them cleanly without registering L037's
// `logic` table or `And`/`Or` nodes.
//
// Evaluates negation by running the inner literal or body without `negated`: if it yields any env
// (holds), the negation fails; if it yields none (false or undefined), the negation holds and
// yields the original env unchanged so inner bindings never leak.

import { CODES, RegoError } from '../core/errors.js';
import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

const FORBIDDEN_AFTER_NOT = new Set(['not', 'some', 'every']);
const FORBIDDEN_IN_GROUP = new Set(['some', 'every']);

function infixCall(name, op, left, right, text) {
  const fn = { kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] };
  return { kind: 'Call', text, fn, args: [left, right], target: null, infix: op };
}

function parseMemberTail(p, left) {
  if (!p.at(',')) return left;
  const mark = p.mark();
  const comma = p.next();
  const parseIn = syntaxOf('infix', 'in');
  const member = parseIn ? parseIn(p, left, comma) : null;
  if (member !== null) return member;
  p.reset(mark);
  return left;
}

function parseNegatedExpr(p, token) {
  const start = p.peek();
  let term = parseMemberTail(p, p.parseTerm());
  if (p.at('=') || p.at(':=')) {
    const op = p.next().value;
    const right = parseMemberTail(p, p.parseTerm());
    const name = op === ':=' ? 'assign' : 'eq';
    term = infixCall(name, op, term, right, p.text(start));
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

function isParseError(err) {
  return err instanceof RegoError && err.code === CODES.parse;
}

function tryParse(p, fn) {
  const mark = p.mark();
  try {
    return fn();
  } catch (err) {
    if (!isParseError(err)) throw err;
  }
  p.reset(mark);
  return null;
}

function makeNot(body, text) {
  return { kind: 'Not', text, body, negated: true, with: [] };
}

function negateLiteral(literal, text) {
  if (literal.negated) return makeNot([literal], text);
  return { ...literal, negated: true, text };
}

// Encodes an `or` tree `(B1 or B2 ...)` as `not { not B1; not B2; ... }` using standard `Not`
// nodes only: it holds iff at least one branch holds, and wrapping it in an outer `Not` yields
// `not (B1 or B2 ...)` which holds iff every branch fails.
function toBodyLiterals(node) {
  if (node.type === 'body') return node.literals;
  const negatedBranches = node.branches.map((branch) => makeNot(branch.literals, branch.text));
  return [makeNot(negatedBranches, node.text)];
}

function negateLogic(node, text) {
  if (node.type === 'body' && node.literals.length === 1) {
    return negateLiteral(node.literals[0], text);
  }
  return makeNot(toBodyLiterals(node), text);
}

function isLogicOp(p, word, allowNewline) {
  const tok = p.peek();
  if (tok.type !== 'ident' || tok.value !== word) return false;
  return allowNewline || !tok.nl;
}

function parseGroupLogic(p) {
  const open = p.expect('(');
  const inside = p.peek();
  if (inside.type === 'keyword' && FORBIDDEN_IN_GROUP.has(inside.value)) {
    p.fail(`unexpected ${inside.text} keyword`);
  }
  const inner = parseLogicOr(p, true);
  p.expect(')');
  return { ...inner, text: p.text(open) };
}

function parseLogicAtom(p) {
  if (p.at('(')) {
    const lit = tryParse(p, () => p.parseLiteral());
    if (lit !== null) return { type: 'body', literals: [lit], text: lit.text };
    return parseGroupLogic(p);
  }
  const lit = p.parseLiteral();
  return { type: 'body', literals: [lit], text: lit.text };
}

function parseLogicAnd(p, allowNewline) {
  const start = p.peek();
  const first = parseLogicAtom(p);
  if (!isLogicOp(p, 'and', allowNewline)) return first;
  const literals = [...toBodyLiterals(first)];
  while (isLogicOp(p, 'and', allowNewline)) {
    p.next();
    literals.push(...toBodyLiterals(parseLogicAtom(p)));
  }
  return { type: 'body', literals, text: p.text(start) };
}

function parseLogicOr(p, allowNewline) {
  const start = p.peek();
  const first = parseLogicAnd(p, allowNewline);
  if (!isLogicOp(p, 'or', allowNewline)) return first;
  const branches = [{ literals: toBodyLiterals(first), text: first.text }];
  while (isLogicOp(p, 'or', allowNewline)) {
    p.next();
    const nextBranch = parseLogicAnd(p, allowNewline);
    branches.push({ literals: toBodyLiterals(nextBranch), text: nextBranch.text });
  }
  return { type: 'or', branches, text: p.text(start) };
}

function parseNotBody(p, token) {
  p.expect('{');
  const body = [];
  while (!p.at('}')) {
    if (p.peek().type === 'eof') p.fail('unexpected eof in not body');
    const stmt = parseLogicOr(p, false);
    body.push(...toBodyLiterals(stmt));
    if (p.at('}')) break;
    if (p.accept(';') !== null) continue;
    if (p.peek().nl) continue;
    p.fail('expected ";" or newline between expressions');
  }
  p.expect('}');
  return makeNot(body, p.text(token));
}

function parseNotBlock(p, token) {
  const expr = tryParse(p, () => parseNegatedExpr(p, token));
  if (expr !== null) return expr;
  return parseNotBody(p, token);
}

function parseNotGroup(p, token) {
  const expr = tryParse(p, () => parseNegatedExpr(p, token));
  if (expr !== null) return expr;
  const inner = parseGroupLogic(p);
  return negateLogic(inner, p.text(token));
}

function parseNot(p, token) {
  if (p.peek() === token) p.next();
  const next = p.peek();
  if (next.type === 'eof') p.fail('unexpected eof after not');
  if (next.type === 'keyword' && FORBIDDEN_AFTER_NOT.has(next.value)) {
    p.fail(`unexpected ${next.text} keyword`);
  }
  if (p.at('{')) return parseNotBlock(p, token);
  if (p.at('(')) return parseNotGroup(p, token);
  return parseNegatedExpr(p, token);
}

function* evalNot(literal, env) {
  const iter = literal.kind === 'Not'
    ? evalBody(literal.body, env)[Symbol.iterator]()
    : evalLiteral({ ...literal, negated: false }, env)[Symbol.iterator]();
  let holds = false;
  for (let step = iter.next(); !step.done; step = iter.next()) {
    holds = true;
  }
  if (!holds) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
