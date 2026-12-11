// The public API (leaf L001-api, DESIGN.md "The public API"). rego({modules, data, input, query, strict}) answers
// what `opa eval --format json` answers for OPA v1.23.0: the result set as its canonical JSON text, or a thrown
// RegoError with OPA's code and message. One expression alone is evaluated as a term: its value is shown even
// when it is false, unless a variable in one of its refs fails it (then the row is dropped); several literals
// are a conjunction, and each expression is re-read under the final bindings, a call with an output argument
// showing true. In strict mode the first builtin error set aside is thrown after the rows are collected.

import './modules.js';
import { compileProgram } from './core/compile.js';
import { Context, Env } from './core/env.js';
import { evalBody, evaluate, first } from './core/eval.js';
import { InternalError } from './core/errors.js';
import { parseJSON } from './core/json.js';
import { holds } from './core/value.js';
import { callHasOutput, callIsSpecial } from './eval/eval.js';
import { parseModule, parseQuery, walkAst } from './parser/parser.js';
import { resultSet } from './result.js';

export { RegoError } from './core/errors.js';

/** Whether the term `term` shows true however its value falls: a call with an output argument, or a special. */
function showsTrue(term, env) {
  return term.kind === 'Call' && (callIsSpecial(term) || callHasOutput(term, env));
}

/** Whether a variable sits in one of the refs of `term` (a ref head other than data or input, or a ref segment). */
function hasVarInRef(term) {
  let found = false;
  walkAst(term, (node) => {
    if (node.kind !== 'Ref') return;
    if (node.head.kind === 'Var' && node.head.name !== 'data' && node.head.name !== 'input') found = true;
    for (const segment of node.path) {
      walkAst(segment, (inner) => {
        if (inner.kind === 'Var') found = true;
      });
    }
  });
  return found;
}

/** The value of the expression term `term` under `env`, re-read, or undefined when the term is undefined. */
function captureValue(term, env) {
  if (showsTrue(term, env)) return true;
  const pair = first(term, env);
  if (pair === undefined) return undefined;
  return pair[0];
}

/** The row of the body `body` under `env` with its `expressions`, its bindings omitted when none are bound. */
function makeRow(body, env, expressions) {
  const names = [];
  walkAst(body, (node) => {
    if (node.kind === 'Var' && !node.name.startsWith('_$') && !names.includes(node.name)) names.push(node.name);
  });
  const bindings = {};
  let hasBindings = false;
  for (const name of names) {
    const value = env.lookup(name);
    if (value !== undefined) {
      bindings[name] = value;
      hasBindings = true;
    }
  }
  return { expressions, bindings: hasBindings ? bindings : undefined };
}

/** The rows of the query of `program` under `ctx`. */
function collectRows(program, ctx) {
  const body = program.query;
  const rows = [];
  if (body.length === 1 && body[0].kind === 'Expr') {
    const literal = body[0];
    const term = literal.term;
    const varInRef = hasVarInRef(term);
    for (const [value, env] of evaluate(term, Env.of(ctx))) {
      if (!holds(value) && varInRef) continue;
      const shown = showsTrue(term, env) ? true : value;
      rows.push(makeRow(body, env, [{ text: literal.text, value: shown }]));
    }
    return rows;
  }
  for (const env of evalBody(body, Env.of(ctx))) {
    const expressions = [];
    let drop = false;
    for (const literal of body) {
      if (literal.kind !== 'Expr') continue;
      const captured = captureValue(literal.term, env);
      if (captured === undefined || !holds(captured)) {
        drop = true;
        break;
      }
      expressions.push({ text: literal.text, value: captured });
    }
    if (!drop) rows.push(makeRow(body, env, expressions));
  }
  return rows;
}

/** rego({modules, data, input, query, strict}): the canonical JSON text of the result set of `query`. */
export function rego(args) {
  const modules = args.modules ?? [];
  const query = args.query;
  if (typeof query !== 'string') throw new InternalError('rego: query is required');
  const parsedModules = modules.map((text, i) => parseModule(text, i));
  const parsedQuery = parseQuery(query);
  const program = compileProgram(parsedModules, parsedQuery);
  const data = args.data === undefined ? parseJSON('{}') : parseJSON(args.data);
  const input = args.input === undefined ? undefined : parseJSON(args.input);
  const ctx = new Context({ program, data, input, strict: args.strict === true });
  const rows = collectRows(program, ctx);
  if (ctx.strict && ctx.builtinErrors.length > 0) throw ctx.builtinErrors[0];
  return resultSet(rows);
}
