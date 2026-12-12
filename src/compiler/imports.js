// L016-imports: imports (DESIGN.md "Compile stages"): `import data.…` and `import input.…`, with and without
// `as`, the no-op imports (`rego.v1`, `future.keywords.*`), their compile errors. Name resolution itself is the
// modules stage's; this stage validates every import before it.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';

const FUTURE_KEYWORDS = new Set(['in', 'every', 'some', 'and', 'or', 'not']);

function importError(imp) {
  const head = imp.path.head.name;
  const segs = imp.path.path.map((s) => s.value);
  if (head === 'data' || head === 'input') return null;
  if (head === 'rego' && (segs.join('.') === 'v1' || segs.join('.') === 'v2')) return null;
  if (head === 'future' && segs[0] === 'keywords' && (segs.length === 1 || FUTURE_KEYWORDS.has(segs[1]))) return null;
  return { code: CODES.compile, message: `invalid import: ${imp.text.replace(/^import\s+/, '')}` };
}

function boundName(imp) {
  const head = imp.path.head.name;
  if (head !== 'data' && head !== 'input') return null;
  if (imp.alias !== null) return imp.alias;
  const last = imp.path.path[imp.path.path.length - 1];
  return last === undefined ? head : last.value;
}

/** resolveImports(program): the `imports` stage. */
export function resolveImports(program) {
  const errors = [];
  for (const mod of program.modules) {
    const names = new Map();
    for (const imp of mod.imports) {
      const err = importError(imp);
      if (err !== null) errors.push(err);
      const name = boundName(imp);
      if (typeof name === 'string') {
        if (names.has(name)) {
          errors.push({ code: CODES.compile, message: `import must not shadow import: ${name}` });
        }
        names.set(name, imp);
      }
    }
    const ruleNames = new Set(mod.rules.map((r) => r.ref.head.name));
    for (const name of names.keys()) {
      if (ruleNames.has(name)) {
        errors.push({ code: CODES.compile, message: `import must not shadow rule: ${name}` });
      }
    }
  }
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('imports', resolveImports);
