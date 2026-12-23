# L072-uri: uri.parse, uri.is_valid

`uri.parse(s)` is Go's `url.Parse` as OPA v1.23.0 calls it, answering an object of the non-empty components
only: `scheme` (lowercased), `hostname` and `port` (`URL.Hostname` and `URL.Port`, so brackets and a valid port
are stripped from the host), `path` with `raw_path` beside it, `raw_query` and `fragment`. The opaque part, the
userinfo and ForceQuery never appear: `mailto:user@example.com` is `{"scheme": "mailto"}`, and a lone trailing
`?` leaves no trace. `raw_path` is `URL.RawPath` when Parse set it and the path itself when it did not — RawPath
is set exactly when the default escaping of the decoded path differs from the path as written, so `/a%21b` has
path and raw_path `/a!b`, `/a%20b` has both `/a b`, and `/path%2Fwith` keeps raw_path `/path%2Fwith`.
`uri.is_valid(s)` is false for the empty string and otherwise whether Parse succeeds, so a bare space and a
control character in the fragment are valid, and a control character before the `#` is not.

The parse follows Go step for step on byte strings (`src/builtins/uri/bytes.js`), because percent-decoding can
make bytes that are not valid UTF-8: such a byte reads back as U+FFFD, as Go's JSON encoding of the string
writes it. The fragment is cut at the first `#` before anything else, and an error before it quotes the URL
without the fragment while an error in it quotes the whole. Then the scheme, the query split, opaque rootless
paths, the first-segment colon rule, and the authority: the host is checked before the userinfo, colons in the
host start the port at the first colon for http and https and at the last for any other scheme, a host escape is
only for non-ASCII bytes (`%25` apart), and an IP-literal host goes through `netip.ParseAddr`
(`src/builtins/uri/netip.js`), its error wrapped as `invalid host: ParseAddr("..."): ...`, an IPv4 literal
refused as `invalid IP-literal`. A failure is `eval_builtin_error` with Go's message letter for letter,
`uri.parse: parse "<url>": <error>`, the URL Go-quoted; without `--strict-builtin-errors` the call is undefined.
A non-string operand is the catalogue's type error.

Tests: `test/L072-uri.js` (expected outcomes are OPA v1.23.0's).
