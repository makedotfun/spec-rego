// The public API (leaf L001-api, DESIGN.md "The public API"). rego({modules, data, input, query, strict}) answers
// what `opa eval --format json` answers for OPA v1.23.0: the result set as its canonical JSON text, or a thrown
// RegoError with OPA's code and message.

import './modules.js';
import { parseModule, parseQuery } from './parser/parser.js';
import { compileProgram } from './core/compile.js';
import { parseJSON } from './core/json.js';
import { Context, Env } from './core/env.js';
import { evalBody } from './core/eval.js';
import { resultSet } from './result.js';

export { RegoError } from './core/errors.js';

function variables(node, names = new Set()) {
  if (!node || typeof node !== 'object') return names;
  if (node.kind === 'Var' && !['data', 'input'].includes(node.name)) names.add(node.name);
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'fn' && key !== 'target') variables(value, names);
  }
  return names;
}

// rego({modules, data, input, query, strict}): the canonical JSON text of the result set of `query`.
export function rego({ modules = [], data = '{}', input, query, strict = false }) {
  const body = parseQuery(query);
  const allNames = [...variables(body)], names = allNames.filter((name) => !name.startsWith('_$'));
  const program = compileProgram(modules.map((text, i) => parseModule(text, i)), body);
  body.forEach((literal, i) => {
    literal.captureName = `$capture${i}`;
    literal.captureFalse = body.length === 1 && allNames.length === 0;
  });
  const ctx = new Context({ program, data: parseJSON(data), input: input === undefined ? undefined : parseJSON(input), strict });
  const rows = [];
  for (const env of evalBody(body, Env.of(ctx))) {
    const bindings = Object.fromEntries(names.filter((n) => env.isBound(n)).map((n) => [n, env.lookup(n)]));
    const expressions = body.map((literal) => ({ text: literal.text,
      value: env.isBound(literal.captureName) ? env.lookup(literal.captureName) : true }));
    rows.push({ bindings, expressions });
  }
  if (strict && ctx.builtinErrors.length) throw ctx.builtinErrors[0];
  return resultSet(rows);
}
