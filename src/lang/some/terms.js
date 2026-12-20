// Term walks for L022-some: which names a term references at the level of the body holding it, which of them a
// reference inside it can bind (a variable in a ref's path, `input.a[x]`), and which it needs bound already.
// A comprehension's body and head are a scope of their own, so a walk at body level does not descend into one:
// a name there is the comprehension's, unless an outer `some` declared it before the comprehension stands.

export const ROOTS = new Set(['input', 'data']);

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
export const isComprehension = (term) => COMPREHENSIONS.has(term?.kind);
const wildcard = (name) => name.startsWith('_$');

/** The names the pattern `term` declares: itself, or an array's items and an object's values, recursively. */
export function patternNames(term, out = []) {
  if (term?.kind === 'Var') out.push(term.name);
  else if (term?.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var') out.push(term.head.name);
  else if (term?.kind === 'ArrayTerm' || term?.kind === 'SetTerm') term.items.forEach((item) => patternNames(item, out));
  else if (term?.kind === 'ObjectTerm') term.entries.forEach(([, value]) => patternNames(value, out));
  return out;
}

// The child terms of `term` at the same body level (a comprehension has none here).
function children(term) {
  switch (term?.kind) {
    case 'Ref': return [term.head, ...term.path];
    case 'Call': return term.args;
    case 'ArrayTerm':
    case 'SetTerm': return term.items;
    case 'ObjectTerm': return term.entries.flat();
    case 'Template': return term.parts.filter((part) => typeof part !== 'string');
    default: return [];
  }
}

/**
 * The names `term` references where it stands, added to `out`: every variable, a ref's head when it has a path
 * (`input.x` references `input`; a bare `input` is the document and references nothing), and the name a call
 * calls by (`count([1])` references `count`, as a later `some count` is refused for it) save `assign`, which
 * OPA does not count. An assignment's target is no reference; its right side is.
 */
export function referencesIn(term, out = new Set()) {
  if (term === null || term === undefined || isComprehension(term)) return out;
  if (term.kind === 'Var') {
    if (!ROOTS.has(term.name) && !wildcard(term.name)) out.add(term.name);
    return out;
  }
  if (term.kind === 'Ref') {
    const { head, path } = term;
    if (head.kind === 'Var') {
      if (path.length > 0 && !wildcard(head.name)) out.add(head.name);
    } else referencesIn(head, out);
    path.forEach((segment) => referencesIn(segment, out));
    return out;
  }
  if (term.kind === 'Call') {
    const called = term.fn?.head?.name?.split('.')[0];
    if (called !== undefined && called !== 'assign') out.add(called);
    const args = called === 'assign' && term.args.length === 2 ? [term.args[1]] : term.args;
    args.forEach((arg) => referencesIn(arg, out));
    return out;
  }
  children(term).forEach((child) => referencesIn(child, out));
  return out;
}

/**
 * What `term` needs and gives under `env`: `required` the unbound variables it reads, `produced` the unbound
 * variables a ref inside it binds by iterating (`input.a[x]` gives `x`, `{1, 2}[x]` too, and so does a ref
 * nested in another ref's path). A variable in a ref's path is produced, not required; every other unbound
 * variable is required. The root documents are neither, bound or not: a `some input` that is still unbound
 * is the safety check's to refuse, not a reordering's to fix.
 */
export function needsAndGives(term, env, acc = { required: new Set(), produced: new Set() }) {
  if (term === null || term === undefined || isComprehension(term)) return acc;
  if (term.kind === 'Var') {
    if (!ROOTS.has(term.name) && !wildcard(term.name) && !env.isBound(term.name)) acc.required.add(term.name);
    return acc;
  }
  if (term.kind === 'Ref') {
    const { head, path } = term;
    if (head.kind === 'Var') {
      const reads = path.length > 0 && !ROOTS.has(head.name) && !wildcard(head.name) && !env.isBound(head.name);
      if (reads) acc.required.add(head.name);
    } else needsAndGives(head, env, acc);
    for (const segment of path) {
      if (segment.kind === 'Var') {
        if (!wildcard(segment.name) && !env.isBound(segment.name)) acc.produced.add(segment.name);
      } else needsAndGives(segment, env, acc);
    }
    return acc;
  }
  children(term).forEach((child) => needsAndGives(child, env, acc));
  return acc;
}

/**
 * The names `term` needs already bound for a safety reading, given the `known` names and the root documents
 * `roots` a `some` declared (those are variables, not documents). A variable in a ref's path needs nothing
 * when the ref's head is a document, a known variable or a composite; it is bound by the iteration.
 */
export function needs(term, known, roots, out = new Set()) {
  if (term === null || term === undefined) return out;
  if (isComprehension(term)) {
    const inner = new Set(known);
    for (const literal of term.body) declaredIn(literal).forEach((name) => inner.add(name));
    term.body.forEach((literal) => literalNeeds(literal, inner, roots, out));
    for (const field of ['term', 'key', 'value']) if (term[field]) needs(term[field], inner, roots, out);
    return out;
  }
  if (term.kind === 'Var') {
    if (!known.has(term.name) && !wildcard(term.name) && (!ROOTS.has(term.name) || roots.has(term.name))) out.add(term.name);
    return out;
  }
  if (term.kind === 'Ref') return refNeeds(term, known, roots, out);
  if (term.kind === 'Call') {
    term.args.forEach((arg) => needs(arg, known, roots, out));
    return out;
  }
  children(term).forEach((child) => needs(child, known, roots, out));
  return out;
}

function refNeeds(term, known, roots, out) {
  const { head, path } = term;
  const headKnown = head.kind === 'Var'
    ? known.has(head.name) || (ROOTS.has(head.name) && !roots.has(head.name))
    : true;
  if (head.kind === 'Var') {
    if (!headKnown && !wildcard(head.name)) out.add(head.name);
  } else needs(head, known, roots, out);
  for (const segment of path) {
    if (segment.kind === 'Var' && headKnown) continue;
    needs(segment, known, roots, out);
  }
  return out;
}

/** The names a literal declares in its own body: a `some`, a `some … in` pattern, a `:=` target. */
export function declaredIn(literal) {
  if (literal.kind === 'Some') return literal.vars.map((v) => v.name);
  if (literal.kind === 'SomeIn') return [...patternNames(literal.key), ...patternNames(literal.value)];
  if (literal.kind === 'Expr' && literal.term.kind === 'Call' && literal.term.target?.name === 'assign') {
    return patternNames(literal.term.args[0]);
  }
  return [];
}

/** The names the literal `literal` needs bound, for the safety reading of `needs`. */
export function literalNeeds(literal, known, roots, out = new Set()) {
  for (const modifier of literal.with ?? []) needs(modifier.value, known, roots, out);
  if (literal.kind === 'Expr') {
    const term = literal.term;
    if (term.kind === 'Call' && term.target?.name === 'assign' && term.args.length === 2) needs(term.args[1], known, roots, out);
    else needs(term, known, roots, out);
  } else if (literal.kind === 'SomeIn' || literal.kind === 'Every') {
    needs(literal.domain, known, roots, out);
    if (literal.kind === 'Every') {
      const inner = new Set([...known, ...patternNames(literal.key), ...patternNames(literal.value)]);
      literal.body.forEach((innerLiteral) => literalNeeds(innerLiteral, inner, roots, out));
    }
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    [...literal.left, ...literal.right].forEach((side) => literalNeeds(side, known, roots, out));
  }
  return out;
}

/** The names the term `term` binds by iterating a ref inside it, when its heads are known or documents. */
export function gives(term, known, roots, out = new Set()) {
  if (term === null || term === undefined || isComprehension(term)) return out;
  if (term.kind === 'Ref') {
    const { head, path } = term;
    const headKnown = head.kind === 'Var'
      ? known.has(head.name) || (ROOTS.has(head.name) && !roots.has(head.name))
      : true;
    if (head.kind !== 'Var') gives(head, known, roots, out);
    for (const segment of path) {
      if (segment.kind === 'Var') {
        if (headKnown && !wildcard(segment.name)) out.add(segment.name);
      } else gives(segment, known, roots, out);
    }
    return out;
  }
  children(term).forEach((child) => gives(child, known, roots, out));
  return out;
}
