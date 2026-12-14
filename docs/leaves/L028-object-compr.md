# L028-object-compr

Implements object comprehensions `{k: v | body}` in `src/lang/object-compr.js` and `src/lang/object-compr/safety.js`:

- Registers `defineSyntax('comprehension', 'object', parseObjectCompr)` and rejects empty comprehension bodies with `rego_parse_error`.
- Registers `defineNode('ObjectCompr', evalObjectCompr)`, preserving enclosing scope bindings and key spelling for equal duplicate keys while throwing `eval_conflict_error` (`object keys must be unique`) when equal keys map to differing values.
- Validates safety of variables referenced inside object comprehension bodies and head terms via `afterStages`.
