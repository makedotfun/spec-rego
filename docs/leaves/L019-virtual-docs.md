# L019-virtual-docs

Virtual documents: a ref that stops above rules (a package as an object), variables in refs over the rule tree,
dynamic dispatch. Hook `extent(node, ctx)`: the object of every child's document (DESIGN.md "Rules and documents").

OPA v1.23.0 was probed for every rule below (`opa eval -f json`); the semantics are OPA's.

## The extent

- A package node is a document: `data.test`, `data.a.b`, and `data` itself are objects of their children's
  documents, recursively. An empty package (`package empty` alone) is `{}`, and so is a package whose rules are
  all undefined; an empty partial set or object inside it still stands (`{"o": {}, "s": []}`).
- A child that is a complete rule contributes its value (its default when no definition holds, a default-only rule
  included), a partial set its set, a partial object its object — children of that object included. A rule that is
  undefined contributes nothing: the key is absent, never null. A function contributes nothing either: it stands in
  no extent (`keys` of a package never names it, a default function neither, though a sub-package holding only a
  default function still stands as `{}`), and a ref naming it — `data.test.f` is the compiler's
  `function data.test.f used as reference, not called`, `k := "f"; data.test[k]` is simply undefined.
- Children are read in the order of their keys (OPA's total order, non-string ground heads `p[1]`, `p[true]`,
  `p[null]` among them), so of several errors in one extent the first reported is at the smallest key: with `z`
  defined before `a`, both conflicting, `data.test = x` reports `rule data.test.a produced conflicting values`.
  Under `--strict-builtin-errors` the same order decides between a builtin error and a conflict.
- A builtin error in a child rule makes that rule undefined and the key absent (non-strict); the rest of the
  extent stands.

## Refs over the tree

- A ground segment descends to the child it names without reading the rest of the package: `data.test.b` beside a
  conflicting `a`, and `data.test.p.q.r` beside a conflicting `p.q.z`, answer normally. A segment whose term gives
  values — a bound variable, a ref, a call — dispatches dynamically to the child it names (`a[b].c` with
  `b := "b"`), a number by its written text (`p[1]` is found by `data.test.p[1]`, not by `data.test.p[1.0]`).
- An unbound variable segment ranges over the whole document at that point: `data[k]`, `data.a[k]`,
  `data.test[k][j]` bind each key of the extent (nested packages included, which the seed's reduced walk dropped)
  in key order. The extent is read whole first, so a conflict anywhere in it is that read's error even when only
  one key would match (`data.test[k] = 1` beside a conflicting `z` errors); a non-strict builtin error only omits
  its key.
- At a partial object a ground segment asks for that key alone: a conflict on another key raises nothing there,
  while the whole object and a variable segment raise it. Beside the object, a child document of the same key: a
  child that is a package conflicts with a value the object gives that key whatever the values
  (`object keys must be unique`, even when the extent equals the value, and without reading the package), a child
  that is one rule only when its value differs (equal stands, an undefined child leaves the object's value).
- A function is never dispatched to dynamically: `data.lib[name](1)` is a compile error in OPA
  (`undefined function data.lib[name]`, or `called function data.lib[name] shadowed` for a local `name`), owned by
  the type-check and assign leaves, not this one; this leaf only keeps functions out of documents.

## Base documents (the L020 boundary)

- Base data under a package merges into its extent key by key, recursively where a sub-package and the base both
  hold an object, for whole reads and variable segments alike (`data[k]` ranges over base and virtual keys
  together). Base data at a rule's own path — complete, partial set, partial object, or a scalar over a package —
  is the compiler's `conflicting rule for data path … found`, checked before evaluation, so a rule's document
  never merges and an undefined rule never falls back to base data. Two gaps stay with their owners: base data at
  a function's path is not yet refused by that check, and rule kinds mixed with child rules
  (`p := 1` beside `p.q := 2`) are L034-rule-conflicts' compile error, not an extent.

## Recursion

- A rule reading an extent that contains itself is the recursion error (`p := data.test` reports
  `rule data.test.p is recursive: data.test.p -> data.test.p`); a rule reading another package's extent, or
  ranging over it into a partial rule, is ordinary evaluation.
