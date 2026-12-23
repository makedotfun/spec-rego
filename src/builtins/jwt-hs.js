// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/tokens.go: the token is split into its three sections (the section-count errors are
// io.jwt.decode's), the signature section is base64url-decoded (its encoding error stands bare, with no section
// named), and the answer is whether that signature is the HMAC, under the secret, of the first two sections
// joined by their period. The header and payload are never decoded or read: their `alg`, an `enc`, even bad
// JSON, change nothing. The HMAC is L087's `hmac`, sha384 included.

import { keptBytes } from '../core/kept-bytes.js';
import { sections, decodedSection, sectionBytes } from '../core/jwt-token.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { hmac } from './hmac.js';

// The bytes a string operand stands for: kept decoded bytes when it has them (core/kept-bytes.js), else the
// string itself, which L087's hmac encodes as UTF-8.
const bytesOrText = (bctx, text) => keptBytes(bctx, text) ?? text;

function verify(algorithm, name, token, secret, bctx) {
  const text = operandOf(name, 1, token, 'string');
  const key = operandOf(name, 2, secret, 'string');
  const parts = sections(name, text);
  decodedSection(bctx, parts[2], '');
  const signature = sectionBytes(parts[2]);
  const kept = keptBytes(bctx, text);
  const message = kept === undefined ? `${parts[0]}.${parts[1]}` : kept.slice(0, kept.lastIndexOf(46));
  const expected = hmac(algorithm, bytesOrText(bctx, key), message);
  return signature.length === expected.length && signature.every((b, i) => b === expected[i]);
}

for (const algorithm of ['sha256', 'sha384', 'sha512']) {
  const name = `io.jwt.verify_hs${algorithm.slice(3)}`;
  defineBuiltin(name, { fn: ([token, secret], bctx) => verify(algorithm, name, token, secret, bctx) });
}
