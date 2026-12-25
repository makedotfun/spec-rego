# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`,
`base64url.encode_no_pad`, `base64url.decode`, `hex.encode` and `hex.decode`,
as OPA v1.23.0 runs them over Go's `encoding/base64` and `encoding/hex`. All
work on the string's UTF-8 bytes; all take a string operand, so a non-string
is an `eval_type_error` (`base64.is_valid` included).

- `base64.encode` is StdEncoding (`+` and `/`), `base64url.encode` is
  URLEncoding (`-` and `_`), both padded with `=` to a four-character quantum;
  `base64url.encode_no_pad` is RawURLEncoding, unpadded.
- `base64.decode` requires that padding: it must complete the last quantum,
  and only CR/LF may follow it. CR and LF are ignored wherever they fall, even
  between the two `=` of a pad; a space or tab is an error. The spare bits of
  a final character are masked, not checked (`QR==` decodes to `A`).
- `base64url.decode` takes the text with or without padding: `=` is appended
  until the byte length is a multiple of four, then URLEncoding's decoder
  judges it. A pad that does not complete a quantum (`aGVsbG8==`), or a length
  leaving one lone character (`a`, `abcde`), is an error, and the appended
  padding counts any newline in the length.
- `base64.is_valid` is whether StdEncoding's decoder accepts the string: the
  empty string and a newline-wrapped encoding are valid, an unpadded one
  (`aGVsbG8`, `abc`) is not.
- A base64 failure is `eval_builtin_error`: `<name>: illegal base64 data at
  input byte <n>`, the offset counting bytes of the input (for
  `base64url.decode`, of the padded-out input).
- `hex.encode` writes lowercase; `hex.decode` takes either case. Its failures
  keep Go's package prefix: `hex.decode: encoding/hex: invalid byte: U+0067
  'g'` (the quoted character appears only when Go prints the byte), or
  `hex.decode: encoding/hex: odd length hex string`. An invalid final byte of
  an odd-length string is named before its length.
- Decoded bytes that are not well-formed UTF-8 read back as one U+FFFD per
  byte that starts no well-formed sequence (Go's `utf8.DecodeRune`), so
  `count(base64.decode("2E84ZuPUd7zfvCZSNEchVpDEIj6PL7JfLpIqyxVG16k="))` is
  30.
- The module also exports `base64UrlDecode(text)`: the decoded bytes as a
  `Uint8Array`, padded or not, or `null` when the text does not decode.
