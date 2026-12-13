// The public API (leaf L001-api, DESIGN.md "The public API"). rego({modules, data, input, query, strict}) answers
// what `opa eval --format json` answers for OPA v1.23.0: the result set as its canonical JSON text, or a thrown
// RegoError with OPA's code and message. A query's one expression shows its value, `false` included, when nothing
// iterates; with more expressions, or a variable in a ref, a captured `false` fails its row. In strict mode a
// builtin's error, set aside during evaluation, is the whole query's answer: the first error set aside.

import './modules.js';
import { compileProgram } from './core/compile.js';
import { InternalError } from './core/errors.js';
import { Context, Env } from './core/env.js';
import { evalBody, evaluate, first } from './core/eval.js';
import { JsonSyntaxError, parseJSON } from './core/json.js';
import { parseModule, parseQuery } from './parser/parser.js';
import { resultSet } from './result.js';
import { EMPTY_OBJECT, holds } from './core/value.js';

export { RegoError } from './core/errors.js';

/** The named variables a query binds: Var names, never `data`, `input`, or a wildcard `_$<n>`. */
function collectQueryVars(node, names) {
  if (Array.isArray(node)) {
    for (const literal of node) collectQueryVars(literal, names);
    return names;
  }
  if (node.kind === 'Expr') {
    collectTermVars(node.term, names);
    for (const w of node.with) {
      collectTermVars(w.target, names);
      collectTermVars(w.value, names);
    }
    return names;
  }
  if (node.kind === 'Some') {
    for (const v of node.vars) collectTermVars(v, names);
    return names;
  }
  if (node.kind === 'SomeIn' || node.kind === 'Every') {
    if (node.key !== null) collectTermVars(node.key, names);
    collectTermVars(node.value, names);
    collectTermVars(node.domain, names);
    if (node.kind === 'Every') collectQueryVars(node.body, names);
    return names;
  }
  if (node.kind === 'And' || node.kind === 'Or') {
    collectQueryVars(node.left, names);
    collectQueryVars(node.right, names);
  }
  return names;
}

/** A Var's name, when it is a variable the query names (never `data`, `input`, or a wildcard). */
function addVarName(term, names) {
  if (term.name !== 'data' && term.name !== 'input' && !/^_\$\d+$/.test(term.name)) names.add(term.name);
}

/** The named variables a term holds. */
function collectTermVars(term, names) {
  switch (term.kind) {
    case 'Var':
      addVarName(term, names);
      break;
    case 'Ref':
      collectTermVars(term.head, names);
      for (const s of term.path) collectTermVars(s, names);
      break;
    case 'Call':
      collectTermVars(term.fn, names);
      for (const a of term.args) collectTermVars(a, names);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) collectTermVars(item, names);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        collectTermVars(k, names);
        collectTermVars(v, names);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      collectTermVars(term.term, names);
      collectQueryVars(term.body, names);
      break;
    case 'ObjectCompr':
      collectTermVars(term.key, names);
      collectTermVars(term.value, names);
      collectQueryVars(term.body, names);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') collectTermVars(part, names);
      break;
    default:
      break;
  }
  return names;
}

/** One row: the expressions' texts and values, and the bound named variables (left out when none). */
function makeRow(literals, values, varNames, env) {
  const expressions = literals.map((literal, i) => ({ text: literal.text, value: values[i] }));
  const bindings = {};
  for (const name of varNames) if (env.isBound(name)) bindings[name] = env.lookup(name);
  const row = { expressions };
  if (Object.keys(bindings).length > 0) row.bindings = bindings;
  return row;
}

/** The rows of the compiled program's query under `env`. */
function collectRows(program, env) {
  const body = program.query;
  const exprs = body.filter((literal) => literal.kind === 'Expr');
  const varNames = [...collectQueryVars(body, new Set())];
  // A plain single expression shows its value, `false` included, when
  // nothing iterates. A literal with `with` or negation goes through the
  // general path, so its own evaluator answers (not implemented here).
  if (body.length === 1 && body[0].kind === 'Expr' && body[0].with.length === 0 && !body[0].negated) {
    const rows = [];
    for (const [value, e] of evaluate(body[0].term, env)) {
      if (holds(value) || e.names().length === 0) rows.push(makeRow(exprs, [value], varNames, e));
    }
    return rows;
  }
  const rows = [];
  for (const e of evalBody(body, env)) {
    const values = [];
    let defined = true;
    for (const literal of exprs) {
      const pair = first(literal.term, e);
      if (pair === undefined) {
        defined = false;
        break;
      }
      values.push(pair[0]);
    }
    if (defined) rows.push(makeRow(exprs, values, varNames, e));
  }
  return rows;
}

/** The JSON text of a document, or the InternalError of bad text (never OPA's answer). */
function readDocument(text, fallback) {
  if (text === undefined) return fallback;
  try {
    return parseJSON(text);
  } catch (err) {
    if (err instanceof JsonSyntaxError) throw new InternalError(`bad JSON document: ${err.message}`);
    throw err;
  }
}

// rego({modules, data, input, query, strict}): the canonical JSON text of the result set of `query`.
export function rego({ modules: moduleTexts = [], data: dataText, input: inputText, query: queryText, strict = false }) {
  if (typeof queryText !== 'string') throw new InternalError('a query is required');
  const modules = (moduleTexts ?? []).map((text, i) => parseModule(text, i));
  const query = parseQuery(queryText);
  const program = compileProgram(modules, query);
  const data = readDocument(dataText, EMPTY_OBJECT);
  const input = readDocument(inputText, undefined);
  const ctx = new Context({ program, data, input, strict: strict === true });
  const rows = collectRows(program, Env.of(ctx));
  if (strict === true && ctx.builtinErrors.length > 0) throw ctx.builtinErrors[0];
  return resultSet(rows);
}
