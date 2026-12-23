// L095-annotations: METADATA blocks through rego(): valid blocks compile,
// malformed ones are a rego_parse_error, duplicates a rego_compile_error.
import assert from 'node:assert';
import { rego } from '../src/index.js';

const run = (module) => rego({ modules: [module], query: 'data.t.p = x', strict: false });
const codeOf = (module) => {
  try {
    run(module);
  } catch (e) {
    return e.code;
  }
  return null;
};

assert.match(run('# METADATA\n# description: suite\npackage t\np := 1\n'), /"x":1/);
assert.match(run('package t\n# METADATA\n# title: T\n# authors:\n# - A\np := 1\n'), /"x":1/);
assert.equal(codeOf('package t\n# METADATA\n# scope: bogus\np := 1\n'), 'rego_parse_error');
assert.equal(codeOf('package t\n# METADATA\n# bogus: 1\np := 1\n'), 'rego_parse_error');
assert.equal(codeOf('package t\n# METADATA\np := 1\n'), 'rego_parse_error');
assert.match(run('package t\n  # METADATA\n  # scope: bogus\np := 1\n'), /"x":1/);
