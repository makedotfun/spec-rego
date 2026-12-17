// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). A `some`
// literal declares its variables as locals of the body it stands in: from there on the name
// is a new variable, shadowing any outer one (a rule argument, an outer body's local, a
// package rule), and a nested body (a comprehension, an `every`, an `and`/`or` operand) may
// declare the name again as a local of its own. The declaration itself binds nothing and
// always holds; the variables take their values from the rest of the body (`=`, a ref that
// iterates, a builtin's output), and the rule head and a comprehension's head read them.
// Redeclaring a name in one scope, assigning to it with `:=`, referencing it before the
// declaration, and declaring one nothing uses are compile errors of the `locals` and
// `declarations` stages (L012-assign, L032-declarations), which read the `Some` nodes
// built here; this leaf only parses and evaluates the literal.
//
// When `in` follows the first term, or the second after a comma, the literal is L024's
// `some … in`: the terms read so far (patterns, not only variables: `some {"foo": x} in
// xs`, `some "foo", x in obj`) are handed to its `some in` syntax entry, which reads the
// domain. The terms are read tighter than `in` itself, as OPA reads them. Without `in`,
// every term of the list must be a variable: `some 1`, `some x, [y]` and `some x.y` are
// parse errors, as is a parenthesised variable. `some input` and `some data` declare
// locals of those names; a bare mention of the name after the declaration (in the body, a
// nested body, or the head) is that variable, not the root document, so after the compile
// stages those mentions are rewritten from root refs to variables, in scope order: a
// mention before the declaration still names the document.
//
// One evaluation repair rides along, for the fixpoint shape OPA's planner cases use
// (`some foo; foo == input.foos[foo]`): safety counts `foo` bound by the ref that
// iterates over it, but a comparison evaluates its left operand first, where the declared
// variable is still unbound. A comparison whose left operand is an unbound variable that
// a ref segment of its right operand binds is therefore evaluated right operand first;
// the comparison is symmetric in the values it compares, and the bindings are the ref's.

import { afterStages, onStageError } from '../core/compile.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ROOT_DOCUMENTS } from '../core/syntax.js';
import { compare, equal } from '../core/value.js';

// Operands of `some … in` bind tighter than `in` (power 10): parseTerm keeps operators of
// power >= its argument, so 11 stops before `in` and keeps `==`, `+`, … in the term.
const POWER = 11;

const isRootRef = (term) => term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOT_DOCUMENTS.includes(term.head.name);

// The variable a term of a plain `some` list declares, or null when it is none. A root
// document read as a term is the variable of its name (`some input`).
function declaredVar(term, parenthesised) {
  if (parenthesised) return null;
  if (term.kind === 'Var') return term;
  if (isRootRef(term)) return { kind: 'Var', name: term.head.name, text: term.text };
  return null;
}

// One term after `some` or a comma, with whether it was parenthesised.
function readTerm(p) {
  const parenthesised = p.at('(');
  return { term: p.parseTerm(POWER), parenthesised };
}

function parseSome(p, token) {
  const first = readTerm(p);
  const someIn = syntaxOf('literal', 'some in');
  if (p.at('in')) return someIn(p, token, [first.term]);
  const read = [first];
  if (p.accept(',')) {
    read.push(readTerm(p));
    if (p.at('in')) return someIn(p, token, read.map((r) => r.term));
    while (p.accept(',')) read.push(readTerm(p));
  }
  const vars = read.map((r) => declaredVar(r.term, r.parenthesised));
  if (vars.includes(null)) p.fail('expected variable');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The declaration holds under the env it is asked under, binding nothing.
function* evalSome(literal, env) {
  yield env;
}

defineNode('Some', evalSome);
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// Whether `name` stands as a direct segment of a ref in `term`, outside any comprehension:
// such a segment binds the variable by iterating the ref's value.
function bindsByRef(term, name) {
  if (term === null || typeof term !== 'object') return false;
  if (Array.isArray(term)) return term.some((t) => bindsByRef(t, name));
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') return false;
  if (term.kind === 'Ref' && term.path.some((seg) => seg.kind === 'Var' && seg.name === name)) return true;
  return Object.entries(term).some(([field, value]) => field !== 'text' && field !== 'target'
    && bindsByRef(value, name));
}

const COMPARISONS = {
  equal: (a, b) => equal(a, b),
  neq: (a, b) => !equal(a, b),
  lt: (a, b) => compare(a, b) < 0,
  lte: (a, b) => compare(a, b) <= 0,
  gt: (a, b) => compare(a, b) > 0,
  gte: (a, b) => compare(a, b) >= 0,
};

// `x == xs[x]` with `x` unbound: the right operand binds `x` by iterating, so it is
// evaluated first and the comparison then reads the bound variable.
function* evalComparison(call, env) {
  const [left, right] = call.args;
  const decide = COMPARISONS[call.target.name];
  for (const [rightValue, e] of evaluate(right, env)) {
    for (const [leftValue, e2] of evaluate(left, e)) yield [decide(leftValue, rightValue), e2];
  }
}

intercept('node', 'Call', (call, env, next) => {
  const name = call.target?.kind === 'builtin' ? call.target.name : null;
  const [left, right] = call.args;
  const fixpoint = name !== null && COMPARISONS[name] !== undefined && call.args.length === 2
    && left.kind === 'Var' && !env.isBound(left.name) && bindsByRef(right, left.name);
  return fixpoint ? evalComparison(call, env) : next();
});

// --- `some input` / `some data`: bare mentions of a declared root name are the variable.

const SKIP = new Set(['kind', 'text', 'target', 'module', 'name', 'infix', 'negated', 'multiline', 'source', 'line', 'col', 'start']);
const CLOSURES = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const asVariable = (term) => ({ kind: 'Var', name: term.head.name, text: term.text });

// The root names a `:=` target pattern declares, its root refs read as variables.
function targetRoots(term, declared) {
  if (isRootRef(term)) {
    declared.add(term.head.name);
    return asVariable(term);
  }
  if (term.kind === 'ArrayTerm') term.items = term.items.map((item) => targetRoots(item, declared));
  if (term.kind === 'ObjectTerm') {
    term.entries = term.entries.map(([key, value]) => [key, targetRoots(value, declared)]);
  }
  return term;
}

const isAssign = (lit) => lit.kind === 'Expr' && lit.term?.kind === 'Call'
  && lit.term.target?.kind === 'builtin' && lit.term.target.name === 'assign' && lit.term.args.length === 2;

// `node` with every bare root ref of a name in `scope` read as the variable; the node that
// stands in its place. Nested bodies are rewritten in scopes of their own.
function rewrite(node, scope) {
  if (Array.isArray(node)) return node.map((item) => rewrite(item, scope));
  if (node === null || typeof node !== 'object' || typeof node.kind !== 'string') return node;
  if (isRootRef(node) && scope.has(node.head.name)) return asVariable(node);
  if (CLOSURES.has(node.kind)) return rewriteClosure(node, scope);
  if (node.kind === 'Every') {
    node.domain = rewrite(node.domain, scope);
    rewriteBody(node.body, new Set(scope));
    return node;
  }
  if (node.kind === 'And' || node.kind === 'Or') {
    rewriteBody(node.left, new Set(scope));
    rewriteBody(node.right, new Set(scope));
    return node;
  }
  if (node.kind === 'Call') {
    node.fn.path = rewrite(node.fn.path, scope);
    node.args = rewrite(node.args, scope);
    return node;
  }
  for (const [field, value] of Object.entries(node)) {
    if (!SKIP.has(field) && field !== 'with') node[field] = rewrite(value, scope);
  }
  if (Array.isArray(node.with)) for (const mod of node.with) mod.value = rewrite(mod.value, scope);
  return node;
}

// A comprehension: its body's declarations are its own, and its head reads them.
function rewriteClosure(node, scope) {
  const declared = rewriteBody(node.body, new Set(scope));
  const headScope = new Set([...scope, ...declared]);
  for (const field of ['term', 'key', 'value']) {
    if (node[field]) node[field] = rewrite(node[field], headScope);
  }
  return node;
}

// One literal of a body, `scope` holding the root names declared so far in it (updated in
// place): a `some` or a `:=` target declares from that literal on.
function rewriteLiteral(lit, scope) {
  if (lit.kind === 'Some') {
    for (const mod of lit.with) mod.value = rewrite(mod.value, scope);
    for (const v of lit.vars) if (ROOT_DOCUMENTS.includes(v.name)) scope.add(v.name);
    return;
  }
  if (lit.kind === 'SomeIn') {
    lit.domain = rewrite(lit.domain, scope);
    const declared = new Set();
    if (lit.key) lit.key = targetRoots(lit.key, declared);
    lit.value = targetRoots(lit.value, declared);
    for (const name of declared) scope.add(name);
    for (const mod of lit.with) mod.value = rewrite(mod.value, scope);
    return;
  }
  if (isAssign(lit)) {
    lit.term.args[1] = rewrite(lit.term.args[1], scope);
    for (const mod of lit.with) mod.value = rewrite(mod.value, scope);
    const declared = new Set();
    lit.term.args[0] = targetRoots(lit.term.args[0], declared);
    for (const name of declared) scope.add(name);
    return;
  }
  rewrite(lit, scope);
}

// A body in source order; answers the root names its own literals declared.
function rewriteBody(body, scope) {
  const before = new Set(scope);
  for (const lit of body) rewriteLiteral(lit, scope);
  return new Set([...scope].filter((name) => !before.has(name)));
}

function rewriteRoots(program) {
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const declared = rewriteBody(link.body, new Set());
        link.ref.path = rewrite(link.ref.path, declared);
        if (link.key) link.key = rewrite(link.key, declared);
        if (link.value) link.value = rewrite(link.value, declared);
      }
    }
  }
  rewriteBody(program.query, new Set());
}

afterStages(rewriteRoots);

// The type checker runs before that rewrite and reads a declared `data` as the document:
// `some data; data = 1` is a match error to it, where OPA's locals rewrite has already
// made `data` a variable. When that is the refusal, rewrite and let the compile go on.
function declaresRoot(node) {
  if (Array.isArray(node)) return node.some(declaresRoot);
  if (node === null || typeof node !== 'object') return false;
  if (node.kind === 'Some' && node.vars.some((v) => ROOT_DOCUMENTS.includes(v.name))) return true;
  return Object.entries(node).some(([field, value]) => !SKIP.has(field) && declaresRoot(value));
}

onStageError((stage, error, program) => {
  if (stage !== 'types' || error?.code !== 'rego_type_error') return false;
  if (!String(error.message).includes('match error')) return false;
  if (!declaresRoot([program.modules, program.query])) return false;
  rewriteRoots(program);
  return true;
});
