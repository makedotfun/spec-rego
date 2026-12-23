# L070-base64-hex

base64.encode, base64.decode, base64.is_valid, base64url.encode,
base64url.encode_no_pad, base64url.decode, hex.encode, hex.decode, and the
shared `base64UrlDecode(text)` export (bytes as Uint8Array, padded or not, or
null). OPA v1.23.0 over Go's encoding/base64 and encoding/hex: UTF-8 bytes in
strings, StdEncoding padding required with CR/LF ignored, RFC 7515 padding
restoration for base64url.decode, Go's error words letter for letter.
