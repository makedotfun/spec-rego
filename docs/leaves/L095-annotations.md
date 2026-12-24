# L095-annotations

METADATA comment blocks, read as OPA v1.23.0 reads them while it parses a module (`v1/ast/parser.go`,
`v1/ast/annotations.go`), and the annotation set the compiler builds of them (`SetAnnotationSet`).

## What the stage does

1. **Blocks** (`annotations/blocks.js`). A comment at column 1 whose text, trimmed, starts `METADATA` opens a block;
   each comment at column 1 on the very next line that opens none continues it. The block's YAML is those comments'
   text, each without its `#` and one leading space. A block of blanks only is refused.
2. **YAML** (`yaml-reader.js`, `yaml-scalars.js`, `yaml-props.js`, `yaml-flow.js`, `yaml-parse.js`,
   `yaml-resolve.js`). The first document is parsed as gopkg.in/yaml.v3 parses it for `yaml.Unmarshal`: block
   mappings and sequences by indentation, flow collections, plain, quoted and block scalars, anchors, aliases, tags,
   merge keys. Whatever follows the first document is never read, as `Unmarshal` never reads it. The places yaml.v3
   refuses are the ones checked against OPA: a tab that indents a line or follows `-`, `key: value: more`, a block
   sequence entry after `key:`, a dedent that finds no key, an unknown escape, an unclosed quote or bracket, an
   alias of no anchor, an explicit tag its text does not fit.
3. **Decoding** (`decode.js`) into OPA's `rawAnnotation`: strings take any scalar, `entrypoint` a bool or one of
   YAML 1.1's words for one (`yes`, `on`, ...), the lists and maps their kind of node; a key given twice is refused
   at any level, unknown keys are skipped.
4. **OPA's field checks** (`fields.js`, `url.js`): related resources (a non-empty URL Go's `url.Parse` takes, or a
   map with a `ref`), authors (a non-empty string, or a map with a `name` or `email`), schemas (a ref key, a
   `schema` reference or a definition), the compile annotation (`unknowns` refs, a `mask_rule` var, string or ref),
   and maps with string keys all through `custom`, `labels`, authors, resources and schema definitions.
5. **Attachment** (`rows.js`, `set.js`). A block attaches to the first package, import or rule whose row is below
   its `# METADATA` row. Its scope defaults to `rule` (`document` for an entrypoint) on a rule and `package` on a
   package; `rule` and `document` must stand on a rule, `package` and `subpackages` on the package, an entrypoint
   only with `document` or `package`.
6. **The annotation set**: modules in file-name order (`module-10.rego` before `module-2.rego`), a second package,
   document or subpackages annotation for one path is the type error `<scope> annotation redeclared:
   module-<i>.rego:<row>`, naming the first.

Every refusal of steps 1 to 5 is a `rego_parse_error`, which a case compares by its code alone. OPA raises them while
it parses, so they also stand before an earlier stage's error (`onStageError`); the type errors of step 6 stand
before the type, safety and recursion errors an earlier stage here may raise for OPA's later stages.

The annotations read are kept on the program as `program.annotations`: each holds its decoded fields, `line`, and
`statement`, the `{row, kind, node}` it is attached to (for L096-metadata).

## Rows of the package and the imports

The parser keeps a rule's line but no line for the package or an import. `rows.js` reads them again from the module's
text, which runs from its `package` keyword to its last token, and finds the offset to the source's lines from the
first rule's text, else from the comments inside the text. A module with neither has nothing left to place its
comments by: when its first comment is on line 1 they are all taken to stand before the package, else all after.
OPA answers otherwise for a module with no rule that opens with blank lines before a block above its package.

## Not here

Schema-based type checking (`schemas` against the inputs a rule reads) belongs to the type checker, L035-type-check;
`rego.metadata.rule` and `rego.metadata.chain` to L096-metadata.
