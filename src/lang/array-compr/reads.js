// Reads and pre-declaration references: which variables a term reads (pattern positions bind rather than read),
// and whether a comprehension's declared variable is referenced before its declaration.

import { patternVars } from '../../compiler/modules/safety.js';
import { assignRefsOf, headTermsOf, isComprehension } from './kinds.js';
import { declarationsOf, declaredInside } from './vars.js';
const ROOTS = new Set(['data', 'input']);
const LITERALS = new Set(['Expr', 'Some', 'SomeIn', 'Every', 'And', 'Or']);
function refVars(ref, out, skip) {
  if (ref.head.kind === 'Var') {
    if (!ROOTS.has(ref.head.name)) out.add(ref.head.name);
  } else termVars(ref.head, out, skip);
  for (const seg of ref.path) termVars(seg, out, skip);
}
function callVars(call, out, skip) {
  for (const seg of call.fn.path) termVars(seg, out, skip);
  for (const arg of call.args) termVars(arg, out, skip);
}

/** Adds to `out` the variables occurring in `term`, the comprehension `skip` contributing none. */
export function termVars(term, out, skip = null) {
  if (term === null || term === undefined || term === skip) return;
  switch (term.kind) {
    case 'Var':
      out.add(term.name);
      break;
    case 'Ref':
      refVars(term, out, skip);
      break;
    case 'Call':
      callVars(term, out, skip);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) termVars(item, out, skip);
      break;
    case 'ObjectTerm':
      for (const [key, value] of term.entries) {
        termVars(key, out, skip);
        termVars(value, out, skip);
      }
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') termVars(part, out, skip);
      break;
    default:
      if (isComprehension(term)) {
        // A nested comprehension contributes its variables except its own locals: a variable it declares
        // is not an occurrence in the scope holding it.
        for (const name of scopeVars(term)) {
          if (declaredInside(term).has(name) && !preDeclRef(term, name)) continue;
          out.add(name);
        }
      }
      break;
  }
}
function literalVars(literal, out, skip) {
  for (const modifier of literal.with ?? []) termVars(modifier.value, out, skip);
  switch (literal.kind) {
    case 'Expr':
      termVars(literal.term, out, skip);
      break;
    case 'Some':
      for (const v of literal.vars) out.add(v.name);
      break;
    case 'SomeIn':
      termVars(literal.domain, out, skip);
      if (literal.key) termVars(literal.key, out, skip);
      termVars(literal.value, out, skip);
      break;
    case 'Every':
      termVars(literal.domain, out, skip);
      break;
    case 'And':
    case 'Or':
      bodyVars(literal.left, out, skip);
      bodyVars(literal.right, out, skip);
      break;
    default:
      break;
  }
}

/** Adds to `out` the variables occurring in `body`, the comprehension `skip` contributing none. */
export function bodyVars(body, out, skip = null) {
  for (const literal of body) literalVars(literal, out, skip);
}

/** Adds to `out` the variables occurring in `nodes`, terms and literals alike, `skip` contributing none. */
export function nodesVars(nodes, out, skip = null) {
  for (const node of nodes) {
    if (node === null || node === undefined) continue;
    if (LITERALS.has(node.kind)) literalVars(node, out, skip);
    else termVars(node, out, skip);
  }
}

let scopes = new WeakMap();

/** The variables occurring in the comprehension `node` itself: its head's and its body's. */
export function scopeVars(node) {
  if (!scopes.has(node)) {
    const out = new Set();
    for (const head of headTermsOf(node)) termVars(head, out);
    bodyVars(node.body, out);
    scopes.set(node, out);
  }
  return scopes.get(node);
}

/** Drops the scope-vars cache; renaming comprehension locals changes the names it holds. */
export function clearVarCaches() {
  scopes = new WeakMap();
}

// A variable declared inside a comprehension (`:=`, `some`, a `some … in` / `every` pattern) is the
// comprehension's own, however often its name occurs outside: the outside occurrences name another variable.
// Only a reference before the declaration reads the enclosing scope's variable of that name — and when the
// enclosing scope declares none before the comprehension, OPA refuses it (`var x referenced above`).

/** The variables a `some … in` or `every` pattern binds. */
export function nestedScope(scope, body, extraVars = new Set()) {
  const own = new Set();
  nodesVars(scope.scopeNodes, own);
  return { outsideVars: new Set([...scope.outsideVars, ...own, ...extraVars]), scopeNodes: body, tree: scope.tree };
}

// The variables `term` reads outside any nested comprehension: pattern positions bind rather than read
// (a unification's pattern variables, a ref's key variables, a call's output pattern).
function readRefVars(term, out) {
  if (term.head.kind === 'Var') {
    if (!ROOTS.has(term.head.name)) out.add(term.head.name);
  } else readVars(term.head, out);
  for (const seg of term.path) {
    if (seg.kind === 'Var') continue;
    const vars = new Set();
    termVars(seg, vars);
    const pat = [];
    patternVars(seg, pat);
    for (const name of vars) if (!pat.includes(name)) out.add(name);
  }
}
function readCallVars(term, out) {
  for (const seg of term.fn.path) readVars(seg, out);
  if (term.target?.kind === 'builtin' && term.target.name === 'eq') {
    for (const arg of term.args) {
      const vars = new Set();
      readVars(arg, vars);
      const pat = [];
      patternVars(arg, pat);
      for (const name of vars) if (!pat.includes(name)) out.add(name);
    }
  } else {
    for (const arg of term.args) readVars(arg, out);
  }
}
export function readVars(term, out) {
  if (term === null || term === undefined || isComprehension(term)) return;
  switch (term.kind) {
    case 'Var':
      out.add(term.name);
      break;
    case 'Ref':
      readRefVars(term, out);
      break;
    case 'Call':
      readCallVars(term, out);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) readVars(item, out);
      break;
    case 'ObjectTerm':
      for (const [key, value] of term.entries) {
        readVars(key, out);
        readVars(value, out);
      }
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') readVars(part, out);
      break;
    default:
      break;
  }
}
function referenceInDeclaration(literal, name) {
  const out = new Set();
  // A capture inside a nested comprehension's body is safety's to judge, not a reference above the declaration
  // (`v := [null | y := v; true]` reports v unsafe); a nested head's occurrence and a ref's key variable are.
  const walkRef = (term) => {
    if (term.head.kind === 'Var') {
      if (!ROOTS.has(term.head.name)) out.add(term.head.name);
    } else walkTerm(term.head);
    for (const seg of term.path) walkTerm(seg);
  };
  const walkCollection = (term) => {
    if (term.kind === 'ObjectTerm') {
      for (const [key, value] of term.entries) {
        walkTerm(key);
        walkTerm(value);
      }
    } else if (term.kind === 'Template') {
      for (const part of term.parts) if (typeof part !== 'string') walkTerm(part);
    } else {
      for (const item of term.items) walkTerm(item);
    }
  };
  const walkTerm = (term) => {
    if (term === null || term === undefined) return;
    if (isComprehension(term)) {
      for (const head of headTermsOf(term)) walkTerm(head);
      return;
    }
    switch (term.kind) {
      case 'Var':
        out.add(term.name);
        break;
      case 'Ref':
        walkRef(term);
        break;
      case 'Call':
        for (const seg of term.fn.path) walkTerm(seg);
        for (const arg of term.args) walkTerm(arg);
        break;
      case 'ArrayTerm':
      case 'SetTerm':
      case 'ObjectTerm':
      case 'Template':
        walkCollection(term);
        break;
      default:
        break;
    }
  };
  if (literal.kind === 'Expr') walkTerm(literal.term.args[1]);
  else if (literal.kind === 'SomeIn' || literal.kind === 'Every') walkTerm(literal.domain);
  return out.has(name);
}
function literalTopRef(literal, name) {
  if (assignRefsOf(literal).has(name)) return true;
  const out = new Set();
  // A unification's pattern variables reference the name before a later declaration (`[x] = [1]; x := 2`).
  const addPatterns = (term) => {
    if (term === null || term === undefined || isComprehension(term)) return;
    if (term.kind === 'Call') {
      if (term.target?.kind === 'builtin' && term.target.name === 'eq' && term.args.length === 2) {
        for (const arg of term.args) {
          const vars = [];
          patternVars(arg, vars);
          for (const v of vars) out.add(v);
        }
      }
      for (const arg of term.args) addPatterns(arg);
    } else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
      for (const item of term.items) addPatterns(item);
    } else if (term.kind === 'ObjectTerm') {
      for (const [key, value] of term.entries) {
        addPatterns(key);
        addPatterns(value);
      }
    }
  };
  for (const modifier of literal.with ?? []) {
    readVars(modifier.value, out);
    addPatterns(modifier.value);
  }
  switch (literal.kind) {
    case 'Expr':
      readVars(literal.term, out);
      addPatterns(literal.term);
      break;
    case 'SomeIn':
    case 'Every':
      readVars(literal.domain, out);
      addPatterns(literal.domain);
      break;
    case 'And':
    case 'Or':
      return [...literal.left, ...literal.right].some((inner) => literalTopRef(inner, name));
    default:
      break;
  }
  return out.has(name);
}

/** Whether `name`, declared in the comprehension `node`, is referenced before its declaration there. */
export function preDeclRef(node, name) {
  return preDeclAt(node, name) >= 0;
}

/** The index of the first body literal referencing `name` before its declaration in `node`, or -1. */
export function preDeclAt(node, name) {
  for (let i = 0; i < node.body.length; i++) {
    const literal = node.body[i];
    if (declarationsOf(literal).has(name)) return referenceInDeclaration(literal, name) ? i : -1;
    if (literalTopRef(literal, name)) return i;
  }
  return -1;
}
