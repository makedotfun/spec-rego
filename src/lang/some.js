// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The declaration itself
// binds nothing: it marks its variables as locals of the enclosing body, which the locals stage (L012-assign)
// renames apart and checks (declared above, referenced above, unused), so evaluation simply holds once.
// Scope is therefore the stage's work; what stands here is the reading of the literal and the two places the
// core's fallback reading of `some` goes wrong.
//
// Reading: the first one or two terms are read tighter than `in`. When `in` follows them, the literal is a
// `some … in` and the terms are handed to that entry as its key/value patterns, which may be any term
// (`some {"foo": x} in xs`, `some "foo", x in obj`), not only variables. Otherwise every term read must be a
// variable: `some x, y, z` declares three locals, and a scalar, a collection or a ref in the list is a parse
// error. A bare `input` or `data` reads as a ref of its root document; as a declared name it is the variable.
//
// A `with` modifier belongs to an expression, never to a declaration, so `some x with input as 1` is a parse
// error even though the parser core attaches modifiers to any literal it reads. A module's rule may not
// declare `input` or `data` (`variables must not shadow …`, as for `:=`); a query may, and from the
// declaration on, the bare name in that body reads as the local it now is, not as the document.

import { walk } from '../core/ast-walk.js';
import { catalogueEntry } from '../core/catalogue.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, compileErrors, regoError } from '../core/errors.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX, ROOT_DOCUMENTS } from '../core/syntax.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = INFIX.in.power + 1;

const isRootRef = (term) => term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOT_DOCUMENTS.includes(term.head.name);

// The declared variable a term of the list stands for, or null when it is no variable at all.
function declaredVar(term) {
  if (term.kind === 'Var') return term;
  if (isRootRef(term)) return { kind: 'Var', name: term.head.name, text: term.text };
  return null;
}

function parseSome(p, token) {
  const terms = [p.parseTerm(POWER)];
  if (!p.at('in') && p.accept(',')) {
    terms.push(p.parseTerm(POWER));
    while (!p.at('in') && p.accept(',')) terms.push(p.parseTerm(POWER));
  }
  if (p.at('in')) {
    if (terms.length > 2) p.fail('expected `x[, y] in xs` expression');
    const someIn = syntaxOf('literal', 'some in');
    if (someIn === undefined) p.fail('unexpected "in" token');
    return someIn(p, token, terms);
  }
  const vars = terms.map(declaredVar);
  if (vars.includes(null)) p.fail('expected variable');
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// The declaration holds once and binds nothing; the variables it declares are bound by the literals after it.
const evalSome = (literal, env) => [env];

defineNode('Some', evalSome);

// The core this leaf lands over answers Some literals itself; this stands in front of it.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// Every Some literal under `roots`, in walk order.
function someLiterals(roots) {
  const found = [];
  walk(roots, (node) => {
    if (node.kind === 'Some') found.push(node);
    return true;
  });
  return found;
}

// The refusals of a declaration itself: a `with` modifier on it, and a root document declared in a module.
// Both are OPA's before any later stage's error, so they are asked again when a stage fails.
function checkDeclarations(program) {
  for (const literal of someLiterals([...program.modules, ...program.query])) {
    if ((literal.with ?? []).length > 0) throw regoError(CODES.parse, 'unexpected with keyword');
  }
  for (const literal of someLiterals(program.modules)) {
    for (const v of literal.vars) {
      if (ROOT_DOCUMENTS.includes(v.name)) {
        throw compileErrors([{
          code: CODES.compile,
          message: `variables must not shadow ${v.name} (use a different variable name)`,
        }]);
      }
    }
  }
}

// The root documents a query's own `some` declares, at its top level.
const queryRoots = (program) => program.query
  .filter((literal) => literal.kind === 'Some')
  .flatMap((literal) => literal.vars.map((v) => v.name))
  .filter((name) => ROOT_DOCUMENTS.includes(name));

onStageError((name, error, program) => {
  checkDeclarations(program);
  const errors = error.errors ?? [];
  // A declared wildcard is no unused variable: `some _; true` compiles, as every wildcard does.
  const kept = errors.filter((e) => e.message !== 'declared var _ unused');
  if (kept.length < errors.length) {
    if (kept.length === 0) return true;
    throw compileErrors(kept);
  }
  // The type stage still reads a query's declared `data` as the document, so `some data; data = 1` is its
  // match error; read as the local it is (below), there is nothing to refuse.
  if (name === 'types' && error.code === CODES.type && error.message === 'match error'
    && queryRoots(program).length > 0) {
    readBody(program.query, new Set());
    return true;
  }
  return false;
});

// `node` with each bare mention of a root document declared in `declared` read as the variable it is: the
// whole ref becomes a Var, and a ref through it (`input.a`) keeps its path over the variable. A `with`
// target names a document, never a local, so only its value is read this way; a call's name likewise.
function readRoots(node, declared) {
  if (Array.isArray(node)) return node.map((item) => readRoots(item, declared));
  if (node === null || typeof node !== 'object' || typeof node.kind !== 'string') return node;
  if (node.kind === 'Ref' && node.head.kind === 'Var' && declared.has(node.head.name)) {
    const head = { kind: 'Var', name: node.head.name, text: node.head.text };
    if (node.path.length === 0) return head;
    node.head = head;
    node.path = node.path.map((segment) => readRoots(segment, declared));
    return node;
  }
  if (node.kind === 'ArrayCompr' || node.kind === 'SetCompr' || node.kind === 'ObjectCompr') {
    const inner = readBody(node.body, new Set(declared));
    for (const field of ['term', 'key', 'value']) {
      if (node[field]) node[field] = readRoots(node[field], inner);
    }
    return node;
  }
  if (node.kind === 'Every') {
    node.domain = readRoots(node.domain, declared);
    readBody(node.body, new Set(declared));
    return readWithValues(node, declared);
  }
  if (node.kind === 'And' || node.kind === 'Or') {
    readBody(node.left, new Set(declared));
    readBody(node.right, new Set(declared));
    return readWithValues(node, declared);
  }
  for (const field of Object.keys(node)) {
    if (field === 'with' || field === 'target' || field === 'fn') continue;
    node[field] = readRoots(node[field], declared);
  }
  return readWithValues(node, declared);
}

function readWithValues(literal, declared) {
  for (const modifier of literal.with ?? []) modifier.value = readRoots(modifier.value, declared);
  return literal;
}

// A body read in order: a root document a `some` declares is a local from there on, in this body and in the
// bodies nested under the literals after it. Answers the names declared by the body's end.
function readBody(body, declared) {
  for (let i = 0; i < body.length; i++) {
    const literal = body[i];
    if (literal.kind === 'Some') {
      for (const v of literal.vars) if (ROOT_DOCUMENTS.includes(v.name)) declared.add(v.name);
    } else {
      body[i] = readRoots(literal, declared);
    }
  }
  return declared;
}

// A call standing as a `some … in` pattern (`some numbers.range(1, 1) in [[1]]`) is read here and handed
// over, but no stage resolves its target: the modules stage resolves the domain's calls, not the patterns'.
// A catalogue builtin named by the call is its target, as that stage would have written it.
function resolvePatternCalls(program) {
  walk([...program.modules, ...program.query], (node) => {
    if (node.kind !== 'SomeIn') return true;
    walk([node.key, node.value].filter((term) => term !== null), (inner) => {
      if (inner.kind === 'Call' && (inner.target === null || inner.target === undefined)
        && inner.fn.kind === 'Ref' && inner.fn.head.kind === 'Var'
        && inner.fn.path.every((segment) => segment.kind === 'Scalar' && typeof segment.value === 'string')) {
        const name = [inner.fn.head.name, ...inner.fn.path.map((segment) => segment.value)].join('.');
        if (catalogueEntry(name) !== undefined) inner.target = { kind: 'builtin', name };
      }
      return true;
    });
    return true;
  });
}

afterStages((program) => {
  checkDeclarations(program);
  resolvePatternCalls(program);
  readBody(program.query, new Set());
});
