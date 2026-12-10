// L002-lexer: The lexer: every token of Rego v1, strings and raw strings with their escapes, numbers, comments kept
// aside, the newline flag. Its row is in DESIGN.md "Leaves".

import { KEYWORDS, PUNCTUATION } from '../core/syntax.js';
import { RegoNumber } from '../core/number.js';
import { CODES, regoError } from '../core/errors.js';
import { lexemeOf } from '../core/registry.js';

// tokenize(text): the tokens of `text`, ending with one `eof` token, and its comments: {tokens, comments}; a text OPA
// cannot scan is a rego_parse_error.
export function tokenize(text) {
  const tokens = [], comments = [];
  let pos = 0, line = 1, col = 1, nl = false;
  const fail = () => { throw regoError(CODES.parse, `unexpected token at ${line}:${col}`); };
  function advance(raw) {
    for (const ch of raw) {
      if (ch === '\n') { line++; col = 1; nl = true; }
      else col++;
    }
    pos += raw.length;
  }
  function quoted() {
    const start = pos, quote = text[pos];
    let end = pos + 1;
    while (end < text.length) {
      if (text[end] === quote) {
        const raw = text.slice(start, end + 1);
        if (quote === '`') return [raw, raw.slice(1, -1)];
        try { return [raw, JSON.parse(raw).toWellFormed()]; } catch { fail(); }
      }
      if (quote === '"' && text[end] === '\\') end++;
      end++;
    }
    return fail();
  }
  while (pos < text.length) {
    const rest = text.slice(pos), ch = text[pos];
    if (/[ \t\r\n]/.test(ch)) { advance(ch); continue; }
    if (ch === '#') {
      const raw = rest.match(/^[^\r\n]*/)[0];
      comments.push({ text: raw, line, col }); advance(raw); continue;
    }
    let type, value, raw;
    if (ch === '"' || ch === '`') { [raw, value] = quoted(); type = 'string'; }
    else if (/[0-9]/.test(ch)) {
      raw = rest.match(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/)[0];
      if (/[0-9a-zA-Z_]/.test(rest[raw.length] ?? '')) fail();
      type = 'number'; value = new RegoNumber(raw);
    } else if (/[a-zA-Z_]/.test(ch)) {
      raw = rest.match(/^[a-zA-Z_][a-zA-Z0-9_]*/)[0];
      value = raw; type = KEYWORDS.includes(raw) ? 'keyword' : 'ident';
    } else {
      raw = PUNCTUATION.find((p) => rest.startsWith(p));
      if (!raw) {
        const lex = lexemeOf(ch);
        if (!lex) fail();
        tokens.push(lex({ text, pos, line, col, advance })); continue;
      }
      type = 'punct'; value = raw;
    }
    tokens.push({ type, value, text: raw, start: pos, end: pos + raw.length, line, col, nl });
    advance(raw); nl = false;
  }
  tokens.push({ type: 'eof', value: null, text: '', start: pos, end: pos, line, col, nl });
  return { tokens, comments };
}
