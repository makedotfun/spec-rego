// L021-not: parsing `not`. A negated literal is `not` before an expression literal, and, in a module that
// enables the future keyword (import future.keywords.not, the wildcard import, or rego.v2), `not { … }`
// before a body and `not ( … )` before a grouped body, whose literals may be joined by `and` and `or` when
// those words are enabled too. The parser core records only `and` and `or` enablement, so the imports are
// read off the token stream here.

import { ASSIGN, INFIX, UNIFY } from '../../core/syntax.js';
import { makeBuiltinRef, parseRefSuffixes, tryCommaIn } from '../../parser/expr.js';

const enablements = new WeakMap();

function enablementOf(p) {
  if (enablements.has(p)) return enablements.get(p);
  const enabled = { not: false, and: false, or: false };
  const toks = p.tokens;
  const word = (i) => toks[i]?.value;
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].type !== 'keyword' || toks[i].value !== 'import') continue;
    if (word(i + 1) === 'rego' && word(i + 2) === '.' && word(i + 3) === 'v2') {
      enabled.not = true;
      enabled.and = true;
      enabled.or = true;
    } else if (word(i + 1) === 'future' && word(i + 2) === '.' && word(i + 3) === 'keywords') {
      if (word(i + 4) === '.' && ['not', 'and', 'or'].includes(word(i + 5))) enabled[word(i + 5)] = true;
      else if (word(i + 4) !== '.') {
        enabled.not = true;
        enabled.and = true;
        enabled.or = true;
      }
    }
  }
  enablements.set(p, enabled);
  return enabled;
}

function parseWithTarget(p) {
  const start = p.next();
  const dottedKeyword = start.type === 'keyword' && p.peek().value === '.';
  if (start.type !== 'ident' && !dottedKeyword) p.fail('expected ref after "with"');
  const head = { kind: 'Var', name: start.value, text: start.text };
  return parseRefSuffixes(p, { kind: 'Ref', text: start.text, head, path: [] }, start, false);
}

function parseWithModifiers(p) {
  const mods = [];
  while (p.at('with')) {
    p.next();
    const target = parseWithTarget(p);
    p.expect('as');
    mods.push({ target, value: p.parseTerm(0) });
  }
  return mods;
}

// An expression literal without its `with` modifiers: a term, or a term joined by `=` or `:=` to another.
function parseExprLiteral(p, start) {
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = {
      kind: 'Call', text: p.text(start), fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, right], target: null, infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
}

function parseVarTerm(p) {
  const tok = p.next();
  if (tok.type !== 'ident') p.fail('expected variable');
  return { kind: 'Var', name: tok.value, text: tok.text };
}

// A `some` or `every` literal inside a `not` body, read as the parser core's fallback reads one: the `some`
// leaf's own parse takes over from its registration when it has landed, through parseLiteral.
function someInLiteral(p, start, key, value) {
  return { kind: 'SomeIn', text: p.text(start), key, value, domain: p.parseTerm(0), negated: false, with: [] };
}

function parseSomeUnit(p, start) {
  p.next();
  const first = parseVarTerm(p);
  if (p.accept('in')) return someInLiteral(p, start, null, first);
  const vars = [first];
  while (p.accept(',')) {
    const next = parseVarTerm(p);
    if (vars.length === 1 && p.accept('in')) return someInLiteral(p, start, first, next);
    vars.push(next);
  }
  return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
}

function parseKeywordUnit(p, start) {
  if (start.value === 'some') return parseSomeUnit(p, start);
  p.next();
  const first = parseVarTerm(p);
  const keyed = p.accept(',') ? first : null;
  const value = keyed === null ? first : parseVarTerm(p);
  p.expect('in');
  const domain = p.parseTerm(0);
  p.expect('{');
  const body = parseLogicBody(p, '}');
  return { kind: 'Every', text: p.text(start), key: keyed, value, domain, body, negated: false, with: [] };
}

// One operand of a logic sequence: a body in braces or parentheses, or a single literal. Answers the
// operand's body and whether it was written out (a braced or parenthesised body is a scope of its own). A
// `{` or `(` that opens a set term or a parenthesised term of an expression is read as one: the body
// reading stands only where a body is meant (after `and` or `or`, before one, or where no term reading
// continues).
function tryBracedBody(p, enabled, afterLogic) {
  const mark = p.mark();
  try {
    p.next();
    const body = parseLogicBody(p, '}');
    const next = p.peek();
    const logicNext = next.type === 'ident' && ((enabled.and && next.value === 'and') || (enabled.or && next.value === 'or'));
    if (afterLogic || logicNext) return { body, explicit: true };
  } catch (err) {
    if (err?.code !== 'rego_parse_error') throw err;
  }
  p.reset(mark);
  return null;
}

function tryParenBody(p, enabled) {
  const mark = p.mark();
  try {
    p.next();
    const body = parseLogicSeq(p, enabled);
    p.expect(')');
    const next = p.peek();
    const continues = next.value === '=' || next.value === ':=' || INFIX[next.value] !== undefined
      || (p.adjacent() && (next.value === '.' || next.value === '[' || next.value === '('));
    if (!continues) return { body, explicit: true };
  } catch (err) {
    if (err?.code !== 'rego_parse_error') throw err;
  }
  p.reset(mark);
  return null;
}

function parseOperand(p, enabled, afterLogic) {
  const start = p.peek();
  if (p.at('{')) {
    const braced = tryBracedBody(p, enabled, afterLogic);
    if (braced !== null) return braced;
  }
  if (p.at('(')) {
    const paren = tryParenBody(p, enabled);
    if (paren !== null) return paren;
  }
  let lit;
  if (start.type === 'keyword' && start.value === 'not') lit = parseNot(p, p.next());
  else if (start.type === 'keyword' && (start.value === 'some' || start.value === 'every')) lit = parseKeywordUnit(p, start);
  else lit = parseExprLiteral(p, start);
  const mods = parseWithModifiers(p);
  if (mods.length > 0) lit = { ...lit, with: [...lit.with, ...mods], text: p.text(start) };
  return { body: [lit], explicit: false };
}

function logicNode(kind, left, right, start, p) {
  return {
    kind, text: p.text(start), left: left.body, right: right.body,
    explicitLeft: left.explicit, explicitRight: right.explicit, negated: false, with: [],
  };
}

function parseAndSeq(p, enabled, afterLogic) {
  const start = p.peek();
  let left = parseOperand(p, enabled, afterLogic);
  while (enabled.and && p.peek().type === 'ident' && p.peek().value === 'and') {
    p.next();
    const right = parseOperand(p, enabled, true);
    left = { body: [logicNode('And', left, right, start, p)], explicit: false };
  }
  return left;
}

// A sequence of operands joined by `or` (loosest) and `and`: the body it reads as.
function parseLogicSeq(p, enabled) {
  const start = p.peek();
  let left = parseAndSeq(p, enabled, false);
  while (enabled.or && p.peek().type === 'ident' && p.peek().value === 'or') {
    p.next();
    const right = parseAndSeq(p, enabled, true);
    left = { body: [logicNode('Or', left, right, start, p)], explicit: false };
  }
  return left.body;
}

// Literals up to the token `close` (consumed), separated as a body separates them.
function parseLogicBody(p, close) {
  const enabled = enablementOf(p);
  const literals = [];
  if (p.at(close)) {
    p.expect(close);
    return literals;
  }
  for (;;) {
    literals.push(...parseLogicSeq(p, enabled));
    if (p.at(close)) break;
    if (p.accept(';')) {
      if (p.at(close)) p.fail('unexpected trailing semicolon');
    } else if (!p.peek().nl) {
      p.fail('expected ";" or newline between expressions');
    }
  }
  p.expect(close);
  return literals;
}

/** The literal `not` begins, the `not` token already consumed. */
export function parseNot(p, token) {
  const enabled = enablementOf(p);
  if (enabled.not && p.at('{')) {
    p.next();
    return { kind: 'Not', text: p.text(token), body: parseLogicBody(p, '}'), negated: false, with: [] };
  }
  if (enabled.not && p.at('(') && (enabled.and || enabled.or)) {
    p.next();
    const body = parseLogicSeq(p, enabled);
    p.expect(')');
    return { kind: 'Not', text: p.text(token), body, negated: false, with: [] };
  }
  const inner = parseExprLiteral(p, token);
  return { ...inner, negated: true, text: p.text(token) };
}
