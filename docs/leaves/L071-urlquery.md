# L071-urlquery

urlquery.encode, urlquery.decode, urlquery.encode_object and
urlquery.decode_object, following OPA v1.23.0 over Go's net/url: QueryEscape
and QueryUnescape for the string pair (a space is "+", a bad escape is
`invalid URL escape "<text>"`), and for encode_object the ast.JSON conversion
first — non-string keys become their Go JSON text, set values arrays — then
url.Values.Encode with keys in byte order. decode_object is url.ParseQuery,
semicolon parts and error precedence included, answering an object of each key
to its values in order.
