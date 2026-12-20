# L095-annotations

The `annotations` compile stage. A METADATA block is a contiguous comment block at column 1 whose first
line is `# METADATA`; the following comment lines are YAML (indentation is the spaces after `#`). A block
not at column 1, or not starting with `# METADATA`, is an ordinary comment and is ignored.

The block attaches to the next package or rule statement. Its scope defaults to `package` before a
package and `rule` before a rule; `entrypoint: true` with no explicit scope promotes a rule block to
`document`. Several blocks may stack before one rule. `document`, `package` and `subpackages`
annotations may be declared only once per path, across modules; a second one is a `rego_type_error`
(`package annotation redeclared`, and likewise for the other scopes).

Errors follow OPA: an unknown scope, a dangling block with no statement to attach to (its scope stays
empty), and `entrypoint: true` outside `document`/`package` scope are `rego_parse_error`s
(`invalid annotation scope '<scope>'`, `annotation entrypoint applied to non-document or package scope
'<scope>'`); malformed YAML is `yaml: line <n>: …` and a field of the wrong type is a
`yaml: unmarshal errors:` report. Unknown fields are dropped, as OPA's non-strict unmarshal drops them.

Attached annotations are kept on `program.annotations` as `{scope, path, annotation, module, line,
rule}` in file-name order. `annotation` is the normalised object `rego.metadata.*` answers: `scope`
filled in, `authors` and `related_resources` as objects (`{name, email}`, `{ref, description}`),
`schemas` as `{target, definition}` pairs, and `title`, `description`, `organizations`, `entrypoint`,
`compile`, `labels` and `custom` carried through as written. The YAML reader
(`src/compiler/annotations/yaml.js`) covers block maps and sequences, flow maps and sequences, plain,
single- and double-quoted scalars, literal and folded block scalars, and anchors and aliases.
