# L016-imports

Imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports (`rego.v1`, `rego.v2`,
`future.keywords.*`), their errors. Implemented in `src/compiler/imports.js` as the `imports` compile stage
(`resolveImports(program)`, registered with `defineStage('imports', …)`), tested in `test/L016-imports.js`.
Behaviour checked against OPA v1.23.0 (binary and `v1/ast/parser.go`, `v1/ast/rego_v1.go`, `v1/ast/compile.go`).

## What it does

- **Malformed imports are `rego_parse_error`s**, as in OPA, whose parser refuses them; this program's parser
  accepts the forms, so the stage raises them, with OPA's messages, before any compile error (OPA parses every
  module before compiling any):
  - a non-string path segment: `unexpected number token: expecting string` (likewise `var`, `boolean`, `null`,
    `ref`, `call`, `array`, `object`, `set`);
  - an alias of `data`/`input`: `unexpected import alias, must not be a reserved name, got: data`;
  - a path ending in a v1 keyword without an alias (save `future.…`):
    `unexpected import path, must not end with a keyword, got: if (hint: import a different path or use an alias)`;
  - `future` imports: only `future.keywords` and `future.keywords.x` for x in
    `and contains every if in not or` (`invalid import, must be \`future.keywords\``,
    `unexpected keyword, must be one of [and contains every if in not or]`), never aliased
    (`` `future` imports cannot be aliased ``). A path past the keyword (`future.keywords.in.extra`) is OPA's
    silent no-op and is one here;
  - `rego` imports: only `rego.v1`/`rego.v2`
    (`` invalid import `rego.v3`, must be one of: `rego.v1`, `rego.v2` ``), never aliased.
- **A name imported twice in one module is a `rego_compile_error`**: `import must not shadow <first import>`,
  the first import written as OPA writes it (`import future.keywords["in"]`). The name is the alias, else the
  last path segment, else the bare head; `future`/`rego` imports count (`rego.v1` binds `v1`), an alias of `_`
  never clashes, every clash is reported, modules in file-name order.
- **`input` aliases are rewritten to their `input.…` ref** in rule-head segments, keys and values, bodies,
  `with` targets/values and nested bodies. `data` aliases are left to the `modules` stage, which already
  resolves them. Imports shadow same-package rules; a declared local (`:=`, `some`, `some … in`, an argument,
  an `every` variable, a comprehension's declared locals) shadows the import for its whole body. A rule head's
  own name and argument patterns are never rewritten. An `every` domain is read with its variables declared,
  as OPA reads it.
- **Unused imports are not an error**: that is OPA's `--strict`, out of scope here (`strict` is
  `--strict-builtin-errors` only).

## Known limits

- OPA resolves references before checking duplicate imports, so an argument named `data`/`input`
  (`args must not shadow input …`) stands before a duplicate-import error there; here the duplicate stands
  first (the argument check is not this leaf's, and is not yet raised at all).
- A use of an alias before its `:=` declaration in the same body (`q == 7; q := 1`) is OPA's
  `var q referenced above`; that check belongs to the declarations leaf, for `data` aliases as for `input`.
