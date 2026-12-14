// The scope of a `some` declaration (leaf L022-some), readied before any compile stage
// resolves a name. Two declarations need it. `some input` (or `some data`) declares a
// local of a root document's name: in its scope a bare `input` is that variable, not
// the document, while `input.x` already walks a bound local before the document
// (src/eval/eval.js) and a `with input as …` target stays the document's. And a
// `some` in a braced `and`/`or` operand declares a local of that operand alone, so
// it is named apart there, as OPA's rewriteLocalVars names it, and may shadow a
// local of the body around it. Every other scope (a rule body, a comprehension, an
// `every` body) is already kept apart by the leaf that owns it; this walk only
// carries the two declarations above through those scopes, and stops carrying a
// name where an inner scope declares it again.

import { CODES, compileErrors } from '../../core/errors.js';

const ROOTS = new Set(['input', 'data']);
const CLOSURES = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
let count = 0;

const isNode = (v) => v !== null && typeof v === 'object' && typeof v.kind === 'string';
const isAssign = (lit) => lit.kind === 'Expr' && lit.term?.kind === 'Call' && lit.term.infix === ':=';

// The variable names a pattern term declares (an object's values, never its keys).
function patternNames(term, out = []) {
  if (!isNode(term)) return out;
  if (term.kind === 'Var') out.push(term.name);
  else if (term.kind === 'ArrayTerm') term.items.forEach((item) => patternNames(item, out));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, v]) => patternNames(v, out));
  return out;
}

// A scope: the root names `some` declared around here, and the renames of an
// explicit operand's own `some` variables (source name to the name apart).
const scopeOf = (roots, renames) => ({ roots: new Set(roots), renames: new Map(renames) });
const emptyScope = () => scopeOf([], []);

// The scope of `body` under `outer`: its own declarations are in scope for the whole
// body and its head, as OPA's are. With `renameSome`, the body's `some` variables
// are the body's alone and are named apart; a name the body declares any other way
// (`:=`, `some … in`) is no longer an outer operand's renamed variable.
function bodyScope(body, outer, renameSome) {
  const scope = scopeOf(outer.roots, outer.renames);
  for (const lit of body) {
    if (lit.kind === 'Some') {
      for (const v of lit.vars) {
        if (ROOTS.has(v.name)) scope.roots.add(v.name);
        if (renameSome && !v.name.startsWith('_$')) {
          count += 1;
          scope.renames.set(v.name, `${v.name}$l${count}`);
        }
      }
    } else if (lit.kind === 'SomeIn') {
      for (const name of [...patternNames(lit.key), ...patternNames(lit.value)]) scope.renames.delete(name);
    } else if (isAssign(lit)) {
      for (const name of patternNames(lit.term.args[0])) scope.renames.delete(name);
    }
  }
  return scope;
}

function renameVar(node, scope) {
  const fresh = scope.renames.get(node.name);
  if (fresh !== undefined) Object.assign(node, { name: fresh, source: fresh });
  return node;
}

// `node` readied under `scope`; the node that stands in its place (a bare root
// document a `some` declared becomes the variable it is).
function ready(node, scope) {
  if (!isNode(node)) return node;
  if (node.kind === 'Var') return renameVar(node, scope);
  if (node.kind === 'Ref') return readyRef(node, scope);
  if (node.kind === 'Call') return readyCall(node, scope);
  if (CLOSURES.has(node.kind)) return readyClosure(node, scope);
  if (node.kind === 'Every') return readyEvery(node, scope);
  if (node.kind === 'And' || node.kind === 'Or') return readyLogic(node, scope);
  if (Array.isArray(node.body)) {
    node.body = readyBody(node.body, scope, false);
    readyFields(node, scope, new Set(['body']));
    return node;
  }
  readyFields(node, scope, new Set());
  return node;
}

function readyRef(node, scope) {
  const head = node.head;
  if (head?.kind === 'Var' && scope.renames.has(head.name)) renameVar(head, scope);
  else if (head?.kind === 'Var' && node.path.length === 0 && scope.roots.has(head.name)) {
    return { kind: 'Var', name: head.name, text: node.text };
  } else if (isNode(head)) node.head = ready(head, scope);
  node.path = node.path.map((seg) => ready(seg, scope));
  return node;
}

function readyCall(node, scope) {
  // The function's name is a path, never a local read; only a renamed operand
  // variable of that name stands in front of it (the shadowed-call error).
  if (node.fn?.head?.kind === 'Var' && scope.renames.has(node.fn.head.name)) renameVar(node.fn.head, scope);
  if (Array.isArray(node.fn?.path)) node.fn.path = node.fn.path.map((seg) => ready(seg, scope));
  node.args = node.args.map((arg) => ready(arg, scope));
  return node;
}

// Every field of `node` readied, save the ones in `skip`, a call's recorded
// target, and a `with` target (a document or a function, never a local).
function readyFields(node, scope, skip) {
  for (const field of Object.keys(node)) {
    if (skip.has(field) || field === 'target') continue;
    if (field === 'with') {
      for (const mod of node.with ?? []) mod.value = ready(mod.value, scope);
    } else {
      node[field] = readyValue(node[field], scope);
    }
  }
}

function readyValue(value, scope) {
  if (Array.isArray(value)) return value.map((item) => readyValue(item, scope));
  return isNode(value) ? ready(value, scope) : value;
}

function readyBody(body, outer, renameSome) {
  const scope = bodyScope(body, outer, renameSome);
  return body.map((lit) => ready(lit, scope));
}

function readyClosure(node, scope) {
  const inner = bodyScope(node.body, scope, false);
  node.body = node.body.map((lit) => ready(lit, inner));
  for (const field of ['term', 'key', 'value']) if (node[field]) node[field] = ready(node[field], inner);
  return node;
}

function readyEvery(node, scope) {
  node.domain = ready(node.domain, scope);
  const inner = scopeOf(scope.roots, scope.renames);
  for (const v of [node.key, node.value]) {
    if (v?.kind !== 'Var') continue;
    inner.renames.delete(v.name);
    if (ROOTS.has(v.name)) inner.roots.add(v.name);
  }
  node.body = readyBody(node.body, inner, false);
  readyFields(node, scope, new Set(['body', 'domain', 'key', 'value']));
  return node;
}

function readyLogic(node, scope) {
  for (const [side, explicit] of [['left', node.explicitLeft], ['right', node.explicitRight]]) {
    if (Array.isArray(node[side])) node[side] = readyBody(node[side], scope, explicit !== false);
  }
  readyFields(node, scope, new Set(['left', 'right']));
  return node;
}

// A rule clause: its arguments are declared in its body's scope, which its head
// (the ref's segments, the key, the value) sees too.
function readyRule(rule) {
  for (let clause = rule; clause; clause = clause.else) {
    const outer = emptyScope();
    for (const arg of clause.args ?? []) for (const name of patternNames(arg)) outer.renames.delete(name);
    const scope = bodyScope(clause.body ?? [], outer, false);
    clause.body = (clause.body ?? []).map((lit) => ready(lit, scope));
    if (clause.ref) clause.ref.path = clause.ref.path.map((seg) => ready(seg, scope));
    if (clause.key) clause.key = ready(clause.key, scope);
    if (clause.value) clause.value = ready(clause.value, scope);
  }
}

/** Readies every `some` scope of the parsed `program` ({modules, query}). */
export function readySomeScopes(program) {
  for (const module of program.modules) for (const rule of module.rules) readyRule(rule);
  program.query = readyBody(program.query, emptyScope(), false);
}

// A root name `some` declares that nothing uses is `declared var <name> unused`,
// as any declared variable is. The declarations stage counts a `with` target of
// that name as a use, where OPA counts only the document's; this check, run
// once every stage has passed, answers for that one case. `records` maps a root
// name declared around here to whether a term has read it; a nested body reads
// the outer declaration unless it declares the name again.
function checkBody(body, headTerms, inherited) {
  const records = new Map(inherited);
  const own = [];
  for (const lit of body) {
    if (lit.kind !== 'Some') continue;
    for (const v of lit.vars) {
      if (!ROOTS.has(v.name)) continue;
      const record = { name: v.name, used: false };
      records.set(v.name, record);
      own.push(record);
    }
  }
  for (const lit of body) readLiteral(lit, records);
  for (const term of headTerms) readTerm(term, records);
  const unused = own.find((record) => !record.used);
  if (unused !== undefined) {
    throw compileErrors([{ code: CODES.compile, message: `declared var ${unused.name} unused` }]);
  }
}

function readLiteral(lit, records) {
  if (lit.kind === 'Some') return;
  if (lit.kind === 'And' || lit.kind === 'Or') {
    checkBody(lit.left, [], records);
    checkBody(lit.right, [], records);
  } else if (lit.kind === 'Every') {
    readTerm(lit.domain, records);
    const inner = new Map(records);
    for (const v of [lit.key, lit.value]) if (v?.kind === 'Var') inner.delete(v.name);
    checkBody(lit.body, [], inner);
  } else if (Array.isArray(lit.body)) {
    checkBody(lit.body, [], records);
    readFields(lit, records, new Set(['body']));
  } else {
    readFields(lit, records, new Set());
  }
  for (const mod of lit.with ?? []) readTerm(mod.value, records);
}

function readFields(node, records, skip) {
  for (const [field, value] of Object.entries(node)) {
    if (skip.has(field) || field === 'target' || field === 'with') continue;
    readValue(value, records);
  }
}

function readValue(value, records) {
  if (Array.isArray(value)) value.forEach((item) => readValue(item, records));
  else if (isNode(value)) readTerm(value, records);
}

function readTerm(term, records) {
  if (!isNode(term)) return;
  if (term.kind === 'Var') {
    const record = records.get(term.name);
    if (record !== undefined) record.used = true;
    return;
  }
  if (CLOSURES.has(term.kind)) {
    const head = [term.term, term.key, term.value].filter(Boolean);
    checkBody(term.body, head, records);
    return;
  }
  readFields(term, records, new Set());
}

/** Throws OPA's unused error for a root name a `some` declares and nothing reads. */
export function checkUnusedRoots(program) {
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let clause = rule; clause; clause = clause.else) {
        const head = [...(clause.ref?.path ?? []), clause.key, clause.value].filter(Boolean);
        checkBody(clause.body ?? [], head, new Map());
      }
    }
  }
  checkBody(program.query, [], new Map());
}
