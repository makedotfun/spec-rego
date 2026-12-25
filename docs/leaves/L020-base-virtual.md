# L020-base-virtual: Virtual over base documents

Base data and rules under one path, as OPA v1.23.0's topdown reads them (`evalTree`).

- A ref into `data` that ends above the rules is one document: the base document with the values of the rules below
  merged into it at any depth. Where the two do not both have an object, the base document's value stands. A rule
  without a value and a function add nothing; a package without rules adds `{}`.
- A ref that goes on from there with a variable, or a pattern with one, takes the base document's keys and then those
  only the rules have. Each key is walked on as if it had been written in the variable's place, so that a rule is
  evaluated only where the ref reads it. A segment that is an expression is evaluated first.
- A rule may not stand where base data does, nor below a base value that is no object, an array included: `conflicting
  rule for data path a/b/p found`, before any query runs, so the merge never has a rule's value and a base value for one
  path. It is OPA's `CheckPathConflicts`: down the rule tree, functions included, no further than a node that conflicts;
  a key that is no string ends the way, as it cannot meet the data. The errors go in the order of the rules' locations.
- OPA finds these conflicts in the stage that checks the rules against each other, before the safety, recursion and type
  checks. The compile here ends before the data is read, so `src/core/begin.js` holds a refusal by one of those checks
  until the query begins, and the first Context of the query (`src/core/env.js`) lets the leaf's check speak first. The
  compile takes the modules over from its caller's list, so `checkBaseConflicts`, which `src/index.js` still calls in
  between, finds none: it does not know functions and arrays, and would name another rule first.
- A key that is no string beside the rules, `data.a.b[1]`, reads the base document. OPA refuses one only as the first or
  second segment of a ref, and only with rules below; `refs.js` takes the compiler's other refusals back.

`src/eval/base-virtual.js` stands in front of the evaluation of refs; `documents.js` holds the merge and the keys,
`conflicts.js` the check against the data, `refs.js` the keys that are no strings.
