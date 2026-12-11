// The public API (leaf L001-api, DESIGN.md "The public API"). rego({modules, data, input, query, strict}) answers
// what `opa eval --format json` answers for OPA v1.23.0: the result set as its canonical JSON text, or a thrown
// RegoError with OPA's code and message. The pipeline is parseModule per module, parseQuery, compileProgram, then
// parseJSON(data/input), evalBody over the query, and resultSet over the rows the capture rewrite (src/api/capture.js)
// builds. An empty query is a compile error after the modules compile; an undefined query is `[]`. Strict mode throws
// the first builtin error set aside during evaluation, after the query.

import './modules.js';
import { compileProgram } from './core/compile.js';
import { Context, Env } from './core/env.js';
import { CODES, regoError } from './core/errors.js';
import { evalBody, evaluate } from './core/eval.js';
import { parseJSON } from './core/json.js';
import { EMPTY_OBJECT } from './core/value.js';
import { parseModule, parseQuery } from './parser/parser.js';
import { resultSet } from './result.js';
import { buildRow, iteration } from './api/capture.js';

export { RegoError } from './core/errors.js';

// The bindings a row shows: the env's names except generated ones (`_$<n>` wildcards, `__local` captures).
function rowBindings(env) {
  const bindings = {};
  for (const name of env.names()) {
    if (name.startsWith('_$') || name.startsWith('__local')) continue;
    bindings[name] = env.lookup(name);
  }
  return bindings;
}

// The rows of a lone expression read directly (its value shows even when `false`).
function* singleRows(lit, env) {
  for (const [value, e] of evaluate(lit.term, env)) {
    const row = { expressions: [{ text: lit.text, value }] };
    const bindings = rowBindings(e);
    if (Object.keys(bindings).length > 0) row.bindings = bindings;
    yield row;
  }
}

// The rows of a body evaluated as a whole, each built by the capture rewrite.
function* bodyRows(body, env, checkCapture) {
  for (const e of evalBody(body, env)) {
    const row = buildRow(body, e, checkCapture);
    if (row !== null) yield row;
  }
}

// rego({modules, data, input, query, strict}): the canonical JSON text of the result set of `query`.
export function rego({ modules = [], data, input, query, strict = false }) {
  const parsedModules = modules.map((text, i) => parseModule(text, i));
  const body = parseQuery(query);
  const program = compileProgram(parsedModules, body);
  if (body.length === 0) throw regoError(CODES.compile, 'empty query cannot be compiled');
  const baseData = data === undefined ? EMPTY_OBJECT : parseJSON(data);
  const inputValue = input === undefined ? undefined : parseJSON(input);
  const ctx = new Context({ program, data: baseData, input: inputValue, strict });
  const env = Env.of(ctx);
  const checkCapture = body.length > 1 || iteration(body);
  const rows = [];
  if (!checkCapture && body.length === 1) {
    // A lone expression with no iteration: its value shows even when `false`, so the term is read directly
    // rather than through evalBody's holds check (an `=`/`:=`, negated or `with` literal goes through evalBody,
    // whose stub throws not-implemented for those leaves).
    const lit = body[0];
    if (lit.kind === 'Expr' && !lit.negated && lit.with.length === 0) {
      for (const row of singleRows(lit, env)) rows.push(row);
    } else {
      for (const row of bodyRows(body, env, checkCapture)) rows.push(row);
    }
  } else {
    for (const row of bodyRows(body, env, checkCapture)) rows.push(row);
  }
  if (strict && ctx.builtinErrors.length > 0) throw ctx.builtinErrors[0];
  return resultSet(rows);
}
