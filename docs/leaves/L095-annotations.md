# L095-annotations: METADATA comment blocks

Reads OPA v1.23.0 METADATA comment blocks and attaches each annotation to the package, document or rule it
describes. A comment line `# METADATA` starts a block; the directly following `#` comment lines are its YAML body.
The declaration on the next line is the target: the package, or a rule. The `scope` key selects where the
annotation lives (default `package` before the package, else `rule`): `rule` attaches to that rule, `document`
attaches at the target path, `package`/`subpackages` attach at the package path. An unknown scope is a compile
error. `authors` entries written as plain strings are normalized to `{name: ...}` objects.

Registered as the `annotations` compile stage. The parsed annotations are kept on `program.annotations`:
`{packages: Map<pathKey, annotation>, documents: Map<pathKey, annotation>, rules: WeakMap<rule, annotation>}`.
