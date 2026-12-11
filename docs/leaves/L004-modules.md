# L004-modules — modules into a program

`src/compiler/modules.js` registers the `modules` stage and exports `treeNodeAt(tree, path)`.

The stage builds the rule tree in file-name order (`module-10.rego` before `module-2.rego`): a node is `{key, path, children, rules}`, a rule set `{path, kind, rules, default}` (its first default rule), a child keyed by the key as written (a number by its text, anything else by `keyOf`). A rule's place is its package path plus its head ref's ground prefix; a package with no rules is still a node.

A bare variable or a ref head that names a rule of the package and is not a local (an argument, a head key variable, a `:=` target, a `some` variable, a variable a ref path segment holds, or a variable a set rule's element binds) becomes the ref of that rule. A call's target is the catalogue's builtin of its dotted name, else a function of the tree in the package (in a query, with no package, a call that is no builtin has no target). No other compile error is raised here.
