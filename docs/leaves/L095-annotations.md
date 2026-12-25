# L095-annotations: METADATA comment blocks

The `annotations` compile stage (`src/compiler/annotations.js`, helpers in
`src/compiler/annotations/`), as OPA v1.23.0 reads a module with annotation
processing on. A block is a `# METADATA` comment at column 1 — the comment text
trimmed starts with `METADATA`, so `#METADATA` and `# METADATA extra` count and
an indented or lowercase one does not — together with the column-1 comments on
the lines below it. Their text after `#` and one space is a YAML document,
decoded as go-yaml v3 decodes it into OPA's annotation struct: `scope`,
`title`, `description`, `entrypoint`, `organizations`, `related_resources`,
`authors`, `schemas`, `compile`, `custom` and `labels`. Unknown fields are
ignored whole and never decoded; anchors and aliases still resolve, duplicate
keys are refused in every mapping actually decoded, strings take a scalar's raw
text, `entrypoint` takes the YAML 1.1 boolean spellings, and nulls drop out of
string sequences. Authors are `Name <email>` strings or `{name, email}` maps,
related resources URL strings (normalized as Go's `net/url` prints them) or
`{ref, description}` maps, schemas single-pair maps from a document reference
to a schema reference or an inline definition, and `compile` a map whose
`unknowns` are refs and whose `mask_rule` is a variable, string or ref. An
empty block, bad YAML or a field of the wrong shape is `rego_parse_error`, as
OPA's parser reports it.

A block attaches to the first statement below it (package, import or rule, a
block inside a rule body to the next statement after the body). The scope
defaults by that statement: `package`, `rule` — `document` when `entrypoint`
is set — or the invalid `import` above an import and `''` below every
statement. A `rule`/`document` scope must attach to a rule and a
`package`/`subpackages` scope to a package, and `entrypoint` stands only at
document or package scope; those refusals are `rego_parse_error` in OPA's
words. A package, document or subpackages annotation may be declared once per
path across modules taken in file-name order (document and subpackages share
one tree); a second is `rego_type_error`
`<scope> annotation redeclared: module-<i>.rego:<line>`, naming the first.
Rule-scope annotations are unlimited.

What it attaches, for L096-metadata: `module.annotations` (every block of the
module in source order), `rule.annotations` (the document-scope annotations
of the rule's path and the rule-scope ones above it that no earlier rule of
the path has claimed, OPA's `attachRuleAnnotations`) and `program.annotations`
(all of them in file-name order). An annotation is `{scope, title, description,
entrypoint, organizations, authors, relatedResources, schemas, compile,
custom, labels, line, module, target}`; `target` is `{kind, path, ruleIndex}`
with kind `package`, `import`, `rule` or null, `path` the package path or the
rule's ground-prefix path without the `data` root, and `ruleIndex` the rule's
index in its module or null (no reference back to a rule node: other leaves
deep-copy the program). `custom`, `labels` and inline schema definitions are
Rego values; a YAML timestamp among them is its RFC3339 text and a YAML float
keeps Go's float text.

Known gaps: the package and import rows are recovered from the module text
(the AST carries no line for them), so a package-only module's trailing orphan
block reads as standing above the package; the YAML reader covers the forms a
METADATA block takes rather than every go-yaml corner (exotic folding, tabs as
separation); a schemas entry with several pairs takes the first (OPA's choice
there is map order); and schema annotations do not feed the type checker,
which is L035's domain.
