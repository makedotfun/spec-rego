# L096-metadata: rego.metadata.rule, rego.metadata.chain

Both builtins answer for the active rule — the rule whose body, head or else chain the call sits in, a
function's own rule when the call is inside a function, and no rule in a query.

`rego.metadata.rule()` is the active rule's closest rule-scope METADATA block as an annotation object, or
`{}` when it has none or the call is in a query. `rego.metadata.chain()` is the chain from the rule outward:
its rule-scope blocks, closest first (or one bare `{path}` entry when it has none), then the document-scope
block for its ground path, the package-scope block for its package, and the subpackages blocks of its package
and each ancestor package, closest first; `[]` in a query. Each chain entry is `{path, annotations}`, the
path the ground path the block applies to, without `data`.

An annotation object holds `scope` always and each other field only when non-empty (`entrypoint` only when
true; `compile` never): `title`, `description`, `organizations` (plain strings), `related_resources`
(`{ref, description}`), `authors` (`{name, email}`, a string author read as `Name <email>`), `schemas`
(`{path, schema}` for a schema reference and `{path, definition}` for an inline schema, paths as arrays),
and the arbitrary mappings `custom` and `labels`. Scope defaults to `rule` above a rule (`document` when
`entrypoint: true`) and `package` above the package. A block is a column-1 `# METADATA` comment and the
column-1 comment lines under it, attached to the first statement below it; its YAML is read in
`src/builtins/metadata/yaml.js`, the blocks assembled in `src/builtins/metadata/annotations.js`. Malformed
blocks are L095-annotations' compile errors, raised before evaluation.
