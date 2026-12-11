// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "The parser", "Evaluation").
// The locals stage (L012-assign) renames each declared variable apart; the literal itself binds nothing.

import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

function parseVar(p) {
  const tok = p.peek();
  if (tok.type !== 'ident') p.fail('expected variable');
  p.next();
  return { kind: 'Var', name: tok.value, text: tok.text };
}

function someIn(p, tok, key, value) {
  const fn = syntaxOf('literal', 'some in');
  if (fn !== undefined) return fn(p, tok, key, value);
  const domain = p.parseTerm(0);
  return { kind: 'SomeIn', text: p.text(tok), key, value, domain, negated: false, with: [] };
}

function parseSome(p, tok) {
  const first = parseVar(p);
  if (p.accept('in')) return someIn(p, tok, null, first);
  if (p.at(',')) {
    const mark = p.mark();
    p.next();
    const second = parseVar(p);
    if (p.accept('in')) return someIn(p, tok, first, second);
    p.reset(mark);
    const vars = [first];
    while (p.accept(',')) vars.push(parseVar(p));
    return { kind: 'Some', text: p.text(tok), vars, negated: false, with: [] };
  }
  return { kind: 'Some', text: p.text(tok), vars: [first], negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', (literal, env) => [env]);
