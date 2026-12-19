# L060-replace-substring

`replace(s, old, new)` is Go's `strings.ReplaceAll` (the empty `old` matches before every code point and
at the end). `strings.replace_n(patterns, s)` scans `s` once left to right, trying the pattern object's
string-to-string replacements in key order at each position — the first match wins, never the longest —
emits the replacement without re-scanning it, and continues after the matched text; the empty pattern
matches at every position including the end, before other patterns there, which then still get their
turn. A non-string pattern key or value is `eval_type_error` in OPA's words. `substring(s, start, length)`
counts code points: a negative offset is a builtin error (`substring: negative offset`), an offset past
the end is `""`, a negative length takes the rest, and an over-long length is clamped; its indices are
OPA's IntOperand integers (digits, zeros after a decimal point allowed), anything else refused as a
floating-point number. Strict mode raises these errors, non-strict mode leaves the call undefined.
