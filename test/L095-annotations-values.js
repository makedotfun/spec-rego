// L095-annotations: the values the `annotations` stage leaves on the program, read straight from the stage (the
// leaf that shows them, L096-metadata, builds on this one). The expected values are the OPA v1.23.0 binary's, as
// rego.metadata.rule() shows them: a schema path's names that are no string are written as OPA's Term.String
// writes them, and NaN and the infinities in custom or labels are numbers, not a fault (OPA keeps them as the
// numbers `NaN`, `+Inf`, `-Inf`, which it can never print), while in a schema definition, which goes through Go's
// JSON, they are the definition's fault.
//
// Below them: the rows the statements of a module stand on, and which error comes first in a program with a refused
// or a redeclared block and another error. Each case is the modules of a program and the query; the outcome is
// OPA's: the values of x, or the error (a rego_parse_error by its code alone, as DESIGN.md compares it).
//
// Last, METADATA blocks read as YAML the way go.yaml.in/yaml/v3 reads them (tabs, flow collections,
// escapes, document markers, directives, explicit keys, merge keys, tags, anchors, block scalars, timestamps). Each
// case is a module whose block stands above `p := 1`; its outcome is OPA's, as above.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { parseAnnotations } from '../src/compiler/annotations.js';
import { isNumber } from '../src/core/value.js';
import { parseModule } from '../src/parser/parser.js';

// The annotation of the one block of `yaml` (its lines without `# `), above `p := 1`.
function annotation(yaml) {
  const text = `package t\n\n# METADATA\n${yaml.map((line) => `# ${line}`).join('\n')}\np := 1\n`;
  const program = { modules: [parseModule(text, 0)] };
  parseAnnotations(program);
  return program.annotations.modules[0][0];
}

const pathOf = (yaml) => annotation(['schemas:', `- ${yaml}`]).schemas[0];

test('the names of a schema path that are no string', () => {
  assert.deepEqual(pathOf('input.x[_]: schema.x[_]'), { path: ['input', 'x', '_'], schema: ['schema', 'x', '_'], text: 'schema.x[_]' });
  assert.deepEqual(pathOf('input[_][_]: schema.y').path, ['input', '_', '_']);
  assert.deepEqual(pathOf('input[[1,_]]: schema.x').path, ['input', '[1, _]']);
  assert.deepEqual(pathOf('input[ [ 1 , "a" ] ]: schema.x').path, ['input', '[1, "a"]']);
  assert.deepEqual(pathOf('input[f( x,_ )]: schema.x').path, ['input', 'f(x, _)']);
  assert.deepEqual(pathOf('input[x == 1]: schema.x').path, ['input', 'equal(x, 1)']);
  assert.deepEqual(pathOf('input[1 + 2]: schema.x').path, ['input', 'plus(1, 2)']);
  assert.deepEqual(pathOf('input[-x]: schema.x').path, ['input', 'minus(0, x)']);
  assert.deepEqual(pathOf('input[x in y]: schema.x').path, ['input', 'internal.member_2(x, y)']);
  assert.deepEqual(pathOf('input[{2,1,_}]: schema.x').path, ['input', '{1, 2, _}']);
  assert.deepEqual(pathOf('input[{_, y, "a", 2, x.y, [1], [_]}]: schema.x').path, ['input', '{2, "a", _, y, x.y, [1], [_]}']);
  assert.deepEqual(pathOf('input[{1, "a", null, true, [1]}]: schema.x').path, ['input', '{null, true, 1, "a", [1]}']);
  assert.deepEqual(pathOf('input[x.if]: schema.x').path, ['input', 'x["if"]']);
  assert.deepEqual(pathOf('input[x["a b"].c]: schema.x').path, ['input', 'x["a b"].c']);
  assert.deepEqual(pathOf('input[x[1.0]]: schema.x').path, ['input', 'x[1.0]']);
  assert.deepEqual(pathOf('input[1.0]: schema[1]'), { path: ['input', '1.0'], schema: ['schema', '1'], text: 'schema[1]' });
  assert.deepEqual(pathOf('input["a.b"][true][null]: schema').path, ['input', 'a.b', 'true', 'null']);
});

test('NaN and the infinities', () => {
  const custom = annotation(['custom:', '  a: [1, .inf]', '  b: .nan', '  c: -.Inf']);
  assert.equal(custom.fault, null);
  const [[, a], [, b], [, c]] = custom.custom;
  assert.ok(isNumber(a[1]) && isNumber(b) && isNumber(c), 'numbers all the same');
  assert.equal(annotation(['labels:', '  x: .NaN']).fault, null);
  assert.equal(annotation(['schemas:', '- input: {a: .nan}']).fault, 'invalid schema annotation ast: interface conversion: json: unsupported value: NaN');
  assert.equal(annotation(['custom:', '  a: 1e400']).custom[0][1], '1e400', 'out of range: text');
});

const outcome = (modules, query = 'x = data.t.p') => {
  try {
    return JSON.stringify(JSON.parse(rego({ modules, query })).map((row) => row.bindings.x));
  } catch (error) {
    return error.code === 'rego_parse_error' ? error.code : `${error.code}: ${error.message}`;
  }
};

test("the row of the package is the parser's, whatever stands above it", () => {
  assert.equal(outcome(["\n# METADATA\n# title: P\npackage t\n"], "x = data.t"), "[{}]", "a block above the package after an empty line, no rule");
  assert.equal(outcome(["package t\n# METADATA\n# title: P\n"], "x = data.t"), "rego_parse_error", "a block below a package on row 1, no empty line");
  assert.equal(outcome(["# c\npackage t\n\n# METADATA\n# title: P\n"], "x = data.t"), "rego_parse_error", "a comment above, a block below with nothing under it");
  assert.equal(outcome(["# METADATA\n# title: P\npackage t\n\n# METADATA\n# title: Q\n"], "x = data.t"), "rego_parse_error", "a block above and one below with nothing under it");
  assert.equal(outcome(["# c\npackage t\n\nimport data.a\n\n# METADATA\n# title: P\n"], "x = data.t"), "rego_parse_error", "a block after the last import");
  assert.equal(outcome(["\n\n# c\npackage t\n# METADATA\n# title: P\nimport data.a\n\np := 1\n"]), "rego_parse_error", "a block above an import");
  assert.equal(outcome(["\n# METADATA\n# title: P\npackage t # c\n"], "x = data.t"), "[{}]", "a comment behind the package clause");
  assert.equal(outcome(["# METADATA\n# title: P\npackage\n  t\n\n# METADATA\n# title: Q\np := 1\n"]), "[1]", "the package on two rows");
  assert.equal(outcome(["\r\n# METADATA\r\n# title: P\r\npackage t\r\n"], "x = data.t"), "[{}]", "CRLF");
  assert.equal(outcome(["# METADATA\n# title: E\npackage t\n\n# title: E\np := 1\n\n# METADATA\n# scope: package\n# title: E\nq := 1\n"]), "rego_parse_error", "one comment above the package and below it");
});

test("a refused block comes before any compile error", () => {
  assert.equal(outcome(["package t\n\np if {\n\tsome x\n\ttrue\n}\n\n# METADATA\n# title: [\nq := 1\n"]), "rego_parse_error", "an unused variable");
  assert.equal(outcome(["package t\n\np if {\n\tx := 1\n\tx := 2\n}\n\n# METADATA\n# scope: package\nq := 1\n"]), "rego_parse_error", "a variable assigned twice");
  assert.equal(outcome(["package t\n\np := 1\n\np contains 2\n", "package t\n\n# METADATA\n# title: x\n"]), "rego_parse_error", "a rule and a set");
  assert.equal(outcome(["package t\n\nimport data.a.x\nimport data.b.x\n\n# METADATA\n# scope: nope\np := 1\n"]), "rego_parse_error", "an import error");
});

test("a redeclared block comes where OPA finds it", () => {
  assert.equal(outcome(["package t\n\nq := nofunc(1)\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:5", "before an undefined function");
  assert.equal(outcome(["package t\n\nq if q\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:5", "before recursion");
  assert.equal(outcome(["package t\n\nq := 1 + \"a\"\n", "package t\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_type_error: document annotation redeclared: module-1.rego:3", "before a type error of another module");
  assert.equal(outcome(["package t\n\nq := count(1)\n\nr := count(1, 2, 3)\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:7", "before a builtin's arguments");
  assert.equal(outcome(["package t\n\nq := 1\n\nq contains 2\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:7", "before a rule conflict");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"], "x := 1; x := 2"), "rego_type_error: document annotation redeclared: module-0.rego:3", "before an error of the query");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n\nq if {\n\tx := 1\n\tx := 2\n}\n"]), "rego_compile_error: var x assigned above", "after a variable assigned twice");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n\nq(count(x)) := 1\n"]), "rego_compile_error: rule arguments cannot contain calls", "after a call as an argument");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n\nq if {\n\tsome x\n\ttrue\n}\n"]), "rego_type_error: document annotation redeclared: module-0.rego:3", "before an unused variable below it");
  assert.equal(outcome(["package t\n\nq if {\n\tsome x\n\ttrue\n}\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_compile_error: declared var x unused", "after an unused variable above it");
  assert.equal(outcome(["package t\n\ninput := 1\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_compile_error: rules must not shadow input (use a different rule name)", "after a rule named input above it");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n\ninput := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:3", "before a rule named input below it");
  assert.equal(outcome(["package t\n\nimport data.a.x\nimport data.b.x\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_compile_error: import must not shadow import data.a.x", "after an import that shadows");
  assert.equal(outcome(["package t\n\nq if {\n\tx := 1\n\tx := 2\n}\n\n# METADATA\n# scope: document\np := 1\n\n# METADATA\n# scope: document\np := 1\n\ninput := 1\n"]), "rego_compile_error: var x assigned above", "by the places of what the locals are refused for");
});

test("what the fields take", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# authors: [\"\\u0085\"]\np := 1\n"]), "rego_parse_error", "an author of a next-line character alone");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors: [\"\\ufeff\"]\np := 1\n"]), "[1]", "an author of a byte order mark alone");
  assert.equal(outcome(["package t\n\n#\u0085METADATA\n# title: [\np := 1\n"]), "rego_parse_error", "an opening comment behind a next-line character");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - not input.x: schema.a\np := 1\n"]), "[1]", "a negated schema path");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input: schema.a with input as 1\np := 1\n"]), "[1]", "a schema with a modifier");
  assert.equal(outcome(["package t\n\n# METADATA\n# compile:\n#   unknowns: [input.x with input as 1]\n#   mask_rule: not data.t.m\np := 1\n"]), "[1]", "an unknown with a modifier, a negated mask rule");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - \"[1][0]\": schema.a\n# - f(1).a: schema.a\np := 1\n"]), "[1]", "a path from an array and one from a call");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - (input).x: schema.a\np := 1\n"]), "rego_parse_error", "a path from a ref in parentheses");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a0: &a0 [x, x, x, x, x, x, x, x, x]\n#   a1: &a1 [*a0, *a0, *a0, *a0, *a0, *a0, *a0, *a0, *a0]\n#   a2: &a2 [*a1, *a1, *a1, *a1, *a1, *a1, *a1, *a1, *a1]\n#   a3: &a3 [*a2, *a2, *a2, *a2, *a2, *a2, *a2, *a2, *a2]\n#   a4: &a4 [*a3, *a3, *a3, *a3, *a3, *a3, *a3, *a3, *a3]\n#   a5: &a5 [*a4, *a4, *a4, *a4, *a4, *a4, *a4, *a4, *a4]\n#   a6: &a6 [*a5, *a5, *a5, *a5, *a5, *a5, *a5, *a5, *a5]\n#   a7: &a7 [*a6, *a6, *a6, *a6, *a6, *a6, *a6, *a6, *a6]\n#   a8: &a8 [*a7, *a7, *a7, *a7, *a7, *a7, *a7, *a7, *a7]\n#   a9: &a9 [*a8, *a8, *a8, *a8, *a8, *a8, *a8, *a8, *a8]\n#   a10: &a10 [*a9, *a9, *a9, *a9, *a9, *a9, *a9, *a9, *a9]\n#   a11: &a11 [*a10, *a10, *a10, *a10, *a10, *a10, *a10, *a10, *a10]\n#   a12: &a12 [*a11, *a11, *a11, *a11, *a11, *a11, *a11, *a11, *a11]\np := 1\n"]), "rego_parse_error", "aliases that expand without end");
});

test("the YAML of a block: what go-yaml refuses and what it reads", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |\n#   \tx\np := 1\n"]), "rego_parse_error", "B9.000.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |\n#   x\n# \t\np := 1\n"]), "rego_parse_error", "B9.001.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# \t\n# description: D\np := 1\n"]), "rego_parse_error", "B9.002.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n#  \t\n# description: D\np := 1\n"]), "[1]", "B9.003.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\tb\"\np := 1\n"]), "[1]", "B9.004.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a\tb\np := 1\n"]), "[1]", "B9.005.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title:\ta\np := 1\n"]), "[1]", "B9.006.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: [? a]\np := 1\n"]), "rego_parse_error", "B9.007.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: [?]\np := 1\n"]), "rego_parse_error", "B9.008.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [? a]\np := 1\n"]), "[1]", "B9.009.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [?a]\np := 1\n"]), "[1]", "B9.010.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [|a]\np := 1\n"]), "rego_parse_error", "B9.011.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [>a]\np := 1\n"]), "rego_parse_error", "B9.012.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [%a]\np := 1\n"]), "rego_parse_error", "B9.013.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [@a]\np := 1\n"]), "rego_parse_error", "B9.014.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [`a]\np := 1\n"]), "rego_parse_error", "B9.015.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [- a]\np := 1\n"]), "rego_parse_error", "B9.016.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a?]\np := 1\n"]), "rego_parse_error", "B9.017.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [:a]\np := 1\n"]), "rego_parse_error", "B9.018.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [!!str]\np := 1\n"]), "rego_parse_error", "B9.019.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {: a}\np := 1\n"]), "rego_parse_error", "B9.020.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {a:}\np := 1\n"]), "[1]", "B9.021.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a:]\np := 1\n"]), "[1]", "B9.022.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a :]\np := 1\n"]), "[1]", "B9.023.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a: 1, b]\np := 1\n"]), "[1]", "B9.024.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {a, b: 1}\np := 1\n"]), "[1]", "B9.025.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [{a: 1}: 2]\np := 1\n"]), "rego_parse_error", "B9.026.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a, [b, c], {d: e}]\np := 1\n"]), "[1]", "B9.027.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a\n#     b]\np := 1\n"]), "[1]", "B9.028.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {\"a\":b}\np := 1\n"]), "[1]", "B9.029.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {a: [1,2],}\np := 1\n"]), "[1]", "B9.030.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [,]\np := 1\n"]), "rego_parse_error", "B9.031.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a,,b]\np := 1\n"]), "rego_parse_error", "B9.032.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\/b\"\np := 1\n"]), "rego_parse_error", "B9.033.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\'b\"\np := 1\n"]), "[1]", "B9.034.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\\n#\n#   b\"\np := 1\n"]), "[1]", "B9.035.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\x41\\u0042\\U00000043\"\np := 1\n"]), "[1]", "B9.036.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: 'it''s'\np := 1\n"]), "[1]", "B9.037.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\n#   b\n#\n#   c\"\np := 1\n"]), "[1]", "B9.038.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: 'a\n#\n#   b'\np := 1\n"]), "[1]", "B9.039.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- a\np := 1\n"]), "rego_parse_error", "B9.040.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- |\n#   a\np := 1\n"]), "rego_parse_error", "B9.041.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- [a]\np := 1\n"]), "rego_parse_error", "B9.042.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- title: T\np := 1\n"]), "rego_parse_error", "B9.043.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- T\np := 1\n"]), "rego_parse_error", "B9.044.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- #c\n# title: T\np := 1\n"]), "[1]", "B9.045.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- !!str\n#   a\np := 1\n"]), "rego_parse_error", "B9.046.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- &a\n#   title: T\np := 1\n"]), "[1]", "B9.047.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- !!map\n#   title: T\np := 1\n"]), "[1]", "B9.048.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- {title: T}\np := 1\n"]), "[1]", "B9.049.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# ---\n# title: T\n# ---\n# title: U\np := 1\n"]), "[1]", "B9.050.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# ...\n# x: : y\np := 1\n"]), "[1]", "B9.051.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# ---\np := 1\n"]), "[1]", "B9.052.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# ...\n# title: T\np := 1\n"]), "rego_parse_error", "B9.053.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# %TAG ! tag:x,2000:\n# ---\n# title: T\np := 1\n"]), "[1]", "B9.054.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# %YAML 1.2\np := 1\n"]), "[1]", "B9.055.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# %YAML 1.1\n# ---\n# title: T\np := 1\n"]), "[1]", "B9.056.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# %YAML 1.2\n# ---\n# title: T\np := 1\n"]), "rego_parse_error", "B9.057.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# %YAML 1.1\n# %YAML 1.1\n# ---\n# title: T\np := 1\n"]), "rego_parse_error", "B9.058.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# %FOO bar\n# ---\n# title: T\np := 1\n"]), "rego_parse_error", "B9.059.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# %TAG !e! tag:x,2000:\n# ---\n# title: !e!foo T\np := 1\n"]), "[1]", "B9.060.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !e!foo T\np := 1\n"]), "rego_parse_error", "B9.061.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   &a b: 1\np := 1\n"]), "[1]", "B9.062.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   !a b: 1\np := 1\n"]), "[1]", "B9.063.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   !!str a: 1\np := 1\n"]), "[1]", "B9.064.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: &x &y 1\np := 1\n"]), "rego_parse_error", "B9.065.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!str !!int 1\np := 1\n"]), "rego_parse_error", "B9.066.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: &a *a\np := 1\n"]), "rego_parse_error", "B9.067.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!timestamp 2000-01-01\np := 1\n"]), "[1]", "B9.068.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!int 1\np := 1\n"]), "[1]", "B9.069.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!int a\np := 1\n"]), "rego_parse_error", "B9.070.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? a\n#   : - 1\np := 1\n"]), "[1]", "B9.071.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? a\n#   : 1\np := 1\n"]), "[1]", "B9.072.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? - a\n#   : 1\np := 1\n"]), "rego_parse_error", "B9.073.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? a\np := 1\n"]), "[1]", "B9.074.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   <<: {a: 1}\n#   <<: {b: 2}\np := 1\n"]), "rego_parse_error", "B9.075.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   <<: [{a: 1}, {b: 2}]\n#   b: 3\np := 1\n"]), "[1]", "B9.076.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   <<: 1\np := 1\n"]), "rego_parse_error", "B9.077.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   x: &m {a: 1}\n#   y:\n#     <<: *m\n#     b: 2\np := 1\n"]), "[1]", "B9.078.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01T01:02:03+24:00\np := 1\n"]), "[1]", "B9.079.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01T01:02:03+23:59\np := 1\n"]), "[1]", "B9.080.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 0000-01-01\np := 1\n"]), "[1]", "B9.081.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01 01:02:03\np := 1\n"]), "[1]", "B9.082.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01t01:02:03.5Z\np := 1\n"]), "[1]", "B9.083.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!\np := 1\n"]), "rego_parse_error", "B9.084.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!\np := 1\n"]), "rego_parse_error", "B9.085.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |1\n#   a\n#   \np := 1\n"]), "[1]", "B9.086.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: >1\n#   a\n#   \np := 1\n"]), "[1]", "B9.087.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |-1\n#   a\n#   \np := 1\n"]), "[1]", "B9.088.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |1-\n#   a\n#   \np := 1\n"]), "[1]", "B9.089.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |+\n# #\n# #\np := 1\n"]), "[1]", "B9.090.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |+\n#\n#\np := 1\n"]), "[1]", "B9.091.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: >\n#  a\n#  b\n#\n#   c\n#  d\np := 1\n"]), "[1]", "B9.092.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |2\n#    a\n#   b\np := 1\n"]), "[1]", "B9.093.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |0\n#  a\np := 1\n"]), "rego_parse_error", "B9.094.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: | x\np := 1\n"]), "rego_parse_error", "B9.095.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input.a[0]: schema.x\np := 1\n"]), "[1]", "B9.096.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - data.p[0]: schema.x[0]\np := 1\n"]), "[1]", "B9.097.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input[\"a\"]: schema[\"x\"]\np := 1\n"]), "[1]", "B9.098.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input.a[true]: schema.x\np := 1\n"]), "[1]", "B9.099.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {b: {1: 2}}\np := 1\n"]), "[1]", "B9.100.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {c: 1, 2: 3}\np := 1\n"]), "rego_parse_error", "B9.101.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: [{1: 2}]\np := 1\n"]), "rego_parse_error", "B9.102.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {b: {1: {true: 2}}}\np := 1\n"]), "[1]", "B9.103.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {b: {1: 1e-7, 2: 1000000.0}}\np := 1\n"]), "[1]", "B9.104.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 1e-7\n#   b: 1000000.0\n#   c: -0.0\np := 1\n"]), "[1]", "B9.105.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# labels:\n#   a: {b: {~: 1}}\np := 1\n"]), "[1]", "B9.106.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input: {a: 1e-7, b: {1: 2}, c: 2000-01-01}\np := 1\n"]), "[1]", "B9.107.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input: {1: 2}\np := 1\n"]), "rego_parse_error", "B9.109.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!binary aGk=\np := 1\n"]), "[1]", "B9.110.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!binary \"aG k=\"\np := 1\n"]), "rego_parse_error", "B9.111.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 18446744073709551615\np := 1\n"]), "[1]", "B9.112.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 0b-11\n#   b: 0o17\n#   c: 0x_1F\n#   d: +12\n#   e: 1_000\np := 1\n"]), "[1]", "B9.113.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: .5\n#   b: -.5e3\n#   c: 1.\n#   d: 0.1e400\np := 1\n"]), "[1]", "B9.114.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T # c\n# description: D#x\np := 1\n"]), "[1]", "B9.115.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a #b\n#   c\np := 1\n"]), "rego_parse_error", "B9.116.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# organizations: [a, ~, 1]\np := 1\n"]), "[1]", "B9.117.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: on\np := 1\n"]), "[1]", "B9.118.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors:\n#   - {1: a}\np := 1\n"]), "rego_parse_error", "B9.119.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors:\n#   - name: a\n#     1: b\np := 1\n"]), "rego_parse_error", "B9.120.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n#   - {ref: \"http://a\", 2: x}\np := 1\n"]), "rego_parse_error", "B9.121.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: - a\np := 1\n"]), "rego_parse_error", "B9.122.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n# - a\np := 1\n"]), "rego_parse_error", "B9.123.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   - a\n#   - b\np := 1\n"]), "rego_parse_error", "B9.124.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a\n#   b: c\np := 1\n"]), "rego_parse_error", "B9.125.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title:\n#   - a\np := 1\n"]), "rego_parse_error", "B9.126.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a:\n#   - 1\n#   - 2\n#   b: 3\np := 1\n"]), "[1]", "B9.127.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: &c\n#   a: 1\n# labels: *c\np := 1\n"]), "[1]", "B9.128.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: *c\np := 1\n"]), "rego_parse_error", "B9.129.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: *x\np := 1\n"]), "rego_parse_error", "B9.130.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   \"a\n# b\": 1\np := 1\n"]), "rego_parse_error", "B9.131.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? |\n#     a\n#   : b\np := 1\n"]), "[1]", "B9.132.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: {a: [b, {c: d}], e: f}\np := 1\n"]), "[1]", "B9.133.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"\\u00e9\\x7f\"\np := 1\n"]), "[1]", "B9.134.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \u00e9t\u00e9\np := 1\n"]), "[1]", "B9.135.0");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\\tb\"\np := 1\n"]), "[1]", "B9.136.0");
});
