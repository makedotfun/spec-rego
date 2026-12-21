# L072-uri

`uri.parse` and `uri.is_valid`, in `src/builtins/uri.js`.

Go's `net/url.Parse`. `uri.parse` answers an object of the parts that are present: `scheme`, `hostname`
(port and IPv6 brackets stripped), `port`, `path` (percent-decoded), `raw_path` (Go's `EscapedPath`),
`raw_query` and `fragment` (percent-decoded); an opaque part and userinfo are validated but not answered.
`uri.is_valid` is whether the text parses as an absolute URI. A parse failure is
`uri.parse: parse "<text>": <reason>` with Go's reason.
