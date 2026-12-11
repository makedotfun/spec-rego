// The `template` syntax entry of L036-interpolation: a template token becomes a Template node
// whose parts are the token's literal strings and the terms of its `{...}` expressions. Each
// expression's source is tokenized on its own and read by the parser core's term reader with
// the outer parser standing over those tokens, so an expression is exactly a term (the
// `k, v in xs` form included) followed by any `with` modifiers; `=`, `:=` and a bare
// `assign`/`eq` call are the parse errors OPA reports for them. A part with modifiers is
// carried as a call of internal.template_string over one array term holding the term and its
// modifier targets and values in turn, marked `templateWith`: every compile stage walks
// that shape as the terms it holds, and the evaluator (eval.js) reads the modifiers back
// out of it.

import { tokenize } from '../../lexer/lexer.js';
import { parseQuery } from '../../parser/parser.js';
import { makeBuiltinRef, parseRefSuffixes, parseTermImpl, tryCommaIn } from '../../parser/expr.js';

function withTarget(p) {
  const head = p.peek();
  const named = head.type === 'ident' || (head.type === 'keyword' && p.peek(1).value === '.');
  if (!named) p.fail('expected ref after "with"');
  p.next();
  const base = { kind: 'Ref', text: head.text, head: { kind: 'Var', name: head.value, text: head.text }, path: [] };
  return parseRefSuffixes(p, base, head, false);
}

function withModifiers(p) {
  const mods = [];
  while (p.accept('with') !== null) {
    const target = withTarget(p);
    p.expect('as');
    mods.push({ target, value: parseTermImpl(p, 0) });
  }
  return mods;
}

// A bare `assign(...)` or `eq(...)` call as the whole expression is OPA's assignment and
// unification parse errors, as the operators themselves are.
function refuseAssignEq(p, term) {
  if (term.kind !== 'Call' || term.fn.kind !== 'Ref' || term.fn.head.kind !== 'Var') return;
  if (term.fn.path.length !== 0) return;
  if (term.fn.head.name === 'assign') p.fail("unexpected assignment (':=') in template-string expression");
  if (term.fn.head.name === 'eq') p.fail("unexpected unification ('=') in template-string expression");
}

function carried(term, mods, text) {
  const items = [term];
  for (const mod of mods) items.push(mod.target, mod.value);
  return {
    kind: 'Call',
    text,
    fn: makeBuiltinRef('internal.template_string'),
    args: [{ kind: 'ArrayTerm', text, items }],
    target: null,
    infix: null,
    templateWith: true,
  };
}

// The tokens of one expression's source, their offsets moved onto the outer source; a
// nested template token's part ranges move with them.
function exprTokens(p, range) {
  const { tokens } = tokenize(p.source.slice(range.start, range.end));
  for (const tok of tokens) {
    tok.start += range.start;
    tok.end += range.start;
    if (tok.type === 'template') {
      for (const part of tok.value.parts) {
        if (part.expr !== undefined) {
          part.expr.start += range.start;
          part.expr.end += range.start;
        }
      }
    }
  }
  return tokens;
}

function parseExprPart(p, range) {
  const text = p.source.slice(range.start, range.end);
  const outerTokens = p.tokens;
  const outerPos = p.pos;
  p.tokens = exprTokens(p, range);
  p.pos = 0;
  try {
    if (p.at('eof')) p.fail('empty template-string expression');
    const term = tryCommaIn(p, parseTermImpl(p, 0));
    if (p.at('=')) p.fail("unexpected unification ('=') in template-string expression");
    if (p.at(':=')) p.fail("unexpected assignment (':=') in template-string expression");
    refuseAssignEq(p, term);
    const mods = withModifiers(p);
    if (!p.at('eof')) p.fail('expected } to end template string expression');
    return mods.length === 0 ? term : carried(term, mods, text);
  } finally {
    p.tokens = outerTokens;
    p.pos = outerPos;
  }
}

/** The term of `text` alone, for the matcher reading a substring back as a value. */
export function parseTermText(text) {
  const body = parseQuery(text);
  if (body.length !== 1 || body[0].kind !== 'Expr' || body[0].negated || body[0].with.length > 0) {
    throw new Error('not a term');
  }
  return body[0].term;
}

// A template under a unary minus is no term OPA accepts: the minus there expects a number.
function refuseUnaryMinus(p) {
  const prev = p.tokens[p.pos - 2];
  if (prev === undefined || prev.value !== '-') return;
  const before = p.tokens[p.pos - 3];
  const termEnding = before !== undefined && (
    before.type === 'ident' || before.type === 'number' || before.type === 'string' || before.type === 'template' ||
    before.value === ')' || before.value === ']' || before.value === '}' ||
    (before.type === 'keyword' && (before.value === 'true' || before.value === 'false' || before.value === 'null'))
  );
  if (!termEnding) p.fail('unexpected templatestring token');
}

/** The `template` term entry: the Template node of a template token. */
export function parseTemplate(p, token) {
  refuseUnaryMinus(p);
  const parts = token.value.parts.map((part) => (part.str !== undefined ? part.str : parseExprPart(p, part.expr)));
  if (p.adjacent() && (p.at('.') || p.at('['))) p.fail('illegal ref (head cannot be templatestring)');
  return { kind: 'Template', text: token.text, parts, multiline: token.value.multiline };
}
