# L072-uri

`uri.parse`, `uri.is_valid` (Go's net/url).

`uri.parse` is Go's `url.Parse` answering the fields OPA reports, each only when non-empty: `scheme`
(lowercased), `hostname`, `port`, `path`, `raw_path`, `raw_query`, `fragment`. An opaque part
(`mailto:user@example.com`) and userinfo are parsed and dropped. `raw_path` is the path re-escaped
segment by segment, so an escape Go need not have made (`%21`) reads back plain while one that carries
meaning (`%2F`) stands.

A bad URL is the builtin error in Go's words: `parse "<url>": invalid port ":x" after host`,
`net/url: invalid userinfo`, `missing ']' in host`, an ASCII escape in a host refused as an invalid
URL escape. `uri.is_valid` is whether the text parses, the empty text answering false.
