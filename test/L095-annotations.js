// L095-annotations: METADATA blocks. Each case is the modules of a program; its outcome is what `x = data.t.p`
// gives, OPA v1.23.0's: the values of x, or the error. A rego_parse_error is told by its code alone, as DESIGN.md
// compares it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const outcome = (modules) => {
  try {
    return JSON.stringify(JSON.parse(rego({ modules, query: 'x = data.t.p' })).map((row) => row.bindings.x));
  } catch (error) {
    return error.code === 'rego_parse_error' ? error.code : `${error.code}: ${error.message}`;
  }
};

test("a block that is fine changes nothing", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a rule\np := 1\n"]), "[1]", "a title above a rule");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: t\n# description: d\n# scope: rule\n# organizations:\n# - Acme\n# authors:\n# - Alice <alice@example.com>\n# - name: Bob\n#   email: bob@example.com\n# related_resources:\n# - https://example.com/a\n# - ref: https://example.com/b\n#   description: more\n# custom:\n#   severity: HIGH\n#   tags: [a, b]\n#   nested: {k: 1, l: [true, null]}\np := 1\n"]), "[1]", "every field");
  assert.equal(outcome(["# METADATA\n# title: pkg\n# scope: package\npackage t\n\np := 1\n"]), "[1]", "above the package");
  assert.equal(outcome(["# METADATA\n# scope: subpackages\npackage t\n\np := 1\n"]), "[1]", "subpackages above the package");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\n# description: all of p\np := 1\n"]), "[1]", "document scope above a rule");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: true\np := 1\n"]), "[1]", "an entrypoint makes the scope document");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: yes\np := 1\n"]), "[1]", "entrypoint: yes is a boolean for Go");
  assert.equal(outcome(["# METADATA\n# entrypoint: true\npackage t\n\np := 1\n"]), "[1]", "an entrypoint under the package scope");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: x\n\np := 1\n"]), "[1]", "a blank line between block and rule");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: x\n\n# just a comment\np := 1\n"]), "[1]", "a block reaches past another comment to its rule");
  assert.equal(outcome(["package t\n\n# METADATA\n# # nothing here\np := 1\n"]), "[1]", "comments only, no fields");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: x\n# reviewed_by: [a, b]\np := 1\n"]), "[1]", "an unknown field is left alone");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a: b # not a comment\"\n# description: >\n#   several\n#   lines\n# scope: rule\np := 1\n"]), "[1]", "a folded description and a quoted title");
  assert.equal(outcome(["package t\n\n# METADATA\n# {title: x, scope: rule}\np := 1\n"]), "[1]", "a flow mapping for the whole block");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: 12\n# description: true\n# organizations: [1, null, x]\np := 1\n"]), "[1]", "scalars of any kind where Go wants text");
  assert.equal(outcome(["package t\n\n  # METADATA\n  # title: a: b\np := 1\n"]), "[1]", "a block not in column 1 is a comment");
  assert.equal(outcome(["package t # METADATA\n# title: a: b\np := 1\n"]), "[1]", "METADATA after code on its line is a comment");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\n# title: all\np := 2 if false\n\n# METADATA\n# title: this one\np := 1\n"]), "[1]", "one document block and one rule block for a path");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: x\np := 2 if false\n\n# METADATA\n# title: x\np := 1\n"]), "[1]", "the same title on two rules");
  assert.equal(outcome(["# METADATA\n# title: x\npackage t\n","package t\n\np := 1\n"]), "[1]", "a package block in one module only");
  assert.equal(outcome(["# METADATA\n# title: x\npackage t\n\np := 1\n","# METADATA\n# title: y\npackage u\n\nq := 1\n"]), "[1]", "package blocks of two packages");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input: {type: object}\np := 1\n"]), "[1]", "an inline schema definition");
});

test("a block that is no YAML", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a: b\np := 1\n"]), "rego_parse_error", "a mapping value inside a value");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: x\n#   scope: rule\np := 1\n"]), "rego_parse_error", "a deeper line that is a key");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: x\n# - y\np := 1\n"]), "rego_parse_error", "an entry after a key");
  assert.equal(outcome(["package t\n\n# METADATA\n# - x\n# title: y\np := 1\n"]), "rego_parse_error", "a key after entries");
  assert.equal(outcome(["package t\n\n# METADATA\n# organizations: [a, b\np := 1\n"]), "rego_parse_error", "an unclosed bracket");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"abc\np := 1\n"]), "rego_parse_error", "an unclosed quote");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\" b\np := 1\n"]), "rego_parse_error", "text after a closing quote");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"a\\qb\"\np := 1\n"]), "rego_parse_error", "an unknown escape");
  assert.equal(outcome(["package t\n\n# METADATA\n#\ttitle: x\np := 1\n"]), "rego_parse_error", "a tab for indentation");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: @home\np := 1\n"]), "rego_parse_error", "a value that opens with @");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors: - a\np := 1\n"]), "rego_parse_error", "an entry as a value on the key line");
});

test("a block with a field of the wrong kind", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# just some text\np := 1\n"]), "rego_parse_error", "no mapping but text");
  assert.equal(outcome(["package t\n\n# METADATA\n# title:x\np := 1\n"]), "rego_parse_error", "no space after the colon");
  assert.equal(outcome(["package t\n\n# METADATA\n# - title: x\np := 1\n"]), "rego_parse_error", "a list for the whole block");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: [a, b]\np := 1\n"]), "rego_parse_error", "a list for the title");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: {a: b}\np := 1\n"]), "rego_parse_error", "a mapping for the scope");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: maybe\np := 1\n"]), "rego_parse_error", "text for the entrypoint");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: 1\np := 1\n"]), "rego_parse_error", "a number for the entrypoint");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: \"true\"\np := 1\n"]), "rego_parse_error", "quoted true for the entrypoint");
  assert.equal(outcome(["package t\n\n# METADATA\n# organizations: Acme\np := 1\n"]), "rego_parse_error", "text for the organizations");
  assert.equal(outcome(["package t\n\n# METADATA\n# organizations:\n# - name: Acme\np := 1\n"]), "rego_parse_error", "a mapping among the organizations");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors: Alice\np := 1\n"]), "rego_parse_error", "text for the authors");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources: https://example.com\np := 1\n"]), "rego_parse_error", "text for the related resources");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: yes\np := 1\n"]), "rego_parse_error", "text for custom");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom: [a]\np := 1\n"]), "rego_parse_error", "a list for custom");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input\np := 1\n"]), "rego_parse_error", "text among the schemas");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a\n# title: b\np := 1\n"]), "rego_parse_error", "a key written twice");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 1\n#   a: 2\np := 1\n"]), "rego_parse_error", "a key written twice under custom");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a:\n#     1: x\np := 1\n"]), "rego_parse_error", "a key that is no string, deep under custom");
});

test("a block with a value OPA refuses", () => {
  assert.equal(outcome(["package t\n\n# METADATA\np := 1\n"]), "rego_parse_error", "an empty block");
  assert.equal(outcome(["package t\n\n# METADATA\n#\n#  \np := 1\n"]), "rego_parse_error", "a block of blank comments");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors:\n# - 5\np := 1\n"]), "rego_parse_error", "an author that is a number");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors:\n# - \"  \"\np := 1\n"]), "rego_parse_error", "an author that is blank text");
  assert.equal(outcome(["package t\n\n# METADATA\n# authors:\n# - role: lead\np := 1\n"]), "rego_parse_error", "an author object with neither name nor email");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - \"\"\np := 1\n"]), "rego_parse_error", "a related resource that is empty");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - \"https://example.com/%zz\"\np := 1\n"]), "rego_parse_error", "a related resource that is no URL");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - \"http://[::1\"\np := 1\n"]), "rego_parse_error", "a related resource with a bad host");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - \"http://x[::1]/p\"\np := 1\n"]), "rego_parse_error", "a related resource with a `[` inside its host");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - ref: \"https://h:1:2/p\"\np := 1\n"]), "rego_parse_error", "a related resource under https with two colons in its host");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - \"ftp://h:1:2/p\"\n# - ref: \"//h::80\"\np := 1\n"]), "[1]", "a related resource under another scheme or none with colons in its host");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - \"ftp://h:1:a/p\"\np := 1\n"]), "rego_parse_error", "a related resource whose last port is no number");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - description: only this\np := 1\n"]), "rego_parse_error", "a related resource object without ref");
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - [a]\np := 1\n"]), "rego_parse_error", "a related resource that is a list");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - \"not a ref\": schema.x\np := 1\n"]), "rego_parse_error", "a schema for something that is no ref");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input: data.x\np := 1\n"]), "rego_parse_error", "a schema that names no schema");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input: 5\np := 1\n"]), "rego_parse_error", "a schema that is a number");
});

test("a block in the wrong place", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: function\np := 1\n"]), "rego_parse_error", "a scope that is none");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: package\np := 1\n"]), "rego_parse_error", "the package scope above a rule");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: subpackages\np := 1\n"]), "rego_parse_error", "the subpackages scope above a rule");
  assert.equal(outcome(["# METADATA\n# scope: rule\npackage t\n\np := 1\n"]), "rego_parse_error", "the rule scope above the package");
  assert.equal(outcome(["# METADATA\n# scope: document\npackage t\n\np := 1\n"]), "rego_parse_error", "the document scope above the package");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: x\nimport data.u\n\np := 1\n"]), "rego_parse_error", "above an import");
  assert.equal(outcome(["package t\n\np := 1\n\n# METADATA\n# title: x\n"]), "rego_parse_error", "with nothing below it");
  assert.equal(outcome(["package u\n# METADATA\n# title: x\n","package t\n\np := 1\n"]), "rego_parse_error", "with nothing below it, after a package alone");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: true\n# scope: rule\np := 1\n"]), "rego_parse_error", "an entrypoint under the rule scope");
  assert.equal(outcome(["# METADATA\n# entrypoint: true\n# scope: subpackages\npackage t\n\np := 1\n"]), "rego_parse_error", "an entrypoint under subpackages");
  assert.equal(outcome(["package t\n\n# METADATA\n# METADATA\n# title: x\np := 1\n"]), "rego_parse_error", "two blocks in a row, the first then is empty");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: a: b\np := 1\np := 2\n"]), "rego_parse_error", "a bad block comes before a compile error");
});

test("a scope declared twice", () => {
  assert.equal(outcome(["# METADATA\n# title: a\npackage t\n\np := 1\n","# METADATA\n# title: b\npackage t\n\nq := 1\n"]), "rego_type_error: package annotation redeclared: module-0.rego:1", "two package blocks for one package, in two modules");
  assert.equal(outcome(["package u\n","# METADATA\n# title: a\npackage t\n\np := 1\n","\n\n# METADATA\n# title: b\npackage t\n\nq := 1\n"]), "rego_type_error: package annotation redeclared: module-1.rego:1", "the first by file name is the one that stands");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := 2 if false\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:3", "two document blocks for one path");
  assert.equal(outcome(["package t\n\n# METADATA\n# scope: document\np := 1\n","package t\n\n\n# METADATA\n# scope: document\np := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:3", "two document blocks for one path, in two modules");
  assert.equal(outcome(["package t\n\n# METADATA\n# entrypoint: true\np := 2 if false\n\n# METADATA\n# entrypoint: true\np := 1\n"]), "rego_type_error: document annotation redeclared: module-0.rego:3", "two entrypoints for one path");
  assert.equal(outcome(["# METADATA\n# scope: subpackages\npackage t\n\np := 1\n","# METADATA\n# scope: subpackages\npackage t\n\nq := 1\n"]), "rego_type_error: subpackages annotation redeclared: module-0.rego:1", "two subpackages blocks for one package");
  assert.equal(outcome(["# METADATA\n# scope: subpackages\npackage t\n\np := 1\n","# METADATA\n# scope: package\npackage t\n\nq := 1\n"]), "[1]", "a package block and a subpackages block are two scopes");
});

test("a schema named by a ref asks nothing of a program given no schema", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input: schema.input\np := 1\n"]), "[1]", "on the rule");
  assert.equal(outcome(["# METADATA\n# schemas:\n# - data.acl: schema[\"acl-schema\"]\npackage t\n\np := 1\n"]), "[1]", "on the package");
  assert.equal(outcome(["# METADATA\n# schemas:\n# - input: schema.x\npackage u\n","package t\n\np := 1\n"]), "[1]", "on a package without rules");
});

// OPA's answers (v1.23.0, checked with its binary): go-yaml v3 reads the first document only, knows anchors,
// aliases, tags, merge keys and explicit keys, and refuses directives, a leading document end, tabs before a key,
// lone surrogate escapes and indicators where a node must start; a schema named by a ref asks nothing of a program
// given no schema.
test("YAML as go-yaml v3 reads it", () => {
  assert.equal(outcome(["package t\n\n# METADATA\n#   title: x\n# scope: rule\np := 1\n"]), "[1]", "a shallower line ends the document");
  assert.equal(outcome(["package t\n\n# METADATA\n# ...\n# title: T\np := 1\n"]), "rego_parse_error", "a document end marker first");
  assert.equal(outcome(["package t\n\n# METADATA\n# %YAML 1.2\n# ---\n# title: T\np := 1\n"]), "rego_parse_error", "a directive");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: T\n# \tdescription: D\np := 1\n"]), "rego_parse_error", "a tab before a key");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: \"\\ud800\"\np := 1\n"]), "rego_parse_error", "a lone surrogate escape");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: &\np := 1\n"]), "rego_parse_error", "an anchor with no node");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: *a\np := 1\n"]), "rego_parse_error", "an alias of no anchor");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: ?\np := 1\n"]), "rego_parse_error", "an indicator alone");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: -\np := 1\n"]), "rego_parse_error", "a sequence entry as a value");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   @x: 1\np := 1\n"]), "rego_parse_error", "a reserved character first in a key");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   <<: 1\np := 1\n"]), "rego_parse_error", "a merge of a scalar");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   x:\n#     ~: 1\np := 1\n"]), "rego_parse_error", "a non-text key below custom");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: &a x\n# description: *a\n# ? organizations\n# : [b]\np := 1\n"]), "[1]", "anchors, aliases and explicit keys are YAML");
  assert.equal(outcome(["package t\n\n# METADATA\n# schemas:\n# - input: schema.input\np := 1\n"]), "[1]", "a schema named by a ref asks nothing");
  assert.equal(outcome(["# METADATA\n# schemas:\n# - data.acl: schema[\"acl-schema\"]\npackage t\n\np := 1\n"]), "[1]", "a schema ref on the package");
});

// The values need rego.metadata.rule (L096): skipped where it is not built.
const metadataBuilt = !outcome(["package t\n\np := rego.metadata.rule()\n"]).includes('not implemented');

test("the values OPA makes of the YAML", { skip: !metadataBuilt }, () => {
  assert.equal(outcome(["package t\n\n# METADATA\n# related_resources:\n# - ref: not a url\n# - \"https://x.org/a b?q=1 2#frag ment\"\n# - \"https://x.org/\\u00e9/<a>{b}|c\"\np := rego.metadata.rule()\n"]), "[{\"related_resources\":[{\"ref\":\"not%20a%20url\"},{\"ref\":\"https://x.org/a%20b?q=1 2#frag%20ment\"},{\"ref\":\"https://x.org/%C3%A9/%3Ca%3E%7Bb%7D%7Cc\"}],\"scope\":\"rule\"}]", "related_resources ref escaped as Go writes a URL");
  assert.equal(outcome(["package t\n\n# METADATA\n# description: |+\n#   keep\n#\n#\np := rego.metadata.rule()\n"]), "[{\"description\":\"keep\\n\\n\\n\",\"scope\":\"rule\"}]", "a kept block scalar keeps its last blank lines");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: &a x\n# description: *a\n# custom:\n#   base: &b {k: 1}\n#   copy: *b\n#   more:\n#     <<: *b\n#     j: 2\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"base\":{\"k\":1},\"copy\":{\"k\":1},\"more\":{\"j\":2,\"k\":1}},\"description\":\"x\",\"scope\":\"rule\",\"title\":\"x\"}]", "anchors and aliases");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: !!str 1\n# custom:\n#   a: !!int \"2\"\n#   b: !!float 3\n#   c: !!binary aGk=\n#   d: !local text\n#   e: !\n#   f: !!null \"\"\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"a\":2,\"b\":3,\"c\":\"hi\",\"d\":\"text\",\"e\":null,\"f\":null},\"scope\":\"rule\",\"title\":\"1\"}]", "tags");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 1234567.0\n#   b: 1e-7\n#   c: -0.0\n#   d: 9223372036854775808\n#   e: 18446744073709551616\n#   f: 1e400\n#   g: 0X1F\n#   h: 017\n#   i: 08\n#   j: .5\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"a\":1234567,\"b\":1e-7,\"c\":0,\"d\":-9223372036854776000,\"e\":18446744073709552000,\"f\":\"1e400\",\"g\":31,\"h\":15,\"i\":8,\"j\":0.5},\"scope\":\"rule\"}]", "numbers as Go reads and OPA writes them");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   a: 2001-12-14t21:59:43.10-05:00\n#   b: 2024-01-02 10:00:00\n#   c: 2024-1-2\n#   d: 2001-12-14 21:59:43.10 -5\n# title: 2024-01-02 10:00:00\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"a\":\"2001-12-14T21:59:43.1-05:00\",\"b\":\"2024-01-02T10:00:00Z\",\"c\":\"2024-01-02T00:00:00Z\",\"d\":\"2001-12-14 21:59:43.10 -5\"},\"scope\":\"rule\",\"title\":\"2024-01-02 10:00:00\"}]", "timestamps");
  assert.equal(outcome(["package t\n\n# METADATA\n# title: .inf\n# description: -.Inf\np := rego.metadata.rule()\n"]), "[{\"description\":\"-.Inf\",\"scope\":\"rule\",\"title\":\".inf\"}]", "special floats as text");
  assert.equal(outcome(["package t\n\n# METADATA\n# ? title\n# : T\n# organizations: [~, a]\n# custom:\n#   ? k\n#   : v\n#   ~: 1\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"k\":\"v\"},\"organizations\":[\"a\"],\"scope\":\"rule\",\"title\":\"T\"}]", "explicit keys, null keys and null items");
  assert.equal(outcome(["package t\n\n# METADATA\n# custom:\n#   \"a\\tb\": 1\n#   'it''s': 2\np := rego.metadata.rule()\n"]), "[{\"custom\":{\"a\\tb\":1,\"it's\":2},\"scope\":\"rule\"}]", "a quoted key with escapes");
});
