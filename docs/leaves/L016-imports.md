# L016-imports

Imports: `import data.…` and `import input.…`, with and without `as`, the
no-op imports (`rego.v1`, `future.keywords.*`), and their compile errors.
Implemented in `src/compiler/imports.js`, which registers the `imports`
compile stage and exports `resolveImports(program)`.

The stage runs first, before the `modules` stage, mirroring OPA v1.23.0:
a bad import is a `rego_parse_error`, a repeated import name is a
`rego_compile_error` (`import must not shadow …`), and only then are the
input imports' aliases resolved to their refs. Data imports are resolved
by the `modules` stage through the same resolver. The no-op imports
resolve to nothing: `rego.v1`, `rego.v2` and `future.keywords.*` only
enable words the parser already recorded.

Details that match OPA v1.23.0:

- An import name is its alias, else the bare head, else the last path
  segment; two imports of one name in a module collide whichever head
  (`data`, `input`, `future`, `rego`) they came from.
- Two imports aliased `_` never collide: each wildcard alias is renamed
  apart before any check reads it, as OPA's parser renames every `_`.
- `future` and `rego` imports cannot be aliased; `future.keywords.<word>`
  accepts only `and contains every if in not or`; a `rego` import must be
  exactly `rego.v1` or `rego.v2`.
- An alias must not be the reserved name `data` or `input`, and an
  unaliased import path must not end with a keyword (the `future` imports
  excepted); a keyword segment elsewhere in the path is fine.
- An input import's alias resolves in rule heads and bodies, wins over a
  rule of the same name, and loses to a local of the same name.
