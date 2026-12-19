# L060-replace-substring

`replace`, `strings.replace_n` and `substring` in plain JavaScript, as OPA v1.23.0 does them.

`replace` and `strings.replace_n` work on the string's UTF-8 bytes, as Go's `strings.ReplaceAll` and
`strings.NewReplacer` do: an empty search string or pattern matches before every byte and at the end, so
replacing in a multi-byte string can split a UTF-8 sequence; the answer's invalid bytes read back as one
U+FFFD each, in JSON output and in every later builtin. `strings.replace_n` tries its patterns in the
pattern object's key order — at each position the first pattern that matches wins, however long a later
one is — and never re-scans replaced text; an empty pattern inserts at every position, before any
non-empty match there. A non-string key or value in the pattern object is an `eval_type_error` in OPA's
words (`strings.replace_n: operand 1 non-string key found in pattern object`, and likewise for a value).

`substring` counts code points. Its offset and length are read with util.Atoi64's rule (digits, a sign,
zeros after a decimal point, at most 19 characters after the sign, in int64 range), so `1.0` is an
integer operand and `1e1` is the floating-point operand error. A negative offset is the builtin error
`substring: negative offset`; any negative length means the rest of the string, and an offset past the
end is the empty string.
