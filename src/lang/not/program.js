// Program-wide passes for L021-not over the variable analysis in vars.js: reordering bodies that hold a
// negated literal, spelling a `not { … }` block and a negated literal's dynamic subterms for the compile
// checks, resolving a block's body (the modules stage walks no `Not` body), and finding a negated reference
// to a local declared later in the same body or a wildcard the negation leaves unsafe.

import { hoistedTerms, mapHoisted } from './hoist.js';
import {
  declaredBy, declaredInBody, freeInTerm, isNegated, isWildcard, minus, patternsOf, producedByTerm,
  producedInBody, reorderBody, union,
} from './vars.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const ROOTS = new Set(['data', 'input']);

// Visits every body in a term, literal or rule, with the variables bound around it (an approximation: every
// variable the enclosing body binds, which only ever keeps a nested negation where it stands).
function visitTerm(term, bound, tree, visit) {
  if (!term || typeof term !== 'object') return;
  if (COMPREHENSIONS.has(term.kind)) {
    visit(term.body, bound);
    for (const head of [term.term, term.key, term.value]) visitTerm(head, bound, tree, visit);
    return;
  }
  for (const field of ['head', 'path', 'args', 'items', 'entries', 'parts']) {
    const value = term[field];
    if (Array.isArray(value)) for (const item of value.flat()) visitTerm(item, bound, tree, visit);
    else visitTerm(value, bound, tree, visit);
  }
}

export function visitLiteral(lit, bound, tree, visit) {
  for (const mod of lit.with ?? []) visitTerm(mod.value, bound, tree, visit);
  if (lit.kind === 'Expr') visitTerm(lit.term, bound, tree, visit);
  else if (lit.kind === 'SomeIn') visitTerm(lit.domain, bound, tree, visit);
  else if (lit.kind === 'Every') {
    visitTerm(lit.domain, bound, tree, visit);
    visit(lit.body, union(bound, patternsOf(lit.key ?? lit.value), patternsOf(lit.value)));
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    visit(lit.left, bound);
    visit(lit.right, bound);
  } else if (lit.kind === 'Not') visit(lit.body, bound);
}

function visitBody(body, bound, tree, visit) {
  const around = union(bound, producedInBody(body, bound, tree));
  for (const lit of body) visitLiteral(lit, around, tree, visit);
  visit(body, bound);
}

export function visitProgram(program, visit) {
  const { tree } = program;
  const walkRule = (rule) => {
    const args = union(...(rule.args ?? []).map(patternsOf));
    visitBody(rule.body, args, tree, visit);
    const around = union(args, producedInBody(rule.body, args, tree));
    for (const seg of rule.ref.path) visitTerm(seg, around, tree, visit);
    visitTerm(rule.key, around, tree, visit);
    visitTerm(rule.value, around, tree, visit);
    if (rule.else) walkRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) walkRule(rule);
  visitBody(program.query, new Set(), tree, visit);
}

/** Reorders every body holding a negated literal, as OPA's safety stage does. */
export function reorderProgram(program) {
  visitProgram(program, (body, bound) => reorderBody(body, bound, program.tree));
}

// A node with the variables in `names` renamed apart (a `_$` name, which the unsafe check passes over): the
// internal variables of a spelled `not { … }` block. A call's name, a root document and a `with` target are
// not variables.
function renamed(node, names) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((item) => renamed(item, names));
  if (typeof node.kind !== 'string' || node.kind === 'Scalar') return node;
  if (node.kind === 'Var') return names.has(node.name) ? { ...node, name: `_$not_${node.name}` } : node;
  if (node.kind === 'Ref' && node.head.kind === 'Var' && ROOTS.has(node.head.name)) {
    return { ...node, path: node.path.map((seg) => renamed(seg, names)) };
  }
  if (node.kind === 'Call') return { ...node, args: node.args.map((arg) => renamed(arg, names)) };
  return Object.fromEntries(Object.entries(node).map(([field, value]) => [field,
    field === 'target' ? value
      : field === 'with' ? value.map((mod) => ({ target: mod.target, value: renamed(mod.value, names) }))
        : renamed(value, names)]));
}

const varTerm = (name) => ({ kind: 'Var', name, text: name });
const arrayTerm = (items, text) => ({ kind: 'ArrayTerm', text, items });

// A comprehension spelled for the checks: itself, with its free variables beside it, so the unsafe check
// (which walks no comprehension body) judges them. Other terms are spelled part by part.
function spelledTerm(term, bound, tree) {
  if (!term || typeof term !== 'object' || typeof term.kind !== 'string') return term;
  if (COMPREHENSIONS.has(term.kind)) {
    const free = [...freeInTerm(term, bound, tree)].map(varTerm);
    return free.length === 0 ? term : arrayTerm([term, ...free], term.text);
  }
  if (term.kind === 'Call') return { ...term, args: term.args.map((arg) => spelledTerm(arg, bound, tree)) };
  if (term.kind === 'Ref') {
    return { ...term, head: spelledTerm(term.head, bound, tree),
      path: term.path.map((seg) => spelledTerm(seg, bound, tree)) };
  }
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    return { ...term, items: term.items.map((item) => spelledTerm(item, bound, tree)) };
  }
  if (term.kind === 'ObjectTerm') {
    return { ...term, entries: term.entries.map(([k, v]) => [spelledTerm(k, bound, tree), spelledTerm(v, bound, tree)]) };
  }
  if (term.kind === 'Template') {
    return { ...term, parts: term.parts.map((part) => (typeof part === 'string' ? part : spelledTerm(part, bound, tree))) };
  }
  return term;
}

let hoistCount = 0;

// A negated literal spelled for the checks, as the literals that stand in its place: an assignment for each
// dynamic subterm (evaluated outside the negation, as OPA rewrites it), then the negation of the rest.
function spelledNegated(lit, bound, tree) {
  const assignments = [];
  const term = mapHoisted(spelledTerm(lit.term, bound, tree), (sub) => {
    hoistCount += 1;
    const name = `_$not_h${hoistCount}`;
    assignments.push({
      kind: 'Expr',
      text: sub.text,
      term: {
        kind: 'Call',
        text: sub.text,
        fn: { kind: 'Ref', text: 'assign', head: varTerm('assign'), path: [] },
        args: [varTerm(name), sub],
        target: { kind: 'builtin', name: 'assign' },
        infix: ':=',
      },
      negated: false,
      with: [],
    });
    return varTerm(name);
  });
  return [...assignments, { ...lit, term }];
}

// A `not { … }` block spelled for the checks, which walk no `Not` body: its literals spliced into the body
// around it, its internal variables renamed apart, and a negated expression of its `with` values so those
// are judged too. A negated literal inside the block was spelled when the block's body was visited.
function spelledBlock(lit, bound, tree) {
  const internal = union(declaredInBody(lit.body), producedInBody(lit.body, bound, tree));
  const inner = lit.body.map((innerLit) => renamed(innerLit, internal));
  if (lit.with.length === 0) return inner;
  const values = lit.with.map((mod) => spelledTerm(mod.value, bound, tree));
  return [...inner, { kind: 'Expr', text: lit.text, term: arrayTerm(values, lit.text),
    negated: true, with: lit.with }];
}

/**
 * Spells the program for the compile checks: a `not { … }` block spliced into its body, a negated literal's
 * dynamic subterms assigned before it, a comprehension inside a negation with its free variables beside it,
 * and bodies reordered. Only the respelling copy is changed.
 */
// An `every` spelled for the checks, whose safety walk judges a variable bound in its body as required
// outside it: its domain and its body literals spliced into the body around it, its own variables renamed
// apart.
function spelledEvery(lit, bound, tree) {
  const pattern = union(patternsOf(lit.key ?? lit.value), patternsOf(lit.value));
  const internal = union(pattern, declaredInBody(lit.body), producedInBody(lit.body, union(bound, pattern), tree));
  const domain = { kind: 'SomeIn', text: lit.text, key: lit.key ? renamed(lit.key, internal) : null,
    value: renamed(lit.value, internal), domain: spelledTerm(lit.domain, bound, tree),
    negated: false, with: lit.with };
  return [domain, ...lit.body.map((inner) => renamed(inner, internal))];
}

export function spellProgram(program) {
  visitProgram(program, (body, bound) => {
    const around = union(bound, declaredInBody(body), producedInBody(body, bound, program.tree));
    const spelled = body.flatMap((lit) => {
      if (lit.kind === 'Not') return spelledBlock(lit, around, program.tree);
      if (lit.kind === 'Every') return spelledEvery(lit, around, program.tree);
      if (isNegated(lit) && lit.kind === 'Expr') return spelledNegated(lit, around, program.tree);
      return [lit];
    });
    body.splice(0, body.length, ...spelled);
    reorderBody(body, bound, program.tree);
  });
}

// The variables a term reads directly, not through a comprehension's scope.
function directInTerm(term, out) {
  if (!term || typeof term !== 'object' || COMPREHENSIONS.has(term.kind)) return;
  if (term.kind === 'Var') {
    if (!isWildcard(term.name)) out.add(term.name);
    return;
  }
  if (term.kind === 'Ref') {
    if (term.head.kind !== 'Var') directInTerm(term.head, out);
    else if (!ROOTS.has(term.head.name) && !isWildcard(term.head.name)) out.add(term.head.name);
    for (const seg of term.path) directInTerm(seg, out);
    return;
  }
  for (const field of ['args', 'items', 'entries', 'parts']) {
    const value = term[field];
    if (Array.isArray(value)) for (const item of value.flat()) directInTerm(item, out);
  }
}

function directInLiteral(lit, tree) {
  const out = new Set();
  for (const mod of lit.with ?? []) directInTerm(mod.value, out);
  if (lit.kind === 'Not') {
    for (const inner of lit.body) for (const name of directInLiteral(inner, tree)) out.add(name);
    const internal = union(declaredInBody(lit.body), producedInBody(lit.body, new Set(), tree));
    return minus(out, internal);
  }
  if (lit.kind === 'Expr') {
    directInTerm(lit.term, out);
    const hoisted = union(...hoistedTerms(lit.term).map((sub) => producedByTerm(sub, new Set(), tree)));
    return minus(out, hoisted);
  }
  return out;
}

/**
 * The name of a variable a negated literal reads that a later literal of the same body declares (`:=`, `some`,
 * `some … in`): OPA's `var x referenced above`. Null when there is none.
 */
export function referencedAbove(program) {
  let found = null;
  const checkBody = (body, outerDeclared) => {
    const declaredBefore = new Set(outerDeclared);
    body.forEach((lit, index) => {
      if (found !== null) return;
      if (isNegated(lit)) {
        for (const name of directInLiteral(lit, program.tree)) {
          const later = body.slice(index + 1).some((other) => declaredBy(other).has(name));
          if (later && !declaredBefore.has(name)) found = name;
        }
      }
      visitLiteral(lit, declaredBefore, program.tree, (nested, bound) => checkBody(nested, bound));
      for (const name of declaredBy(lit)) declaredBefore.add(name);
    });
  };
  const walkRule = (rule) => {
    const args = union(...(rule.args ?? []).map(patternsOf));
    checkBody(rule.body, args);
    const declared = union(args, declaredInBody(rule.body));
    for (const seg of rule.ref.path) visitTerm(seg, declared, program.tree, (b, bound) => checkBody(b, bound));
    visitTerm(rule.key, declared, program.tree, (b, bound) => checkBody(b, bound));
    visitTerm(rule.value, declared, program.tree, (b, bound) => checkBody(b, bound));
    if (rule.else) walkRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) walkRule(rule);
  checkBody(program.query, new Set());
  return found;
}
