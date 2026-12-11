// Occurrences and captures: which variables a comprehension captures from the scopes around it.
// A nested comprehension contributes only the variables it captures from this scope, not its own
// locals (`[0 | null * 2 = v]` beside `[[k] | [k | data.m[k] = v] = y]` does not make v a capture
// of the second comprehension).

import { scopeVars } from './reads.js';
import { isComprehension } from './kinds.js';

const ROOTS = new Set(['data', 'input']);
const LITERALS = new Set(['Expr', 'Some', 'SomeIn', 'Every', 'And', 'Or']);

/** The variables of the comprehension `node` captured from the enclosing scopes whose occurrences are `outside`. */
export function capturedOf(node, outside) {
  return new Set([...scopeVars(node)].filter((name) => outside.has(name)));
}

function occRef(term, out, skip, scope) {
  if (term.head.kind === 'Var') {
    if (!ROOTS.has(term.head.name)) out.add(term.head.name);
  } else occTerm(term.head, out, skip, scope);
  for (const seg of term.path) occTerm(seg, out, skip, scope);
}

function occCollection(term, out, skip, scope) {
  if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) {
      occTerm(key, out, skip, scope);
      occTerm(value, out, skip, scope);
    }
  } else if (term.kind === 'Template') {
    for (const part of term.parts) if (typeof part !== 'string') occTerm(part, out, skip, scope);
  } else {
    for (const item of term.items) occTerm(item, out, skip, scope);
  }
}

// The occurrences outside the comprehension `skip` in a term.
function occTerm(term, out, skip, scope) {
  if (term === null || term === undefined || term === skip) return;
  if (isComprehension(term)) {
    for (const name of capturedOf(term, outsideVarsOf(term, scope))) out.add(name);
    return;
  }
  switch (term.kind) {
    case 'Var':
      out.add(term.name);
      break;
    case 'Ref':
      occRef(term, out, skip, scope);
      break;
    case 'Call':
      for (const seg of term.fn.path) occTerm(seg, out, skip, scope);
      for (const arg of term.args) occTerm(arg, out, skip, scope);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
    case 'ObjectTerm':
    case 'Template':
      occCollection(term, out, skip, scope);
      break;
    default:
      break;
  }
}

function occLiteral(literal, out, skip, scope) {
  for (const modifier of literal.with ?? []) occTerm(modifier.value, out, skip, scope);
  switch (literal.kind) {
    case 'Expr':
      occTerm(literal.term, out, skip, scope);
      break;
    case 'Some':
      for (const v of literal.vars) out.add(v.name);
      break;
    case 'SomeIn':
      occTerm(literal.domain, out, skip, scope);
      if (literal.key) occTerm(literal.key, out, skip, scope);
      occTerm(literal.value, out, skip, scope);
      break;
    case 'Every':
      occTerm(literal.domain, out, skip, scope);
      break;
    case 'And':
    case 'Or':
      for (const inner of [...literal.left, ...literal.right]) occLiteral(inner, out, skip, scope);
      break;
    default:
      break;
  }
}

let outsideCache = new WeakMap();
const outsideVisiting = new WeakSet();

/** Drops the outside-occurrences cache; renaming comprehension locals changes the names it holds. */
export function clearOutsideCache() {
  outsideCache = new WeakMap();
}

/** The occurrences outside the comprehension `node` within `scope`: the enclosing scopes' and this scope's own. */
export function outsideVarsOf(node, scope) {
  let perScope = outsideCache.get(scope);
  if (perScope === undefined) {
    perScope = new Map();
    outsideCache.set(scope, perScope);
  }
  if (perScope.has(node)) return perScope.get(node);
  if (outsideVisiting.has(node)) return new Set(scope.outsideVars);
  outsideVisiting.add(node);
  const own = new Set();
  for (const n of scope.scopeNodes) {
    if (n === null || n === undefined) continue;
    if (LITERALS.has(n.kind)) occLiteral(n, own, node, scope);
    else occTerm(n, own, node, scope);
  }
  outsideVisiting.delete(node);
  const result = new Set([...scope.outsideVars, ...own]);
  perScope.set(node, result);
  return result;
}
