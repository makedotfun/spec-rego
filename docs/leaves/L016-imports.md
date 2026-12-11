# L016-imports

The `imports` compile stage (`src/compiler/imports.js`), run before `modules`.

- `import data.…` / `import input.…`, with or without `as`: the alias (or last segment, or the head for a
  bare `import data` / `import input`) is expanded to its ref throughout the module's rules, so it shadows
  a package rule and a builtin of its name, and a declared local (`:=`, `some`, `some … in`, `every`,
  function arguments) shadows it in that local's scope. A reference before a declaration still names the
  import; a rule head sees its body's locals.
- `import future.keywords`, `future.keywords.<in|every|if|contains|not|and|or>`, `rego.v1` and `rego.v2`
  are no-ops and stay in the module for the leaves that read them. A resolved data/input import is dropped
  after expansion so no later stage expands it again.
- Errors: a name taken by two imports in one module is `rego_compile_error: import must not shadow <first
  import>` (no-op imports included); a path of any other form, a non-string segment, or an alias on a
  no-op import is a `rego_parse_error`.
