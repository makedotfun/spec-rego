# L095-annotations

METADATA comment blocks: a `# METADATA` comment at column 1 plus the comment lines after it,
attached to the next statement (package, import or rule). The block's YAML must be a mapping;
`scope` defaults to the target's kind and must be one of `rule`, `document`, `package`,
`subpackages`, applied to a rule (`rule`, `document`) or the package (`package`, `subpackages`).

Field types follow OPA: `entrypoint` boolean (not true at `subpackages` scope), `title` and
`description` strings, `authors` a list of strings or maps, `organizations` a list,
`related_resources` a list of strings or maps with a string `ref`, `schemas` a list of maps
(whose schema `type` values are checked), and `compile`, `custom`, `labels` maps. Unknown
fields are kept. A second package or document annotation for one target is a
`rego_type_error` (`... annotation redeclared`); other annotation failures are
`rego_parse_error`, as in OPA.

Parsed annotations are attached to their module (`module.annotations`) and rule
(`rule.annotations`) for L096-metadata. The YAML reader (`src/compiler/annotations/yaml.js`)
covers block mappings and sequences, flow collections, plain, quoted and block scalars, and
anchors; duplicate mapping keys are refused.
