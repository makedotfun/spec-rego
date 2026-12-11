# L003-parser — the parser core

`src/parser/` exports `parseModule(text, index)` and `parseQuery(text)`, and the `Parser` object the syntax tables' parse functions receive (`peek`, `next`, `at`, `accept`, `expect`, `fail`, `parseTerm`, `parseLiteral`, `parseBody`, `parseRef`, `text`, `mark`, `reset`).

Modules are `package <ref>`, imports, then rules. A rule is `[default] <ref>[(args)] [contains <term> | := <term> | = <term>] [if] [{ <body> } | <literal>] [else ...]...`; its kind is function (args), set (`contains`), object (only the last segment non-ground), ref (a non-ground segment before the last) or complete (all ground). A rule needs a value or a body, and `else` only follows a rule with a body. `walkAst` visits every node of an AST.

Bodies: a query's literals need no separator but may not end in `;`; a rule's body needs `;` or a newline between its literals and may not end in `;` before `}`. A literal is a keyword literal (`not`/`some`/`every`, from the syntax table), else a term with an optional `=`/`:=` second term (a Call of `eq`/`assign`), `with` modifiers, and `and`/`or` when the module enabled them. A `:=` target named `input` or `data` is a variable, not the root document.

Terms climb the infix precedence (`in` 10, relations 20, `|` 30, `&` 40, `+`/`-` 50, `*`/`/`/`%` 60); the `k, v in xs` comma form is handed to the `in` entry. A ref suffix (`.`, `[`, `(`) is taken only when adjacent to the term before it, and a `.` segment only when the segment follows it with no gap; no suffix follows a scalar or a parenthesised term. The empty set is the three tokens `set ( )`. Each `_` gets its own name `_$<n>`.
