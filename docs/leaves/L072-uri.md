# L072-uri: uri.parse, uri.is_valid (Go's net/url)

The string is read as Go's `url.Parse` reads it, byte for byte. The fragment is cut first, so a
failure before it names the URL without the fragment and a failure in it names the whole; a control
character is refused before the fragment, not in it. A scheme is lower-cased; a rootless rest after
a scheme is opaque; `//` opens an authority, whose host is checked before its userinfo, a bracketed
host must hold an IPv6 address (zone included, read as `netip.ParseAddr` reads it), a port is ASCII
digits or nothing, and a host with several colons is refused unless the scheme is `postgres` or
`postgresql`. The path and fragment are percent-decoded, the raw query is kept as written with its
escapes unchecked, and bytes that are no UTF-8 read as U+FFFD, one per byte.

`uri.parse` answers an object of the components that are not empty — `scheme`, `hostname`, `port`,
`path`, `raw_path`, `raw_query`, `fragment` — userinfo and an opaque part dropped. `raw_path` is the
escaped path with an escape of a pchar other than `/` written as the character itself, so `%2F`
stays escaped and `%21` reads `!`. A failure is a builtin error carrying Go's own message,
`parse "<url>": <why>`. `uri.is_valid` is whether the string parses and has a scheme: a URI, not a
reference, so `""`, `/path` and `//example.com/path` are false and `mailto:user@example.com` true.
