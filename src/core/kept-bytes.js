// The bytes behind a decoded string. A Go string holds any bytes, a string here holds characters: a decoded byte that is
// no UTF-8 reads as U+FFFD, which is how OPA prints it, but OPA still encodes such a string by the bytes it was decoded
// from (hex.encode(base64.decode("/w==")) is "ff"). So a decoder keeps the bytes of such a string here for the rest of
// the query, and an encoder asks for them. Of two decoded strings that read alike, the one decoded last counts.

const STRAY = String.fromCharCode(0xfffd);

// A query's contexts share one builtinErrors list, which keys what the query has kept.
const byQuery = new WeakMap();

const keyOf = (bctx) => bctx?.ctx?.builtinErrors;

/** Keeps `bytes` (an array of byte values) as what the string `text`, decoded from them under `bctx`, stands for. */
export function keepBytes(bctx, text, bytes) {
  const key = keyOf(bctx);
  if (key === undefined || !text.includes(STRAY)) return;
  if (!byQuery.has(key)) byQuery.set(key, new Map());
  byQuery.get(key).set(text, bytes);
}

/** The bytes kept for the string `text` in the query of `bctx`, or undefined: then they are its characters in UTF-8. */
export function keptBytes(bctx, text) {
  return text.includes(STRAY) ? byQuery.get(keyOf(bctx))?.get(text) : undefined;
}
