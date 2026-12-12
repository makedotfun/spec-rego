// L016-imports: Imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports (`rego.v1`,
// `rego.v2`, `future.keywords.*`), their errors (DESIGN.md "Compile stages").
//
// What OPA v1.23.0 does, and this stage mirrors:
// - The parser refuses a malformed import with `rego_parse_error`: a non-string path segment, an alias of `data` or
//   `input`, a path ending in a keyword without an alias (save `future.…`), a `future` import that is not
//   `future.keywords[.x]` for a known keyword x, a `rego` import that is not `rego.v1`/`rego.v2`, and an alias on a
//   `future`/`rego` import. This program's parser accepts those forms, so this stage raises them, with OPA's code
//   and message, before any compile error: OPA parses every module before it compiles any.
// - The compiler refuses a name imported twice in one module (`checkDuplicateImports`, v1/ast/rego_v1.go): the name
//   is the alias, or the path's last segment, or the bare head (`import data`); `future`/`rego` imports count too
//   (`rego.v1` is the name `v1`), an alias of `_` never does (OPA reads it as a fresh wildcard). Every clash is
//   reported, naming the first import of that name, modules in file-name order as OPA sorts them.
// - Resolution (`resolveAllRefs`/`storeGlobals`) puts imports over same-package rules, and a declared local
//   (`:=`, `some`, `some … in`, a function argument, an `every` variable, a comprehension's declared locals) over
//   the import, for the whole body the declaration stands in. The `modules` stage already resolves `data` aliases
//   that way; this stage rewrites `input` aliases to their `input.…` ref the same way, in rule heads' segments,
//   keys and values, bodies, `with` targets and values, and nested bodies — never a rule head's own name, never
//   an argument pattern, never a `some` declaration. An `every` domain is read with its variables declared, as
//   OPA reads it, so `every arr in arr` does not see an imported `arr` in the domain.
// - Unused imports are not an error: that is OPA's `--strict`, which this design leaves out (DESIGN.md "Out of
//   scope"); `strict` here is `--strict-builtin-errors` only.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { KEYWORDS } from '../core/syntax.js';
import { quote } from '../core/text.js';
import { compareStrings, typeName } from '../core/value.js';

const KEYWORD_SET = new Set(KEYWORDS);
// The keywords a `future.keywords.x` import may name in Rego v1 (v1/ast/parser.go: futureKeywordsV0 + V1, the
// capabilities' list), sorted as OPA's error lists them.
const FUTURE_KEYWORDS = new Set(['and', 'contains', 'every', 'if', 'in', 'not', 'or']);
const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const CONTROL_OR_BACKSLASH = /[\u0000-\u001f\u007f-\u009f\\]/;
const KIND_NAMES = {
  Var: 'var', Ref: 'ref', Call: 'call', ArrayTerm: 'array', ObjectTerm: 'object', SetTerm: 'set',
  ArrayCompr: 'arraycomprehension', ObjectCompr: 'objectcomprehension', SetCompr: 'setcomprehension',
  Template: 'templatestring',
};

const headOf = (imp) => imp.path.head.name;
const segmentsOf = (imp) => imp.path.path;
const isStringSeg = (seg) => seg.kind === 'Scalar' && typeof seg.value === 'string';

/** The name an import binds: its alias, else its last segment, else its bare head. Null for an alias of `_`. */
function importName(imp) {
  if (imp.alias !== null) return imp.alias === '_' ? null : imp.alias;
  const segs = segmentsOf(imp);
  return segs.length === 0 ? headOf(imp) : segs[segs.length - 1].value;
}

// A path segment as OPA's ast.Ref String() writes it: `.name` for a plain non-keyword identifier, else bracketed,
// the string raw in quotes unless it holds a control character or a backslash (then Go-quoted).
function segmentText(seg) {
  if (IDENT.test(seg) && !KEYWORD_SET.has(seg)) return `.${seg}`;
  return `[${CONTROL_OR_BACKSLASH.test(seg) ? quote(seg) : `"${seg}"`}]`;
}

/** An import as OPA writes it in a message: `import data.u.q as x`, `import future.keywords["in"]`. */
function importText(imp) {
  const path = headOf(imp) + segmentsOf(imp).map((seg) => segmentText(seg.value)).join('');
  return `import ${path}${imp.alias === null ? '' : ` as ${imp.alias}`}`;
}

const parseError = (message) => ({ code: CODES.parse, message });

// The `future.…` refusal of one import, or null. A path past the keyword (`future.keywords.in.extra`) is, in
// OPA's parser, silently a no-op import of every keyword; it is one here too.
function futureError(imp) {
  const segs = segmentsOf(imp);
  if (segs.length === 0 || segs[0].value !== 'keywords') return parseError('invalid import, must be `future.keywords`');
  if (imp.alias !== null) return parseError('`future` imports cannot be aliased');
  if (segs.length === 2 && !FUTURE_KEYWORDS.has(segs[1].value)) {
    return parseError('unexpected keyword, must be one of [and contains every if in not or]');
  }
  return null;
}

// The `rego.…` refusal of one import, or null.
function regoErrorOf(imp) {
  const segs = segmentsOf(imp);
  const version = segs.length === 1 ? segs[0].value : null;
  if (version !== 'v1' && version !== 'v2') {
    const path = headOf(imp) + segs.map((seg) => segmentText(seg.value)).join('');
    return parseError(`invalid import \`${path}\`, must be one of: \`rego.v1\`, \`rego.v2\``);
  }
  if (imp.alias !== null) return parseError('`rego` imports cannot be aliased');
  return null;
}

// Every parse refusal of one import, in OPA's parser order. The first two end OPA's parse of the import, so
// they stand alone; a keyword-ending path is still handed to the `future`/`rego` check, as OPA hands it.
function importParseErrors(imp) {
  for (const seg of segmentsOf(imp)) {
    if (!isStringSeg(seg)) {
      const kind = seg.kind === 'Scalar' ? typeName(seg.value) : (KIND_NAMES[seg.kind] ?? seg.kind.toLowerCase());
      return [parseError(`unexpected ${kind} token: expecting string`)];
    }
  }
  if (imp.alias === 'data' || imp.alias === 'input') {
    return [parseError(`unexpected import alias, must not be a reserved name, got: ${imp.alias}`)];
  }
  const errors = [];
  const segs = segmentsOf(imp);
  if (imp.alias === null && headOf(imp) !== 'future' && segs.length > 0 && KEYWORD_SET.has(segs[segs.length - 1].value)) {
    const last = segs[segs.length - 1].value;
    errors.push(parseError(`unexpected import path, must not end with a keyword, got: ${last} (hint: import a different path or use an alias)`));
  }
  const specific = headOf(imp) === 'future' ? futureError(imp) : headOf(imp) === 'rego' ? regoErrorOf(imp) : null;
  if (specific !== null) errors.push(specific);
  return errors;
}

// The duplicate-import errors of every module, modules in file-name order (`module-10.rego` before
// `module-2.rego`), each clash naming the first import of that name in its module.
function duplicateErrors(modules) {
  const ordered = modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name));
  const errors = [];
  for (const { mod } of ordered) {
    const seen = new Map();
    for (const imp of mod.imports ?? []) {
      const name = importName(imp);
      if (name === null) continue;
      const first = seen.get(name);
      if (first === undefined) seen.set(name, imp);
      else errors.push({ code: CODES.compile, message: `import must not shadow ${importText(first)}` });
    }
  }
  return errors;
}

// The names a pattern binds: a variable, an array's elements, an object's values.
function boundNames(term, out) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'ArrayTerm') for (const item of term.items) boundNames(item, out);
  else if (term.kind === 'ObjectTerm') for (const [, value] of term.entries) boundNames(value, out);
}

const isAssign = (lit) => lit.kind === 'Expr' && lit.term.kind === 'Call'
  && (lit.term.infix === ':=' || (lit.term.fn.head?.name === 'assign' && lit.term.fn.path?.length === 0))
  && lit.term.args.length === 2;

// The locals a body declares, OPA's declaredBodyVars: `:=` targets, `some` and `some … in` variables, in nested
// `every`/`and`/`or` bodies too, never inside a comprehension (its own scope).
function declaredNames(body, out = new Set()) {
  for (const lit of body) {
    if (isAssign(lit)) boundNames(lit.term.args[0], out);
    else if (lit.kind === 'Some') for (const v of lit.vars) out.add(v.name);
    else if (lit.kind === 'SomeIn') { boundNames(lit.key, out); boundNames(lit.value, out); }
    else if (lit.kind === 'Every') declaredNames(lit.body, out);
    else if (lit.kind === 'And' || lit.kind === 'Or') { declaredNames(lit.left, out); declaredNames(lit.right, out); }
  }
  return out;
}

// `term` with each unshadowed use of an `input` import alias replaced by its `input.…` ref.
function rewriteTerm(term, aliases, locals) {
  if (!term || typeof term !== 'object') return term;
  switch (term.kind) {
    case 'Var': {
      const ref = locals.has(term.name) ? undefined : aliases.get(term.name);
      return ref === undefined ? term : { kind: 'Ref', text: term.text, head: { ...ref.head }, path: ref.path.map((s) => ({ ...s })) };
    }
    case 'Ref': {
      const path = term.path.map((seg) => rewriteTerm(seg, aliases, locals));
      const ref = term.head.kind === 'Var' && !locals.has(term.head.name) ? aliases.get(term.head.name) : undefined;
      if (ref !== undefined) {
        return { kind: 'Ref', text: term.text, head: { ...ref.head }, path: [...ref.path.map((s) => ({ ...s })), ...path] };
      }
      return { ...term, head: rewriteTerm(term.head, aliases, locals), path };
    }
    case 'Call':
      return { ...term, fn: rewriteTerm(term.fn, aliases, locals), args: term.args.map((a) => rewriteTerm(a, aliases, locals)) };
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: term.items.map((item) => rewriteTerm(item, aliases, locals)) };
    case 'ObjectTerm':
      return { ...term, entries: term.entries.map(([k, v]) => [rewriteTerm(k, aliases, locals), rewriteTerm(v, aliases, locals)]) };
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': {
      const inner = declaredNames(term.body, new Set(locals));
      const body = term.body.map((lit) => rewriteLiteral(lit, aliases, inner));
      if (term.kind === 'ObjectCompr') {
        return { ...term, key: rewriteTerm(term.key, aliases, inner), value: rewriteTerm(term.value, aliases, inner), body };
      }
      return { ...term, term: rewriteTerm(term.term, aliases, inner), body };
    }
    case 'Template':
      return { ...term, parts: term.parts.map((part) => (typeof part === 'string' ? part : rewriteTerm(part, aliases, locals))) };
    default:
      return term;
  }
}

function rewriteLiteral(lit, aliases, locals) {
  const withMods = (lit.with ?? []).map((mod) => ({
    target: rewriteTerm(mod.target, aliases, locals),
    value: rewriteTerm(mod.value, aliases, locals),
  }));
  const done = (fields) => ({ ...lit, ...fields, with: withMods });
  switch (lit.kind) {
    case 'Expr':
      return done({ term: rewriteTerm(lit.term, aliases, locals) });
    case 'SomeIn':
      return done({ domain: rewriteTerm(lit.domain, aliases, locals) });
    case 'Every': {
      const inner = new Set(locals);
      boundNames(lit.key, inner);
      boundNames(lit.value, inner);
      const bodyLocals = declaredNames(lit.body, new Set(inner));
      return done({
        domain: rewriteTerm(lit.domain, aliases, inner),
        body: lit.body.map((innerLit) => rewriteLiteral(innerLit, aliases, bodyLocals)),
      });
    }
    case 'And':
    case 'Or':
      return done({
        left: lit.left.map((innerLit) => rewriteLiteral(innerLit, aliases, locals)),
        right: lit.right.map((innerLit) => rewriteLiteral(innerLit, aliases, locals)),
      });
    default:
      return done({});
  }
}

// One rule (and its `else` chain): head segments, key and value, and the body, under the rule's locals — its
// arguments and the body's declarations. The head's own name and the argument patterns stand.
function rewriteRule(rule, aliases) {
  const locals = declaredNames(rule.body);
  if (rule.args) for (const arg of rule.args) boundNames(arg, locals);
  rule.ref = { ...rule.ref, path: rule.ref.path.map((seg) => rewriteTerm(seg, aliases, locals)) };
  if (rule.key) rule.key = rewriteTerm(rule.key, aliases, locals);
  if (rule.value) rule.value = rewriteTerm(rule.value, aliases, locals);
  rule.body = rule.body.map((lit) => rewriteLiteral(lit, aliases, locals));
  if (rule.else) rewriteRule(rule.else, aliases);
}

/** resolveImports(program): the `imports` stage: the import errors, and each `input` alias resolved to its ref. */
export function resolveImports(program) {
  const parseErrors = program.modules.flatMap((mod) => (mod.imports ?? []).flatMap(importParseErrors));
  if (parseErrors.length > 0) throw compileErrors(parseErrors);
  const duplicates = duplicateErrors(program.modules);
  if (duplicates.length > 0) throw compileErrors(duplicates);
  for (const mod of program.modules) {
    // An alias of `_` binds nothing and clashes with nothing; give it a name no variable can hold, so the
    // `modules` stage's alias map does not read two of them (or one and a path ending in `_`) as a clash.
    (mod.imports ?? []).forEach((imp, idx) => { if (imp.alias === '_') imp.alias = `_$import${idx}`; });
    const aliases = new Map();
    for (const imp of mod.imports ?? []) {
      if (headOf(imp) !== 'input') continue;
      const name = importName(imp);
      if (name !== null && name !== 'input') aliases.set(name, imp.path);
    }
    if (aliases.size === 0) continue;
    for (const rule of mod.rules) rewriteRule(rule, aliases);
  }
}

defineStage('imports', resolveImports);
