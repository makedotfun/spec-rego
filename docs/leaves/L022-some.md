# L022-some

`some x, y` declares each named variable a local of its body.

- The literal's parse function (`src/lang/some.js`) reads the declared names. When `in` follows the first name,
  or a `k, v` pair, the form is `some … in` (L024-some-in): the literal is handed to the `some in` syntax entry
  with the parser standing just after `some`, and while that leaf is a stub the `SomeIn` node is built here in
  the parser core fallback's shape, so the form parses as it did before.
- Evaluating the declaration drops any outer binding of the declared names (`Env.without` in
  `src/core/env.js`), so the local starts unbound and shadows an outer body, a rule, or a root document of the
  same name. The core answers a `Some` literal itself, so the leaf intercepts it.
- `src/lang/some/scope.js` walks each body once compilation has passed. A name that was referenced, assigned or
  declared above its `some` in the same body, or that is an argument of the rule, is OPA's declaration conflict
  (`var x referenced above`, `var x assigned above`, `var x declared above`, `arg x redeclared`), and a `:=`
  below the declaration may not assign the declared name. A nested body is a scope of its own.
- A declared `input` or `data` shadows the root document: a bare mention of the name from the declaration on,
  and in the rule head, is rewritten to the variable. A mention above the declaration and a `with` target still
  name the document.

The unused declaration and the shadowed function are the `locals` stage's checks (L012-assign), which already
ran on a copy of the program.

- A declared local first mentioned bare in a term that also holds it as a ref index (`foo == input.foos[foo]`)
  is bound by enumerating that ref, as OPA's safety rewrite binds it: the leaf intercepts a call's and a
  collection's evaluation to run the ref-bearing part first when a bare mention is still unbound, and leaves
  every other term to the core. A head naming a shadowed root (`q := data if { some data; … }`) is likewise
  not the recursion the modules stage reads it as before the rewrite.
