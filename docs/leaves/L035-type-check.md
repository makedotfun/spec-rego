# L035-type-check

The `functions` and `types` compile stages, in `src/compiler/type-check.js` with inference in
`src/compiler/type-check/infer.js` and the subtype relation in `src/compiler/type-check/subtype.js`.
Exports `checkFunctions(program)` and `checkTypes(program)`; both register themselves as stages.

`checkFunctions` reports a call no builtin or rule defines as `undefined function <name>`.

`checkTypes` infers the type of every rule set and function to a fixed point — a complete rule or
function result is the union of its definitions' value types (a valueless rule is boolean), a set
rule is a set of its element type, an object rule an object of its key and value types, and a
function parameter takes the declared type of the builtin argument its body passes it to. It then
checks each call's arguments against the catalogue declaration or the inferred signature
(`<name>: invalid argument(s)`), an output argument against the result type, and each ref against
the type it indexes (`undefined ref: <ref>` when a known object or array cannot hold the segment).
A union is accepted where one member fits, as OPA accepts a rule defined with two types; `input`
and base `data` are `any`, so only what the program defines can be known wrong. An undefined ref
through `data` is reported after the call it stands in, in OPA's order.

Unification (`=`) and membership (`in`) of two known, disjoint types are a `match error`, as are
a static array or object matched against one of another shape; a scalar or empty domain matches
nothing and errors nothing. A function parameter matched against a known type by `=`, `==` or `in`,
or declared by a pattern argument, takes that type, unless another definition leaves it free. The
empty set's element type is the bottom type: indexing `set()` is an undefined ref and `set()`
matched against `set()` a match error, while a rule defined as `set()` alone still has type `any`
as a value. A called rule is `function <name> has arity 0, got N argument(s)`.
