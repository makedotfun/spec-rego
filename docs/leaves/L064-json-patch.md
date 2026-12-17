# L064-json-patch: JSON Patch and pointer escaping

`json.patch(target, patches)` applies RFC 6902 operations (`add`, `remove`, `replace`, `move`, `copy`,
`test`) in order, atomically: any failure is a builtin error, so the call is undefined unless strict. A
`path`/`from` is a string split on `/` — a leading slash contributes no token, so `""` is the whole
document, `"/"` the empty-string key, and `"foo/bar"` equals `"/foo/bar"` — with each segment unescaped
(`~1` is `/`, then `~0` is `~`), or an array whose elements are the tokens themselves, which addresses
set elements and non-string object keys. String segments stay strings: `"1"` is an object key and is read
as an index only against an array, where an index is digits with no leading zero (or an integer number
token), `add` may insert at the length or at `"-"`, and the other operations need the element present.
Against a set the token is an element: `add` needs the value to be that element, `replace` swaps it for
the value, and modifying inside an element replaces it in the set. `move` is remove then add, so it
cannot move a value into its own child; extra operation members are ignored; removing the whole document
fails. `json.pointer_escape(token)` replaces `~` with `~0` and `/` with `~1`, the inverse of the segment
unescaping.
