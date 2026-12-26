// L096-metadata: the values of METADATA blocks as rego.metadata.rule() gives them: YAML read as go-yaml reads it,
// the values made as OPA's toTerm makes them (a float as Go writes it, a map with keys of any type written as JSON
// and read back, a timestamp Go cannot write a rego_compile_error), paths of non-string keys as text, and the
// undefined-ref error of a ref into a call's value. Each outcome is what `data.t.p = x` gives, OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The result set's text as rego() gives it (numbers as written), or the error.
const outcome = (modules, query = 'data.t.p = x') => {
  try {
    return rego({ modules, query });
  } catch (error) {
    return error.code === 'rego_parse_error' ? error.code : `${error.code}: ${error.message}`;
  }
};

// The values of x, or the error.
const values = (modules, query = 'x = data.t.p') => {
  try {
    return JSON.stringify(JSON.parse(rego({ modules, query })).map((row) => row.bindings.x));
  } catch (error) {
    return `${error.code}: ${error.message}`;
  }
};

test("rego.metadata.rule() of YAML values", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |\n#   \tx\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.000.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |\n#   x\n# \t\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.001.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# \t\n# description: D\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.002.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n#  \t\n# description: D\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"description\":\"D\",\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.003.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\tb\"\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a\\tb\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.004.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a\tb\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a\\tb\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.005.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title:\ta\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.006.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: [? a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.007.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: [?]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.008.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [? a]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":[{\"a\":null}]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.009.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [?a]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":[{\"a\":null}]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.010.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [|a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.011.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [>a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.012.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [%a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.013.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [@a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.014.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [`a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.015.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [- a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.016.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a?]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.017.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [:a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.018.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [!!str]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.019.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {: a}\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.020.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {a:}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":{\"a:\":null}},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.021.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a:]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":[\"a:\"]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.022.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a :]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":[\"a :\"]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.023.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a: 1, b]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":[{\"a\":1},\"b\"]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.024.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {a, b: 1}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":{\"a\":null,\"b\":1}},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.025.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [{a: 1}: 2]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.026.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a, [b, c], {d: e}]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":[\"a\",[\"b\",\"c\"],{\"d\":\"e\"}]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.027.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a\n#     b]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":[\"a b\"]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.028.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {\"a\":b}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":{\"a\":\"b\"}},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.029.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: {a: [1,2],}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"k\":{\"a\":[1,2]}},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.030.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [,]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.031.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: [a,,b]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.032.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\/b\"\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.033.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\'b\"\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a'b\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.034.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\\n#\n#   b\"\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a\\nb\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.035.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\x41\\u0042\\U00000043\"\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"aABC\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.036.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: 'it''s'\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"it's\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.037.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\n#   b\n#\n#   c\"\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a b\\nc\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.038.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: 'a\n#\n#   b'\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a\\nb\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.039.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.040.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- |\n#   a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.041.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- [a]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.042.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- title: T\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.043.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- T\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.044.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- #c\n# title: T\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.045.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- !!str\n#   a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.046.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- &a\n#   title: T\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.047.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- !!map\n#   title: T\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.048.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# --- {title: T}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.049.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# ---\n# title: T\n# ---\n# title: U\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.050.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# ...\n# x: : y\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.051.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# ---\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.052.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# ...\n# title: T\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.053.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# %TAG ! tag:x,2000:\n# ---\n# title: T\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.054.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# %YAML 1.2\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.055.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# %YAML 1.1\n# ---\n# title: T\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.056.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# %YAML 1.2\n# ---\n# title: T\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.057.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# %YAML 1.1\n# %YAML 1.1\n# ---\n# title: T\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.058.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# %FOO bar\n# ---\n# title: T\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.059.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# %TAG !e! tag:x,2000:\n# ---\n# title: !e!foo T\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.060.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !e!foo T\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.061.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   &a b: 1\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"b\":1},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.062.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   !a b: 1\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"b\":1},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.063.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   !!str a: 1\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":1},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.064.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: &x &y 1\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.065.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!str !!int 1\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.066.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: &a *a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.067.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!timestamp 2000-01-01\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"2000-01-01\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.068.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!int 1\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"1\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.069.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!int a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.070.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? a\n#   : - 1\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":[1]},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.071.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? a\n#   : 1\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":1},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.072.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? - a\n#   : 1\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.073.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? a\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":null},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.074.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   <<: {a: 1}\n#   <<: {b: 2}\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.075.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   <<: [{a: 1}, {b: 2}]\n#   b: 3\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":1,\"b\":3},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.076.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   <<: 1\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.077.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   x: &m {a: 1}\n#   y:\n#     <<: *m\n#     b: 2\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"x\":{\"a\":1},\"y\":{\"a\":1,\"b\":2}},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.078.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01T01:02:03+24:00\np := rego.metadata.rule()\n"]), "rego_compile_error: invalid custom annotation ast: interface conversion: json: error calling MarshalJSON for type *time.Time: timezone hour outside of range [0,23]", "B9.079.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01T01:02:03+23:59\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":\"2000-01-01T01:02:03+23:59\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.080.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 0000-01-01\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":\"0000-01-01T00:00:00Z\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.081.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01 01:02:03\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":\"2000-01-01T01:02:03Z\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.082.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2000-01-01t01:02:03.5Z\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":\"2000-01-01T01:02:03.5Z\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.083.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.084.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.085.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |1\n#   a\n#   \np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\" a\\n \\n\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.086.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: >1\n#   a\n#   \np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\" a\\n \\n\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.087.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |-1\n#   a\n#   \np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\" a\\n \"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.088.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |1-\n#   a\n#   \np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\" a\\n \"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.089.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |+\n# #\n# #\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.090.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |+\n#\n#\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"\\n\\n\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.091.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: >\n#  a\n#  b\n#\n#   c\n#  d\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a b\\n\\n c\\nd\\n\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.092.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |2\n#    a\n#   b\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\" a\\nb\\n\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.093.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: |0\n#  a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.094.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: | x\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.095.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input.a[0]: schema.x\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"schemas\":[{\"path\":[\"input\",\"a\",\"0\"],\"schema\":[\"schema\",\"x\"]}],\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.096.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - data.p[0]: schema.x[0]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"schemas\":[{\"path\":[\"data\",\"p\",\"0\"],\"schema\":[\"schema\",\"x\",\"0\"]}],\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.097.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input[\"a\"]: schema[\"x\"]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"schemas\":[{\"path\":[\"input\",\"a\"],\"schema\":[\"schema\",\"x\"]}],\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.098.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input.a[true]: schema.x\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"schemas\":[{\"path\":[\"input\",\"a\",\"true\"],\"schema\":[\"schema\",\"x\"]}],\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.099.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {b: {1: 2}}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":{\"b\":{\"1\":2}}},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.100.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {c: 1, 2: 3}\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.101.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: [{1: 2}]\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.102.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {b: {1: {true: 2}}}\np := rego.metadata.rule()\n"]), "rego_compile_error: invalid custom annotation ast: interface conversion: json: unsupported value: jsontext: object member name must be a string within \"/1\" after offset 7", "B9.103.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: {b: {1: 1e-7, 2: 1000000.0}}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":{\"b\":{\"1\":1e-7,\"2\":1000000}}},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.104.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 1e-7\n#   b: 1000000.0\n#   c: -0.0\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":1e-07,\"b\":1e+06,\"c\":-0},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.105.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# labels:\n#   a: {b: {~: 1}}\np := rego.metadata.rule()\n"]), "rego_compile_error: invalid labels annotation ast: interface conversion: json: unsupported value: jsontext: object member name must be a string after offset 2", "B9.106.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input: {a: 1e-7, b: {1: 2}, c: 2000-01-01}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"schemas\":[{\"definition\":{\"a\":1e-7,\"b\":{\"1\":2},\"c\":\"2000-01-01T00:00:00Z\"},\"path\":[\"input\"]}],\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.107.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n#   - input: {1: 2}\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.109.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!binary aGk=\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":\"hi\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.110.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: !!binary \"aG k=\"\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.111.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 18446744073709551615\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":-1},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.112.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 0b-11\n#   b: 0o17\n#   c: 0x_1F\n#   d: +12\n#   e: 1_000\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":-3,\"b\":15,\"c\":31,\"d\":12,\"e\":1000},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.113.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: .5\n#   b: -.5e3\n#   c: 1.\n#   d: 0.1e400\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":0.5,\"b\":-500,\"c\":1,\"d\":\"0.1e400\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.114.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T # c\n# description: D#x\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"description\":\"D#x\",\"scope\":\"rule\",\"title\":\"T\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.115.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a #b\n#   c\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.116.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# organizations: [a, ~, 1]\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"organizations\":[\"a\",\"1\"],\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.117.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: on\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.118.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors:\n#   - {1: a}\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.119.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors:\n#   - name: a\n#     1: b\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.120.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n#   - {ref: \"http://a\", 2: x}\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.121.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   k: - a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.122.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n# - a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.123.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   - a\n#   - b\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.124.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a\n#   b: c\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.125.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title:\n#   - a\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.126.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a:\n#   - 1\n#   - 2\n#   b: 3\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":[1,2],\"b\":3},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.127.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: &c\n#   a: 1\n# labels: *c\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":1},\"labels\":{\"a\":1},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.128.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: *c\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.129.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: *x\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.130.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   \"a\n# b\": 1\np := rego.metadata.rule()\n"]), "rego_parse_error", "B9.131.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   ? |\n#     a\n#   : b\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\\n\":\"b\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.132.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: {a: [b, {c: d}], e: f}\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"custom\":{\"a\":[\"b\",{\"c\":\"d\"}],\"e\":\"f\"},\"scope\":\"rule\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.133.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"\\u00e9\\x7f\"\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"é\u007f\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.134.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: été\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"été\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.135.1");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\\tb\"\np := rego.metadata.rule()\n"]), "[{\"bindings\":{\"x\":{\"scope\":\"rule\",\"title\":\"a\\tb\"}},\"expressions\":[{\"text\":\"data.t.p = x\",\"value\":true}]}]", "B9.136.1");
});

test("paths and refs into the calls' values", () => {
  assert.equal(values(["package t\n\n# METADATA\n# title: T\np[1] := rego.metadata.chain()\n"], 'x = data.t.p[1]'), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"T\"},\"path\":[\"t\",\"p\",\"1\"]}]]", "a number key as text");
  assert.equal(values(["package t\n\n# METADATA\n# title: T\np[true] := rego.metadata.chain()\n"], 'x = data.t.p[true]'), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"T\"},\"path\":[\"t\",\"p\",\"true\"]}]]", "a boolean key as text");
  assert.equal(values(["package t\n\np[null] := rego.metadata.chain()\n"], 'x = data.t.p[null]'), "[[{\"path\":[\"t\",\"p\",\"null\"]}]]", "null as text, no annotation");
  assert.equal(values(["package t\n\n# METADATA\n# scope: document\n# title: T\np := rego.metadata.rule().title\n"]), "rego_type_error: undefined ref: rego.metadata.rule().title", "a ref into rule() of no rule annotation");
  assert.equal(values(["package t\n\n# METADATA\n# scope: document\n# title: T\np := rego.metadata.rule()[\"title\"]\n"]), "rego_type_error: undefined ref: rego.metadata.rule().title", "written with brackets");
  assert.equal(values(["package t\n\n# METADATA\n# scope: document\n# title: T\np := rego.metadata.chain()[0].annotations.title\n"]), "rego_type_error: undefined ref: rego.metadata.chain()[0].annotations.title", "a ref into chain()");
  assert.equal(values(["package t\n\n# METADATA\n# scope: document\n# title: T\np contains x if { x := rego.metadata.rule().title }\n"]), "rego_type_error: undefined ref: rego.metadata.rule().title", "inside a body");
  assert.equal(values(["package t\n\n# METADATA\n# title: T\np := rego.metadata.rule().title\n"]), "[\"T\"]", "a ref into rule() that is there");
  assert.equal(values(["package t\n\n# METADATA\n# title: T\np := [x | x := rego.metadata.rule().title]\n"]), "[[\"T\"]]", "in a comprehension");
  assert.equal(values(["package t\n\n# METADATA\n# title: T\np := rego.metadata.chain()[0].path\n"]), "[[\"t\",\"p\"]]", "a ref into chain() that is there");
});
