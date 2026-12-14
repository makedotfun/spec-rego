// L021-not: Negation: `not expr`, undefined as true, and the explicit body
// `not { … }` a module enables with `import future.keywords.not`,
// `import future.keywords` or `import rego.v2` (DESIGN.md "Leaves").
//
// A negated expression holds exactly when the expression itself does not:
// it is false, or undefined. Its bindings never escape. One refinement is
// OPA's: a builtin error raised while the negated expression itself runs
// (div: divide by zero, a type error of a call) makes the negation
// undefined too, strict or not -- `not 1/0 == 1` has no answer, it is not
// true. An error inside a rule the expression reads, a comprehension, an
// `every` body or a `not { … }` body is that scope's own: the rule is
// undefined, the comprehension empty, the body without a solution, and the
// negation of that holds. So those scopes are shielded below: builtin
// errors recorded while they run are dropped again (in strict mode the
// error throws where it is raised, before any shield can drop it).
// A conflict or merge error is never shielded; it stops the query.
//
// The parser core hands this leaf the `not` token already consumed. The
// literal it builds is the inner literal with `negated: true`; an explicit
// body is a `Not` literal holding the body. Where a module enables `and`
// and `or`, a chain after a negated literal belongs to the whole literal
// (`not a and b` is `(not a) and b`), so the chain is read here too, `and`
// binding tighter than `or`, as is a parenthesised group after `not`.
// Safety -- a negated literal runs only once the variables it names are
// bound by the rest of its body -- is in not/safety.js.

import { segKey } from '../compiler/modules/safety.js';
import { afterStages } from '../core/compile.js';
import { evaluate, evalBody, evalLiteral, intercept } from '../core/eval.js';
import { walk } from '../core/ast-walk.js';
import { catalogueEntry } from '../core/catalogue.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { Env } from '../core/env.js';
import { declared } from './not/analysis.js';
import { parseNot } from './not/parse.js';
import './not/safety.js';

defineSyntax('literal', 'not', parseNot);

// A plain negation that failed on a builtin error leaves a mark, so an
// enclosing explicit body knows its solutionlessness came from a negation
// and not from its own literals: `not { 1/0 == 1 }` holds, while
// `not { not 1/0 == 1 }` does not. Scopes that shield errors (a rule, a
// comprehension, an `every`) clear the mark again.
const marks = new WeakMap();
const markOf = (ctx) => marks.get(ctx) ?? 0;

// `run` with the builtin errors it records dropped and the mark restored.
function* shielded(env, run) {
  const errors = env.ctx.builtinErrors;
  const before = errors.length;
  const mark = markOf(env.ctx);
  for (const item of run) {
    errors.length = before;
    marks.set(env.ctx, mark);
    yield item;
  }
  errors.length = before;
  marks.set(env.ctx, mark);
}

// Whether the negated expression is undefined through a call: a call whose
// argument is undefined (`not count(input.b)`, `not f(input.b)`,
// `not input.b == 1`, `not x in input.b`), or a composite term of an `=`
// that is undefined (`not [input.b] = [1]`). OPA's negation of those is
// undefined, where the negation of a plain undefined ref or of an
// undefined rule holds. The candidates are asked again under `env`, with
// any error they record dropped: the first asking already recorded it.
function undefinedCall(lit, env) {
  const errors = env.ctx.builtinErrors;
  const before = errors.length;
  const mark = markOf(env.ctx);
  const candidates = [];
  if (lit.term.kind === 'Call' && lit.term.target?.name === 'eq') {
    for (const arg of lit.term.args) {
      if (arg.kind === 'Call' || ['ArrayTerm', 'ObjectTerm', 'SetTerm'].includes(arg.kind)) candidates.push(arg);
    }
  }
  if (['ArrayTerm', 'ObjectTerm', 'SetTerm'].includes(lit.term.kind)) candidates.push(lit.term);
  walk([lit.term], (node) => {
    if (['ArrayCompr', 'SetCompr', 'ObjectCompr'].includes(node.kind)) return false;
    if (node.kind !== 'Call' || node.target?.name === 'eq' || node.target?.name === 'assign') return true;
    const arity = node.target?.kind === 'builtin' ? catalogueEntry(node.target.name)?.arity : undefined;
    const args = arity !== undefined && node.args.length === arity + 1 ? node.args.slice(0, arity) : node.args;
    candidates.push(...args);
    return true;
  });
  const undefinedTerm = (term) => {
    if (term.kind === 'Ref' && intoRules(term, env)) return false;
    let any = false;
    for (const _ of evaluate(term, env)) {
      any = true;
      break;
    }
    if (any) return false;
    if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') return term.items.some(undefinedTerm);
    if (term.kind === 'ObjectTerm') {
      return term.entries.some(([k, v]) => undefinedTerm(k) || undefinedTerm(v));
    }
    return true;
  };
  const found = candidates.some(undefinedTerm);
  errors.length = before;
  marks.set(env.ctx, mark);
  return found;
}

// The env an explicit body runs under: the bindings around it, save the
// names it declares itself, which are its own locals.
function bodyEnv(lit, env) {
  const own = declared(lit.left);
  let stripped = Env.of(env.ctx);
  let changed = false;
  for (const name of env.names().reverse()) {
    if (own.has(name)) changed = true;
    else stripped = stripped.bind(name, env.lookup(name));
  }
  return changed ? stripped : env;
}

function* evalNot(lit, env) {
  const errors = env.ctx.builtinErrors;
  const before = errors.length;
  if (lit.notBody) {
    const mark = markOf(env.ctx);
    let any = false;
    for (const _ of evalBody(lit.left, bodyEnv(lit, env))) {
      any = true;
      break;
    }
    const marked = markOf(env.ctx) !== mark;
    errors.length = before;
    marks.set(env.ctx, mark);
    if (!any && !marked) yield env;
    return;
  }
  let any = false;
  for (const _ of evalLiteral({ ...lit, negated: false }, env)) {
    any = true;
    break;
  }
  if (any) return;
  if (errors.length > before || undefinedCall(lit, env)) {
    marks.set(env.ctx, markOf(env.ctx) + 1);
    return;
  }
  yield env;
}

intercept('literal', 'Not', evalNot);
defineNode('Not', evalNot);

// The member and logic leaves register their own `Not` intercepts after
// this leaf loads, and theirs answer a negated member literal and a
// negated explicit body without the undefined-call and builtin-error
// rules above. This leaf's answers for those two forms are therefore
// registered in front of theirs, once the first program has compiled.
let inFront = false;
afterStages(() => {
  if (inFront) return;
  inFront = true;
  intercept('literal', 'Not', function* front(lit, env, next) {
    if (lit.notBody) {
      yield* evalNot(lit, env);
      return;
    }
    const member = lit.kind === 'Expr' && lit.term.kind === 'Call'
      && (lit.term.target?.name === 'internal.member_2' || lit.term.target?.name === 'internal.member_3');
    if (member && undefinedCall(lit, env)) return;
    yield* next();
  });
});

// `or` of a chain read above: either side's solutions. (The core's fallback
// answers the left side alone; the logic-ops leaf takes this over later.)
intercept('literal', 'Or', function* either(lit, env) {
  yield* evalBody(lit.left, env);
  yield* evalBody(lit.right, env);
});

// A comprehension and an `every` body are scopes of their own for builtin
// errors, as a rule is.
for (const kind of ['ArrayCompr', 'SetCompr', 'ObjectCompr']) {
  intercept('node', kind, (node, env, next) => shielded(env, next()));
}
intercept('literal', 'Every', (lit, env, next) => shielded(env, next()));

// A ref into the rule tree: the errors of the rules under it are theirs.
// A ref whose segments are not ground scalars or bound variables may raise
// a direct error in a segment, and is left unshielded.
function intoRules(ref, env) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || !env.ctx.program.tree) return false;
  let node = env.ctx.program.tree;
  for (const seg of ref.path) {
    let value;
    if (seg.kind === 'Scalar') value = seg.value;
    else if (seg.kind === 'Var') value = env.lookup(seg.name);
    else return false;
    if (value === undefined) return false;
    node = node.children.get(segKey(value));
    if (node === undefined) return false;
    if (node.rules) return true;
  }
  return true;
}

intercept('node', 'Ref', (ref, env, next) => (intoRules(ref, env) ? shielded(env, next()) : next()));
