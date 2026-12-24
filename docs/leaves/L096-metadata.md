# L096-metadata: rego.metadata.rule, rego.metadata.chain

Each call in a rule answers for that rule, as OPA's compile-time rewrite makes it: `rego.metadata.rule()` is the
rule's first rule-scoped annotation as an object, or the empty object; `rego.metadata.chain()` is the rule's
rule-scoped annotations closest first (one bare entry when it has none), then the document, package and
subpackages annotations outward. A call in the query is undefined.

Tests: `node --test test/L096-metadata.js`. Their expected outcomes were taken from OPA v1.23.0.

## Notice: Open Policy Agent

The behaviour and the messages follow OPA v1.23.0 (Copyright The OPA Authors, Apache License, Version 2.0, whose text is in
NOTICE.md).
