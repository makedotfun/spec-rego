// A JWT's text as OPA's topdown/tokens.go reads it, shared by io.jwt.decode (L088) and the io.jwt.verify_* leaves: the
// three sections, a section decoded through the base64url.decode builtin (OPA calls that builtin and embeds its error
// text), and the raw bytes of a section that decoded (the decoded string would lose bytes that are not UTF-8). It
// reaches the builtins only through the registry, so any implementation of them serves.

import { builtinError } from './operands.js';
import { builtinOf } from './registry.js';

const BASE64URL = 'base64url.decode';
const SYMBOLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The message of the RegoError `err` raised by the builtin `builtin`, without the `<builtin>: ` before it. */
export function messageOf(err, builtin) {
  const lead = `${builtin}: `;
  return err.message.startsWith(lead) ? err.message.slice(lead.length) : err.message;
}

/** The value the builtin `builtin` gives for `args`, called under the context `bctx` with its own name. */
export function callBuiltin(builtin, args, bctx) {
  return builtinOf(builtin).fn(args, { ...bctx, name: builtin });
}

/** The header, payload and signature sections of `token`, or the error OPA gives under the builtin `name`. */
export function sections(name, token) {
  const parts = token.split('.');
  if (parts.length === 1) throw builtinError(name, 'encoded JWT had no period separators');
  if (parts.length !== 3) throw builtinError(name, `encoded JWT must have 3 sections, found ${parts.length}`);
  return parts;
}

/** The string base64url.decode gives for `text`; its failure is a builtin error of bctx.name, `<prefix><message>`. */
export function decodedSection(bctx, text, prefix) {
  try {
    return callBuiltin(BASE64URL, [text], bctx);
  } catch (err) {
    if (err?.name !== 'RegoError') throw err;
    throw builtinError(bctx.name, `${prefix}${messageOf(err, BASE64URL)}`);
  }
}

/** The bytes of the base64url text `text`, which decodedSection has accepted: every 6-bit symbol in turn. */
export function sectionBytes(text) {
  const bytes = [];
  let pending = 0;
  let width = 0;
  for (const symbol of text) {
    const sextet = SYMBOLS.indexOf(symbol);
    if (sextet === -1) continue;
    pending = (pending * 64 + sextet) % 65536;
    width += 6;
    if (width < 8) continue;
    width -= 8;
    bytes.push(Math.floor(pending / 2 ** width) % 256);
  }
  return bytes;
}
