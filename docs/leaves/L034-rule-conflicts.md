# L034-rule-conflicts

Implements compile-time rule conflict detection in `src/compiler/rule-conflicts.js`:

- Registers `defineStage('conflicts', checkRuleConflicts)` and exports `checkRuleConflicts(program)`.
- Detects multiple `default` rules at the same path (`multiple default rules ...`).
- Detects mixed rule kinds (`complete`, `set`, `object`, `function`) and mismatched function arities on the same path (`conflicting rules ... found`).
- Detects package-vs-rule conflicts (`package ... conflicts with rule ...`) and ancestor-vs-descendant rule conflicts (`rule ... conflicts with:`), including function subrules under partial-object rules while allowing valid partial-object child rules.
