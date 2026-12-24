// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The literal
// declares its variables as locals of the body around it: the `locals` stage (L012-assign)
// renames each apart from every other name, so a declared `x` shadows an outer `x` and is
// bound by the literals after it, never compared with what came before. The declaration
// itself always holds, once, binding nothing. Its errors are the stages': a variable
// declared twice, assigned before, or never used is theirs to report.
//
// `some` also starts `some x in xs` and `some k, v in xs` (L024-some-in): the key and
// value there are terms, not only variables (`some [a, b] in xs`, `some "foo", x in obj`),
// read tighter than `in` itself. So this entry reads the first term, and a second after a
// comma, and hands both to the `some in` entry when `in` follows. With no `in`, what was
// read must be variables alone, and further comma-separated variables may follow:
// `some x, y, z`. Anything else is OPA's parse error for the declaration.

import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = 11;

// Whether `term` may stand in a declaration: a variable, the wildcard included.
const isVar = (term) => term.kind === 'Var';

function parseSome(p, token) {
  const first = p.parseTerm(POWER);
  let second = null;
  if (p.at(',')) {
    const mark = p.mark();
    p.next();
    second = p.parseTerm(POWER);
    if (!p.at('in')) {
      // A declaration of three or more, or of two: every term a variable.
      const vars = [first, second];
      while (p.accept(',')) vars.push(p.parseTerm(POWER));
      if (!vars.every(isVar)) p.fail('expected variable');
      return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
    }
    p.reset(mark);
    p.next();
    second = p.parseTerm(POWER);
  }
  if (p.at('in')) {
    const someIn = syntaxOf('literal', 'some in');
    if (someIn !== undefined) return someIn(p, token, second === null ? [first] : [first, second]);
    p.fail('expected variable');
  }
  if (!isVar(first)) p.fail('expected variable');
  return { kind: 'Some', text: p.text(token), vars: [first], negated: false, with: [] };
}

// A declaration holds once, binding nothing: its variables are the body's locals, renamed
// apart by the `locals` stage, and the literals after it bind them.
function* evalSome(_literal, env) {
  yield env;
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);
