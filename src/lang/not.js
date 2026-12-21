// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A negated literal is the expression literal it negates with `negated` set: the evaluation core
// (core/negation.js) holds it once, exactly when the expression has no solution under the bindings
// around it, the terms OPA takes out of it evaluated first, outside, in a module that does not
// import the keyword, and all of it inside where the module imports `future.keywords.not`,
// `future.keywords` or `rego.v2`. Nothing the expression binds is visible after it, beyond what
// the taken-out terms bound outside. A builtin's failure inside is undefined, as it is anywhere,
// unless the query is strict, when the first such error is the answer.
//
// `not { … }` and `not (…)` are a negated explicit body or group only where the module enables
// them with one of those imports; L037-logic-ops reads that operand (its `logic` table's `not`
// entry) and answers a negated `And`/`Or`. Without the import, `{ … }` after `not` is a set or
// object term and `( … )` a parenthesised term, as the parser core reads them.

import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, INFIX, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, parseRefSuffixes, tryCommaIn } from '../parser/expr.js';

/** Whether this module's imports enable `not { … }` / `not (…)`: the keyword imports, read off the tokens. */
function bodyEnabled(p) {
  const toks = p.tokens ?? [];
  let enabled = false;
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].type !== 'keyword' || toks[i].value !== 'import') continue;
    const parts = [];
    for (let j = i + 1; j < toks.length && (toks[j].type === 'ident' || toks[j].type === 'keyword'); j += 2) {
      parts.push(toks[j].value);
      if (toks[j + 1]?.value !== '.') break;
    }
    const path = parts.join('.');
    if (path === 'future.keywords') {
      // The bare import enables both logic words too, which the parser core does not record.
      p.logic.add('and');
      p.logic.add('or');
      enabled = true;
    }
    if (path === 'rego.v2' || path === 'future.keywords.not') enabled = true;
  }
  return enabled;
}

const GROUP_WORDS = new Set(['with', 'not', 'some', 'every']);
const AFTER_GROUP = new Set(['.', '[', '(', '=', ':=', '==', '!=', '<', '<=', '>', '>=', '+', '-', '*', '/', '%', '&', '|']);

/**
 * Whether the parenthesised term at the parser stands as a term, not a group: an operator or a
 * ref suffix follows its closing paren, and no logic construct stands inside it.
 */
function parenIsTerm(p) {
  const toks = p.tokens;
  let depth = 0;
  for (let i = p.pos; i < toks.length; i++) {
    const tok = toks[i];
    if (tok.value === '(' || tok.value === '[' || tok.value === '{') depth += 1;
    else if (tok.value === ')' || tok.value === ']' || tok.value === '}') {
      depth -= 1;
      if (depth === 0) return AFTER_GROUP.has(toks[i + 1]?.value);
    } else if (depth === 1 && ((tok.type === 'keyword' && GROUP_WORDS.has(tok.value))
      || (tok.type === 'ident' && p.logic.has(tok.value)) || tok.value === ';')) return false;
  }
  return false;
}

/** A parenthesised term with ref suffixes and operators after it, `not ([1, 2])[0] == 2`. */
function parseSuffixedTerm(p, token) {
  p.expect('(');
  const inner = p.parseTerm(0);
  p.expect(')');
  let term = parseRefSuffixes(p, inner, token, true);
  for (;;) {
    const tok = p.peek();
    const info = tok.type === 'punct' || tok.type === 'keyword' ? INFIX[tok.value] : undefined;
    if (info === undefined) return term;
    p.next();
    const right = p.parseTerm(info.power + 1);
    term = {
      kind: 'Call', text: p.text(token), fn: makeBuiltinRef(info.builtin), args: [term, right],
      target: null, infix: tok.value,
    };
  }
}

/** The literal after `not`: a body or group where enabled, else the plain expression, negated. */
function parseNot(p, token) {
  const enabled = bodyEnabled(p);
  if (enabled && (p.at('{') || (p.at('(') && !parenIsTerm(p)))) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.at('(') ? parseSuffixedTerm(p, token) : p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(token), fn, args: [term, right], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);

/**
 * The envs under which a negated literal holds: `env` once, when the literal it negates has no
 * solution under it. The core's intercept answers the shapes the parser builds; this is the node
 * evaluator of the same reading.
 */
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineNode('Not', evalNot);
