// The variables of a negation (leaf L021-not): which names a term or a literal needs
// bound around it, and which a literal binds for the literals around it. A binding
// form (a unification, a ref that iterates, an output argument) binds a name even
// for a mention before it, as OPA's safety reordering reads a body; a declaration
// (`:=`, `some`, `some … in`) is a new local from its own place on, and binds no
// earlier mention. ./safety.js reorders bodies and reports the unsafe names.

import { catalogueEntry } from '../../core/catalogue.js';
import { isNumber } from '../../core/value.js';

const isName = (name) => !name.startsWith('_$') && name !== 'data' && name !== 'input';
const isAssign = (term) => term.kind === 'Call' && term.infix === ':=' && term.args.length === 2;
const isEq = (term) => term.kind === 'Call' && term.infix === '=' && term.args.length === 2;

/** The variables a pattern term binds: itself, an array's items, an object's values. */
function patternVars(term, out = new Set()) {
  if (term === null || term === undefined) return out;
  if (term.kind === 'Var') {
    if (isName(term.name)) out.add(term.name);
  } else if (term.kind === 'ArrayTerm') term.items.forEach((item) => patternVars(item, out));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, value]) => patternVars(value, out));
  return out;
}

/** The variables in the path segments of the refs in `term`: a ref binds them by iterating. */
function refPathVars(term, out = new Set()) {
  if (term === null || typeof term !== 'object' || isNumber(term)) return out;
  if (term.kind === 'Ref') {
    if (term.head.kind !== 'Var') refPathVars(term.head, out);
    term.path.forEach((seg) => {
      patternVars(seg, out);
      refPathVars(seg, out);
    });
    return out;
  }
  if (term.kind === 'Call') {
    term.args.forEach((arg) => refPathVars(arg, out));
    return out;
  }
  for (const field of ['items', 'entries', 'parts']) {
    if (Array.isArray(term[field])) term[field].flat().forEach((part) => refPathVars(part, out));
  }
  return out;
}

/** The output variables of a call given one argument more than its builtin's arity. */
function outputVars(term, out = new Set()) {
  if (term.kind !== 'Call' || term.infix !== null || term.target?.kind !== 'builtin') return out;
  const entry = catalogueEntry(term.target.name);
  if (entry !== undefined && term.args.length === entry.arity + 1) patternVars(term.args[entry.arity], out);
  return out;
}

/** The variables `term` needs bound around it (a comprehension's own are its body's). */
function termVars(term, out = new Set()) {
  if (term === null || typeof term !== 'object' || isNumber(term)) return out;
  switch (term.kind) {
    case 'Var':
      if (isName(term.name)) out.add(term.name);
      return out;
    case 'Ref':
      if (term.head.kind === 'Var') {
        if (isName(term.head.name)) out.add(term.head.name);
      } else termVars(term.head, out);
      term.path.forEach((seg) => termVars(seg, out));
      return out;
    case 'Call':
      term.fn.path.forEach((seg) => termVars(seg, out));
      term.args.forEach((arg) => termVars(arg, out));
      return out;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': {
      const inner = bodyRequired(term.body);
      const heads = [term.term, term.key, term.value].filter((head) => head);
      heads.forEach((head) => termVars(head, out));
      for (const name of boundByBody(term.body)) out.delete(name);
      inner.forEach((name) => out.add(name));
      return out;
    }
    default:
      for (const field of ['items', 'entries', 'parts']) {
        if (Array.isArray(term[field])) term[field].flat().forEach((part) => termVars(part, out));
      }
      return out;
  }
}

/**
 * The variables a literal binds for the literals around it. With `earlier`, only the
 * forms that also bind a name mentioned before them (unification, iteration, output),
 * never a declaration, which is a new local from its own place on.
 */
function producedBy(literal, earlier = false, out = new Set(), known = new Set()) {
  if (literal.negated) return out;
  switch (literal.kind) {
    case 'Expr': {
      const term = literal.term;
      if (isAssign(term)) {
        if (!earlier) patternVars(term.args[0], out);
        refPathVars(term.args[1], out);
      } else if (isEq(term)) {
        term.args.forEach((arg, index) => {
          const other = term.args[1 - index];
          const pattern = patternVars(arg, new Set());
          const reachable = new Set([...known, ...pattern, ...refPathVars(other, new Set())]);
          if ([...termVars(other)].every((name) => reachable.has(name))) pattern.forEach((name) => out.add(name));
          refPathVars(arg, out);
          outputVars(arg, out);
        });
      } else {
        refPathVars(term, out);
        outputVars(term, out);
      }
      return out;
    }
    case 'Some':
      if (!earlier) literal.vars.forEach((v) => patternVars(v, out));
      return out;
    case 'SomeIn':
      if (!earlier) {
        patternVars(literal.key, out);
        patternVars(literal.value, out);
      }
      refPathVars(literal.domain, out);
      return out;
    case 'Every':
      refPathVars(literal.domain, out);
      return out;
    case 'And':
      producedByBody(literal.left, earlier, out, known);
      producedByBody(literal.right, earlier, out, known);
      return out;
    case 'Or': {
      const left = producedByBody(literal.left, earlier, new Set(), known);
      const right = producedByBody(literal.right, earlier, new Set(), known);
      left.forEach((name) => {
        if (right.has(name)) out.add(name);
      });
      return out;
    }
    default:
      return out;
  }
}

function producedByBody(body, earlier = false, out = new Set(), known = new Set()) {
  body.forEach((literal) => producedBy(literal, earlier, out, known));
  return out;
}

/** The variables a body binds in a way that reaches a mention before the binding literal. */
const boundByBody = (body, known = new Set()) => producedByBody(body, true, new Set(), known);

/** The variables a literal needs bound outside itself. */
function literalRequired(literal, out = new Set()) {
  for (const modifier of literal.with ?? []) termVars(modifier.value, out);
  switch (literal.kind) {
    case 'Expr':
      if (isAssign(literal.term) && !literal.negated) termVars(literal.term.args[1], out);
      else termVars(literal.term, out);
      return out;
    case 'Some':
      return out;
    case 'SomeIn': {
      termVars(literal.domain, out);
      for (const pattern of [literal.key, literal.value]) {
        if (pattern) {
          const vars = termVars(pattern, new Set());
          patternVars(pattern).forEach((name) => vars.delete(name));
          vars.forEach((name) => out.add(name));
        }
      }
      return out;
    }
    case 'Every': {
      termVars(literal.domain, out);
      const inner = bodyRequired(literal.body);
      patternVars(literal.key).forEach((name) => inner.delete(name));
      patternVars(literal.value).forEach((name) => inner.delete(name));
      inner.forEach((name) => out.add(name));
      return out;
    }
    case 'And':
      bodyRequired([...literal.left, ...literal.right]).forEach((name) => out.add(name));
      return out;
    case 'Or':
      bodyRequired(literal.left).forEach((name) => out.add(name));
      bodyRequired(literal.right).forEach((name) => out.add(name));
      return out;
    default:
      return out;
  }
}

/**
 * The variables a body needs bound around it: what its literals need, less what the
 * body itself binds (a binding form anywhere in it, a declaration from its place on).
 */
function bodyRequired(body) {
  const required = body.map((literal) => literalRequired(literal));
  const needed = new Set(required.flatMap((names) => [...names]));
  const bound = boundByBody(body, needed);
  const declared = new Set();
  const out = new Set();
  body.forEach((literal, index) => {
    required[index].forEach((name) => {
      if (!bound.has(name) && !declared.has(name)) out.add(name);
    });
    producedBy(literal).forEach((name) => declared.add(name));
  });
  return out;
}

/** The variables a literal declares (`:=`, `some`, `some … in`): a new local, not a binding of an earlier name. */
function declaredBy(literal, out = new Set()) {
  if (literal.kind === 'Expr' && isAssign(literal.term)) patternVars(literal.term.args[0], out);
  else if (literal.kind === 'Some') literal.vars.forEach((v) => patternVars(v, out));
  else if (literal.kind === 'SomeIn') {
    patternVars(literal.key, out);
    patternVars(literal.value, out);
  }
  return out;
}


export { boundByBody, declaredBy, literalRequired, patternVars, producedBy, producedByBody };
