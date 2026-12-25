// L096-metadata: rego.metadata.rule and rego.metadata.chain. Each case is the modules of a program; its outcome
// is what `x = data.t.p` gives, OPA v1.23.0's: the values of x, or the error (a
// rego_parse_error by its code alone, as DESIGN.md compares it).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const outcome = (modules, query = 'x = data.t.p') => {
  try {
    return JSON.stringify(JSON.parse(rego({ modules, query })).map((row) => row.bindings.x));
  } catch (error) {
    return error.code === 'rego_parse_error' ? error.code : `${error.code}: ${error.message}`;
  }
};

test("rego.metadata.rule: the fields that are set", () => {
  assert.equal(outcome(["package t\n\np := rego.metadata.rule()\n"]), "[{}]", "no annotation: an object with no member");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a rule\np := rego.metadata.rule()\n"]), "[{\"scope\":\"rule\",\"title\":\"a rule\"}]", "a title");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: t\n# description: d\n# organizations:\n# - Acme\n# - Initech\n# authors:\n# - Alice Smith <alice@example.com>\n# - <bob@example.com>\n# - Carol\n# - name: Dan\n#   email: dan@example.com\n# - email: erin@example.com\n# related_resources:\n# - https://example.com/a?b=c#d\n# - ref: \" https://example.com/b \"\n#   description: \" more \"\n# - ref: https://example.com/c\n# custom:\n#   severity: HIGH\n#   level: 3\n#   ratio: 0.50\n#   flags: [true, false, null]\n#   nested: {k: \"v\", list: [1, [2, 3]]}\n#   when: 2024-01-02\n# labels:\n#   team: core\np := rego.metadata.rule()\n"]), "[{\"authors\":[{\"email\":\"alice@example.com\",\"name\":\"Alice Smith\"},{\"email\":\"bob@example.com\"},{\"name\":\"Carol\"},{\"email\":\"dan@example.com\",\"name\":\"Dan\"},{\"email\":\"erin@example.com\"}],\"custom\":{\"flags\":[true,false,null],\"level\":3,\"nested\":{\"k\":\"v\",\"list\":[1,[2,3]]},\"ratio\":0.5,\"severity\":\"HIGH\",\"when\":\"2024-01-02T00:00:00Z\"},\"description\":\"d\",\"labels\":{\"team\":\"core\"},\"organizations\":[\"Acme\",\"Initech\"],\"related_resources\":[{\"ref\":\"https://example.com/a?b=c#d\"},{\"description\":\"more\",\"ref\":\"https://example.com/b\"},{\"ref\":\"https://example.com/c\"}],\"scope\":\"rule\",\"title\":\"t\"}]", "every field");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: true\np := rego.metadata.rule()\n"]), "[{}]", "an entrypoint, and the document scope it makes");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"\"\n# description:\n# organizations: []\n# authors: []\n# custom: {}\n# entrypoint: false\np := rego.metadata.rule()\n"]), "[{\"scope\":\"rule\"}]", "fields that are empty are left out");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input.user: {type: object, properties: {name: {type: string}}}\n# - data.acl[\"x-y\"]: {type: array}\np := rego.metadata.rule()\n"]), "[{\"schemas\":[{\"definition\":{\"properties\":{\"name\":{\"type\":\"string\"}},\"type\":\"object\"},\"path\":[\"input\",\"user\"]},{\"definition\":{\"type\":\"array\"},\"path\":[\"data\",\"acl\",\"x-y\"]}],\"scope\":\"rule\"}]", "an inline schema");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: 007\n# description: true\n# organizations: [1.50, ~]\np := rego.metadata.rule()\n"]), "[{\"description\":\"true\",\"organizations\":[\"1.50\"],\"scope\":\"rule\",\"title\":\"007\"}]", "text kept as written where Go wants text; a null item of a list of text left out");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: first\n# METADATA\n# title: second\np := rego.metadata.rule()\n"]), "[{\"scope\":\"rule\",\"title\":\"first\"}]", "two blocks above one rule: the first");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: other\np := 1 if false\n\n# METADATA\n# title: mine\np := rego.metadata.rule()\n"]), "[{\"scope\":\"rule\",\"title\":\"mine\"}]", "the rule of this body, not of another with its name");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\n# title: all\np := rego.metadata.rule()\n"]), "[{}]", "a document-scoped block is no rule annotation");
  assert.equal(outcome(["# METADATA\n# title: pkg\npackage t\n\np := rego.metadata.rule()\n"]), "[{}]", "the package block is none either");
  assert.equal(outcome(["package t\n\n# METADATA\n# description: >\n#   several\n#   lines\n# \n#   and more\n# title: |-\n#   kept\n#    as is\np := rego.metadata.rule()\n"]), "[{\"description\":\"several lines\\nand more\\n\",\"scope\":\"rule\",\"title\":\"kept\\n as is\"}]", "a folded description");
});

test("rego.metadata.chain: from the rule outwards", () => {
  assert.equal(outcome(["package t\n\np := rego.metadata.chain()\n"]), "[[{\"path\":[\"t\",\"p\"]}]]", "no annotation anywhere: the path alone");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: r\np := rego.metadata.chain()\n"]), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"r\"},\"path\":[\"t\",\"p\"]}]]", "the rule");
  assert.equal(outcome(["# METADATA\n# description: pkg\npackage t\n\n# METADATA\n# title: r\np := rego.metadata.chain()\n"]), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"r\"},\"path\":[\"t\",\"p\"]},{\"annotations\":{\"description\":\"pkg\",\"scope\":\"package\"},\"path\":[\"t\"]}]]", "the rule and the package");
  assert.equal(outcome(["# METADATA\n# title: pkg\npackage t\n\n# METADATA\n# scope: document\n# title: doc\np := 1 if false\n\n# METADATA\n# title: r\np := rego.metadata.chain()\n"]), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"r\"},\"path\":[\"t\",\"p\"]},{\"annotations\":{\"scope\":\"document\",\"title\":\"doc\"},\"path\":[\"t\",\"p\"]},{\"annotations\":{\"scope\":\"package\",\"title\":\"pkg\"},\"path\":[\"t\"]}]]", "rule, document, package");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\n# title: doc\np := rego.metadata.chain()\n"]), "[[{\"path\":[\"t\",\"p\"]},{\"annotations\":{\"scope\":\"document\",\"title\":\"doc\"},\"path\":[\"t\",\"p\"]}]]", "the document block without a rule block");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: first\n# METADATA\n# title: second\np := rego.metadata.chain()\n"]), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"second\"},\"path\":[\"t\",\"p\"]},{\"annotations\":{\"scope\":\"rule\",\"title\":\"first\"},\"path\":[\"t\",\"p\"]}]]", "two blocks above one rule: the last first");
  assert.equal(outcome(["# METADATA\n# title: pkg\npackage t\n","package t\n\np := rego.metadata.chain()\n"]), "[[{\"path\":[\"t\",\"p\"]},{\"annotations\":{\"scope\":\"package\",\"title\":\"pkg\"},\"path\":[\"t\"]}]]", "a package block in another module of the package");
  assert.equal(outcome(["# METADATA\n# scope: subpackages\n# title: top\npackage a\n","# METADATA\n# scope: subpackages\n# title: mid\npackage a.b\n","# METADATA\n# title: pkg\npackage a.b.c\n\nq := rego.metadata.chain()\n","package t\n\np := data.a.b.c.q\n"]), "[[{\"path\":[\"a\",\"b\",\"c\",\"q\"]},{\"annotations\":{\"scope\":\"package\",\"title\":\"pkg\"},\"path\":[\"a\",\"b\",\"c\"]},{\"annotations\":{\"scope\":\"subpackages\",\"title\":\"mid\"},\"path\":[\"a\",\"b\"]},{\"annotations\":{\"scope\":\"subpackages\",\"title\":\"top\"},\"path\":[\"a\"]}]]", "subpackages blocks along the package path, the nearest first");
  assert.equal(outcome(["# METADATA\n# scope: subpackages\n# title: sub\npackage t\n\np := rego.metadata.chain()\n"]), "[[{\"path\":[\"t\",\"p\"]},{\"annotations\":{\"scope\":\"subpackages\",\"title\":\"sub\"},\"path\":[\"t\"]}]]", "a subpackages block of the package itself");
  assert.equal(outcome(["# METADATA\n# scope: subpackages\n# title: other\npackage a.x\n","package a.b\n\nq := rego.metadata.chain()\n","package t\n\np := data.a.b.q\n"]), "[[{\"path\":[\"a\",\"b\",\"q\"]}]]", "a subpackages block beside the path is not in it");
  assert.equal(outcome(["# METADATA\n# title: pkg\n# authors:\n# - Alice <a@example.com>\n# custom: {tier: 1}\npackage t\n\n# METADATA\n# title: r\n# related_resources:\n# - https://example.com\np := rego.metadata.chain()\n"]), "[[{\"annotations\":{\"related_resources\":[{\"ref\":\"https://example.com\"}],\"scope\":\"rule\",\"title\":\"r\"},\"path\":[\"t\",\"p\"]},{\"annotations\":{\"authors\":[{\"email\":\"a@example.com\",\"name\":\"Alice\"}],\"custom\":{\"tier\":1},\"scope\":\"package\",\"title\":\"pkg\"},\"path\":[\"t\"]}]]", "the entries keep every field");
});

test("both calls, and calls in a body", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: r\np := rego.metadata.chain() if {\n\trego.metadata.rule()\n}\n"]), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"r\"},\"path\":[\"t\",\"p\"]}]]", "the chain in the head, the rule object in the body");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: r\np := 7\n"]), "[7]", "a rule that asks for nothing is left alone");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: of q\nq := rego.metadata.rule()\n\n# METADATA\n# title: of p\np := data.t.q\n"]), "[{\"scope\":\"rule\",\"title\":\"of q\"}]", "each rule its own");
  assert.equal(outcome(["# METADATA\n# title: pkg u\npackage u\n\n# METADATA\n# title: of q\nq := rego.metadata.chain()\n","# METADATA\n# title: pkg t\npackage t\n\n# METADATA\n# title: of p\np := data.u.q\n"]), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"of q\"},\"path\":[\"u\",\"q\"]},{\"annotations\":{\"scope\":\"package\",\"title\":\"pkg u\"},\"path\":[\"u\"]}]]", "a rule read from another package keeps its own chain");
});
// OPA's answers (v1.23.0): its compiler puts the calls in place before it checks the program, so the checker judges
// the values (their exact types) and a call with an operand is that operand unified with the value.
test("the calls as OPA's compiler rewrites them", () => {
  const meta = "package t\n\n# METADATA\n# title: T\n";
  const query = (modules, text, strict = false) => {
    try {
      return rego({ modules, query: text, strict });
    } catch (error) {
      return `${error.code}: ${error.message}`;
    }
  };
  assert.equal(outcome(["package t\n\np := rego.metadata.rule(1)\n"]), "rego_type_error: match error", "an operand is unified with the value");
  assert.equal(outcome(["package t\n\np := rego.metadata.chain(1)\n"]), "rego_type_error: match error");
  assert.equal(outcome([`${meta}p := x if rego.metadata.rule(x)\n`]), "[{\"scope\":\"rule\",\"title\":\"T\"}]", "an output operand is bound");
  assert.equal(outcome([`${meta}p := y if { rego.metadata.chain(y, 7) }\n`]), "[[{\"annotations\":{\"scope\":\"rule\",\"title\":\"T\"},\"path\":[\"t\",\"p\"]}]]", "past the first operand, none counts");
  assert.equal(outcome([`${meta}p if { rego.metadata.rule({"scope": "rule", "title": "X"}) }\n`]), "[]", "a value that differs: false");
  assert.equal(outcome([`${meta}p if { not rego.metadata.rule() }\n`]), "[true]", "the expression is replaced whole: its not is dropped");
  assert.equal(outcome([`${meta}p := x if { x := rego.metadata.rule(); x.nope == 1 }\n`]), "rego_type_error: undefined ref: x.nope");
  assert.equal(query([`${meta}p := rego.metadata.chain()\n`], "data.t.p[1] = x"), "rego_type_error: undefined ref: data.t.p[1]", "a chain of one");
  assert.equal(query([`${meta}p := rego.metadata.chain()\n`], "data.t.p[0].path[5] = x"), "rego_type_error: undefined ref: data.t.p[0].path[5]");
  assert.equal(query([`${meta}p := rego.metadata.rule()\n`], "data.t.p.description = x"), "rego_type_error: undefined ref: data.t.p.description", "only the fields set");
  assert.equal(query(["package t\n\np := rego.metadata.rule()\n"], "data.t.p.title = x"), "rego_type_error: undefined ref: data.t.p.title", "an empty object");
  assert.equal(query(["package t\n\np if { rego.metadata.rule().custom.n + 1 }\n"], "x = data.t.p.q"), "rego_type_error: undefined ref: rego.metadata.rule().custom.n", "the modules' errors before the query's");
  assert.equal(query([`${meta}p if { rego.metadata.rule().authors[0].email }\n`], "x := data.t.p[1]"), "rego_type_error: undefined ref: rego.metadata.rule().authors[0].email");
  assert.equal(query(["package t\n\np := 1\n"], "x := rego.metadata.chain()", true), "eval_builtin_error: rego.metadata.chain: the rego.metadata.chain function must only be called within the scope of a rule");
});

test("a call inside another and a call with an operand", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := 1 if rego.metadata.rule(rego.metadata.rule())\n"]), "[1]", "the argument of another call");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := 1 if rego.metadata.chain(rego.metadata.rule())\n"]), "rego_type_error: match error", "a chain is not the rule");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := count(rego.metadata.rule(1))\n"]), "rego_unsafe_var_error: expression is unsafe", "a result that is never given");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := y if rego.metadata.rule(x, y)\n"]), "rego_unsafe_var_error: var y is unsafe", "the second operand");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := x if x := rego.metadata.rule(1)\n"]), "rego_unsafe_var_error: var x is unsafe", "the variable the result is meant for");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np if every a in [1] { count(rego.metadata.rule(a)) }\n"]), "rego_unsafe_var_error: expression is unsafe", "inside an every body");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := [z | z := count(rego.metadata.rule(1))]\n"]), "rego_unsafe_var_error: var z is unsafe", "inside a comprehension");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := x if rego.metadata.rule(x, 1)\n"]), "[{\"scope\":\"rule\",\"title\":\"R\"}]", "the first operand is bound");
});

test("a local named rego hides the builtin", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\nf(rego) := rego.metadata.rule()\n\np := f(1)\n"]), "rego_type_error: undefined function rego.metadata.rule", "an argument");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np if every rego in [1] { rego.metadata.rule() }\n"]), "rego_type_error: undefined function rego.metadata.rule", "a variable of every");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np[rego] := rego.metadata.rule() if rego := \"a\"\n"]), "rego_type_error: undefined function rego.metadata.rule", "a head key");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := rego.metadata.rule() if { rego = 1; rego > 0 }\n"]), "[{\"scope\":\"rule\",\"title\":\"R\"}]", "a variable bound by = hides nothing");
});

test("refs into a value the type checker judges", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np if every x in [1] { rego.metadata.rule().a == x }\n"]), "[]", "not inside an every body");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := [x.zz | x := rego.metadata.chain()[_]]\n"]), "rego_type_error: undefined ref: x.zz", "by the source name of a local");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := rego.metadata.rule().labels[_]\n"]), "rego_type_error: undefined ref: rego.metadata.rule().labels[_]", "with a wildcard");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np contains x if some x in rego.metadata.rule().custom.tags\n"]), "rego_type_error: undefined ref: rego.metadata.rule().custom.tags[__local0__]", "the members of a field that is not there");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\nf(a) := a\n\np := x if { b := 1; some x in rego.metadata.rule().title; x != b }\n"]), "rego_type_error: undefined ref: rego.metadata.rule().title[__local2__]", "the members of a text, after other locals");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := x if some k, x in rego.metadata.rule().custom\n"]), "rego_type_error: undefined ref: rego.metadata.rule().custom[k]", "the key named");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np[rego.metadata.rule().zz] := 1\n"]), "rego_type_error: undefined ref: rego.metadata.rule().zz", "a head key");
});

test("the values of the fields", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: {a: .5_0, b: .1_2, c: .5__0}\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"a\":0.5,\"b\":0.12,\"c\":\".5__0\"},\"scope\":\"rule\"}]", "floats that begin with a dot");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: {a: {b: {.inf: 1}}}\np := rego.metadata.rule()\n"]), "rego_compile_error: invalid custom annotation ast: interface conversion: json: unsupported value: +Inf", "a key that is no number of JSON");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: {a: {b: {c: {.nan: 1}}}}\np := rego.metadata.rule()\n"]), "rego_compile_error: invalid custom annotation ast: interface conversion: json: unsupported value: NaN", "NaN as a key");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors: [\"\\u0085Jane\\ufeff Doe\\u0085\"]\n# related_resources: [{ref: \"\\u0085http://a.b\", description: \"\\ufeffd\\u0085\"}]\np := rego.metadata.rule()\n"]), "[{\"authors\":[{\"name\":\"Jane\ufeff Doe\"}],\"related_resources\":[{\"description\":\"\ufeffd\",\"ref\":\"http://a.b\"}],\"scope\":\"rule\"}]", "the spaces of Go");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   x: {y: {<<: {1: a, 2: c}, 1: b}}\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"x\":{\"y\":{\"1\":\"b\",\"2\":\"c\"}}},\"scope\":\"rule\"}]", "merged keys that are no text");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - \"[1][0]\": schema.a\n# - f(1).a: not schema[\"a b\"]\np := rego.metadata.rule()\n"]), "[{\"schemas\":[{\"path\":[\"[1]\",\"0\"],\"schema\":[\"schema\",\"a\"]},{\"path\":[\"f(1)\",\"a\"],\"schema\":[\"schema\",\"a b\"]}],\"scope\":\"rule\"}]", "a path that begins with a value");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - 'input[[y | y := 1]][{\"b\": x, \"a\": 1}]': schema[{x + 1 | x = 1}]\np := rego.metadata.rule()\n"]), "rego_parse_error", "terms as OPA writes them");
});

test("the package of another module and repeated comments", () => {
  assert.equal(outcome(["\n# METADATA\n# scope: subpackages\n# title: S\npackage t\n", "package t.a\n\np := rego.metadata.chain()\n"], "x = data.t.a.p"), "[[{\"path\":[\"t\",\"a\",\"p\"]},{\"annotations\":{\"scope\":\"subpackages\",\"title\":\"S\"},\"path\":[\"t\"]}]]", "a module of no rule that begins with an empty line");
  assert.equal(outcome(["# METADATA\n# title: E\npackage t\n\n# title: E\np := rego.metadata.chain()\n"]), "[[{\"path\":[\"t\",\"p\"]},{\"annotations\":{\"scope\":\"package\",\"title\":\"E\"},\"path\":[\"t\"]}]]", "one title above the package and below it");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := rego.metadata.rule()\n", "package t\n\n# METADATA\n# scope: document\np := {}\n"]), "rego_type_error: document annotation redeclared: module-0.rego:3", "a block redeclared");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: [\np := rego.metadata.rule()\n"]), "rego_parse_error", "a block that is refused");
});

test("of several undefined refs the first in the source", () => {
  assert.equal(outcome(["package t\n\np := {l.annotations.scope: l.annotations | some l in rego.metadata.chain(); l.annotations}\n"]), "rego_type_error: undefined ref: l.annotations.scope", "the element of a comprehension before its body");
  assert.equal(outcome(["package t\n\np if {\n\trego.metadata.rule().title\n\tsome tag in rego.metadata.rule().custom.tags\n\ttag == \"a\"\n}\n"]), "rego_type_error: undefined ref: rego.metadata.rule().title", "a literal before the members of a later one");
  assert.equal(outcome(["package t\n\np := rego.metadata.rule().title if {\n\tsome k, v in rego.metadata.rule().custom\n\tk != v\n}\n"]), "rego_type_error: undefined ref: rego.metadata.rule().title", "the value of a head before its body");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\nq := rego.metadata.rule().title\n\np := x.scope if {\n\tx := rego.metadata.chain()\n\trego.metadata.rule().title\n}\n"]), "rego_type_error: undefined ref: x.scope", "a ref another rule may read");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := rego.metadata.rule().title if input.a\nelse := rego.metadata.rule().title if not rego.metadata.rule().title\n"]), "rego_type_error: undefined ref: rego.metadata.rule().title", "an else branch has no annotation");
  assert.equal(outcome(["package t\n\np := rego.metadata.chain()[count(rego.metadata.chain()) - 1].annotations.scope\n"]), "rego_type_error: undefined ref: rego.metadata.chain()[minus(count(rego.metadata.chain()), 1)].annotations.scope", "a call inside the ref as it is written");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: R\np := rego.metadata.rule().nope\n"], "x = data.t.p.nope"), "rego_type_error: undefined ref: rego.metadata.rule().nope", "the module before the query");
});
