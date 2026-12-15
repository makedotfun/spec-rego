// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves" and "The parser"). The literal
// declares each named variable a local of its body: from there on the name is that local, unbound until the
// body binds it, whatever an outer body, a rule or a root document had by the same name. `some x in xs` and
// `some k, v in xs` are the `some in` entry's (L024-some-in): this parse function reads the variables, and when
// `in` follows it hands the literal over to that entry, the parser standing just after `some` again; while that
// leaf is a stub the node is built here in the shape the parser core's fallback builds, so the form parses as
// it did before this leaf landed.
//
// The declaration conflicts and the shadowed root documents are scope.js's walk, run once compilation has
// passed (core/compile.js afterStages) and asked first when a later check of the core refuses a program OPA
// refuses for the declaration (onStageError, as L012-assign's checks are). The unused declaration and the
// shadowed function are already the `locals` stage's (L012-assign).

import { afterStages, onStageError } from '../core/compile.js';
import { CODES } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { checkSomeScope } from './some/scope.js';

// One declared variable: a name, and nothing else (`some 1` and `some x.y` are parse errors).
function declaredVar(p) {
  const token = p.peek();
  if (token.type !== 'ident') p.fail('expected variable');
  p.next();
  return { kind: 'Var', name: token.value, text: token.text };
}

// Whether the variables just read are a `some … in` iteration: `some x in …`, or `some k, v in …` where the
// comma is the pair's and not the declaration list's. The parser is left where it was either way.
function iterates(p) {
  const mark = p.mark();
  let found = false;
  if (p.accept('in')) {
    found = true;
  } else if (p.accept(',') && p.peek().type === 'ident') {
    p.next();
    found = p.at('in');
  }
  p.reset(mark);
  return found;
}

// The `some … in` node, built here while its leaf is a stub: the parser stands just after `some`.
function someIn(p, start) {
  const first = declaredVar(p);
  let key = null;
  let value = first;
  if (p.accept(',')) {
    key = first;
    value = declaredVar(p);
  }
  p.expect('in');
  const domain = p.parseTerm(0);
  return { kind: 'SomeIn', text: p.text(start), key, value, domain, negated: false, with: [] };
}

function parseSome(p, start) {
  const mark = p.mark();
  const first = declaredVar(p);
  if (iterates(p)) {
    const entry = syntaxOf('literal', 'some in');
    if (entry !== undefined) {
      p.reset(mark);
      try {
        return entry(p, start);
      } catch (err) {
        if (err?.code !== CODES.notImplemented) throw err;
        p.reset(mark);
      }
    } else {
      p.reset(mark);
    }
    return someIn(p, start);
  }
  const vars = [first];
  while (p.accept(',')) vars.push(declaredVar(p));
  return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The declaration itself: the declared names start unbound, shadowing any outer binding of the same name, and
// the literal holds. The core answers a `Some` literal itself, so the leaf stands in front of it (intercept);
// the node entry is the same answer for a caller that evaluates the node directly.
const declare = (literal, env) => [env.without(literal.vars.map((v) => v.name))];

defineNode('Some', declare);
intercept('literal', 'Some', (literal, env) => declare(literal, env));

// A declared local may first occur as the index of a ref in the same term that also mentions it bare:
// `some foo; foo == input.foos[foo]` binds foo by enumerating the ref, as OPA's safety rewrite does, even
// though the bare mention stands first. The core evaluates a call's arguments (and a collection's items)
// left to right, so a bare unbound mention would yield nothing before the ref can bind it. When a term has
// both, the ref-bearing part is evaluated first and the whole term then under the env it bound; every other
// term is the core's as before. The special builtins bind their own arguments and are left alone.
const SPECIALS = new Set(['eq', 'assign', 'internal.member_2', 'internal.member_3']);

function indexVarIn(term, name) {
  if (term === null || typeof term !== 'object') return false;
  switch (term.kind) {
    case 'Ref':
      return term.path.some((segment) => (segment.kind === 'Var' && segment.name === name)
        || indexVarIn(segment, name)) || indexVarIn(term.head, name);
    case 'Call':
      return term.args.some((arg) => indexVarIn(arg, name));
    case 'ArrayTerm':
    case 'SetTerm':
      return term.items.some((item) => indexVarIn(item, name));
    case 'ObjectTerm':
      return term.entries.some(([key, value]) => indexVarIn(key, name) || indexVarIn(value, name));
    case 'Template':
      return term.parts.some((part) => typeof part !== 'string' && indexVarIn(part, name));
    default:
      return false;
  }
}

function* bindingFirst(term, parts, env, next) {
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.kind !== 'Var' || env.lookup(part.name) !== undefined) continue;
    const binder = parts.find((other, j) => j !== i && indexVarIn(other, part.name));
    if (binder === undefined) continue;
    for (const [, bound] of evaluate(binder, env)) {
      if (bound.lookup(part.name) !== undefined) yield* evaluate(term, bound);
    }
    return;
  }
  yield* next();
}

intercept('node', 'Call', (term, env, next) => {
  if (term.target?.kind === 'builtin' && SPECIALS.has(term.target.name)) return next();
  return bindingFirst(term, term.args, env, next);
});
intercept('node', 'ArrayTerm', (term, env, next) => bindingFirst(term, term.items, env, next));
intercept('node', 'SetTerm', (term, env, next) => bindingFirst(term, term.items, env, next));

afterStages(checkSomeScope);

// OPA rewrites the locals before it looks for conflicting rules, undefined functions, unsafe variables,
// recursion or types: a program the declaration conflicts refuse is refused by them, whatever a later check of
// the core says of it.
const LATER = new Set(['rego_unsafe_var_error', 'rego_type_error', 'rego_recursion_error']);

onStageError((name, error, program) => {
  if (name === 'modules' && LATER.has(error?.code)) {
    const headRewrites = checkSomeScope(program);
    // `q := data if { some data; data = 8 }`: the modules stage's recursion check read the head's `data`
    // as the whole document, itself included, before this walk could rewrite it to the declared local.
    // When the rewrite is in that rule's head, the refusal is none of OPA's and compilation goes on; a
    // recursion with no shadowed root in its head stands.
    if (error?.code === CODES.recursion) {
      const rule = /^rule data\.(?:[^ ]+\.)?([^ .]+) is recursive/.exec(error.message ?? '');
      if (rule !== null && headRewrites.has(rule[1])) return true;
    }
  }
  // An unused declaration is reported only when no declaration conflict stands (`x := 1; some x` is the
  // conflict, not the unused local), so that refusal of the `locals` stage is asked after this walk.
  if (name === 'locals' && /^declared var .* unused$/.test(error?.message ?? '')) checkSomeScope(program);
});
