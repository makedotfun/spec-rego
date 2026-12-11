// L016-imports: Imports (DESIGN.md "Compile stages" and "Leaves"). The `imports` stage runs before `modules`:
// it validates every import, refuses an import whose name another import already took, and resolves each
// data/input alias in the module's rules to the ref it names. `future.keywords.*`, `rego.v1` and `rego.v2`
// are no-ops here; they stay in the module for the leaves that read them, while a resolved data/input import
// is dropped so no later stage expands its alias a second time.
//
// A declared local shadows an alias in its scope (a reference before the declaration still names the
// import); an import shadows a package rule and a builtin of its name, as it expands before either resolves.

import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { KEYWORDS } from '../core/syntax.js';
import { quote } from '../core/text.js';

const FUTURE_KEYWORDS = new Set(['in', 'every', 'if', 'contains', 'not', 'and', 'or']);
const KEYWORD_SET = new Set(KEYWORDS);
const IDENT_SEG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

// The text of an import as OPA's ast.Import String() writes it: a plain identifier segment is dotted, every
// other segment is bracketed, and an alias follows `as`.
function importText(head, segments, alias) {
  const path = segments
    .map((seg) => (IDENT_SEG.test(seg) && !KEYWORD_SET.has(seg) ? `.${seg}` : `[${quote(seg)}]`))
    .join('');
  return `import ${head}${path}${alias === null ? '' : ` as ${alias}`}`;
}

function parseError(message) {
  throw regoError(CODES.parse, message);
}

// One import read as {imp, head, segments, name, noop}: its name is its alias, else its last segment, else
// (a bare `import data` or `import input`) its head. A path OPA's parser refuses is a parse error here too:
// only its code is ever compared (DESIGN.md "What a case compares").
function readImport(imp) {
  const head = imp.path.head.name;
  const segments = imp.path.path.map((seg) => (seg.kind === 'Scalar' && typeof seg.value === 'string' ? seg.value : null));
  if (segments.includes(null)) parseError('unexpected import path: every segment must be a string');
  const alias = imp.alias ?? null;
  if (head === 'future') {
    const ok = segments[0] === 'keywords' && (segments.length === 1 || (segments.length === 2 && FUTURE_KEYWORDS.has(segments[1])));
    if (!ok) parseError(`unexpected import path, must be of form future.keywords or future.keywords.<keyword>, got: ${importText(head, segments, alias)}`);
  } else if (head === 'rego') {
    if (!(segments.length === 1 && (segments[0] === 'v1' || segments[0] === 'v2'))) {
      parseError(`unexpected import path, must be of form rego.v1 or rego.v2, got: ${importText(head, segments, alias)}`);
    }
  } else if (head !== 'data' && head !== 'input') {
    parseError(`unexpected import path, must begin with one of: {data, future, input, rego}, got: ${head}`);
  }
  const noop = head === 'future' || head === 'rego';
  if (noop && alias !== null) parseError('unexpected as keyword: a future.keywords or rego import takes no alias');
  const name = alias ?? segments[segments.length - 1] ?? head;
  return { imp, head, segments, name, noop, text: importText(head, segments, alias) };
}

// Modules in file-name order, as OPA sorts them: the order errors of one stage are reported in.
function orderedModules(modules) {
  return modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((entry) => entry.mod);
}

// Every module's imports read and checked: a name taken twice in one module is OPA's compile error
// `import must not shadow <the first import>`, for a no-op import as for a data or input one. Answers each
// module's alias map, name -> the ref it names.
function checkImports(modules) {
  const infos = new Map();
  for (const mod of modules) infos.set(mod, (mod.imports ?? []).map(readImport));
  const errors = [];
  const aliases = new Map();
  for (const mod of orderedModules(modules)) {
    const seen = new Map();
    const map = new Map();
    for (const info of infos.get(mod)) {
      const first = seen.get(info.name);
      if (first !== undefined) errors.push({ code: CODES.compile, message: `import must not shadow ${first.text}` });
      else {
        seen.set(info.name, info);
        if (!info.noop) map.set(info.name, info);
      }
    }
    aliases.set(mod, map);
  }
  if (errors.length > 0) throw compileErrors(errors);
  return aliases;
}

const isRootRef = (node) => node.kind === 'Ref' && node.path.length === 0 && node.head.kind === 'Var'
  && (node.head.name === 'data' || node.head.name === 'input');

// The names a pattern declares: itself, an array's items, an object's values, a root document named in it.
function patternNames(term, out) {
  if (term === null || term === undefined) return out;
  if (term.kind === 'Var') out.add(term.name);
  else if (isRootRef(term)) out.add(term.head.name);
  else if (term.kind === 'ArrayTerm') for (const item of term.items) patternNames(item, out);
  else if (term.kind === 'ObjectTerm') for (const [, value] of term.entries) patternNames(value, out);
  return out;
}

// The ref an alias use stands for, with the use's own path segments after the import's.
function aliasRef(info, extraPath, text) {
  return {
    kind: 'Ref',
    text,
    head: { kind: 'Var', name: info.head, text: info.head },
    path: [...info.segments.map((value) => ({ kind: 'Scalar', value, text: value })), ...extraPath],
  };
}

class Resolver {
  constructor(aliases) {
    this.aliases = aliases;
  }

  // The alias `name` names in this scope, or undefined when a local of that name shadows it.
  alias(name, locals) {
    return locals.has(name) ? undefined : this.aliases.get(name);
  }

  // A pattern (a `:=` target, a binder, a function argument): its variables declare, so they stand; an
  // object's keys and any other term in it are read as terms.
  pattern(term, locals) {
    if (term === null || term === undefined || term.kind === 'Var' || isRootRef(term)) return term;
    if (term.kind === 'ArrayTerm') term.items = term.items.map((item) => this.pattern(item, locals));
    else if (term.kind === 'ObjectTerm') {
      term.entries = term.entries.map(([key, value]) => [this.term(key, locals), this.pattern(value, locals)]);
    } else return this.term(term, locals);
    return term;
  }

  // A comprehension: its body's locals are its own, and its head sees them.
  comprehension(node, locals) {
    const scope = new Set(locals);
    this.body(node.body, scope);
    for (const field of ['term', 'key', 'value']) if (node[field]) node[field] = this.term(node[field], scope);
    return node;
  }

  ref(node, locals) {
    const path = node.path.map((seg) => this.term(seg, locals));
    if (node.head.kind === 'Var') {
      const info = this.alias(node.head.name, locals);
      if (info !== undefined) return aliasRef(info, path, node.text);
      return { ...node, path };
    }
    return { ...node, head: this.term(node.head, locals), path };
  }

  term(node, locals) {
    if (node === null || node === undefined) return node;
    switch (node.kind) {
      case 'Var': {
        const info = this.alias(node.name, locals);
        return info === undefined ? node : aliasRef(info, [], node.text);
      }
      case 'Ref':
        return this.ref(node, locals);
      case 'Call':
        node.fn = this.term(node.fn, locals);
        node.args = node.args.map((arg) => this.term(arg, locals));
        return node;
      case 'ArrayTerm':
      case 'SetTerm':
        node.items = node.items.map((item) => this.term(item, locals));
        return node;
      case 'ObjectTerm':
        node.entries = node.entries.map(([key, value]) => [this.term(key, locals), this.term(value, locals)]);
        return node;
      case 'ArrayCompr':
      case 'SetCompr':
      case 'ObjectCompr':
        return this.comprehension(node, locals);
      case 'Template':
        node.parts = node.parts.map((part) => (typeof part === 'string' ? part : this.term(part, locals)));
        return node;
      default:
        return this.node(node, locals);
    }
  }

  // A literal's `with` modifiers: the target names a document or a function, so an alias there expands.
  modifiers(literal, locals) {
    for (const modifier of literal.with ?? []) {
      modifier.target = this.term(modifier.target, locals);
      modifier.value = this.term(modifier.value, locals);
    }
  }

  assignment(literal, locals) {
    const call = literal.term;
    call.args[1] = this.term(call.args[1], locals);
    this.modifiers(literal, locals);
    call.args[0] = this.pattern(call.args[0], locals);
    patternNames(call.args[0], locals);
  }

  someIn(literal, locals) {
    literal.domain = this.term(literal.domain, locals);
    for (const field of ['key', 'value']) if (literal[field]) literal[field] = this.pattern(literal[field], locals);
    patternNames(literal.key, locals);
    patternNames(literal.value, locals);
    this.modifiers(literal, locals);
  }

  every(literal, locals) {
    literal.domain = this.term(literal.domain, locals);
    const scope = new Set(locals);
    for (const field of ['key', 'value']) if (literal[field]) literal[field] = this.pattern(literal[field], locals);
    patternNames(literal.key, scope);
    patternNames(literal.value, scope);
    this.body(literal.body, scope);
    this.modifiers(literal, locals);
  }

  literal(node, locals) {
    const scope = node.negated ? new Set(locals) : locals;
    switch (node.kind) {
      case 'Expr':
        if (node.term.kind === 'Call' && node.term.infix === ':=') this.assignment(node, scope);
        else {
          node.term = this.term(node.term, scope);
          this.modifiers(node, scope);
        }
        return node;
      case 'Some':
        for (const v of node.vars) scope.add(v.name);
        this.modifiers(node, scope);
        return node;
      case 'SomeIn':
        this.someIn(node, scope);
        return node;
      case 'Every':
        this.every(node, scope);
        return node;
      case 'And':
      case 'Or':
        this.body(node.left, new Set(scope));
        this.body(node.right, new Set(scope));
        this.modifiers(node, scope);
        return node;
      default:
        return this.node(node, scope);
    }
  }

  // Any other node: a body it holds is a scope of its own (`not { … }`), the rest is read under it.
  node(node, locals) {
    for (const [field, value] of Object.entries(node)) {
      if (field === 'with' && Array.isArray(value)) this.modifiers(node, locals);
      else if (field === 'body' && Array.isArray(value)) this.body(value, new Set(locals));
      else if (Array.isArray(value)) node[field] = value.map((item) => this.child(item, locals));
      else node[field] = this.child(value, locals);
    }
    return node;
  }

  child(value, locals) {
    if (Array.isArray(value)) return value.map((item) => this.child(item, locals));
    if (value === null || typeof value !== 'object' || typeof value.kind !== 'string') return value;
    return value.kind === 'Expr' || value.kind === 'Some' || value.kind === 'SomeIn' || value.kind === 'Every'
      || value.kind === 'And' || value.kind === 'Or'
      ? this.literal(value, locals)
      : this.term(value, locals);
  }

  // A body in source order: a declaration shadows an alias from where it stands, not before it.
  body(literals, locals) {
    for (const literal of literals) this.literal(literal, locals);
  }

  // A rule: its arguments and body's locals are one scope, which its head sees too; its name never resolves.
  rule(rule) {
    const locals = new Set();
    if (rule.args) {
      rule.args = rule.args.map((arg) => this.pattern(arg, locals));
      for (const arg of rule.args) patternNames(arg, locals);
    }
    this.body(rule.body, locals);
    rule.ref = { ...rule.ref, path: rule.ref.path.map((seg) => this.term(seg, locals)) };
    if (rule.key) rule.key = this.term(rule.key, locals);
    if (rule.value) rule.value = this.term(rule.value, locals);
    if (rule.else) this.rule(rule.else);
  }
}

/** resolveImports(program): the `imports` stage: every alias resolved to its ref, the import errors. */
export function resolveImports(program) {
  const aliases = checkImports(program.modules);
  for (const mod of program.modules) {
    const resolver = new Resolver(aliases.get(mod));
    for (const rule of mod.rules) resolver.rule(rule);
    mod.imports = (mod.imports ?? []).filter((imp) => imp.path.head.name === 'future' || imp.path.head.name === 'rego');
  }
}

defineStage('imports', resolveImports);
