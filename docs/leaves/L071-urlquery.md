# L071-urlquery

`urlquery.encode`, `urlquery.decode`, `urlquery.encode_object`, `urlquery.decode_object` (Go's net/url).

Go's `QueryEscape` and `QueryUnescape` over the text's UTF-8 bytes: alphanumerics and `-_.~` stand, a
space is `+`, every other byte is `%XX`; decoding reads `+` back to a space and refuses a bad escape in
Go's words (`invalid URL escape "%zz"`).

`encode_object` is `url.Values.Encode`: keys in sorted order, a string value once, an array's or set's
values each in turn, key and value escaped. `decode_object` is `url.ParseQuery`: `&`-separated
`key=value` pairs — a bare key's value is empty, an empty segment is skipped, a `;` is Go's error —
with values gathered per key in order.
