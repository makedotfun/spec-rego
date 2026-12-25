// METADATA blocks: the two texts OPA writes back from what a block holds: a term of a schema's ref and a URL.
//
// A term of a schema's ref as OPA v1.23.0's Term.String writes it (ast/term_appenders.go, policy_appenders.go), for
// the parts of a schema path that are no string (`input[1.0]`, `input.x[_]`, `[1, x][0]`): a wildcard is `_` (the
// parser's own name for it is never shown), a scalar its value's text, a set's members and an object's keys stand in
// OPA's order of terms, a call is `name(args)` (an operator by its builtin's name: `x == 1` is `equal(x, 1)`, `-x` is
// `minus(0, x)`, `x := 1` is `assign(x, 1)`) save a whole expression `x = 1` and an operator that is a
// comprehension's element (`[(x + 1) | ...]`), and a ref is its head and each name dotted when it can be a variable,
// else in brackets.
//
// Follows OPA (Copyright The OPA Authors, Apache License 2.0).
//
// A related resource's ref as OPA writes it back: Go's url.Parse of the text, then the URL's String() (net/url): the
// scheme lower-cased, the user and the host, the path and the fragment escaped again where the text holds what Go
// must escape (`not a url` is `not%20a%20url`, `é` is `%C3%A9`), the query as written. Ported from Go's net/url
// (url.go: shouldEscape, escape, validEncoded, URL.String), Copyright 2009 The Go Authors, under Go's BSD-style
// licence. The text is first parsed by go-url.js, which refuses it in Go's words.

import { catalogueEntry } from '../catalogue.js';
import { KEYWORDS } from '../syntax.js';
import { compareTerms, inOrder } from '../term-order.js';
import { quote, textOf } from '../text.js';
import { utf8Bytes } from './characters.js';
import { parseUrl } from './go-url.js';

const WILDCARD = /^_\$\d+$/;
const DOTTED = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NEEDS_QUOTE = /[\\\p{Cc}]/u;
const KEYWORD_SET = new Set(KEYWORDS);

const listed = (items) => items.map(termText).join(', ');
const bodyText = (body) => body.map(literalText).join('; ');
const nameOf = (call) => (call.fn.path.length === 0 ? call.fn.head.name : null);

function segmentText(segment) {
  if (segment.kind !== 'Scalar' || typeof segment.value !== 'string') return `[${termText(segment)}]`;
  const name = segment.value;
  if (DOTTED.test(name) && !KEYWORD_SET.has(name)) return `.${name}`;
  return NEEDS_QUOTE.test(name) ? `[${quote(name)}]` : `["${name}"]`;
}

// A ref; a string at its head is written bare.
function refText(ref) {
  const head = ref.head.kind === 'Scalar' && typeof ref.head.value === 'string' ? ref.head.value : termText(ref.head);
  return `${head}${ref.path.map(segmentText).join('')}`;
}

// The element of a comprehension: an operator of two operands stands infix, in parentheses.
function elementText(term) {
  const infix = term.kind === 'Call' && term.args.length === 2 ? catalogueEntry(nameOf(term) ?? '')?.infix : null;
  if (!infix || infix === 'in') return termText(term);
  return `(${elementText(term.args[0])} ${infix} ${elementText(term.args[1])})`;
}

// The order OPA keeps the members of a collection in: as core's, but a call stands after every other term and a
// wildcard before every other variable.
const placed = (terms, termOf) => {
  const calls = terms.filter((item) => termOf(item).kind === 'Call');
  const wild = (item) => termOf(item).kind === 'Var' && WILDCARD.test(termOf(item).name);
  const others = terms.filter((item) => termOf(item).kind !== 'Call' && !wild(item));
  const first = others.findIndex((item) => termOf(item).kind !== 'Scalar');
  const at = first < 0 ? others.length : first;
  return [...others.slice(0, at), ...terms.filter(wild), ...others.slice(at), ...calls];
};

const keyOrder = (entries) => placed([...entries].sort(([a], [b]) => compareTerms(a, b)), ([key]) => key);

function setText(term) {
  return term.items.length === 0 ? 'set()' : `{${listed(placed(inOrder(term.items), (item) => item))}}`;
}

// A part of a template string: its own characters, and an expression that is a string, in Go's escapes with a `{`
// that would open an expression escaped too; any other scalar as its text; any other expression in braces.
function partText(part) {
  const value = part.kind === 'Scalar' ? part.value : part;
  if (typeof value === 'string') return quote(value).slice(1, -1).replace(/(?<!\\)\{/g, '\\{');
  return part.kind === 'Scalar' ? textOf(value) : `{${termText(part)}}`;
}

const TEXTS = {
  Scalar: (term) => textOf(term.value),
  Var: (term) => (WILDCARD.test(term.name) ? '_' : term.name),
  Ref: refText,
  Call: (term) => `${termText(term.fn)}(${listed(term.args)})`,
  ArrayTerm: (term) => `[${listed(term.items)}]`,
  SetTerm: setText,
  ObjectTerm: (term) => `{${keyOrder(term.entries).map(([key, value]) => `${termText(key)}: ${termText(value)}`).join(', ')}}`,
  ArrayCompr: (term) => `[${elementText(term.term)} | ${bodyText(term.body)}]`,
  SetCompr: (term) => `{${elementText(term.term)} | ${bodyText(term.body)}}`,
  ObjectCompr: (term) => `{${elementText(term.key)}: ${elementText(term.value)} | ${bodyText(term.body)}}`,
  Template: (term) => `$"${term.parts.map(partText).join('')}"`,
};

/** termText(term): `term` (a node of the parser) as OPA's Term.String writes it. */
export function termText(term) {
  return TEXTS[term.kind]?.(term) ?? term.text;
}

const keyed = ({ key, value }) => (key === null ? termText(value) : `${termText(key)}, ${termText(value)}`);

const LITERALS = {
  Expr: ({ term }) => (term.kind === 'Call' && nameOf(term) === 'eq' && term.args.length === 2 ? `${termText(term.args[0])} = ${termText(term.args[1])}` : termText(term)),
  Some: ({ vars }) => `some ${listed(vars)}`,
  SomeIn: (literal) => `some ${keyed(literal)} in ${termText(literal.domain)}`,
  Every: (literal) => `every ${keyed(literal)} in ${termText(literal.domain)} { ${bodyText(literal.body)} }`,
};

// A literal of a body as OPA's Expr.String writes it, its negation and its modifiers included.
function literalText(literal) {
  const text = LITERALS[literal.kind]?.(literal) ?? literal.text;
  const modifiers = literal.with.map(({ target, value }) => ` with ${termText(target)} as ${termText(value)}`);
  return `${literal.negated ? 'not ' : ''}${text}${modifiers.join('')}`;
}

const isAlnum = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const HOST_KEEP = new Set([..."!$&'()*+,;=:[]<>\""].map((ch) => ch.charCodeAt(0)));
const RESERVED = new Set([...'$&+,/:;=?@'].map((ch) => ch.charCodeAt(0)));
const MARKS = new Set([...'-_.~'].map((ch) => ch.charCodeAt(0)));
const RESERVED_ESCAPED = { path: '?', user: '@/?:', fragment: '' };
const FRAGMENT_KEEP = new Set([...'!()*'].map((ch) => ch.charCodeAt(0)));

// Go's shouldEscape for the modes a URL's String uses: path, user (userinfo), host and fragment.
function shouldEscape(c, mode) {
  if (isAlnum(c) || MARKS.has(c)) return false;
  if (mode === 'host') return !HOST_KEEP.has(c);
  if (RESERVED.has(c)) return RESERVED_ESCAPED[mode].includes(String.fromCharCode(c));
  return !(mode === 'fragment' && FRAGMENT_KEEP.has(c));
}

// Go's escape of bytes in a mode: every byte that must be escaped as %XX, in upper case.
const escape = (bytes, mode) => bytes.map((c) => (shouldEscape(c, mode) ? `%${c.toString(16).toUpperCase().padStart(2, '0')}` : String.fromCharCode(c))).join('');

// The bytes of `text` with each %XX made its byte (the text is one Go accepted).
function unescape(text) {
  const bytes = utf8Bytes(text);
  const out = [];
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 37) {
      out.push(Number.parseInt(String.fromCharCode(bytes[i + 1], bytes[i + 2]), 16));
      i += 2;
    } else out.push(bytes[i]);
  }
  return out;
}

const SUB_DELIMS = new Set([..."!$&'()*+,;=:@[]%"].map((ch) => ch.charCodeAt(0)));
const validEncoded = (text, mode) => utf8Bytes(text).every((c) => SUB_DELIMS.has(c) || !shouldEscape(c, mode));

// Go's EscapedPath and EscapedFragment: the text as written when it is a valid escaping, else escaped again.
const escaped = (raw, mode) => (validEncoded(raw, mode) ? raw : escape(unescape(raw), mode));

// The userinfo as Userinfo.String writes it.
function userText(userinfo) {
  const colon = userinfo.indexOf(':');
  const parts = colon < 0 ? [userinfo] : [userinfo.slice(0, colon), userinfo.slice(colon + 1)];
  return parts.map((part) => escape(unescape(part), 'user')).join(':');
}

// [path as written, userinfo as String writes it or null] of what follows the scheme, and whether it has an authority.
function located(scheme, rest) {
  if (!rest.startsWith('//') || (scheme === '' && rest.startsWith('///'))) return { pathRaw: rest, user: null, authority: false };
  const slash = rest.indexOf('/', 2);
  const auth = slash < 0 ? rest.slice(2) : rest.slice(2, slash);
  const at = auth.lastIndexOf('@');
  return { pathRaw: slash < 0 ? '' : rest.slice(slash), user: at < 0 ? null : userText(auth.slice(0, at)), authority: true };
}

// The `//`, the userinfo and the host as String writes them.
function authorityText(scheme, rest, host, { user, authority }, path) {
  const omitHost = !authority && scheme !== '' && rest.startsWith('/');
  if ((scheme === '' && host === '' && user === null) || (omitHost && host === '' && user === null)) return '';
  const slashes = host !== '' || path !== '' || user !== null ? '//' : '';
  return `${slashes}${user === null ? '' : `${user}@`}${escape(utf8Bytes(host), 'host')}`;
}

// What follows the scheme of a URL that is not opaque, as String writes it; `written` is what comes before it.
function hierarchical(scheme, rest, host, written) {
  const where = located(scheme, rest);
  const path = where.pathRaw === '' ? '' : escaped(where.pathRaw, 'path');
  let out = authorityText(scheme, rest, host, where, path);
  if (path !== '' && path[0] !== '/' && host !== '') out += '/';
  if (written === '' && out === '' && path.split('/')[0].includes(':')) out += './';
  return out + path;
}

/** urlText(text): Go's url.Parse(text).String(); throws go-url.js's UrlFault for a text Go refuses. */
export function urlText(text) {
  const parsed = parseUrl(text);
  const hash = text.indexOf('#');
  const before = hash < 0 ? text : text.slice(0, hash);
  const scheme = /^[A-Za-z][A-Za-z0-9+\-.]*:/.exec(before)?.[0] ?? '';
  let rest = before.slice(scheme.length);
  const mark = rest.indexOf('?');
  const query = mark < 0 ? null : rest.slice(mark + 1);
  if (mark >= 0) rest = rest.slice(0, mark);
  let out = scheme.toLowerCase();
  out += scheme !== '' && !rest.startsWith('/') ? rest : hierarchical(scheme, rest, parsed.host ?? '', out);
  if (query !== null) out += `?${query}`;
  if ((parsed.fragment ?? '') !== '') out += `#${escaped(text.slice(hash + 1), 'fragment')}`;
  return out;
}
