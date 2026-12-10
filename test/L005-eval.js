import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import '../src/eval/eval.js';
import { evalArgs, dataAt } from '../src/eval/eval.js';
import { Context, Env } from '../src/core/env.js';
import { evaluate, match } from '../src/core/eval.js';
import { parseQuery } from '../src/parser/parser.js';
import { compileProgram } from '../src/core/compile.js';
import { parseJSON } from '../src/core/json.js';
import { defineBuiltin } from '../src/core/registry.js';
import { builtinError } from '../src/core/operands.js';

const make = (query) => {
  const program = compileProgram([], parseQuery(query));
  return [program.query[0].term, Env.of(new Context({ program, data: parseJSON('{"a":[false,2]}'), input: parseJSON('[10,20]') }))];
};
test('refs enumerate, exact indices differ between input and store', () => {
  const [term, env] = make('data.a[i]');
  assert.equal([...evaluate(term, env)].length, 2);
  assert.equal(dataAt(['a', '01'], env).text, '2');
  const [input, e] = make('input["1"]');
  assert.equal([...evaluate(input, e)].length, 0);
});
test('matching and args preserve environments', () => {
  const [term, env] = make('x');
  const e = [...match(term, false, env)][0];
  assert.equal([...evalArgs([term], e)][0][0][0], false);
  assert.equal(env.isBound('x'), false);
});
test('builtin output and deferred errors', () => {
  defineBuiltin('abs', { fn: ([v]) => v });
  defineBuiltin('ceil', { fn: () => { throw builtinError('ceil', 'test'); } });
  const [call, env] = make('abs(2, x)');
  assert.equal([...evaluate(call, env)][0][1].lookup('x').text, '2');
  const [bad, e] = make('ceil(2)');
  assert.deepEqual([...evaluate(bad, e)], []);
  assert.equal(e.ctx.builtinErrors[0].code, 'eval_builtin_error');
});
