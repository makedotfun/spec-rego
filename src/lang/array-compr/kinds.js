// Comprehension node kinds and the small walks over them, shared by the array-compr leaf's modules.

import { children, walk } from '../../core/ast-walk.js';
import { patternVars } from '../../compiler/modules/safety.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

export const isComprehension = (node) => COMPREHENSIONS.has(node?.kind);

/** The head terms of a comprehension: its term, or its key and value. */
export const headTermsOf = (node) => (node.kind === 'ObjectCompr' ? [node.key, node.value] : [node.term]);

export function patternSetOf(literal) {
  const vars = [];
  if (literal.key) patternVars(literal.key, vars);
  patternVars(literal.value, vars);
  return new Set(vars);
}

/** The scope of a body nested in `scope`: every occurrence of the enclosing scopes is visible in it. */
export function containsComprehension(nodes) {
  let found = false;
  walk(nodes.filter((node) => node !== null && node !== undefined), (node) => {
    if (isComprehension(node)) found = true;
    return !found;
  });
  return found;
}

/** The outermost comprehensions of `nodes`, in traversal order: one inside another is its own scope's to visit. */
export function comprehensionsIn(nodes) {
  const out = [];
  const visit = (node) => {
    if (node === null || node === undefined || typeof node !== 'object') return;
    if (isComprehension(node)) {
      out.push(node);
      return;
    }
    for (const child of children(node)) visit(child);
  };
  for (const node of nodes) visit(node);
  return out;
}

let wildcardCount = 0;

function renameVar(node) {
  wildcardCount += 1;
  node.comprUnused = node.name;
  node.name = `_$compr${wildcardCount}`;
  node.text = '_';
}

function rawUsedVars(nodes) {
  const used = new Set();
  walk(nodes, (node) => {
    if (node.kind === 'Var') used.add(node.name);
    return true;
  });
  return used;
}

// An `every` pattern variable or a bare `some` name its scope never uses, read as a wildcard: OPA
// reports it `declared var unused` in safety's order, which the array-compr leaf's own walk judges;
// the locals stage's check would report it before that order is reached. Renaming changes nothing
// the scope reads (the variable is unused there by construction).
export function renameUnusedDeclarations(program) {
  const visitCompr = (compr) => {
    visitBody(compr.body, rawUsedVars(headTermsOf(compr)));
    for (const head of headTermsOf(compr)) {
      for (const nested of comprehensionsIn([head])) visitCompr(nested);
    }
  };
  const visitBody = (body, usageExtra) => {
    const usage = rawUsedVars(body);
    for (const name of usageExtra) usage.add(name);
    for (const literal of body) {
      if (literal.kind === 'Some') {
        for (const v of literal.vars) if (!usage.has(v.name)) renameVar(v);
      }
      const terms = [...(literal.with ?? []).map((modifier) => modifier.value)];
      if (literal.kind === 'Expr') terms.push(literal.term);
      else if (literal.kind === 'SomeIn' || literal.kind === 'Every') terms.push(literal.domain);
      for (const compr of comprehensionsIn(terms)) visitCompr(compr);
      if (literal.kind === 'Every') {
        const used = rawUsedVars(literal.body);
        const rename = (term) => {
          if (term === null || term === undefined) return;
          walk([term], (node) => {
            if (node.kind === 'Var' && !used.has(node.name)) renameVar(node);
            return true;
          });
        };
        rename(literal.key);
        rename(literal.value);
        visitBody(literal.body, new Set());
      } else if (literal.kind === 'And' || literal.kind === 'Or') {
        visitBody(literal.left, usageExtra);
        visitBody(literal.right, usageExtra);
      }
    }
  };
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let link = rule; link !== null; link = link.else) {
        const headTerms = [...(link.args ?? []), ...link.ref.path, link.key, link.value].filter((t) => t !== null && t !== undefined);
        const headUsage = rawUsedVars(headTerms);
        visitBody(link.body, headUsage);
        for (const compr of comprehensionsIn(headTerms)) visitCompr(compr);
      }
    }
  }
  visitBody(program.query, new Set());
}

// The variables a literal assigns: a unification's lone-variable sides and a ref's key variables
// (`[b, z] = v` assigns v, not b or z; `xs[i] = 1` assigns i; `i = i` assigns nothing). Assigning a
// name a later declaration claims is a reference above that declaration (`a = 1; a := 2`).
export function assignRefsOf(literal) {
  const out = new Set();
  const scan = (term) => {
    walk([term], (node) => {
      if (node.kind === 'Call' && node.target?.kind === 'builtin' && node.target.name === 'eq' && node.args.length === 2) {
        const [a, b] = node.args;
        if (!(a.kind === 'Var' && b.kind === 'Var' && a.name === b.name)) {
          for (const side of node.args) if (side.kind === 'Var') out.add(side.name);
        }
      } else if (node.kind === 'Ref') {
        for (const seg of node.path) {
          if (seg.kind === 'Var') out.add(seg.name);
          else {
            const vars = [];
            patternVars(seg, vars);
            for (const name of vars) out.add(name);
          }
        }
      }
      return !isComprehension(node);
    });
  };
  for (const modifier of literal.with ?? []) scan(modifier.value);
  if (literal.kind === 'Expr') scan(literal.term);
  else if (literal.kind === 'SomeIn' || literal.kind === 'Every') scan(literal.domain);
  else if (literal.kind === 'And' || literal.kind === 'Or') {
    for (const side of [literal.left, literal.right]) {
      for (const inner of side) for (const name of assignRefsOf(inner)) out.add(name);
    }
  }
  return out;
}

/** Source-order keys compare element by element; a shorter key that prefixes another stands first. */
export function compareKeys(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

// Renames the declaration of `name` at `body[fromIndex]` and every later reference to it in the
// scope, so the locals stage's check no longer reports it out of OPA's order: references before the
// declaration keep the name (they read the enclosing scope's variable, safety's to judge), and a
// nested scope declaring the name keeps its own.
export function renameDeclaration(body, name, fromIndex, headTerms = []) {
  wildcardCount += 1;
  const fresh = `_$compr${wildcardCount}`;
  const renameTerm = (term) => {
    if (term === null || term === undefined) return;
    walk([term], (node) => {
      if (isComprehension(node)) {
        if (declaredInsideNames(node).has(name)) return false;
        for (const head of headTermsOf(node)) renameTerm(head);
        renameBody(node.body, 0);
        return false;
      }
      if (node.kind === 'Var' && node.name === name) node.name = fresh;
      return true;
    });
  };
  const renameBody = (literals, from) => {
    for (let i = from; i < literals.length; i++) {
      const literal = literals[i];
      for (const modifier of literal.with ?? []) renameTerm(modifier.value);
      if (literal.kind === 'Expr') renameTerm(literal.term);
      else if (literal.kind === 'Some') {
        for (const v of literal.vars) if (v.name === name) v.name = fresh;
      } else if (literal.kind === 'SomeIn') {
        renameTerm(literal.domain);
        renameTerm(literal.key);
        renameTerm(literal.value);
      } else if (literal.kind === 'Every') {
        renameTerm(literal.domain);
        if (!patternSetOf(literal).has(name)) {
          renameTerm(literal.key);
          renameTerm(literal.value);
          renameBody(literal.body, 0);
        }
      } else if (literal.kind === 'And' || literal.kind === 'Or') {
        renameBody(literal.left, 0);
        renameBody(literal.right, 0);
      }
    }
  };
  renameBody(body, fromIndex);
  for (const head of headTerms) renameTerm(head);
}

function declaredInsideNames(node) {
  const out = new Set();
  for (const literal of node.body) {
    if (literal.kind === 'Expr' && literal.term.kind === 'Call' && literal.term.target?.kind === 'builtin' && literal.term.target.name === 'assign') {
      const vars = [];
      patternVars(literal.term.args[0], vars);
      for (const name of vars) out.add(name);
    } else if (literal.kind === 'Some') {
      for (const v of literal.vars) out.add(v.name);
    } else if (literal.kind === 'SomeIn') {
      for (const name of patternSetOf(literal)) out.add(name);
    }
  }
  return out;
}
