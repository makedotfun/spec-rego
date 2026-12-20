// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). A `some` declares its
// variables in the body it stands in: from there on the name is that local, shadowing an outer binding, a
// rule or import of the name, and even a root document (`some input`), and the rule head sees it too. The
// declaration binds nothing; a later literal binds the variable, by unification, by iterating a ref
// (`some x; input.a[x]`), or inside a comparison whose other side iterates it (`some x; x == input.a[x]`,
// which OPA's safety reading binds by the ref before it compares). A name already referenced, assigned or
// declared in the body, and a `some _` nothing can use, are compile errors.
//
// The core this leaf lands over keeps a local by its source name, so shadowing is the evaluator clearing any
// outer binding of the declared name as the literal is reached, and the compile pass in ./some/compile.js
// for the errors, the root documents and the query's expressions, which never show a `some`.

import { catalogueEntry } from '../core/catalogue.js';
import { afterStages, onStageError } from '../core/compile.js';
import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { nodeAt } from '../core/rule-tree.js';
import { findings, finish, markRescued, rewriteRoots } from './some/compile.js';
import { needsAndGives } from './some/terms.js';

function parseVar(p) {
  const token = p.peek();
  if (token.type !== 'ident') p.fail('expected var');
  p.next();
  return { kind: 'Var', name: token.value, text: token.text };
}

// `some x, y` declares; `some <pattern> in xs` and `some <pattern>, <pattern> in xs` are L024's
// iteration, whose key and value are terms, not only variables (`some "foo" in xs`, `some {"a": x} in
// xs`). This syntax entry is the one the parser reaches for `some`, so it reads the patterns tight
// (power 11, as L024's entry expects) and hands them to that entry when `in` follows; with no `in`
// behind them it re-reads the literal as a declaration of variables.
function parseSome(p, start) {
  const mark = p.mark();
  const first = p.parseTerm(11);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, start, [first]);
  if (p.accept(',')) {
    const second = p.parseTerm(11);
    if (p.at('in')) return syntaxOf('literal', 'some in')(p, start, [first, second]);
  }
  p.reset(mark);
  const vars = [parseVar(p)];
  while (p.accept(',')) vars.push(parseVar(p));
  if (p.at('with')) p.fail('unexpected with keyword');
  return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The env with every binding of `names` cleared: the declared local starts unbound, whatever an outer
// scope bound under its name, and the outer binding stands again where the inner body ends.
function cleared(env, names) {
  const kept = [];
  for (let frame = env.frame; frame !== null; frame = frame.next) {
    if (!names.has(frame.name)) kept.push(frame);
  }
  let frame = null;
  for (let i = kept.length - 1; i >= 0; i--) frame = { name: kept[i].name, value: kept[i].value, next: frame };
  return new Env(env.ctx, frame);
}

const evaluateSome = (literal, env) => [cleared(env, new Set(literal.vars.map((v) => v.name)))];

defineNode('Some', evaluateSome);
intercept('literal', 'Some', (literal, env) => evaluateSome(literal, env));

// The arity of the function or builtin `call` calls under `env`, or undefined when it cannot be told.
function arityOf(call, env) {
  if (call.target?.kind === 'builtin') return catalogueEntry(call.target.name)?.arity;
  if (call.target?.kind === 'function') {
    const ruleSet = nodeAt(env.ctx.program.tree, call.target.path)?.rules;
    return ruleSet?.rules[0]?.args?.length ?? ruleSet?.default?.args?.length;
  }
  return undefined;
}

// A call an argument of which reads a variable a later argument binds by iterating a ref, as
// `x == input.a[x]` reads `x`: OPA binds the variable by the ref first, then compares. The later argument
// is evaluated first here, and the call then runs with its value in place, so nothing is evaluated twice.
// Answers [index, names] of that argument and the variables it binds, or null when the call runs as written.
function reordered(call, env) {
  if (call.target === null || call.args.length < 2) return null;
  const arity = arityOf(call, env);
  const readings = call.args.map((arg) => needsAndGives(arg, env));
  for (let i = 0; i < call.args.length; i++) {
    for (let j = i + 1; j < call.args.length; j++) {
      if (arity !== undefined && j === arity && call.args.length === arity + 1) continue;
      const names = [...readings[i].required].filter((name) => readings[j].produced.has(name));
      if (names.length > 0) return [j, names];
    }
  }
  return null;
}

intercept('node', 'Call', (call, env, next) => {
  if (call.target?.name === 'eq' || call.target?.name === 'assign') return next();
  const swap = reordered(call, env);
  if (swap === null) return next();
  const [index, names] = swap;
  return (function* boundFirst() {
    for (const [value, bound] of evaluate(call.args[index], env)) {
      if (!names.some((name) => bound.isBound(name))) continue;
      const args = call.args.map((arg, i) => (i === index ? { kind: 'Scalar', value, text: arg.text } : arg));
      yield* evaluate({ ...call, args }, bound);
    }
  })();
});

// OPA rewrites the locals before it looks for unsafe variables, undefined functions or recursion: a program
// the modules stage refuses for one of those, over a `some` this leaf refuses or a root document a `some`
// declared, is refused by this leaf's error, or goes on with the root read as the variable it is and the
// modules checks asked again at the end (./some/compile.js).
const LATER = new Set([CODES.unsafeVar, CODES.type, CODES.recursion]);

onStageError((stage, error, program) => {
  if (stage === 'locals' && error?.code === CODES.compile && /^declared var .* unused$/.test(error.message)) {
    const name = error.message.slice('declared var '.length, -' unused'.length);
    const found = findings(program);
    const declaredAt = found.declarations.find((d) => d.name === name)?.index ?? Infinity;
    const earlier = found.errors.find((e) => e.index <= declaredAt);
    if (earlier !== undefined) throw regoError(CODES.compile, earlier.message);
    return false;
  }
  const underscore = error?.code === CODES.compile && error.message === 'var _ declared above';
  if (stage !== 'modules' || (!LATER.has(error?.code) && !underscore) || program.tree === null) return false;
  const found = findings(program);
  if (found.errors.length > 0) throw regoError(CODES.compile, found.errors[0].message);
  if (!found.rootSome) return false;
  rewriteRoots(program);
  markRescued(program);
  return true;
}, 1);

afterStages(finish);
