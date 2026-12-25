# L089-jwt-hs: io.jwt.verify_hs256, _hs384, _hs512

The signature is the HMAC of the first two sections as they are written. They are not decoded, so a token `io.jwt.decode`
refuses may still verify.

Tests: `node --test test/L089-jwt-hs.js`. Their expected outcomes were taken from OPA v1.23.0.

## Notice: Open Policy Agent

The behaviour and the messages follow OPA v1.23.0 (Copyright The OPA Authors, Apache License, Version 2.0, whose text is in
NOTICE.md).
