# L095-annotations

METADATA comment blocks at column 1: their YAML subset, field checks, scopes
(rule, document, package, subpackages) and placement. Malformed blocks are a
rego_parse_error reported ahead of compile stages; a repeated document,
package or subpackages annotation for one path is a rego_compile_error.
