// L022-some: `some x, y`: declared locals and their scope. Its row is in DESIGN.md "Leaves".
//
// The parser reads `some x, y` as a Some literal (src/parser/body.js), the locals stage declares its variables
// (lang/assign/locals.js) and the declarations stage refuses a variable declared twice or never used
// (compiler/declarations.js). Two parts of OPA's behaviour are this leaf's own:
//
// - A declaration is no expression of the query. OPA's compiler drops every `some` literal from the body once its
//   variables are local (rewriteLocalVars), so `some x; x = 1` answers one expression, `x = 1`.
// - A declared variable may stand bare beside the ref that generates it: `foo == input.foos[foo]`. OPA evaluates
//   the call's ref operands first, binding the variables of their paths, and the bare operand is read after (see
//   some/operands.js).

import { afterStages } from '../core/compile.js';
import { intercept } from '../core/eval.js';
import { defineSyntax, syntaxOf } from '../core/registry.js';
import { bindOperandsFirst } from './some/operands.js';

/** A variable term, or the parse error OPA gives a `some` over anything else. */
function parseVar(p) {
  if (p.peek().type !== 'ident') p.fail('expected variable');
  const { value: name, text } = p.next();
  return { kind: 'Var', name, text };
}

/** Whether the next token is `in`, which makes the literal L024-some-in's `some … in …`. */
const atIn = (p) => p.at('in');

/**
 * The `some` entry of the literal table: `some x` and `some x, y, …` are a Some literal of those variables; where
 * `in` follows the first or the second term (`some x in xs`, `some k, v in xs`, or a pattern that is no variable),
 * the literal is L024-some-in's, read from the start by its own entry.
 */
function parseSome(p, token) {
  const mark = p.mark();
  const someIn = () => {
    p.reset(mark);
    return syntaxOf('literal', 'some in')(p, token);
  };
  if (p.peek().type !== 'ident') return someIn();
  const vars = [parseVar(p)];
  if (atIn(p)) return someIn();
  if (p.at(',')) {
    p.next();
    if (p.peek().type !== 'ident') return someIn();
    vars.push(parseVar(p));
    if (atIn(p)) return someIn();
    while (p.accept(',')) vars.push(parseVar(p));
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

/** The literals of a query body, `some` declarations left out. */
function withoutDeclarations(body) {
  return body.filter((lit) => lit.kind !== 'Some');
}

afterStages((program) => {
  if (Array.isArray(program.query)) program.query = withoutDeclarations(program.query);
});

intercept('node', 'Call', bindOperandsFirst);
