// L016-imports: Imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports (`rego.v1`,
// `future.keywords.*`), their compile errors. Its row is in DESIGN.md "Leaves". OPA v1.23.0 is the authority for every
// message below: parseImport, futureImport and regoImport in v1/ast/parser.go; checkDuplicateImports and checkRootDocumentOverrides in v1/ast/rego_v1.go; resolveRefsInRule and storeGlobals in v1/ast/compile.go.

import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { KEYWORDS } from '../core/syntax.js';
import { compareStrings, isNumber } from '../core/value.js';

/** The future keywords an `import future.keywords.*` may name in `opa eval` (OPA v1.23.0: capabilities.json's future_keywords — and, not, or — plus the v0 set the v1 parser always allows), sorted as OPA prints them. */
const FUTURE_KEYWORDS = Object.freeze(['and', 'contains', 'every', 'if', 'in', 'not', 'or']);
/** OPA v1.23.0's v1 keywords (v1/ast/policy.go KeywordsV1), which an import path may not end in without an alias. */
const V1_KEYWORDS = new Set(KEYWORDS);
const ROOT_NAMES = new Set(['data', 'input']);

/** The modules in file-name order (DESIGN.md "Rules and documents"): module-0.rego, ... sorted as strings, so module-10.rego comes before module-2.rego. */
function sortByFileName(modules) {
  return modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

/** A fresh Ref node with head `name` and `path` (OPA's storeGlobals keeps an import's ref whole, head and all). */
function madeRef(name, path, text) {
  return { kind: 'Ref', text, head: { kind: 'Var', name, text: name }, path };
}

/** The canonical text of a ref: `data.foo.bar`, `data.foo["a b"]`, `input.a` — as OPA's Ref.String() prints it. */
function refText(ref) {
  let text = ref.head.name;
  for (const seg of ref.path) {
    const value = seg.kind === 'Scalar' ? seg.value : null;
    if (typeof value === 'string' && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) text += `.${value}`;
    else if (typeof value === 'string') text += `["${value}"]`;
    else text += `[${seg.text ?? ''}]`;
  }
  return text;
}

/** The canonical text of an import, as OPA's Import.String() prints it: `import data.foo`, `import data.foo as bar`. */
function importText(imp) {
  return `import ${refText(imp.path)}${imp.alias ? ` as ${imp.alias}` : ''}`;
}

/** The name an import is known by: its alias, else its last path segment, else its head alone (`import data`). */
function importName(imp) {
  if (imp.alias) return imp.alias;
  if (imp.path.path.length === 0) return imp.path.head.name;
  const last = imp.path.path[imp.path.path.length - 1];
  return last.kind === 'Scalar' && typeof last.value === 'string' ? last.value : null;
}

/** The type word OPA's ValueName gives a term: number, string, boolean, null, var, ref, call, array, set, object. */
function valueNameOf(node) {
  if (node.kind === 'Scalar') {
    if (isNumber(node.value)) return 'number';
    if (typeof node.value === 'string') return 'string';
    if (typeof node.value === 'boolean') return 'boolean';
    return 'null';
  }
  const names = { Var: 'var', Ref: 'ref', Call: 'call', ArrayTerm: 'array', SetTerm: 'set', ObjectTerm: 'object' };
  return names[node.kind] ?? 'term';
}

/** The import shapes OPA's parser refuses, in the order it refuses them: a non-string path element, a reserved
 *  alias, a path ending in a v1 keyword without an alias, then the future/rego import's own shape (OPA reports
 *  these as rego_parse_error; modules are read in the order given, as a parser reads them). */
function checkImportShapes(modules) {
  for (const mod of modules) {
    for (const imp of mod.imports) {
      const ref = imp.path;
      const head = ref.head.name;
      for (const seg of ref.path) {
        if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') {
          throw regoError(CODES.parse, `unexpected ${valueNameOf(seg)} token: expecting string`);
        }
      }
      if (imp.alias === 'input' || imp.alias === 'data') {
        throw regoError(CODES.parse, `unexpected import alias, must not be a reserved name, got: ${imp.alias}`);
      }
      if (!imp.alias && ref.path.length > 0 && head !== 'future') {
        const last = ref.path[ref.path.length - 1].value;
        if (V1_KEYWORDS.has(last)) {
          throw regoError(CODES.parse, `unexpected import path, must not end with a keyword, got: ${last}`);
        }
      }
      checkSpecialImport(imp, ref, head);
    }
  }
}

/** The future/rego import's own shape (OPA's futureImport and regoImport). */
function checkSpecialImport(imp, ref, head) {
  if (head === 'future') {
    if (ref.path.length === 0 || ref.path[0].value !== 'keywords') {
      throw regoError(CODES.parse, 'invalid import, must be `future.keywords`');
    }
    if (imp.alias) throw regoError(CODES.parse, '`future` imports cannot be aliased');
    if (ref.path.length === 2 && !FUTURE_KEYWORDS.includes(ref.path[1].value)) {
      throw regoError(CODES.parse, `unexpected keyword, must be one of [${FUTURE_KEYWORDS.join(' ')}]`);
    }
  } else if (head === 'rego') {
    const text = refText(ref);
    if (text !== 'rego.v1' && text !== 'rego.v2') {
      throw regoError(CODES.parse, `invalid import \`${text}\`, must be one of: \`rego.v1\`, \`rego.v2\``);
    }
    if (imp.alias) throw regoError(CODES.parse, '`rego` imports cannot be aliased');
  }
}

/** A function argument that is exactly `input` or `data` (OPA's checkRootDocumentOverrides, and resolveRefsInRule in
 *  the first compile stage, so it fires before every later stage's error). */
function checkArgShadows(modules) {
  const errors = [];
  const checkRule = (rule) => {
    if (rule.args) {
      for (const arg of rule.args) {
        if (arg.kind === 'Ref' && arg.head.kind === 'Var' && ROOT_NAMES.has(arg.head.name) && arg.path.length === 0) {
          errors.push({ code: CODES.compile, message: `args must not shadow ${arg.head.name} (use a different variable name)` });
        }
      }
    }
    if (rule.else) checkRule(rule.else);
  };
  for (const mod of sortByFileName(modules)) for (const rule of mod.rules) checkRule(rule);
  if (errors.length > 0) throw compileErrors(errors);
}

/** Two imports of a module under one name (OPA's checkDuplicateImports): the later import's error names the
 *  earlier import, printed as OPA prints it. Future and rego imports count too, by their last segment. */
function checkDuplicates(modules) {
  const errors = [];
  for (const mod of sortByFileName(modules)) {
    const seen = new Map();
    for (const imp of mod.imports) {
      const name = importName(imp);
      if (name === null) continue;
      if (seen.has(name)) {
        errors.push({ code: CODES.compile, message: `import must not shadow ${importText(seen.get(name))}` });
      } else seen.set(name, imp);
    }
  }
  if (errors.length > 0) throw compileErrors(errors);
}

/** The variables a pattern binds (a `:=` left side, a `some`/`some ... in`/`every` key or value): a Var, or the
 *  values of an array, set or object pattern. */
function collectPatternVars(node, out) {
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;
    if (current.kind === 'Var') out.add(current.name);
    else if (current.kind === 'ArrayTerm' || current.kind === 'SetTerm') stack.push(...current.items);
    else if (current.kind === 'ObjectTerm') for (const entry of current.entries) stack.push(entry[1]);
  }
}

/** The variables a body declares: a `:=` left side, a `some` list, a `some ... in` / `every` key and value. */
function collectBodyVars(body, out) {
  for (const lit of body) {
    if (lit.kind === 'Some') {
      for (const v of lit.vars) out.add(v.name);
      continue;
    }
    if (lit.kind === 'Expr' && lit.term.kind === 'Call' && lit.term.infix === ':=') {
      collectPatternVars(lit.term.args[0], out);
      continue;
    }
    if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      if (lit.key) collectPatternVars(lit.key, out);
      collectPatternVars(lit.value, out);
    }
  }
}

/** A term with every use of an `input` alias replaced by the alias's ref (OPA's resolveRefsInTerm: a Var matching a
 *  global, or a Ref whose head does, becomes that global's ref, with the ref's own path appended; a Var the
 *  enclosing scope declared is a local, not a use, and is left alone). */
function rewriteTerm(node, aliases, ignored) {
  if (!node || typeof node !== 'object') return node;
  switch (node.kind) {
    case 'Scalar':
      return node;
    case 'Var': {
      if (ignored.has(node.name)) return node;
      const ref = aliases.get(node.name);
      if (ref === undefined) return node;
      return madeRef(ref.head.name, ref.path.map((seg) => ({ ...seg })), node.text);
    }
    case 'Ref': {
      const path = node.path.map((seg) => rewriteTerm(seg, aliases, ignored));
      if (node.head.kind === 'Var' && !ignored.has(node.head.name)) {
        const ref = aliases.get(node.head.name);
        if (ref !== undefined) {
          return madeRef(ref.head.name, [...ref.path.map((seg) => ({ ...seg })), ...path], node.text);
        }
      }
      return { ...node, head: rewriteTerm(node.head, aliases, ignored), path };
    }
    case 'Call':
      return { ...node, fn: rewriteTerm(node.fn, aliases, ignored), args: node.args.map((arg) => rewriteTerm(arg, aliases, ignored)) };
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...node, items: node.items.map((item) => rewriteTerm(item, aliases, ignored)) };
    case 'ObjectTerm':
      return { ...node, entries: node.entries.map(([key, value]) => [rewriteTerm(key, aliases, ignored), rewriteTerm(value, aliases, ignored)]) };
    case 'ArrayCompr':
    case 'SetCompr': {
      const scope = new Set(ignored);
      collectBodyVars(node.body, scope);
      return { ...node, term: rewriteTerm(node.term, aliases, scope), body: rewriteBody(node.body, aliases, scope) };
    }
    case 'ObjectCompr': {
      const scope = new Set(ignored);
      collectBodyVars(node.body, scope);
      return {
        ...node,
        key: rewriteTerm(node.key, aliases, scope),
        value: rewriteTerm(node.value, aliases, scope),
        body: rewriteBody(node.body, aliases, scope),
      };
    }
    case 'Template':
      return { ...node, parts: node.parts.map((part) => (typeof part === 'string' ? part : rewriteTerm(part, aliases, ignored))) };
    default:
      return node;
  }
}

/** A literal with its terms rewritten, in the scope of its body: `with` targets and values are uses, `some` vars
 *  and `some ... in` / `every` keys and values are declarations, an `every` body and each `and` / `or` side is a body of its own. */
function rewriteLiteral(lit, aliases, ignored) {
  const mods = lit.with.length > 0
    ? lit.with.map((mod) => ({ target: rewriteTerm(mod.target, aliases, ignored), value: rewriteTerm(mod.value, aliases, ignored) }))
    : lit.with;
  switch (lit.kind) {
    case 'Expr':
      return { ...lit, term: rewriteTerm(lit.term, aliases, ignored), with: mods };
    case 'Some':
      return { ...lit, with: mods };
    case 'SomeIn':
      return { ...lit, domain: rewriteTerm(lit.domain, aliases, ignored), with: mods };
    case 'Every': {
      const scope = new Set(ignored);
      collectBodyVars(lit.body, scope);
      return { ...lit, domain: rewriteTerm(lit.domain, aliases, ignored), body: rewriteBody(lit.body, aliases, scope), with: mods };
    }
    case 'And':
    case 'Or':
      return { ...lit, left: rewriteBody(lit.left, aliases, ignored), right: rewriteBody(lit.right, aliases, ignored), with: mods };
    default:
      return { ...lit, with: mods };
  }
}

/** A body with its terms rewritten, in the scope of the variables it declares anywhere in it (OPA collects a
 *  body's declared variables whole, whatever literal declares them). */
function rewriteBody(body, aliases, ignored) {
  const scope = new Set(ignored);
  collectBodyVars(body, scope);
  return body.map((lit) => rewriteLiteral(lit, aliases, scope));
}

/** A rule with its terms rewritten, in the scope of its arguments and the variables its body declares: the head
 *  name is a declaration, its path segments, key and value are uses, and an `else` rule is a rule of its own. */
function rewriteRule(rule, aliases) {
  const scope = new Set();
  if (rule.args) for (const arg of rule.args) collectPatternVars(arg, scope);
  collectBodyVars(rule.body, scope);
  rule.ref = { ...rule.ref, path: rule.ref.path.map((seg) => rewriteTerm(seg, aliases, scope)) };
  if (rule.key) rule.key = rewriteTerm(rule.key, aliases, scope);
  if (rule.value) rule.value = rewriteTerm(rule.value, aliases, scope);
  rule.body = rewriteBody(rule.body, aliases, scope);
  if (rule.else) rewriteRule(rule.else, aliases);
}

// resolveImports(program): the `imports` stage. OPA's compiler stops at the first stage that fails, so this stage
// throws before the modules stage runs: first the import shapes OPA's parser refuses, then a function argument
// shadowing `input` or `data`, then a duplicate import. Only then does it resolve the `input` aliases — the modules
// stage resolves the `data` ones, and the no-op imports need nothing more here (the parser records what they enable).
export function resolveImports(program) {
  checkImportShapes(program.modules);
  checkArgShadows(program.modules);
  checkDuplicates(program.modules);
  for (const mod of program.modules) {
    const aliases = new Map();
    for (const imp of mod.imports) {
      if (imp.path.head.name !== 'input') continue;
      const name = importName(imp);
      if (name !== null) aliases.set(name, imp.path);
    }
    if (aliases.size === 0) continue;
    for (const rule of mod.rules) rewriteRule(rule, aliases);
  }
}

defineStage('imports', resolveImports);
