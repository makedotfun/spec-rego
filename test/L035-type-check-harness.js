// L035-type-check: the type checker over the catalogue's declarations and the rules' inferred types,
// and the functions stage's undefined-function check. Cases are driven by OPA v1.23.0 (`opa check` /
// `opa eval --format json`): each case is the first error OPA reports (code + message), or the result
// text for a valid program. `data` is a JSON string, as `rego()` requires.

// Shared helpers for the L035-type-check tests: `err` runs `rego()` (compile + eval), `compileErr`
// compiles only (for builtins an unlanded leaf owns, which type-check but throw at eval).

import assert from 'node:assert/strict';
import { rego } from '../src/index.js';

export { rego };
import { compileProgram } from '../src/core/compile.js';
import { parseModule, parseQuery } from '../src/parser/parser.js';

export const TYPE = 'rego_type_error';
export const COMPILE = 'rego_compile_error';

export function err(modules, query, data = '{}', input = undefined) {
  try {
    rego({ modules, data, input, query });
    return null;
  } catch (e) {
    return { code: e.code, message: e.message };
  }
}

export function isErr(modules, query, code, message, data = '{}') {
  assert.deepEqual(err(modules, query, data), { code, message });
}

export function compileErr(modules, query) {
  try {
    compileProgram(modules.map((src, i) => parseModule(src, i)), parseQuery(query));
    return null;
  } catch (e) {
    return { code: e.code, message: e.message };
  }
}
