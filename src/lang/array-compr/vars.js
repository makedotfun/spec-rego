// Which variables a comprehension captures (DESIGN.md "Evaluation": a comprehension's body sees the variables bound
// around it). OPA's compiler rewrites comprehensions before it checks safety: a variable of a comprehension that
// also occurs outside it, in an enclosing scope, is captured — the enclosing body must bind it, and the
// comprehension reads that binding; every other variable of the comprehension is its own, bound inside it or not
// at all. This module computes the occurrences that decision rests on, for all three comprehension kinds: the
// set and object leaves register no analysis of their own, this one covers their nodes too once they land.
//
// An occurrence is a variable standing as a term of its own or heading a ref, a `some` declaration, or a
// `some … in` / `every` pattern. A comprehension's own occurrences are its head's and its body's, a nested
// comprehension contributing all of its own (an occurrence inside another comprehension still counts as outside
// this one, as OPA's rewrite sees it). An `every` contributes its domain's occurrences only: its body's belong
// to the every's scope. The root documents `data` and `input` heading a ref are no occurrence; a variable the
// query declares by those names (`input := 1`) stands as a `Var` node and is one.

import { patternVars } from '../../compiler/modules/safety.js';
import { patternSetOf } from './kinds.js';

export { comprehensionsIn, containsComprehension, headTermsOf, isComprehension, patternSetOf } from './kinds.js';

/** Whether `node` is one of the three comprehension kinds. */
/** The variables `literal` declares in its own scope: assignment targets, `some` names, iteration patterns. */
export function declarationsOf(literal) {
  const out = new Set();
  const addPattern = (term) => {
    const vars = [];
    patternVars(term, vars);
    for (const name of vars) out.add(name);
  };
  switch (literal.kind) {
    case 'Expr': {
      const term = literal.term;
      if (term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'assign') addPattern(term.args[0]);
      break;
    }
    case 'Some':
      for (const v of literal.vars) out.add(v.name);
      break;
    case 'SomeIn':
      for (const name of patternSetOf(literal)) out.add(name);
      break;
    case 'Every':
      // An every pattern binds in the every's own scope, not in the scope holding the every.
      break;
    case 'And':
    case 'Or':
      for (const side of [literal.left, literal.right]) {
        for (const inner of side) for (const name of declarationsOf(inner)) out.add(name);
      }
      break;
    default:
      break;
  }
  return out;
}

/** The variables the comprehension `node` declares in its own scope. */
export function declaredInside(node) {
  const out = new Set();
  for (const literal of node.body) for (const name of declarationsOf(literal)) out.add(name);
  return out;
}

/** Whether any of `nodes` holds a comprehension. */
