// L034-rule-conflicts: rule conflicts at compile time (DESIGN.md "Compile stages"). Each program and message is OPA
// v1.23.0's (ast/compile_test.go TestCompilerCheckRuleConflicts*, its files renamed module-N.rego); the errors of a
// program come sorted by location, then by text, as OPA reports them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function refused(modules, messages) {
  assert.throws(() => rego({ query: 'x := 1', modules }), (err) => {
    assert.deepEqual([err.name, err.code], ['RegoError', 'rego_type_error']);
    assert.deepEqual(err.errors.map((e) => e.message), messages);
    return true;
  });
}

const accepted = (modules, query = 'x := 1') => assert.doesNotThrow(() => rego({ query, modules }));

test("a function and a rule of one name conflict", () => {
  refused(["package t\nf(1) if { true }\nf if { true }"], ["conflicting rules data.t.f found"]);
});

test("functions of different arities conflict", () => {
  refused(["package t\ng(1) if { true }\ng(1,2) if { true }"], ["conflicting rules data.t.g found"]);
});

test("a function and a rule of one ref conflict", () => {
  refused(["package t\np.q.h(1) if { true }\np.q.h if { true }"], ["conflicting rules data.t.p.q.h found"]);
});

test("a default function and a function of another arity conflict", () => {
  refused(["package pkg\ndefault f(_) = 100\nf(x, y) = x if {\n x == y\n}"], ["conflicting rules data.pkg.f found"]);
});

test("a complete rule and a partial object rule conflict, named by the last rule", () => {
  refused(["package t\np := 1\np[r] := 2 if { r := \"foo\" }"], ["conflicting rules data.t.p[r] found"]);
});

test("a partial set and a partial object rule conflict", () => {
  refused(["package t\np contains x if { x = 1 }\np[x] = y if { x = y; x = \"a\" }"], ["conflicting rules data.t.p[x] found"]);
});

test("a partial set and a complete rule conflict", () => {
  refused(["package t\nq contains 1 if { true }\nq = {1, 2, 3} if { true }"], ["conflicting rules data.t.q found"]);
});

test("two default rules conflict, both named", () => {
  refused(["package t\ndefault foo = 1\ndefault foo = 2\nfoo = 3 if { true }"], ["multiple default rules data.t.foo found at module-0.rego:2, module-0.rego:3"]);
});

test("two default rules with a ref head conflict", () => {
  refused(["package t\ndefault p.q.bar = 1\ndefault p.q.bar = 2\np.q.bar = 3 if { true }"], ["multiple default rules data.t.p.q.bar found at module-0.rego:2, module-0.rego:3"]);
});

test("default rules in two modules conflict on one path", () => {
  refused(["package pkg\ndefault p.q.r = 3\np.q.r if { true }", "package pkg.p.q\ndefault r = 4\nr = 2"], ["multiple default rules data.pkg.p.q.r found at module-0.rego:2, module-1.rego:2"]);
});

test("a rule and a function in another package conflict on one path", () => {
  refused(["package pkg\np.q.r if { true }", "package pkg.p.q\nr(_) = 2"], ["conflicting rules data.pkg.p.q.r found"]);
});

test("a package inside a rule conflicts with it", () => {
  refused(["package pkg.q\nr if { true }", "package pkg.q.r"], ["package pkg.q.r conflicts with rule r defined at module-0.rego:2"]);
});

test("a package inside a ref-head rule conflicts with it", () => {
  refused(["package pkg\np.q.r if { true }", "package pkg.p.q.r"], ["package pkg.p.q.r conflicts with rule p.q.r defined at module-0.rego:2"]);
});

test("a rule inside a ground rule conflicts with it", () => {
  refused(["package pkg\np.q.r if { true }", "package pkg\np.q.r.s if { true }"], ["rule data.pkg.p.q.r conflicts with:\n  rule data.pkg.p.q.r.s at module-1.rego:2"]);
});

test("every rule inside a ground rule is listed, by ref", () => {
  refused(["package pkg\np.q.r if { true }\np.q.r.s if { true }\np.q.r.t if { true }"], ["rule data.pkg.p.q.r conflicts with:\n  rule data.pkg.p.q.r.s at module-0.rego:3\n  rule data.pkg.p.q.r.t at module-0.rego:4"]);
});

test("a rule with a variable inside a ground rule conflicts with it", () => {
  refused(["package pkg\np := x if { x := 1 }\np.r[s] := 2 if { s := \"foo\" }"], ["rule data.pkg.p conflicts with:\n  rule data.pkg.p.r[s] at module-0.rego:3"]);
});

test("a complete and a partial object rule at one ref conflict", () => {
  refused(["package pkg\np.q := 1\np.q[r] := 2 if { r := \"foo\" }"], ["conflicting rules data.pkg.p.q[r] found"]);
});

test("a multi-value and a single-value rule at one path conflict", () => {
  refused(["package pkg\np.q.w[x] = 1 if x := \"foo\"", "package pkg\np.q.w contains \"bar\""], ["conflicting rules data.pkg.p.q.w found"]);
});

test("a partial object and a partial set of one name conflict", () => {
  refused(["package pkg\np[r] := x if { r = input.key; x = input.bar }\np contains q if { true }"], ["conflicting rules data.pkg.p found"]);
});

test("a package inside a partial set conflicts with it", () => {
  refused(["package t\ns contains x if { x = \"a\" }\ns contains x if { x = \"b\" }", "package t.s\nq contains 1 if { true }"], ["package t.s conflicts with rule s defined at module-0.rego:2", "package t.s conflicts with rule s defined at module-0.rego:3", "rule data.t.s conflicts with:\n  rule data.t.s.q at module-1.rego:2"]);
});

test("ref-head rule and function of one path in two packages conflict", () => {
  refused(["package pkg.a.b\np.q.r if { true }", "package pkg.a\nb.p.q.r(_) = 2"], ["conflicting rules data.pkg.a.b.p.q.r found"]);
});

test("ref-head default rules in two packages conflict", () => {
  refused(["package pkg\ndefault p.q.w.r = 3\np.q.w.r if { true }", "package pkg.p\ndefault q.w.r = 4\nq.w.r = 2"], ["multiple default rules data.pkg.p.q.w.r found at module-0.rego:2, module-1.rego:2"]);
});

test("a rule inside a partial set conflicts with it", () => {
  refused(["package pkg\np contains v if { v := [\"a\", \"b\"][_] }\np.q := 42"], ["rule data.pkg.p conflicts with:\n  rule data.pkg.p.q at module-0.rego:3"]);
});

test("a deeper rule inside a partial set conflicts with it", () => {
  refused(["package pkg\np contains v if { v := [\"a\", \"b\"][_] }\np.q.r if { true }"], ["rule data.pkg.p conflicts with:\n  rule data.pkg.p.q.r at module-0.rego:3"]);
});

test("a rule inside a ref-head partial set conflicts with it", () => {
  refused(["package pkg\np.q contains v if { v := [\"a\", \"b\"][_] }\np.q.r if { true }"], ["rule data.pkg.p.q conflicts with:\n  rule data.pkg.p.q.r at module-0.rego:3"]);
});

test("a rule with a variable over the path is not listed among the conflicts", () => {
  refused(["package pkg\np[k] := v if { k := input.key; v := input.value }\np.q := v if { v := input.value }\np.q.r := v if { v := input.value }"], ["rule data.pkg.p.q conflicts with:\n  rule data.pkg.p.q.r at module-0.rego:4"]);
});

test("a set and an object of sets of one name conflict", () => {
  refused(["package pkg\nindex contains p.id if { some p in input.prefs }\nindex[p.id] contains p if { some p in input.prefs }"], ["conflicting rules data.pkg.index[p.id] found"]);
});

test("a rule inside a function conflicts with it", () => {
  refused(["package pkg\np(x) := x\np.q.r if { true }"], ["rule data.pkg.p conflicts with:\n  rule data.pkg.p.q.r at module-0.rego:3"]);
});

test("a rule inside a ref-head function conflicts with it", () => {
  refused(["package pkg\np.q(x) := x\np.q.r if { true }"], ["rule data.pkg.p.q conflicts with:\n  rule data.pkg.p.q.r at module-0.rego:3"]);
});

test("a function inside a rule with a variable conflicts with it", () => {
  refused(["package pkg\na[x].c := i if some i, x in [\"one\", \"two\"]\na.b.d(x) := x"], ["rule data.pkg.a[x].c conflicts with:\n  rule data.pkg.a.b.d at module-0.rego:3"]);
});

test("a function in another package inside a rule with a variable conflicts with it", () => {
  refused(["package pkg\na[x].c := i if some i, x in [\"one\", \"two\"]", "package pkg.a.b\nd(x) := x"], ["rule data.pkg.a[x].c conflicts with:\n  rule data.pkg.a.b.d at module-1.rego:2"]);
});

test("a deep function inside a rule with a variable conflicts with it", () => {
  refused(["package pkg\np[x].q if x := \"a\"\np.r.s.t(x) := x"], ["rule data.pkg.p[x].q conflicts with:\n  rule data.pkg.p.r.s.t at module-0.rego:3"]);
});

test("single-value and multi-value rules at one ground key conflict", () => {
  refused(["package pkg\nobj[x].y := \"foo\" if x := \"node\"\nobj[x].y contains \"bar\" if x := \"node\""], ["conflicting rules data.pkg.obj[x].y found"]);
});

test("a package inside a partial set gives two errors", () => {
  refused(["package test\np contains x if { x := \"a\" }", "package test.p\nq := 1"], ["package test.p conflicts with rule p defined at module-0.rego:2", "rule data.test.p conflicts with:\n  rule data.test.p.q at module-1.rego:2"]);
});

test("a package inside a complete rule gives two errors", () => {
  refused(["package test\np := x if { x := \"a\" }", "package test.p\nq := 1"], ["package test.p conflicts with rule p defined at module-0.rego:2", "rule data.test.p conflicts with:\n  rule data.test.p.q at module-1.rego:2"]);
});

test("many conflicts are reported sorted by location, then by text", () => {
  refused(["package badrules\n\np contains x if { x = 1 }\np[x] = y if { x = y; x = \"a\" }\nq contains 1 if { true }\nq = {1, 2, 3} if { true }\nr[x] = y if { x = \"a\"; y = x }\nr[x] = y if { x = \"a\"; y = x }\ns contains x if { x = \"a\" }\ns contains x if { x = \"b\" }\nt := x if { x = \"a\"}", "package badrules.r\n\nq contains 1 if { true }", "package badrules.s\n\nq contains 1 if { true }", "package badrules.t\n\nq contains 1 if { true }"], ["package badrules.s conflicts with rule s defined at module-0.rego:10", "package badrules.s conflicts with rule s defined at module-0.rego:9", "package badrules.t conflicts with rule t defined at module-0.rego:11", "conflicting rules data.badrules.p[x] found", "conflicting rules data.badrules.q found", "rule data.badrules.s conflicts with:\n  rule data.badrules.s.q at module-2.rego:3", "rule data.badrules.t conflicts with:\n  rule data.badrules.t.q at module-3.rego:3"]);
});

test('programs with no conflict', () => {
  accepted(["package pkg\np.q.w contains \"baz\"", "package pkg\np.q.w contains \"bar\""], "x := data.pkg.p.q.w");
  accepted(["package t\nr[x] = y if { x = \"a\"; y = x }", "package t.r\nq contains 1 if { true }"], "x := data.t.r");
  accepted(["package pkg\np.q[r] = x if { r = input.key; x = input.foo }\np.q.r.s = x if { x := 1 }"]);
  accepted(["package pkg\np[r] := x if { r = input.key; x = input.bar }\np.q[r] := x if { r = input.key; x = input.bar }"]);
  accepted(["package pkg\np.q[r] = x if { r = input.key; x = input.foo }\np.q.s = \"x\" if { true }"], "x := data.pkg.p.q.s");
  accepted(["package t\ndefault p := 1\np := 2 if false"], "x := data.t.p");
  accepted(["package t\nf(x) := 1 if x == 1\nf(x) := 2 if x == 2"], "x := data.t.f(2)");
  accepted(["package pkg\nx := \"node\"\nobj[x].y := \"foo\"\nobj[x].z contains \"bar\""]);
  accepted(["package pkg\np[x].q if x := \"a\"\np.r.s := 1"]);
  accepted(["package pkg\np.q[r][s] = x if { r = input.key1; s = input.key2; x = input.foo }\np.q.r.s.t = x if { x := 1 }"]);
  accepted(["package pkg\np[r] := x if { r = input.key; x = input.bar }\np.q[r] if { r = input.key }"]);
  accepted(["package pkg\np[r] := x if { r = input.key; x = input.bar }\np.q contains r if { r = input.key }"]);
  accepted(["package pkg\np[q] contains v if { v := [\"a\", \"b\"][_]; q := \"x\" }\np.q.r if { true }"]);
  accepted(["package pkg\nindex[k] contains v if { k := \"a\"; v := 1 }\nindex[k] contains v if { k := \"b\"; v := 2 }"]);
  accepted(["package test\np[x] := y if { x := \"a\"; y := \"b\" }", "package test.p\nq := 1"]);
  accepted(["package test\np[x] := y if { x := \"a\"; y := \"b\" }", "package test.p.q.r.s\nt := 1"]);
});
