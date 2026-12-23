// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"), as OPA
// v1.23.0's parseSome reads it. It first tries the `some … in` reading: a term read tighter
// than `in` (a second after a comma) followed by `in` is handed to the `some in` entry
// (L024-some-in), patterns and all, and a parenthesised member call is that reading already.
// A call that is no membership (`some f(x)`, `some x == 1`) is a parse error. Anything else
// is backed out of and read as a declaration: identifiers only, comma-separated, each a new
// local of the enclosing body. A `_` declares nothing anything can use, so it is dropped, as
// OPA's unused-declaration check passes over the generated wildcard it stands for. The
// declaration itself always holds and binds nothing: the locals stage (L012-assign) renames
// each declared name apart, and the declarations stage (L032-declarations) reports a name
// declared twice, assigned or referenced above, an argument redeclared, and a declared
// variable nothing uses (`declared var x unused`). `input` and `data` are identifiers here,
// so `some input` declares that name: in a module that is OPA's `variables must not shadow
// input (use a different variable name)`, in a query a later bare `input` is the variable.

import { walk } from '../core/ast-walk.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX, ROOT_DOCUMENTS } from '../core/syntax.js';
import { interceptReorder } from './some/reorder.js';

const POWER = INFIX.in.power + 1;
const ROOTS = new Set(ROOT_DOCUMENTS);
const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const SKIP = new Set(['kind', 'text', 'target', 'module', 'name', 'infix', 'default', 'assign', 'negated', 'multiline', 'source', 'line', 'col', 'start', 'end']);

const isRootRef = (term) => term?.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOTS.has(term.head.name);

// A `some … in` pattern with each bare root document it declares read as the variable it is:
// the pattern itself, an array's items, an object's values (never its keys).
function patternRoots(term) {
  if (isRootRef(term)) return { kind: 'Var', name: term.head.name, text: term.text };
  if (term?.kind === 'ArrayTerm') return { ...term, items: term.items.map(patternRoots) };
  if (term?.kind === 'ObjectTerm') {
    return { ...term, entries: term.entries.map(([key, value]) => [key, patternRoots(value)]) };
  }
  return term;
}

// The member call a parenthesised term already is (`some (x in xs)`), as a SomeIn literal,
// or null when `term` is no such call.
function memberLiteral(p, token, term) {
  if (term.kind !== 'Call' || term.infix !== 'in') return null;
  const name = term.fn.head?.name;
  if (name === 'internal.member_2' && term.args.length === 2) {
    const [value, domain] = term.args;
    return { kind: 'SomeIn', text: p.text(token), key: null, value: patternRoots(value), domain, negated: false, with: [] };
  }
  if (name === 'internal.member_3' && term.args.length === 3) {
    const [key, value, domain] = term.args;
    return { kind: 'SomeIn', text: p.text(token), key: patternRoots(key), value: patternRoots(value), domain, negated: false, with: [] };
  }
  return null;
}

// Hands the key/value terms already read to the `some in` entry, the parser standing before
// the `in`. Without that entry landed, its stub throws and the parser core's fallback reads
// the literal instead.
function someIn(p, token, terms) {
  const parse = syntaxOf('literal', 'some in');
  return parse(p, token, terms.map(patternRoots));
}

// `some x, y`: identifiers only. A `_` is a wildcard nothing can reference, so no variable
// is kept for it: `some _` holds, and `some _, _` declares nothing twice.
function parseDecl(p, token) {
  const vars = [];
  for (;;) {
    const tok = p.peek();
    if (tok.type !== 'ident') p.fail('expected var');
    p.next();
    if (tok.value !== '_') vars.push({ kind: 'Var', name: tok.value, text: tok.text });
    if (!p.accept(',')) break;
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

function parseSome(p, token) {
  const mark = p.mark();
  const first = p.parseTerm(POWER);
  if (p.at('in')) return someIn(p, token, [first]);
  if (p.accept(',')) {
    let second;
    try {
      second = p.parseTerm(POWER);
    } catch {
      p.reset(mark);
      return parseDecl(p, token);
    }
    if (p.at('in')) return someIn(p, token, [first, second]);
    p.reset(mark);
    return parseDecl(p, token);
  }
  const member = memberLiteral(p, token, first);
  if (member !== null) return member;
  if (first.kind === 'Call') p.fail('expected `x in xs` or `x, y in xs` expression');
  p.reset(mark);
  return parseDecl(p, token);
}

defineSyntax('literal', 'some', parseSome);

// The declaration holds once, binding nothing; what it declares is the locals stage's.
function evalSome(_literal, env) {
  return [env];
}

defineNode('Some', evalSome);
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));
interceptReorder();

// The root documents a pattern declares: its variables outside object keys, ref heads and
// comprehensions, as OPA's declaredVars reads a `some … in` pattern.
function declaredRoots(term, out = []) {
  if (Array.isArray(term)) {
    for (const item of term) declaredRoots(item, out);
  } else if (term !== null && typeof term === 'object' && term.kind !== 'Scalar') {
    if (term.kind === 'Var') {
      if (ROOTS.has(term.text)) out.push(term.text);
    } else if (term.kind === 'ObjectTerm') declaredRoots(term.entries.map((entry) => entry[1]), out);
    else if (term.kind === 'Ref') declaredRoots(term.path, out);
    else if (term.kind === 'Call') declaredRoots(term.args, out);
    else if (!COMPREHENSIONS.has(term.kind)) {
      for (const [field, value] of Object.entries(term)) if (!SKIP.has(field)) declaredRoots(value, out);
    }
  }
  return out;
}

// The first root document a module's `some` (or `some … in` pattern) declares, in OPA's
// module order (file-name order), or null.
function shadowedRoot(program) {
  const order = program.modules.map((module, i) => [`module-${i}.rego`, module])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, module]) => module);
  let found = null;
  walk(order, (node) => {
    if (found !== null) return false;
    if (node.kind === 'Some') found = node.vars.map((v) => v.text).find((name) => ROOTS.has(name)) ?? null;
    else if (node.kind === 'SomeIn') found = declaredRoots([node.key, node.value])[0] ?? null;
    return found === null;
  });
  return found;
}

function checkShadow(program) {
  const name = shadowedRoot(program);
  if (name !== null) {
    throw compileErrors([{
      code: CODES.compile,
      message: `variables must not shadow ${name} (use a different variable name)`,
    }]);
  }
}

// OPA checks keyword overrides before it rewrites the locals: a refusal from a later stage
// of this pipeline is reported after it. The imports stage keeps its own errors, as OPA
// resolves references before the check.
onStageError((stage, error, program) => {
  if (stage !== 'imports') checkShadow(program);
  renameBackError(error);
  return false;
});

// A query may declare `input` or `data`. The stages read a variable of either name as the
// root document, so the declaration and every mention in its scope are renamed apart for
// the compile (keeping the source name for messages), then renamed back before evaluation,
// so bindings show the name as written. `declared` maps a root name to its renamed form.
const renamed = new Map();
let renameCount = 0;

function freshRoot(name) {
  const fresh = `$some-${name}-${renameCount}`;
  renameCount += 1;
  renamed.set(fresh, name);
  return fresh;
}

function renameVar(v, declared) {
  const fresh = freshRoot(v.text);
  v.name = fresh;
  v.source = v.text;
  declared.set(v.text, fresh);
  return fresh;
}

// A `some … in` pattern's root variables, renamed as a declaration's are.
function renamePattern(term, declared) {
  if (term?.kind === 'Var' && ROOTS.has(term.text)) renameVar(term, declared);
  else if (term?.kind === 'ArrayTerm') for (const item of term.items) renamePattern(item, declared);
  else if (term?.kind === 'ObjectTerm') {
    for (const [, value] of term.entries) renamePattern(value, declared);
  }
}

function rewriteWiths(literal, declared) {
  for (const modifier of literal.with ?? []) {
    modifier.target.path = modifier.target.path.map((segment) => rewriteTerm(segment, declared));
    modifier.value = rewriteTerm(modifier.value, declared);
  }
}

function rewriteBody(body, declared) {
  for (const literal of body) {
    if (literal.kind === 'Some') {
      for (const v of literal.vars) if (ROOTS.has(v.text)) renameVar(v, declared);
      rewriteWiths(literal, declared);
    } else if (literal.kind === 'SomeIn') {
      literal.domain = rewriteTerm(literal.domain, declared);
      renamePattern(literal.key, declared);
      renamePattern(literal.value, declared);
      rewriteWiths(literal, declared);
    } else {
      rewriteLiteral(literal, declared);
    }
  }
}

function rewriteLiteral(literal, declared) {
  if (literal.kind === 'Every') {
    literal.domain = rewriteTerm(literal.domain, declared);
    rewriteBody(literal.body, new Map(declared));
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    rewriteBody(literal.left, new Map(declared));
    rewriteBody(literal.right, new Map(declared));
  } else if (Array.isArray(literal.body)) {
    rewriteBody(literal.body, new Map(declared));
  } else if (literal.kind === 'Expr') {
    literal.term = rewriteTerm(literal.term, declared);
  }
  rewriteWiths(literal, declared);
}

function rewriteTerm(term, declared) {
  if (Array.isArray(term)) return term.map((item) => rewriteTerm(item, declared));
  if (term === null || typeof term !== 'object' || term.kind === 'Scalar') return term;
  if (term.kind === 'Var') {
    const fresh = declared.get(term.name);
    if (fresh !== undefined) {
      term.source = term.name;
      term.name = fresh;
    }
    return term;
  }
  if (isRootRef(term) && declared.has(term.head.name)) {
    return { kind: 'Var', name: declared.get(term.head.name), source: term.head.name, text: term.text };
  }
  if (COMPREHENSIONS.has(term.kind)) {
    const inner = new Map(declared);
    rewriteBody(term.body, inner);
    for (const field of ['term', 'key', 'value']) {
      if (term[field]) term[field] = rewriteTerm(term[field], inner);
    }
    return term;
  }
  if (term.kind === 'Call') {
    term.fn.path = term.fn.path.map((segment) => rewriteTerm(segment, declared));
    term.args = term.args.map((arg) => rewriteTerm(arg, declared));
    return term;
  }
  if (term.kind === 'Ref') {
    const fresh = term.head.kind === 'Var' ? declared.get(term.head.name) : undefined;
    if (fresh !== undefined) {
      term.head.source = term.head.name;
      term.head.name = fresh;
    } else if (term.head.kind !== 'Var') term.head = rewriteTerm(term.head, declared);
    term.path = term.path.map((segment) => rewriteTerm(segment, declared));
    return term;
  }
  for (const [field, value] of Object.entries(term)) {
    if (!SKIP.has(field) && field !== 'with') term[field] = rewriteTerm(value, declared);
  }
  return term;
}

// An error naming a renamed root variable names it as written.
function renameBackError(error) {
  if (!Array.isArray(error?.errors)) return;
  const restore = (message) => {
    let text = message;
    for (const [fresh, name] of renamed) text = text.split(fresh).join(name);
    return text;
  };
  const errors = error.errors.map(({ code, message }) => ({ code, message: restore(message) }));
  Object.assign(error, { errors, message: errors[0].message });
}

// Before any stage judges the query, so safety and the type checker see the declared
// variable a bare `input` or `data` then is, not the document.
evalSome.prepare = (program) => rewriteBody(program.query, new Map());

afterStages((program) => {
  checkShadow(program);
  walk(program.query, (node) => {
    if (node.kind === 'Var' && renamed.has(node.name)) node.name = renamed.get(node.name);
  });
});
