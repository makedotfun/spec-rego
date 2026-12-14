// The parsing of a negated literal (L021-not): the explicit body a module
// enables, a parenthesised group, and the `and`/`or` chain that belongs to
// the whole literal. An explicit body is an `And` literal marked `notBody`
// holding the body on its left, so the compiler stages that know `And`
// resolve and check its literals as they do any body.

import { ASSIGN, UNIFY } from '../../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../../parser/expr.js';

// What the module's imports enable: the explicit body, and the logic words.
// The parser records only `and`/`or` of `rego.v2` and `future.keywords.and`
// or `.or` in p.logic; the wildcard and the `not` import it does not, so
// the import lines are read off the tokens (they stand before every rule).
function enabled(p) {
  const words = new Set(p.logic);
  let body = false;
  const toks = p.tokens ?? [];
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i];
    if (tok.type !== 'keyword' || tok.value !== 'import' || (i > 0 && !tok.nl)) continue;
    const seq = toks.slice(i + 1, i + 8).map((t) => t.value);
    if (seq[0] === 'rego' && seq[1] === '.' && seq[2] === 'v2') {
      body = true;
      words.add('and');
      words.add('or');
    } else if (seq[0] === 'future' && seq[1] === '.' && seq[2] === 'keywords') {
      if (seq[3] !== '.') {
        body = true;
        words.add('and');
        words.add('or');
      } else if (seq[4] === 'not') body = true;
      else if (seq[4] === 'and' || seq[4] === 'or') words.add(seq[4]);
    }
  }
  return { body, words };
}

function withModifiers(p, lit, start) {
  while (p.accept('with')) {
    const head = p.peek();
    if (head.type !== 'ident' && !(head.type === 'keyword' && p.peek(1).value === '.')) {
      p.fail('expected ref after "with"');
    }
    p.next();
    const base = { kind: 'Ref', text: head.text, head: { kind: 'Var', name: head.value, text: head.text }, path: [] };
    const target = p.parseRef(base);
    p.expect('as');
    lit.with.push({ target, value: p.parseTerm(0) });
  }
  lit.text = p.text(start);
  return lit;
}

function exprLiteral(p, start) {
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(start), fn, args: [term, right], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
}

const logicNode = (word, left, right, text) => ({
  kind: word === 'and' ? 'And' : 'Or',
  left: [left],
  right: [right],
  explicitLeft: false,
  explicitRight: false,
  negated: false,
  with: [],
  text,
});

function chainFrom(p, en, left, start) {
  let lit = left;
  while (p.peek().type === 'ident' && p.peek().value === 'and' && en.words.has('and')) {
    p.next();
    lit = logicNode('and', lit, operand(p, en), p.text(start));
  }
  while (p.peek().type === 'ident' && p.peek().value === 'or' && en.words.has('or')) {
    p.next();
    let right = operand(p, en);
    while (p.peek().type === 'ident' && p.peek().value === 'and' && en.words.has('and')) {
      p.next();
      right = logicNode('and', right, operand(p, en), p.text(start));
    }
    lit = logicNode('or', lit, right, p.text(start));
  }
  return lit;
}

const chain = (p, en, start) => chainFrom(p, en, operand(p, en), start);

// One literal of a chain or a body, without the chain that may follow it.
function operand(p, en) {
  const start = p.peek();
  if (p.at('not') && p.peek(1).value !== '.') {
    p.next();
    return negated(p, en, start);
  }
  if ((p.at('some') || p.at('every')) && p.peek(1).value !== '.') {
    const logic = p.logic;
    p.logic = new Set();
    try {
      return p.parseLiteral();
    } finally {
      p.logic = logic;
    }
  }
  if (p.at('(')) {
    const mark = p.mark();
    p.next();
    const inner = chain(p, en, start);
    if ((inner.kind === 'And' || inner.kind === 'Or') && p.at(')')) {
      p.next();
      inner.text = p.text(start);
      return withModifiers(p, inner, start);
    }
    p.reset(mark);
  }
  return withModifiers(p, exprLiteral(p, start), start);
}

function explicitBody(p, en, start) {
  p.next();
  if (p.at('}')) p.fail('found empty body');
  const body = [];
  for (;;) {
    body.push(chain(p, en, p.peek()));
    if (p.at('}')) break;
    if (p.accept(';')) {
      if (p.at('}')) p.fail('unexpected trailing semicolon');
    } else if (!p.peek().nl) p.fail('expected ";" or newline between expressions');
  }
  p.expect('}');
  const lit = { kind: 'And', left: body, right: [], explicitLeft: true, explicitRight: true,
    notBody: true, group: true, negated: true, with: [], text: '' };
  return withModifiers(p, lit, start);
}

// The literal after a consumed `not`, with no chain read past it.
function negated(p, en, start) {
  const next = p.peek();
  if (next.type === 'keyword' && p.peek(1).value !== '.'
    && (next.value === 'some' || next.value === 'every' || next.value === 'not')) {
    p.fail(next.value === 'not'
      ? 'unexpected not keyword'
      : `unexpected ${next.value} keyword: illegal negation of '${next.value}'`);
  }
  if (en.body && p.at('{')) return explicitBody(p, en, start);
  if (p.at('(')) {
    const mark = p.mark();
    p.next();
    const inner = chain(p, en, start);
    if ((inner.kind === 'And' || inner.kind === 'Or') && p.at(')')) {
      p.next();
      const lit = { kind: 'And', left: [inner], right: [], explicitLeft: true, explicitRight: true,
        notBody: true, group: true, negated: true, with: [], text: '' };
      return withModifiers(p, lit, start);
    }
    p.reset(mark);
  }
  const lit = exprLiteral(p, start);
  lit.negated = true;
  return withModifiers(p, lit, start);
}

export function parseNot(p, tok) {
  const en = enabled(p);
  return chainFrom(p, en, negated(p, en, tok), tok);
}
