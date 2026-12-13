// The parser's terms (L003-parser): scalars, variables, refs, calls, the
// operator precedence, parenthesised terms and unary minus. A term is read by
// precedence climbing over INFIX, loosest first, left-associative. An operator
// with an entry in the `infix` table is read by that entry at the operator's
// power; any other builds the Call of its builtin, `infix` set. A `.`, `[` or
// `(` continues a ref or a call only when glued to what came before it, and a
// ref's head may be any term (`[1, 2][0]`).

import { INFIX, TERM_POWER, tokenKey } from '../core/syntax.js';
import { syntaxOf } from '../core/registry.js';
import { num } from '../core/number.js';

/** A Scalar node. */
export function scalar(value, text) {
  return { kind: 'Scalar', value, text };
}

/** A Var node. */
export function varOf(name, text) {
  return { kind: 'Var', name, text };
}

/** A Ref node. */
export function refOf(head, path, text) {
  return { kind: 'Ref', head, path, text };
}

/** A Call node: `target` null until the compiler resolves it. */
export function callOf(fn, args, infix, text) {
  return { kind: 'Call', fn, args, target: null, infix, text };
}

/** A Ref of the bare function name `name`. */
export function fnRef(name) {
  return refOf(varOf(name, name), [], name);
}

/** The `k, v in xs` handoff: the core hands the term and the comma to the
 *  `infix` table's `in` entry, which reads `v in xs`, or returns null. */
export function inHandoff(p, term) {
  const entry = syntaxOf('infix', 'in');
  if (entry === undefined || !p.at(',')) return term;
  const node = entry(p, term, p.peek());
  return node === null ? term : node;
}

/** A term whose operators bind tighter than `minPower`. */
export function parseTerm(p, minPower = 0) {
  const from = p.peek();
  let left = parseOperand(p);
  for (;;) {
    const key = tokenKey(p.peek());
    const op = INFIX[key];
    if (op === undefined || op.power <= minPower) break;
    const entry = syntaxOf('infix', key);
    if (entry !== undefined) {
      const token = p.next();
      left = entry(p, left, token);
      continue;
    }
    p.next();
    const right = parseTerm(p, op.power);
    left = callOf(fnRef(op.builtin), [left, right], key, p.text(from));
  }
  left.text = p.text(from);
  return left;
}

/** Whether the token after `token` is the punctuation `value`, glued to it. */
function gluedPunct(p, token, value) {
  const next = p.peek(1);
  return next.type === 'punct' && next.value === value && next.start === token.end;
}

/** The Scalar head of a number, string, `true`, `false`, or `null` token, or null. */
function scalarHead(p, token) {
  if (token.type === 'number' || token.type === 'string') {
    p.next();
    return scalar(token.value, token.text);
  }
  if (token.type === 'keyword' && (token.value === 'true' || token.value === 'false' || token.value === 'null')) {
    p.next();
    return scalar(token.value === 'true' ? true : token.value === 'false' ? false : null, token.text);
  }
  return null;
}

/** One operand, with its ref suffixes: a scalar, a variable, a call, a
 *  parenthesised term, unary minus, or the `term` table's entry. */
export function parseOperand(p) {
  const token = p.peek();
  let head = scalarHead(p, token);
  if (head !== null) {
    // A scalar head is complete; its ref suffixes follow below.
  } else if (token.type === 'keyword' && (gluedPunct(p, token, '.') || gluedPunct(p, token, '('))) {
    p.next();
    head = varOf(token.value, token.text);
  } else if (token.type === 'keyword') {
    return p.fail(`a term cannot start with ${token.value}`);
  } else if (token.type === 'ident') {
    head = parseVarHead(p);
  } else if (token.type === 'punct' && token.value === '(') {
    head = parseParen(p);
  } else if (token.type === 'punct' && token.value === '-') {
    head = parseUnaryMinus(p);
  } else {
    const entry = syntaxOf('term', tokenKey(token));
    if (entry === undefined) return p.fail('a term was expected');
    head = entry(p, token);
  }
  return p.parseRef(head);
}

/** The head of a variable or ref: a Var. The empty set is three tokens, `set`
 *  `(` `)`, read by the `term` table's `set()` entry. */
function parseVarHead(p) {
  const token = p.next();
  if (token.value === 'set' && p.at('(') && p.peek().start === token.end && p.peek(1).value === ')') {
    const entry = syntaxOf('term', 'set()');
    if (entry === undefined) return p.fail('set() is not built here');
    return entry(p, token);
  }
  return varOf(token.value, token.text);
}

/** `(term)`, its text the parenthesised source. */
function parseParen(p) {
  const from = p.peek();
  p.next();
  const term = inHandoff(p, p.parseTerm(0));
  p.expect(')');
  term.text = p.text(from);
  return term;
}

/** Unary minus: before a number it belongs to the number; before anything
 *  else it is the call minus(0, <term>). */
function parseUnaryMinus(p) {
  const from = p.peek();
  p.next();
  const next = p.peek();
  if (next.type === 'number') {
    const token = p.next();
    return scalar(num(`-${token.value.text}`), p.text(from));
  }
  const operand = parseOperand(p);
  return callOf(fnRef('minus'), [scalar(num('0'), '0'), operand], null, p.text(from));
}

export { TERM_POWER };
