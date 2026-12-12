# L016-imports

The `imports` stage: every import alias resolved to its ref, and the import errors. OPA v1.23.0 is the
authority for every message here: `parseImport`, `futureImport` and `regoImport` in `v1/ast/parser.go`,
`checkDuplicateImports` and `checkRootDocumentOverrides` in `v1/ast/rego_v1.go`, `resolveRefsInRule` and
`storeGlobals` in `v1/ast/compile.go`.

## What the stage does, in order

OPA's compiler stops at the first stage that fails, so this stage throws before the `modules` stage runs:

1. **The import shapes OPA's parser refuses** (`rego_parse_error`). The parser of this tree accepts them, so
   the stage refuses them with OPA's messages: a non-string path element (`import data.foo[0]` — "unexpected
   number token: expecting string"), an alias of a root document (`import data.foo as input` — "unexpected import
   alias, must not be a reserved name, got: input"), a path ending in a v1 keyword without an alias
   (`import data.foo.if` — "unexpected import path, must not end with a keyword, got: if"; `and`/`or` are not v1
   keywords, so `import data.foo.and` is fine), and the future/rego shapes: `import future` or `import future.foo`
   ("invalid import, must be `future.keywords`"), `import future.keywords.<x>` for an unknown `x` ("unexpected
   keyword, must be one of [and contains every if in not or]" — the v0 set plus `capabilities.json`'s
   future_keywords), an aliased future or rego import ("`future` imports cannot be aliased", "`rego` imports
   cannot be aliased"), and any `rego.*` but `rego.v1`/`rego.v2` ("invalid import `rego.v3`, must be one of:
   `rego.v1`, `rego.v2`"). Modules are read in the order given, as a parser reads them.
2. **A function argument that is exactly `input` or `data** (`rego_compile_error`): "args must not shadow input
   (use a different variable name)". This is OPA's first compile stage, so it fires before every later stage's
   error. The other two parts of `checkRootDocumentOverrides` — rule names and `:=` assignments — are the modules
   stage's (L004).
3. **A duplicate import** (`rego_compile_error`): "import must not shadow \<first import\>", where the first import
   is printed as OPA prints it ("import data.foo", "import data.foo as bar"). Duplicates are per module, across
   all heads — `data`, `input`, `future` and `rego` all count, by their alias or last path segment.
4. **Resolve the `input` aliases.** A Var or a Ref head naming an `input` import becomes that import's ref, with
   the ref's own path appended (`b.c` with `import input.a as b` becomes `input.a.c`). The `modules` stage
   resolves the `data` aliases; this stage leaves them alone. A Var the enclosing scope declared — a function
   argument, a `:=` left side, a `some` / `some ... in` / `every` variable, anywhere in the body — is a local, not
   a use, and is left alone, as OPA's `resolveRefsInRule` leaves it. Rule head names are declarations; head path
   segments, keys and values are uses. `with` targets and values are uses.

## The no-op imports

`import rego.v1`, `import rego.v2` and `import future.keywords.*` compile to nothing here. The parser already
records what they enable (`rego.v2` and `future.keywords.and` / `.or` switch on the `and` / `or` operators;
`future.keywords` alone does not — that is the parser's, not this stage's).

## Quirks, mirrored from OPA

- An import may shadow a root document: `import input.input` makes a bare `input` in that module mean
  `input.input`, and `import data.input` does the same for `data.input` (the modules stage's doing). OPA's
  `storeGlobals` overwrites the rule globals with the import globals, alias first.
- `import future.keywords.foo.bar` is accepted by OPA (its length switch has no case for it) and enables all the
  keywords; this stage accepts it too.
- Only the first error is ever compared, so a stage that finds several reports them in OPA's order and the first
  stands.
