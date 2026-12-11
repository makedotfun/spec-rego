# L008-default — `default` rules and functions

A default answers when every definition of its rule is undefined, and only then. `default p := 1`
answers `1` for a rule with no definitions, and for one whose definitions are all undefined;
when a definition answers, the default is never read. The three spellings answer alike: `:=`,
`=` (assigned, though the rule's `assign` flag says otherwise), and bare (`default p` answers
`true`). A default under a ground multi-segment head (`default p.q := 1`) answers its path and
shows in the extent of every ancestor. A rule reading a default from its body sees the default
value, and a default merges across modules in file order.

The value is a ground term — the parser forbids a ref, call or var anywhere inside it — so
evaluating a default reads no rule and calls no builtin: it answers exactly one value, or none
when the term itself is undefined (a set holding a composite, `default p := {[1]}`). A default
that cannot be valued answers nothing. A definition that conflicts stops the query with
`eval_conflict_error`; the default does not hide it.

## Where it is implemented

- `src/lang/default.js` registers the `default` rule entry: its `value` evaluates the default
  rule's (always empty) body and then its value term, or `true` for a bare default.
- `src/core/env.js` (`RuleCache`): after a complete rule set's own value is computed, and also
  when a stored value is already undefined, the cache asks the default entry once and stores
  what it answers. The second path matters because a nested read computes a rule set directly,
  past the cache, and stores undefined before the default is asked. A default that answers
  undefined is remembered, so it is not re-run on every read.

Nothing else is touched. `src/lang/complete.js` keeps its one case — an assigned default beside
definitions — and this cache fallback covers the rest: a default on its own, a bare or `=` default,
a default under a multi-segment head, and a default read from another rule's body.

## Not this leaf

- A function default (`default f(x) := 0`) has arguments, so the `default` entry cannot value it:
  a call supplies the arguments, and the function leaf's call path (L011-functions) is the one
  that may ask for it. Calling one today answers undefined.
- The error for several defaults is L034-rule-conflicts'. Today the last default wins.
- A default on a set or object rule is already refused at compile time (`conflicting rules ...`).
