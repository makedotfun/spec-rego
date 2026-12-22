# L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object

Go's `net/url`, as OPA's url builtins use it (topdown/url.go).

`encode` is `QueryEscape` over the string's UTF-8 bytes: the alphanumerics and `-` `_` `.` `~` stay as they are, a space
becomes `+`, and every other byte is `%XX` in upper-case hex. `decode` is `QueryUnescape`: `+` is a space, `%XX` is that
byte, and a `%` not followed by two hex digits is an error (`invalid URL escape "%zz"`), which is undefined unless
strict.

`encode_object` is `url.Values.Encode`: an object whose keys are strings and whose values are a string, an array of
strings or a set of strings. The keys are written in sorted order, a set's members are written in the order a set
iterates, an array's in its own order, and each pair is `key=value` with both sides escaped, joined with `&`. A value of
another type, or a key that is not a string, is a type error.

`decode_object` is `ParseQuery`: the query split at `&`, each segment split at its first `=` (a segment with no `=` gets
`""`), both sides unescaped, and every key answered with the array of its values in the order the query lists them.
An empty query is the empty object, and a segment that is empty is skipped.
