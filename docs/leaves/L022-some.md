# L022-some: Declared locals

`some x, y` declares locals of the body it stands in. From there on each name is a new
variable, shadowing any outer one; the locals stage (L012-assign) renames it apart,
refuses a second declaration and reports one nothing uses (`declared var x unused`). The
literal itself binds nothing and holds once, under the env around it.

- One parse entry reads both forms that start with the keyword. A term followed by `in`,
  or two terms and then `in`, is `some … in` (L024-some-in): the terms are patterns, read
  tighter than `in`, and are handed to the `some in` entry, which reads the domain.
- Anything else is a declaration, and every name in it must be a variable. A bare `data`
  or `input` is read as the variable it declares, so later stages give OPA's answer for
  it. A pattern with no `in` after it (`some [a, b]`, `some 1`) is a parse error.
- A declared variable is bound by the rest of the body, including by iteration inside a
  later `equal`: `some foo; foo == input.foos[foo]` evaluates the ref first (as OPA's
  planner hoists it), binding `foo`, and only then compares.
