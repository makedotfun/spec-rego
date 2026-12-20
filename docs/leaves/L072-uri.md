# L072-uri

`uri.parse`, `uri.is_valid`.

Both are Go's `net/url` parsing, as OPA exposes it. `uri.parse` answers an object of the non-empty
components among `scheme`, `hostname`, `port`, `path`, `raw_path`, `raw_query` and `fragment`. The scheme
is lowercased, the hostname keeps its case, `path` and `fragment` are decoded, `raw_query` is as written,
and `raw_path` is Go's `RawPath` when Go keeps one and the decoded path otherwise: `/path%2Fwith` keeps
its escape, while `/a%21b` reports `/a!b`, because Go's own escaping of `!` in a path is `%21` and no raw
form is kept. An opaque part and a userinfo are parsed and checked but not reported, so
`mailto:user@example.com` reports only its scheme. `uri.is_valid` is whether the text parses and carries a
scheme: the empty string and a relative reference are not valid URIs.

Go's order of checks is kept, since it decides which error a doubly-bad text gets. The fragment is cut
first and checked last, and its error quotes the whole text while every other error quotes the text
without the fragment. A control character before the fragment is refused before anything else; the query
and an opaque part are never unescaped or checked; in an authority the host is checked before the
userinfo. A bracketed host must be an IP literal, an IPv6 address optionally zoned (`%25` introduces the
zone, which the hostname reports after a plain `%`); a bracketed IPv4 address or name is refused, while a
lone `]` is an ordinary reg-name character. In a reg-name host the first colon starts the port, so a
second colon makes the port invalid, except under the `postgres` and `postgresql` schemes, where the last
colon starts it. A percent escape in a host may only encode a non-ASCII byte, or `%25` itself. A bad text
is an `eval_builtin_error` carrying Go's `parse "...": ...` message, undefined without
`--strict-builtin-errors`; a non-string operand is the usual operand type error.

Inferred where the public examples do not reach: that `uri.is_valid` requires a scheme rather than merely
a successful parse, that no userinfo or opaque component is ever reported, that `raw_path` falls back to
the decoded path rather than to Go's `EscapedPath`, and the exact wording of Go's IP-literal errors
(`invalid host: ParseAddr("..."): ...`, `invalid IP-literal` for a bracketed IPv4 address). A
percent-decoded component that is not valid UTF-8 reads with U+FFFD in place of each bad byte.
