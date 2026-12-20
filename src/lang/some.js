// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The declaration itself
// binds nothing and always holds once: what it does is declare its variables in the body it stands in,
// shadowing any outer variable, rule, import or root document of the same name from there to the end of
// that body (a rule's head sees them too). The `locals` and `declarations` stages (L012-assign and
// L032-declarations) already read a `Some` node for the compile errors of a declaration — declared
// twice, referenced or assigned above, an argument redeclared, declared but unused — so this leaf is
// the reading of the literal and the scope of a root document it declares.
//
// The parser core hands the `some` token over consumed. What follows is read as one term, then
// optionally a comma and a second, each tighter than `in` itself: when `in` follows one or two terms
// the literal is L024-some-in's, and those terms are handed to its entry as they stand, save that a
// bare root document in a pattern place (`some input in xs`, `some [input] in xss`) is the variable
// it declares, as OPA reads `input` and `data` there. Otherwise the terms are a declaration's
// variables, however many commas separate them, and each must be a variable — a bare root document
// counts, anything else (a scalar, a ref, a call, a composite) is a parse error.

import { walk } from '../core/ast-walk.js';
import { afterStages, onStageError } from '../core/compile.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, ruleOf, syntaxOf } from '../core/registry.js';
import { ROOT_DOCUMENTS } from '../core/syntax.js';

const ROOTS = new Set(ROOT_DOCUMENTS);

// Operands bind tighter than `in` (power 10): parseTerm keeps operators of power >= its argument.
const POWER = 11;

const isBareRoot = (term) => term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOTS.has(term.head.name);

const asVariable = (term) => ({ kind: 'Var', name: term.head.name, text: term.text });

// A `some … in` pattern with every bare root document in a place that binds (itself, an array's
// items, an object's values) read as the variable it declares; an object's keys are read, not bound.
function pattern(term) {
  if (isBareRoot(term)) return asVariable(term);
  if (term.kind === 'ArrayTerm') term.items = term.items.map(pattern);
  else if (term.kind === 'ObjectTerm') {
    term.entries = term.entries.map(([key, value]) => [key, pattern(value)]);
  }
  return term;
}

function parseSome(p, token) {
  if (p.peek() === token) p.next();
  const terms = [p.parseTerm(POWER)];
  if (!p.at('in') && p.accept(',')) terms.push(p.parseTerm(POWER));
  if (p.at('in')) {
    const someIn = syntaxOf('literal', 'some in');
    if (someIn === undefined) p.fail('unexpected "in" keyword');
    return someIn(p, token, terms.map(pattern));
  }
  while (p.accept(',')) terms.push(p.parseTerm(POWER));
  const vars = terms.map((term) => {
    if (term.kind === 'Var') return term;
    if (isBareRoot(term)) return asVariable(term);
    return p.fail('expected variable');
  });
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// A declaration holds once, binding nothing: its variables are bound by the literals around it.
function* evalSome(_literal, env) {
  yield env;
}

defineNode('Some', evalSome);

// The evaluation core answers a `Some` literal itself; this stands in front of it, as other leaves do.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

// The scope of a declared root document. Every other declared name is already a variable wherever it
// is read, but `input` and `data` are read as refs of their documents, and the compile stages take a
// variable of either name for the document too — safety never reorders for it, the type checker gives
// it the document's type. So a body that declares one (`some input; input = 1`, and likewise a
// `some input in xs` pattern) has the declaration and each later mention of it in its scope named
// apart (`input$some1`, a name no source can write), in nested bodies and comprehensions too, and in
// a rule's head, which sees the body's locals. A mention before the declaration, a `with` target, and
// a mention after an explicit operand body that declared it are still the document's. This runs
// before the compile stages, as L025-every's naming apart does, so the stages judge the local
// variable (`some data; data = 1` is no match error, `some input; x = input; input = 1` reorders);
// once they have passed the name is written back, so a query's bindings name it as written, and the
// renaming of a nested body's declarations (L037-logic-ops), which runs after that, renames it with
// the rest. A second declaration of the same root in one body keeps the first's name, so the
// declarations stage still finds it declared above.

let rootCount = 0;

// `active` maps a declared root document to the name it is named apart as, in the scope being read.
function rewriteTerm(term, active) {
  if (term === null || typeof term !== 'object') return term;
  switch (term.kind) {
    case 'Ref': {
      term.path = term.path.map((seg) => rewriteTerm(seg, active));
      const fresh = term.head.kind === 'Var' ? active.get(term.head.name) : undefined;
      if (fresh !== undefined) {
        if (term.path.length === 0) return { kind: 'Var', name: fresh, text: term.text, source: term.head.name };
        term.head = { ...term.head, name: fresh, source: term.head.name };
      } else if (term.head.kind !== 'Var') term.head = rewriteTerm(term.head, active);
      return term;
    }
    case 'Call':
      term.args = term.args.map((arg) => rewriteTerm(arg, active));
      return term;
    case 'ArrayTerm':
    case 'SetTerm':
      term.items = term.items.map((item) => rewriteTerm(item, active));
      return term;
    case 'ObjectTerm':
      term.entries = term.entries.map(([key, value]) => [rewriteTerm(key, active), rewriteTerm(value, active)]);
      return term;
    case 'ArrayCompr':
    case 'SetCompr': {
      const inner = rewriteBody(term.body, new Map(active));
      term.term = rewriteTerm(term.term, inner);
      return term;
    }
    case 'ObjectCompr': {
      const inner = rewriteBody(term.body, new Map(active));
      term.key = rewriteTerm(term.key, inner);
      term.value = rewriteTerm(term.value, inner);
      return term;
    }
    case 'Template':
      term.parts = term.parts.map((part) => (typeof part === 'string' ? part : rewriteTerm(part, active)));
      return term;
    default:
      return term;
  }
}

// Declares the root document variable `v` in this body: named apart, and in scope from here on.
// `declared` holds the roots this body itself has declared, whose name a redeclaration keeps.
function declareRoot(v, active, declared) {
  if (!ROOTS.has(v.name)) return;
  if (!declared.has(v.name)) {
    rootCount += 1;
    active.set(v.name, `${v.name}$some${rootCount}`);
    declared.add(v.name);
  }
  v.source = v.source ?? v.name;
  v.name = active.get(v.text);
}

// The root documents a `some … in` pattern declares, in its binding places, each named apart.
function patternRoots(term, active, declared) {
  if (term === null || term === undefined) return;
  if (term.kind === 'Var') declareRoot(term, active, declared);
  else if (term.kind === 'ArrayTerm') term.items.forEach((item) => patternRoots(item, active, declared));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, value]) => patternRoots(value, active, declared));
}

function rewriteLiteral(literal, active, declared) {
  for (const modifier of literal.with ?? []) {
    modifier.target.path = modifier.target.path.map((seg) => rewriteTerm(seg, active));
    modifier.value = rewriteTerm(modifier.value, active);
  }
  switch (literal.kind) {
    case 'Some':
      for (const v of literal.vars) declareRoot(v, active, declared);
      break;
    case 'SomeIn':
      literal.domain = rewriteTerm(literal.domain, active);
      patternRoots(literal.key, active, declared);
      patternRoots(literal.value, active, declared);
      break;
    case 'Every':
      literal.domain = rewriteTerm(literal.domain, active);
      rewriteBody(literal.body, new Map(active));
      break;
    case 'And':
    case 'Or':
      rewriteBody(literal.left, ...(literal.explicitLeft === false ? [active, declared] : [new Map(active)]));
      rewriteBody(literal.right, ...(literal.explicitRight === false ? [active, declared] : [new Map(active)]));
      break;
    case 'Expr':
      literal.term = rewriteTerm(literal.term, active);
      break;
    default:
      break;
  }
}

// `body` read in order under the declared root documents `active`, which its own declarations join;
// answers the map in scope at the body's end, for a head that sees the body's locals.
function rewriteBody(body, active, declared = new Set()) {
  for (const literal of body) rewriteLiteral(literal, active, declared);
  return active;
}

function rewriteRoots(program) {
  for (const module of program.modules) {
    for (const first of module.rules) {
      for (let rule = first; rule !== null && rule !== undefined; rule = rule.else) {
        const active = rewriteBody(rule.body, new Map());
        rule.ref.path = rule.ref.path.map((seg) => rewriteTerm(seg, active));
        if (rule.key !== null && rule.key !== undefined) rule.key = rewriteTerm(rule.key, active);
        if (rule.value !== null && rule.value !== undefined) rule.value = rewriteTerm(rule.value, active);
      }
    }
  }
  rewriteBody(program.query, new Map());
}

// The one pass the compiler runs before its stages is the complete rule's `prepare`
// (core/compile.js); this stands in front of it, as L025-every's does.
const complete = ruleOf('complete');
if (complete !== null && typeof complete === 'object') {
  const { prepare } = complete;
  complete.prepare = (program) => {
    rewriteRoots(program);
    prepare?.(program);
  };
}

// A compile error names a root document as written, not as named apart.
onStageError((_stage, error) => {
  if (!Array.isArray(error?.errors)) return false;
  const errors = error.errors.map(({ code, message }) => ({ code, message: message.replace(/\$some\d+/g, '') }));
  Object.assign(error, { errors, message: errors[0].message });
  return false;
});

// Once the stages have passed, a named-apart root document is written back as itself.
afterStages((program) => {
  walk([...program.modules, ...program.query], (node) => {
    if (node.kind === 'Var') node.name = node.name.replace(/^(input|data)\$some\d+$/, '$1');
    return true;
  });
});
