# L022-some

`some x, y` declares `x` and `y` as locals of the rest of the body, so they shadow any rule or package name and must be
bound by a later literal. The literal itself evaluates to the incoming bindings.

- Parsing: `some` followed by variables only is a Some literal; when `in` follows the first or second variable the
  literal is handed to the `some in` entry (L024).
- Queries: OPA drops declarations from a query's expressions, so `some i; input.xs[i]` reports one expression.
- Evaluation order: in a call such as `foo == input.foos[foo]`, a declared local that appears both bare and in a
  reference's path is bound by evaluating the reference first, as OPA does.
