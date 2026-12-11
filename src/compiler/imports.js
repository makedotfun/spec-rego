// L016-imports: Imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports (`rego.v1`,
// `future.keywords.*`), their compile errors. Its row is in DESIGN.md "Leaves". The stage runs first, before the
// modules stage, because OPA v1.23.0 parses the imports before it compiles anything: a bad import is a
// `rego_parse_error`, a repeated import name a `rego_compile_error`, and only then are the input imports' aliases
// resolved to their refs (the data imports are the modules stage's, L004, which runs after this one and resolves
// them the same way, through the same resolver). The no-op imports resolve to nothing: `rego.v1` and
// `future.keywords.*` only enable words the parser already recorded, and an import of one is never unused.

import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { KEYWORDS } from '../core/syntax.js';
import { compareStrings } from '../core/value.js';
import { resolveRule } from './modules/resolve.js';

/** The words `import future.keywords.<word>` may name in Rego v1 (OPA v1.23.0's parser: the v0 future keywords plus
 *  the v1 ones; its error lists them sorted: `[and contains every if in not or]`). */
const FUTURE_KEYWORDS = new Set(['and', 'contains', 'every', 'if', 'in', 'not', 'or']);
const KEYWORD_SET = new Set(KEYWORDS);
const RESERVED_NAMES = new Set(['data', 'input']);
const VAR_COMPATIBLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function headName(imp) {
  return imp.path.head.name;
}

function segments(imp) {
  return imp.path.path;
}

function isStringSegment(seg) {
  return seg.kind === 'Scalar' && typeof seg.value === 'string';
}

/** OPA's `ValueName` of a term, for the "unexpected … token: expecting string" parse error. */
function valueNameOf(seg) {
  switch (seg.kind) {
    case 'Scalar':
      if (typeof seg.value === 'string') return 'string';
      if (typeof seg.value === 'boolean') return 'boolean';
      if (seg.value === null) return 'null';
      return 'number';
    case 'Var':
      return 'var';
    case 'Ref':
      return 'ref';
    case 'ArrayTerm':
      return 'array';
    case 'ObjectTerm':
      return 'object';
    case 'SetTerm':
      return 'set';
    case 'Call':
      return 'call';
    default:
      return 'term';
  }
}

/** Go's `strconv.Quote` of a string, as OPA prints one in a ref: the escapes for quote, backslash and the control
 *  characters, `\x` for the rest below space. */
function goQuote(value) {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code === 7) out += '\\a';
    else if (code === 8) out += '\\b';
    else if (code === 12) out += '\\f';
    else if (code === 11) out += '\\v';
    else if (code < 32 || code === 127) out += `\\x${code.toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return `${out}"`;
}

/** A string segment as OPA's ref printer writes it: dotted when it reads as a variable name that is no keyword,
 *  bracketed otherwise, quoted in full only when it holds a control character or a backslash. */
function segmentText(value) {
  if (VAR_COMPATIBLE.test(value) && !KEYWORD_SET.has(value)) return `.${value}`;
  if (/[\u0000-\u001f\\]/.test(value)) return `[${goQuote(value)}]`;
  return `["${value}"]`;
}

/** The canonical text of an import's path, OPA's `Ref.String()`: the head, then each string segment. */
function refText(head, segs) {
  let out = head;
  for (const seg of segs) out += segmentText(seg.value);
  return out;
}

/** OPA's `Import.Name()`: the alias, else the bare head, else the last segment. */
function importName(imp) {
  if (imp.alias !== null) return imp.alias;
  const segs = segments(imp);
  if (segs.length === 0) return headName(imp);
  return segs[segs.length - 1].value;
}

/** OPA's `Import.String()`: `import <path>` with ` as <alias>` when one is given. */
function importText(imp) {
  const text = `import ${refText(headName(imp), segments(imp))}`;
  return imp.alias === null ? text : `${text} as ${imp.alias}`;
}

// ---- the parse errors: OPA's parser reads each import in turn and stops at the first it refuses. ----

function checkFutureImport(imp) {
  const segs = segments(imp);
  if (segs.length === 0 || segs[0].value !== 'keywords') {
    throw regoError(CODES.parse, 'invalid import, must be `future.keywords`');
  }
  if (imp.alias !== null) throw regoError(CODES.parse, '`future` imports cannot be aliased');
  if (segs.length === 2 && !FUTURE_KEYWORDS.has(segs[1].value)) {
    throw regoError(CODES.parse, 'unexpected keyword, must be one of [and contains every if in not or]');
  }
}

function checkRegoImport(imp) {
  const text = refText(headName(imp), segments(imp));
  if (text !== 'rego.v1' && text !== 'rego.v2') {
    throw regoError(CODES.parse, `invalid import \`${text}\`, must be one of: \`rego.v1\`, \`rego.v2\``);
  }
  if (imp.alias !== null) throw regoError(CODES.parse, '`rego` imports cannot be aliased');
}

/** The parse errors of one import, in OPA's parser order: the path's segments, the alias, the keyword at the
 *  path's end, then the `future` or `rego` import's own shape. */
function checkImportParse(imp) {
  for (const seg of segments(imp)) {
    if (!isStringSegment(seg)) {
      throw regoError(CODES.parse, `unexpected ${valueNameOf(seg)} token: expecting string`);
    }
  }
  if (imp.alias !== null && RESERVED_NAMES.has(imp.alias)) {
    throw regoError(CODES.parse, `unexpected import alias, must not be a reserved name, got: ${imp.alias}`);
  }
  const head = headName(imp);
  const segs = segments(imp);
  if (imp.alias === null && head !== 'future' && segs.length > 0) {
    const last = segs[segs.length - 1].value;
    if (KEYWORD_SET.has(last)) {
      throw regoError(CODES.parse, `unexpected import path, must not end with a keyword, got: ${last} (hint: import a different path or use an alias)`);
    }
  }
  if (head === 'future') checkFutureImport(imp);
  if (head === 'rego') checkRegoImport(imp);
}

// ---- the duplicate-import compile error: OPA's `checkDuplicateImports`, one module at a time. ----

function checkDuplicateImports(program) {
  const ordered = program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name));
  const errors = [];
  for (const { mod } of ordered) {
    const seen = new Map();
    for (const imp of mod.imports ?? []) {
      const name = importName(imp);
      const first = seen.get(name);
      if (first !== undefined) {
        errors.push({ code: CODES.compile, message: `import must not shadow ${importText(first)}` });
      } else {
        seen.set(name, imp);
      }
    }
  }
  if (errors.length > 0) throw compileErrors(errors);
}

// ---- the rewrite: every input import's alias resolved to its ref. ----

/** OPA's parser gives every `_` its own name (`$0`, `$1`, …), so two imports aliased `_` never collide; the
 *  local parser renames a `_` in a term that way but leaves an import's alias as `_`. Rename each wildcard alias
 *  here, before any check reads it, so the duplicate check and the modules stage (which reads the same aliases)
 *  see the distinct names OPA's do. `$` cannot be written in a source name, so a renamed alias is never used. */
function renameWildcardAliases(program) {
  for (const mod of program.modules) {
    let n = 0;
    for (const imp of mod.imports ?? []) {
      if (imp.alias === '_') {
        imp.alias = `$${n}`;
        n += 1;
      }
    }
  }
}

/** The resolver's alias entry for an input import: its path ref, as the modules stage builds one for a data
 *  import. The resolver reads only `aliases`, `locals` and `pkgRules` (kept empty, so no rule name is rewritten)
 *  and resolves call targets against a lookup that answers nothing (the modules stage, with the tree, resolves
 *  them again); the rewrite of a name is the same either way. */
function rewriteInputAliases(program) {
  for (const mod of program.modules) {
    const aliases = new Map();
    for (const imp of mod.imports ?? []) {
      if (headName(imp) !== 'input') continue;
      aliases.set(importName(imp), { ref: imp.path, text: imp.text });
    }
    if (aliases.size === 0) continue;
    const ctx = {
      tree: null,
      lookupNode: () => undefined,
      pkgScalars: [],
      pkgRules: new Set(),
      locals: new Set(),
      aliases,
    };
    for (const rule of mod.rules) resolveRule(rule, ctx);
  }
}

// resolveImports(program): the `imports` stage: every alias resolved to its ref, the import errors.
export function resolveImports(program) {
  renameWildcardAliases(program);
  for (const mod of program.modules) {
    for (const imp of mod.imports ?? []) checkImportParse(imp);
  }
  checkDuplicateImports(program);
  rewriteInputAliases(program);
}

defineStage('imports', resolveImports);
