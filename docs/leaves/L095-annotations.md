# L095-annotations: METADATA comment blocks

The `annotations` compile stage: each `# METADATA` comment block and the YAML comment lines under it, attached
to the package or rule on the next line, as OPA v1.23.0 reads them. The YAML mapping holds `title`,
`description`, `authors`, `organizations`, `related_resources`, `schemas`, `entrypoint`, `scope` and `custom`;
authors, organizations and related resources may be plain strings (read as `{name}`, `{name}` and `{ref}`) or
mappings, and `schemas` is a list of `{input, definition}` mappings. Scope is `rule`, `document`, `package` or
`subpackages`, defaulting to `rule` above a rule and `package` above the package; a scope that does not fit its
placement is a compile error. So are an unknown field, a field of the wrong shape (a non-string title, a
non-boolean entrypoint, a non-list authors), invalid YAML, an empty block, and a block attached to nothing.
Errors are `rego_compile_error`, collected over all modules in source order. Parsed annotations attach as
`rule.annotations` (rule and document scope) and `module.annotations` (package and subpackages scope), each with
its scope filled in, for `rego.metadata.rule` and `rego.metadata.chain` (L096) to read.
