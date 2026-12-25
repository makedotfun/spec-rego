# L021-not: Negation

`not expr` holds once, binding nothing of its own, exactly when `expr` has no solution
under the bindings around it: an undefined ref, a `false` value, an undefined or `false`
call, a unification that cannot hold.

- Parsing reads one expression literal after `not`: a term with an optional `=` or `:=`
  and a second term, membership included (`not x in xs`, `not k, v in xs`). The `:=` form
  parses and is refused by the locals stage (`cannot assign vars inside negated
  expression`). `not some …` and `not every …` are parse errors.
- `not { … }` and `not (…)` go to the `logic` table's `not` entry (L037-logic-ops): an
  explicit body or a group where the module imports the keyword, a plain negated set,
  object or parenthesised term where it does not.
- Evaluation is core/negation.js, imported by this leaf: what OPA's compiler takes out of
  a negated expression is evaluated outside first, binding the variables of its refs
  there, and the rest must have no solution. A negated `and`/`or` group and a negated
  membership call are decided by their own leaves in front of it.
