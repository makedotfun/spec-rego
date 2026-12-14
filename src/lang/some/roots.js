// A `some input` or `some data` declaration: the declared local shadows the root
// document from the declaration on, in the rest of its body, in bodies nested there
// and in the rule head that sees the body's locals. The parser reads every bare
// `input` and `data` as a ref of the document, so before any compile stage runs the
// mentions in the declaration's scope are written as the variable they are, as the
// `:=` leaf writes a query's declared root documents. A mention before the
// declaration, a `with` target and a called function's name still name the document.

import { CODES, compileErrors } from '../../core/errors.js';

const ROOTS = new Set(['data', 'input']);

const isBareRoot = (term) => term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOTS.has(term.head.name);

// The term `term` with each bare root document `active` declares read as a variable.
function rewriteTerm(term, active) {
  if (term === null || term === undefined || active.size === 0) return term;
  if (isBareRoot(term)) {
    return active.has(term.head.name) ? { kind: 'Var', name: term.head.name, text: term.text } : term;
  }
  if (term.kind === 'Ref') {
    if (term.head.kind !== 'Var') term.head = rewriteTerm(term.head, active);
    term.path = term.path.map((seg) => rewriteTerm(seg, active));
  } else if (term.kind === 'Call') {
    term.fn.path = term.fn.path.map((seg) => rewriteTerm(seg, active));
    term.args = term.args.map((arg) => rewriteTerm(arg, active));
  } else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    term.items = term.items.map((item) => rewriteTerm(item, active));
  } else if (term.kind === 'ObjectTerm') {
    term.entries = term.entries.map(([key, value]) => [rewriteTerm(key, active), rewriteTerm(value, active)]);
  } else if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    const declared = rewriteBody(term.body, active);
    const scope = new Set([...active, ...declared]);
    if (term.kind === 'ObjectCompr') {
      term.key = rewriteTerm(term.key, scope);
      term.value = rewriteTerm(term.value, scope);
    } else {
      term.term = rewriteTerm(term.term, scope);
    }
  } else if (term.kind === 'Template') {
    term.parts = term.parts.map((part) => (typeof part === 'string' ? part : rewriteTerm(part, active)));
  }
  return term;
}

function rewriteWiths(literal, active) {
  for (const modifier of literal.with ?? []) modifier.value = rewriteTerm(modifier.value, active);
}

// The body `body` rewritten under the root declarations `active` around it; answers
// the root names the body itself declares, which its rule head or comprehension
// head sees. A declaration in a braced operand, an `every` body or a comprehension
// body stays there; one in an unbraced operand is read in place and leaks out.
function rewriteBody(body, active) {
  const local = new Set(active);
  const declared = new Set();
  for (const literal of body) {
    if (literal.kind === 'Some') {
      for (const v of literal.vars) {
        if (ROOTS.has(v.name)) {
          local.add(v.name);
          declared.add(v.name);
        }
      }
    } else if (literal.kind === 'SomeIn') {
      literal.domain = rewriteTerm(literal.domain, local);
      rewriteWiths(literal, local);
    } else if (literal.kind === 'Every') {
      literal.domain = rewriteTerm(literal.domain, local);
      rewriteBody(literal.body, local);
      rewriteWiths(literal, local);
    } else if (literal.kind === 'And' || literal.kind === 'Or') {
      for (const [side, explicit] of [[literal.left, literal.explicitLeft], [literal.right, literal.explicitRight]]) {
        const inner = rewriteBody(side, local);
        if (explicit === false) {
          for (const name of inner) {
            local.add(name);
            declared.add(name);
          }
        }
      }
      rewriteWiths(literal, local);
    } else {
      if (literal.kind === 'Expr') literal.term = rewriteTerm(literal.term, local);
      rewriteWiths(literal, local);
    }
  }
  return declared;
}

function rewriteRule(rule) {
  for (let clause = rule; clause !== null && clause !== undefined; clause = clause.else) {
    const declared = rewriteBody(clause.body, new Set());
    if (declared.size === 0) continue;
    clause.ref.path = clause.ref.path.map((seg) => rewriteTerm(seg, declared));
    if (clause.key !== null && clause.key !== undefined) clause.key = rewriteTerm(clause.key, declared);
    if (clause.value !== null && clause.value !== undefined) clause.value = rewriteTerm(clause.value, declared);
  }
}

/** Every `some input` / `some data` scope of `program` written as the variable it is. */
export function rewriteRoots(program) {
  for (const module of program.modules) for (const rule of module.rules) rewriteRule(rule);
  rewriteBody(program.query, new Set());
}

// A declared root read through a ref (`input.foo`) before anything binds it is
// OPA's unsafe variable: the safety stage reads the ref as the document, so the
// check is made here once the stages have reordered each body. The scan follows a
// body in that order, tracking the roots `some` declared and the ones a literal
// has bound; a nested body inherits both, and only an unbraced operand's bindings
// leak back out.

function patternRoots(term, out) {
  if (term === null || term === undefined) return;
  if (term.kind === 'Var' && ROOTS.has(term.name)) out.add(term.name);
  else if (term.kind === 'ArrayTerm') for (const item of term.items) patternRoots(item, out);
  else if (term.kind === 'ObjectTerm') for (const [, value] of term.entries) patternRoots(value, out);
}

// The root names evaluating `term` binds: ref path variables, unification and
// assignment patterns, an output argument. A comprehension binds none outside it.
function boundRoots(term, out) {
  if (term === null || term === undefined) return;
  if (term.kind === 'Ref') boundRefRoots(term, out);
  else if (term.kind === 'Call') boundCallRoots(term, out);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) boundRoots(item, out);
  } else if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) {
      boundRoots(key, out);
      boundRoots(value, out);
    }
  } else if (term.kind === 'Template') {
    for (const part of term.parts) if (typeof part !== 'string') boundRoots(part, out);
  }
}

function boundRefRoots(term, out) {
  if (term.head.kind !== 'Var') boundRoots(term.head, out);
  for (const seg of term.path) {
    if (seg.kind === 'Var' && ROOTS.has(seg.name)) out.add(seg.name);
    else boundRoots(seg, out);
  }
}

function boundCallRoots(term, out) {
  const name = term.target?.kind === 'builtin' ? term.target.name : null;
  if ((name === 'eq' || name === 'assign') && term.args.length === 2) {
    patternRoots(term.args[0], out);
    boundRoots(term.args[1], out);
    if (name === 'eq') {
      patternRoots(term.args[1], out);
      boundRoots(term.args[0], out);
    }
    return;
  }
  for (const arg of term.args) boundRoots(arg, out);
  const last = term.args[term.args.length - 1];
  if (last) patternRoots(last, out);
}

function checkTerm(term, declared, bound) {
  if (term === null || term === undefined || declared.size === 0) return;
  if (term.kind === 'Ref') checkRef(term, declared, bound);
  else if (term.kind === 'Call') {
    for (const seg of term.fn.path) checkTerm(seg, declared, bound);
    for (const arg of term.args) checkTerm(arg, declared, bound);
  } else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm' || term.kind === 'ObjectTerm') {
    checkCollection(term, declared, bound);
  } else if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    const inner = checkBody(term.body, declared, bound);
    const heads = term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term];
    for (const head of heads) checkTerm(head, inner.declared, inner.bound);
  } else if (term.kind === 'Template') {
    for (const part of term.parts) if (typeof part !== 'string') checkTerm(part, declared, bound);
  }
}

function checkCollection(term, declared, bound) {
  if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) {
      checkTerm(key, declared, bound);
      checkTerm(value, declared, bound);
    }
  } else {
    for (const item of term.items) checkTerm(item, declared, bound);
  }
}

function checkRef(term, declared, bound) {
  const head = term.head;
  if (head.kind === 'Var' && declared.has(head.name) && term.path.length > 0 && !bound.has(head.name)) {
    throw compileErrors([{ code: CODES.unsafeVar, message: `var ${head.name} is unsafe` }]);
  }
  if (head.kind !== 'Var') checkTerm(head, declared, bound);
  for (const seg of term.path) checkTerm(seg, declared, bound);
}

function checkWiths(literal, declared, bound) {
  for (const modifier of literal.with ?? []) checkTerm(modifier.value, declared, bound);
}

// The body `body` checked under the declared and bound roots around it; answers
// both at its end, for a head that sees them.
function checkBody(body, declared, bound) {
  const localDeclared = new Set(declared);
  const localBound = new Set(bound);
  for (const literal of body) {
    if (literal.kind === 'Some') {
      for (const v of literal.vars) if (ROOTS.has(v.name)) localDeclared.add(v.name);
    } else if (literal.kind === 'SomeIn') {
      checkTerm(literal.domain, localDeclared, localBound);
      checkWiths(literal, localDeclared, localBound);
      patternRoots(literal.key, localBound);
      patternRoots(literal.value, localBound);
      boundRoots(literal.domain, localBound);
    } else if (literal.kind === 'Every') {
      checkTerm(literal.domain, localDeclared, localBound);
      const innerBound = new Set(localBound);
      patternRoots(literal.key, innerBound);
      patternRoots(literal.value, innerBound);
      checkBody(literal.body, localDeclared, innerBound);
      checkWiths(literal, localDeclared, localBound);
      boundRoots(literal.domain, localBound);
    } else if (literal.kind === 'And' || literal.kind === 'Or') {
      for (const [side, explicit] of [[literal.left, literal.explicitLeft], [literal.right, literal.explicitRight]]) {
        const inner = checkBody(side, localDeclared, localBound);
        if (explicit === false) {
          for (const name of inner.declared) localDeclared.add(name);
          for (const name of inner.bound) localBound.add(name);
        }
      }
      checkWiths(literal, localDeclared, localBound);
    } else {
      if (literal.kind === 'Expr') {
        checkTerm(literal.term, localDeclared, localBound);
        boundRoots(literal.term, localBound);
      }
      checkWiths(literal, localDeclared, localBound);
    }
  }
  return { declared: localDeclared, bound: localBound };
}

/** Throws OPA's unsafe-variable error for a declared root read through a ref unbound. */
export function checkRoots(program) {
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let clause = rule; clause !== null && clause !== undefined; clause = clause.else) {
        const end = checkBody(clause.body, new Set(), new Set());
        for (const seg of clause.ref.path) checkTerm(seg, end.declared, end.bound);
        checkTerm(clause.key, end.declared, end.bound);
        checkTerm(clause.value, end.declared, end.bound);
      }
    }
  }
  checkBody(program.query, new Set(), new Set());
}
