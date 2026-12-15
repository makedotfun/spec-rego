# L021-not — Negation: `not expr`, undefined as true

## Semantics

A negated literal holds exactly when the literal under it does not:

- its expression is **undefined** (`not input.zzz`, `not data.t.q` for a rule that
  gives no value, a set that does not contain the key asked for);
- every value it takes is **`false`** (`not false`, `not q` for `q := false`, a
  function answering `false`). Every other defined value — `0`, `null`, `""`, `[]` —
  holds, so its negation does not;
- a **builtin error** inside what stays in the negation (a rule whose value
  errors) makes it undefined: not strict, the error is set aside and the negation
  holds; strict, it is the query's error. A nested call is taken out of the
  negation and evaluated outside it (OPA's RewriteExprTerms, the landed core
  negation), so `not 1 / 0 == 1` is itself undefined when not strict.

It **binds nothing**: the environment a negation yields is the one it was given,
however the inner expression would have bound variables, and it is asked for one
environment only, so an inner iteration stops at its first success. A conflict, a
`with` merge error and every other error OPA reports stop the query through a
negation as they do outside one; only builtin errors are turned into undefined.

## Forms

- `not expr`: a term, a ref (`not data.a[[0]]`, `not data.t.q[k]` with `k` bound), a
  call with or without an output argument, a comparison, a unification
  (`not a = f(1)`), membership (`not x in xs`, `not k, v in xs`). `not y := x` is
  the compile error `cannot assign vars inside negated expression` (the assign
  leaf's check, which this leaf's parse now reaches).
- An **explicit body** `not { … }` and a **parenthesised body** `not (… or …)`,
  `not (…; …)`, holding `and`/`or` operands as OPA's explicit bodies do (`and`
  binding tighter). Inside one, declarations are its own scope
  (`not { x := 1; x == 2 }`), and a name bound inside it does not escape. A `{`
  after `not` always opens the explicit body, so a set or object term there is
  written parenthesised: `not ({1, 2})`.
- `with` modifiers apply to the negated expression, explicit bodies included.
- A keyword right before `.` is a name: `not.foo == 1` at the start of a literal is
  a ref, and `not not.foo == 2`, `not true.foo == 4` negate one.

An explicit body is an `And` literal with `negated` and `group` set (its body in
`left`), a parenthesised `or` an `Or` one, so the compiler stages that walk
`And`/`Or` bodies resolve the names inside, the assign leaf's locals stage scopes
its declarations, and the landed declarations stage treats it as a scope of its
own. A plain negated expression is answered by the landed core negation with
OPA's lifted reading, and a negated compound by the landed logic-ops evaluator;
this leaf brings the parse forms and the safety reading.

## Safety

Every variable a negation mentions must be bound outside it. A body is reordered so
the literals that bind those variables — a unification, a ref that iterates, an
output argument — run before the negation, wherever they were written
(`not a = f(1); a = f(2)` answers `a = 2`; a negation over an iterating ref is
checked once per row). A declaration (`:=`, `some`, `some … in`) written after a
negation declares a different local and does not bind the name inside it. A variable
nothing outside binds is `rego_unsafe_var_error`, `var <x> is unsafe` — including
inside an explicit body, whose inside the compile's own safety check does not walk,
and in one branch of an `or` bound only in the other.

The compile this leaf lands over checks safety in source order, so the leaf spells a
body reordered for that check (`core/respell.js`) and applies the same reorder to
the program after the stages. Only a negation that needs a later binding literal
moves, and only behind the rest of its own body.

## Files

- `src/lang/not.js`: the parse functions, registered as syntax `literal not`
  and node `Not`.
- `src/lang/not/vars.js`: which variables a term or literal needs bound around it,
  and which a literal binds.
- `src/lang/not/safety.js`: the body reorder (spelling and after the stages) and
  the explicit-body unsafe check.
- `test/L021-not.js`, this file. No core change.

## Known limits

- A builtin error met while asking the inner expression for its first environment
  is taken as that expression being undefined. If a later branch of the same inner
  iteration would have succeeded, the negation still holds; the error escapes a
  generator that cannot be resumed, so the call site is where a landed builtin leaf
  keeps the other branches.
- Reordering a query body moves the negated literal's text behind the literals that
  bind it in the result's expressions, as the body then runs.
- `and`/`or` are read only inside an explicit or parenthesised body under `not`
  by this leaf; a top-level `not a and b` is the landed logic-ops leaf's.
- Rule heads named `import.foo` / `default.foo` are refused by the parser core
  before any leaf code runs, as with the else leaf.
