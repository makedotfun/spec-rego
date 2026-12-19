# L057-trim: trim

`trim`, `trim_left`, `trim_right`, `trim_prefix`, `trim_suffix` and `trim_space`, as Go's `strings.Trim`
and its kin, which OPA v1.23.0 calls. The first three cut leading and/or trailing code points held in the
cutset (a set of code points, not a prefix); `trim_prefix` and `trim_suffix` cut one exact affix;
`trim_space` cuts Go's `unicode.IsSpace` code points (the White_Space property). A non-string operand is
`eval_type_error`: `<name>: operand <pos> must be string but got <type>`.
