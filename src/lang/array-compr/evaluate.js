// Evaluating a comprehension, for all three kinds (DESIGN.md "Evaluation"). A comprehension runs its body under
// the bindings around it, its own variables unbound: a variable the enclosing env binds is captured and read as
// bound, unless a builtin reads it before the body literal that binds it, when OPA's evaluation reaches
// the call with it unbound and reports an internal error. Nothing the body binds escapes:
// the comprehension yields its one value under the env it was given. For each env the body yields, the head is
// evaluated with its iterating refs run first, as OPA takes a term's refs out to expressions of their own, so a
// variable a head ref iterates over is bound for the whole head (`[x, xs[x]]`, `{i: xs[i]}`). A head that is
// undefined for a body env contributes nothing; a builtin error in the body is the evaluation core's, strict or
// not, exactly as in any body.

import { walk } from '../../core/ast-walk.js';
import { Env } from '../../core/env.js';
import { CODES, regoError } from '../../core/errors.js';
import { evalBody, evaluate } from '../../core/eval.js';
import { ready } from '../../core/iteration.js';
import { analyzeBody, literalSafety } from './safety.js';
import { termVars } from './reads.js';
import { headTermsOf } from './kinds.js';

const variables = new WeakMap();

function variablesOf(node) {
  if (!variables.has(node)) {
    const out = new Set();
    walk([node], (inner) => {
      if (inner.kind === 'Var') out.add(inner.name);
    });
    variables.set(node, out);
  }
  return variables.get(node);
}

// `env` with the comprehension's own variables unbound: those it does not already bind stay unbound inside.
function scopedEnv(node, env) {
  const inner = { outsideVars: new Set(), scopeNodes: [...headTermsOf(node), ...node.body], tree: env.ctx.tree };
  const own = [...variablesOf(node)].filter((name) => !env.isBound(name));
  if (own.length === 0) return { env, inner };
  let scoped = new Env(env.ctx);
  for (const name of env.names()) if (!own.includes(name)) scoped = scoped.bind(name, env.lookup(name));
  return { env: scoped, inner };
}

// A builtin call reading a captured variable before the body literal that binds it is OPA's internal
// error: safety bound the variable inside the body, so evaluation reaches the call with it unbound
// (`x = 3; a = [input.a | x == 2; input.xs[_] = x]`; the eq first, `x = 1; x == 2`, unifies the
// captured value instead).
function checkOperands(node, env, inner) {
  const captured = new Set(env.names());
  const boundInside = analyzeBody(node.body, inner, new Set()).produced;
  let bound = new Set();
  for (const literal of node.body) {
    if (literal.kind === 'Expr' && !literal.negated && literal.term.kind === 'Call'
      && literal.term.target?.kind === 'builtin' && literal.term.target.name !== 'eq' && literal.term.target.name !== 'assign') {
      const safety = literalSafety(literal, bound, inner);
      for (const name of safety.required) {
        if (!captured.has(name) || !boundInside.has(name)) continue;
        const operand = literal.term.args.findIndex((arg) => {
          const vars = new Set();
          termVars(arg, vars);
          return vars.has(name);
        });
        if (operand >= 0) {
          throw regoError(CODES.evalInternal, `built-in function ${literal.term.target.name} called with operand ${operand + 1} that requires evaluation: ${name}`);
        }
      }
    }
    bound = literalSafety(literal, bound, inner).produced;
  }
}

/** The [value, env] pairs of an array or set comprehension's head, one per value it takes. */
export function* comprValues(node, env) {
  const scoped = scopedEnv(node, env);
  checkOperands(node, scoped.env, scoped.inner);
  for (const bodyEnv of evalBody(node.body, scoped.env)) {
    for (const readyEnv of ready([node.term], bodyEnv, evaluate)) {
      yield* evaluate(node.term, readyEnv);
    }
  }
}

/** The [key, value] pairs of an object comprehension's head, in the order its body yields them. */
export function* comprPairs(node, env) {
  const scoped = scopedEnv(node, env);
  checkOperands(node, scoped.env, scoped.inner);
  for (const bodyEnv of evalBody(node.body, scoped.env)) {
    for (const readyEnv of ready([node.key, node.value], bodyEnv, evaluate)) {
      for (const [key, keyEnv] of evaluate(node.key, readyEnv)) {
        for (const [value] of evaluate(node.value, keyEnv)) yield [key, value];
      }
    }
  }
}
