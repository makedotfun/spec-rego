# L095-annotations

METADATA comment blocks: their YAML, scopes and placement, and the annotation errors. It registers the
`annotations` compile stage (`parseAnnotations(program)` in `src/compiler/annotations.js`), reading blocks as
OPA v1.23.0 does (`v1/ast/parser.go`, `v1/ast/annotations.go`).

A block starts at a column-1 comment whose text begins `METADATA` and runs over the column-1 comments on the
rows below it; anything else is an ordinary comment. The lines below the `METADATA` line are YAML
(`src/compiler/annotations/yaml.js`: block mappings and sequences, flow collections, plain, quoted and block
scalars, anchors and aliases), read as the annotation fields (`src/compiler/annotations/fields.js`): `scope`,
`title`, `entrypoint`, `description`, `organizations`, `related_resources`, `authors`, `schemas`, `compile`,
`custom` and `labels`. Unknown fields are ignored, as `yaml.Unmarshal` ignores them.

A block attaches to the first statement below it — package, import or rule. Its scope defaults to that
statement's: `rule` before a rule (`document` when `entrypoint: true`), `package` before the package. The
errors are OPA's, all `rego_parse_error` save a redeclared annotation (`rego_type_error`):

- `expected METADATA block, found whitespace` for a block with no YAML;
- the YAML and field errors (`yaml: unmarshal errors: …`, `invalid author definition …`,
  `invalid related-resource definition …`, `invalid document reference`, `invalid schema reference`, …);
- `invalid annotation scope '<scope>'. Use one of 'rule', 'document', 'package', or 'subpackages'`, an
  annotation before an import defaulting to the scope `import`;
- `annotation scope '<scope>' must be applied to rule|package`, with `(have package|import|rule)` where a
  statement follows, and nothing where none does;
- `annotation entrypoint applied to non-document or package scope '<scope>'`;
- `<scope> annotation redeclared`: package annotations once per package path, document and subpackages
  annotations once per path between them, across modules. Rule annotations may repeat.

Where they are kept, for L096-metadata: `program.annotations` is every annotation in module order as
`{annotation, scope, path, module, line, target}` — `path` the target's ground path (the package's, or the
rule's ground prefix), `target` `'package'` or `'rule'`, and `annotation` the object `rego.metadata.rule`
answers (empty fields left out; `schemas` paths as segment arrays; `custom`, `labels` and schema definitions
as Rego values). Each rule's `annotations` holds its rule- and document-scoped annotation objects, and each
module's `annotations` its own entries of `program.annotations`.

Known limits: the YAML reader is a subset — no tags, no multi-document streams, no complex mapping keys, and
its syntax-error messages match yaml.v3 only for the common cases. A module with no rules attaches its blocks
to its package, the package statement's line not being in the AST. Related-resource refs are kept as written,
without URL normalisation.
