# L095-annotations

METADATA comment blocks: their YAML, scopes and placement, the annotation errors (DESIGN.md "Compile stages").
`parseAnnotations(program)` is the `annotations` stage, registered by `src/compiler/annotations.js`; the YAML
subset a block is written in is read by `src/compiler/annotations/yaml.js`, fresh for this leaf (no dependency
may be added).

A block is a comment at column 1 whose text is `METADATA`, plus the column-1 comments on the consecutive lines
after it; their text after the `#` and one space is one YAML document. A METADATA comment at another column, or
inside a rule body, is an ordinary comment. The block attaches to the statement after it, the package or a rule;
before an import, or with no statement after it, it is refused. The module records no line for its package or
imports, so the package's line is derived from the rules' lines against `module.text` (which starts at the
package statement), and the next code line after the block tells an import from a rule.

`scope` is `rule`, `document`, `package` or `subpackages`. Omitted, it is the following statement's: `package`
before the package, `rule` before a rule, and `document` before a rule whose `entrypoint` is true. Rule and
document scopes sit on a rule, package and subpackages on the package; `entrypoint: true` needs the document or
package scope. A document, package or subpackages annotation is declared once per path, across modules.

The fields are `scope`, `title`, `description`, `entrypoint`, `authors`, `organizations`, `related_resources`,
`schemas`, `compile`, `custom` and `labels`, each checked for its shape: an author is `Name <email>` or
`{name, email}` with at least one present; a related resource is a URL or `{ref, description}`; a schema entry
is `{path, schema}`, `{path, definition}` or the one-pair shorthand `input: schema.input`; `compile` holds
`unknowns` (a list of refs) and `mask_rule`; `custom` and `labels` are mappings of arbitrary YAML. An unknown
field, a wrong shape, a duplicate YAML key and bad YAML are refused. The YAML reader covers block and flow
mappings and sequences, plain, single- and double-quoted scalars, literal and folded block scalars, anchors
and aliases, and YAML scalar typing; a number keeps its exact text.

What it attaches, for L096-metadata to read: each block becomes `{annotations, path, line, module}`, where
`annotations` holds the fields as written (scope always present, authors and related resources normalised to
objects, a YAML number a `RegoNumber`) and `path` is the data path the block applies to. A rule's wrappers sit
on `rule.annotations`, the package's on `module.annotations`, and every wrapper, in file-name order of the
modules, on `program.annotations`.

Errors: OPA parses annotations with the module, so a malformed block, a wrong shape and a scope that does not
fit its statement are `rego_parse_error` (a case compares that code alone, DESIGN.md "Errors"); a document,
package or subpackages annotation declared twice for one path is the compiler's `rego_compile_error`. Every
block's error is reported, in file-name order of the modules.
