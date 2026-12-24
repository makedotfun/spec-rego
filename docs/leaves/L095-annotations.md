# L095-annotations: METADATA comment blocks

A block is a comment at column 1 whose text, trimmed, begins with `METADATA`, and the comments at column 1 on the
rows after it; their text, one leading space dropped, is YAML read as yaml.v3 reads it into OPA's annotation
struct. The annotation attaches to the statement below the block. Its scope defaults by that statement — `rule`
(`document` for an entrypoint) on a rule, `package` on the package — and a scope that does not fit, an entrypoint
outside document/package scope, and malformed YAML or fields are OPA's parse errors. A package, document or
subpackages annotation declared twice for one path is the redeclared type error. The set is left on
`program.annotations` for L096-metadata.

Tests: `node --test test/L095-annotations.js`. Their expected outcomes were taken from OPA v1.23.0.

## Notice: Open Policy Agent

The behaviour and the messages follow OPA v1.23.0 (Copyright The OPA Authors, Apache License, Version 2.0, whose text is in
NOTICE.md).
