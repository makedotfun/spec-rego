# L095-annotations: METADATA comment blocks

The `annotations` compile stage: every METADATA block read, checked and attached to its rule,
package or document. Reading annotations back (`rego.metadata.rule`, `rego.metadata.chain`) is
L096-metadata; a valid annotation changes no result here.

OPA v1.23.0 reads annotations in its parser (`ProcessAnnotation`, as `opa eval` sets it), and the
stage keeps its order and codes:

- A block is a comment at column 1 whose trimmed text starts with `METADATA`, plus the column-1
  comments on the rows right below it. Their text past the `#` and one space is the YAML, read as
  go.yaml.in/yaml/v3 reads it: block and flow mappings and sequences, plain, quoted and block
  scalars, anchors, aliases and merge keys, duplicate keys refused, only the first document
  decoded. A block with no YAML at all is `expected METADATA block, found whitespace`.
- The YAML decodes into OPA's raw annotation struct: `scope`, `title` and `description` strings,
  `entrypoint` a boolean, `organizations` a list of strings, `related_resources`, `authors` and
  `schemas` lists, `compile`, `custom` and `labels` mappings; unknown fields are ignored, nulls
  are zero values, and a YAML 1.1 boolean spelling (`yes`, `on`, `n`) is a boolean only in
  `entrypoint` and a string everywhere else. Then, in OPA's order, related resources (a non-empty
  URL, or a mapping with a `ref`), `compile` (`unknowns` refs and a `mask_rule` term, non-strings
  skipped), schemas (a document ref to a `schema` ref or a definition mapping), authors (a name
  with an optional trailing `<email>`, or a mapping with `name` and/or `email`), and `custom` and
  `labels` (nested mapping keys must be strings) are validated. Every refusal here is a
  `rego_parse_error`, reported ahead of an earlier compile stage's error, as OPA's parser raises it.
- A block attaches to the first package, import or rule below its first row, however far below: a
  block inside a rule body attaches to the next rule, one after the last statement to nothing.
  Scope defaults to `rule` below a rule (`document` when `entrypoint` is true) and `package` below
  a package; `rule` and `document` must sit above a rule, `package` and `subpackages` above a
  package, anything else is `invalid annotation scope '…'` (an import below gives `'import'`), and
  an entrypoint outside document or package scope is refused. These are `rego_parse_error`s too.
- The annotation set then refuses a second `package` annotation for one package, and a second
  `document` or `subpackages` annotation for one target path between them, as a `rego_type_error`:
  `<scope> annotation redeclared: module-<i>.rego:<line of the first>`, modules in file-name order.

Decoded annotations are kept on the program (`program.annotations`) and each module, with their
scope, fields, module, line, target path and rule, for L096-metadata to read; they are
non-enumerable on modules so no later stage walks them.

Tests: `node --test test/L095-annotations.js`. Expected outcomes follow OPA v1.23.0's source
(`v1/ast/parser.go`, `v1/ast/annotations.go`, `v1/ast/compile.go`) and yaml.v3's resolution rules.
