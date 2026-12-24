# L095-annotations

METADATA comment blocks: a column-1 `# METADATA` comment and the column-1 comments on the lines right after it,
their text past the `#` and one space read as YAML. The YAML reader (`src/compiler/annotations/yaml.js` and
`yaml-flow.js`) covers block and flow mappings and sequences, plain, quoted and block scalars, anchors, aliases
and merge keys, and refuses what Go's yaml.v3 refuses. Fields are checked and normalized in
`annotations/validate.js` (scope, title, description, id, entrypoint, authors, organizations, related_resources,
schemas, custom, labels); unknown fields are ignored.

Each block attaches to the package or rule it precedes, its scope defaulting to that statement's; a block with no
statement after it and no scope is `invalid annotation scope ''`, and entrypoint outside rule/package scope is
refused, both as `rego_parse_error`. Document and subpackages annotations may be specified only once per path.
Records land on `program.annotations`, `module.annotations` and the annotated rule's `annotations`, normalized for
L096-metadata (authors as `{name, email}`, related resources as `{ref, description}`, schemas as path/schema
pairs with refs split into segments).

Schema annotations are judged after every stage: with no schema files loaded, a schema ref is an undefined
schema, and an inline schema that allows no additional properties closes its value, so a ref to an undeclared
property is an undefined ref. Both are `rego_type_error`.
