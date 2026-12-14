// L016-imports: Imports: `import data.…` and `import input.…`, with and without `as`, the no-op
// imports (`rego.v1`, `future.keywords.*`), their compile errors (DESIGN.md "Compile stages").
//
// The `imports` stage, before `modules`. A `data` import's alias is resolved by the modules stage
// itself; what is left here is everything it does not read: an `input` import, whose alias stands
// for the input ref it names wherever the module reads it (a local of the same name shadows it
// from its declaration on), the no-op imports' refusals, a reserved alias, and two imports of one
// name, of whichever document.

import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';

const KEYWORDS = ['and', 'contains', 'every', 'if', 'in', 'not', 'or'];
const segments = (imp) => imp.path.path.map((seg) => (seg.kind === 'Scalar' ? seg.value : null));
const refText = (imp) => [imp.path.head.name, ...segments(imp)].join('.');

// The name an import binds: its alias, or its last segment when that is a string.
function importName(imp) {
  const last = segments(imp).at(-1);
  return imp.alias ?? (typeof last === 'string' ? last : null);
}

function checkNoop(imp) {
  const head = imp.path.head.name;
  if (head !== 'future' && head !== 'rego') return;
  if (imp.alias !== null) throw regoError(CODES.parse, `\`${head}\` imports cannot be aliased`);
  const segs = segments(imp);
  if (head === 'rego') {
    if (!(segs.length === 1 && (segs[0] === 'v1' || segs[0] === 'v2'))) {
      throw regoError(CODES.parse, `invalid import \`${refText(imp)}\`, must be one of: \`rego.v1\`, \`rego.v2\``);
    }
    return;
  }
  if (segs[0] !== 'keywords' || segs.length > 2) {
    throw regoError(CODES.parse, 'invalid import, must be `future.keywords`');
  }
  if (segs.length === 2 && !KEYWORDS.includes(segs[1])) {
    throw regoError(CODES.parse, `unexpected keyword, must be one of [${KEYWORDS.join(' ')}]`);
  }
}

// The names a pattern term declares, for shadowing an import alias.
function patternNames(term, out) {
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'ObjectTerm') for (const [, v] of term.entries) patternNames(v, out);
  else if (Array.isArray(term.items)) for (const item of term.items) patternNames(item, out);
}

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

// `term` with each read of an imported input alias replaced by the ref it names; `shadowed`
// holds the locals that hide an alias where the term stands.
function rewrite(term, aliases, shadowed) {
  if (Array.isArray(term)) return term.map((item) => rewrite(item, aliases, shadowed));
  if (term === null || typeof term !== 'object' || typeof term.kind !== 'string') return term;
  if (term.kind === 'Var' && aliases.has(term.name) && !shadowed.has(term.name)) {
    const imp = aliases.get(term.name);
    return { kind: 'Ref', text: term.text, head: { kind: 'Var', name: 'input', text: 'input' }, path: imp.path.path };
  }
  if (term.kind === 'Ref' && term.head.kind === 'Var' && aliases.has(term.head.name) && !shadowed.has(term.head.name)) {
    const imp = aliases.get(term.head.name);
    return {
      ...term,
      head: { kind: 'Var', name: 'input', text: 'input' },
      path: [...imp.path.path, ...term.path.map((seg) => rewrite(seg, aliases, shadowed))],
    };
  }
  if (COMPREHENSIONS.has(term.kind)) {
    const declared = rewriteBody(term.body, aliases, shadowed);
    const inner = new Set([...shadowed, ...declared]);
    for (const field of ['term', 'key', 'value']) {
      if (term[field]) term[field] = rewrite(term[field], aliases, inner);
    }
    return term;
  }
  if (term.kind === 'Call') {
    term.args = term.args.map((arg) => rewrite(arg, aliases, shadowed));
    return term;
  }
  for (const [field, value] of Object.entries(term)) {
    if (field === 'target') continue;
    term[field] = Array.isArray(value)
      ? value.map((item) => (item !== null && typeof item === 'object' && 'target' in item && 'value' in item
        ? { ...item, value: rewrite(item.value, aliases, shadowed) }
        : rewrite(item, aliases, shadowed)))
      : rewrite(value, aliases, shadowed);
  }
  return term;
}

// The names a declaration literal (`some`, `some … in`, a `:=` target) declares, added to both
// sets; its domain or right side is rewritten first, under the names hidden before it.
function declare(literal, aliases, declared, hidden) {
  if (literal.kind === 'Some') {
    for (const v of literal.vars) declared.add(v.name);
  } else if (literal.kind === 'SomeIn') {
    literal.domain = rewrite(literal.domain, aliases, hidden);
    for (const field of ['key', 'value']) if (literal[field]) patternNames(literal[field], declared);
  } else {
    literal.term.args[1] = rewrite(literal.term.args[1], aliases, hidden);
    patternNames(literal.term.args[0], declared);
  }
  for (const name of declared) hidden.add(name);
}

const isAssign = (literal) => literal.kind === 'Expr' && literal.term.kind === 'Call'
  && literal.term.target?.name === 'assign';

// One body rewritten left to right; answers the names it declares, which its head sees too.
function rewriteBody(body, aliases, shadowed) {
  const declared = new Set();
  const hidden = new Set(shadowed);
  for (const literal of body) {
    if (literal.kind === 'Some' || literal.kind === 'SomeIn' || isAssign(literal)) {
      declare(literal, aliases, declared, hidden);
      continue;
    }
    if (literal.kind === 'Every') {
      literal.domain = rewrite(literal.domain, aliases, hidden);
      const inner = new Set(hidden);
      for (const field of ['key', 'value']) {
        if (literal[field]?.kind === 'Var') inner.add(literal[field].name);
      }
      rewriteBody(literal.body, aliases, inner);
      continue;
    }
    if (literal.kind === 'And' || literal.kind === 'Or') {
      rewriteBody(literal.left, aliases, hidden);
      rewriteBody(literal.right, aliases, hidden);
      continue;
    }
    rewrite(literal, aliases, hidden);
    for (const modifier of literal.with ?? []) modifier.value = rewrite(modifier.value, aliases, hidden);
  }
  return declared;
}

function rewriteModule(mod, aliases) {
  if (aliases.size === 0) return;
  for (const rule of mod.rules) {
    for (let link = rule; link !== null && link !== undefined; link = link.else) {
      const shadowed = new Set();
      for (const arg of link.args ?? []) patternNames(arg, shadowed);
      const declared = rewriteBody(link.body, aliases, shadowed);
      const inner = new Set([...shadowed, ...declared]);
      link.ref.path = rewrite(link.ref.path, aliases, inner);
      if (link.key) link.key = rewrite(link.key, aliases, inner);
      if (link.value) link.value = rewrite(link.value, aliases, inner);
    }
  }
}

/** resolveImports(program): the `imports` stage: every alias resolved to its ref, the import errors. */
export function resolveImports(program) {
  for (const mod of program.modules) {
    const seen = new Map();
    const inputAliases = new Map();
    for (const imp of mod.imports ?? []) {
      checkNoop(imp);
      if (imp.alias === 'data' || imp.alias === 'input') {
        throw regoError(CODES.parse, `unexpected import alias, must not be a reserved name, got: ${imp.alias}`);
      }
      const head = imp.path.head.name;
      if (head !== 'data' && head !== 'input') continue;
      const name = importName(imp);
      if (name === null) continue;
      const first = seen.get(name);
      if (first !== undefined) {
        throw compileErrors([{ code: CODES.compile, message: `import must not shadow ${first.text}` }]);
      }
      seen.set(name, imp);
      if (head === 'input') inputAliases.set(name, imp);
    }
    rewriteModule(mod, inputAliases);
  }
}

defineStage('imports', resolveImports);
