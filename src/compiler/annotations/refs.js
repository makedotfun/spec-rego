// OPA's ParseTerm and ParseRef over a text (v1/ast/parser_ext.go), for the refs a METADATA block names: a schema's
// path and schema, the `unknowns` and the `mask_rule` of `compile`. They read the text with this program's parser.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors).

import { catalogueEntry } from '../../core/catalogue.js';
import { entriesInOrder, inOrder } from '../../core/term-order.js';
import { refPathText, textOf } from '../../core/text.js';
import { parseQuery } from '../../parser/parser.js';

/** The term of the text `text`, which must be one term and nothing else; null when it is not. */
export function parseTermText(text) {
  let body;
  try {
    body = parseQuery(text);
  } catch {
    return null;
  }
  if (body.length !== 1) return null;
  const [literal] = body;
  if (literal.kind !== 'Expr' || literal.negated || literal.with.length > 0) return null;
  return literal.term.kind === 'Call' ? null : literal.term;
}

/** The segments of a ref term (its head's name, then each path term), or null when `term` is no ref. */
export function refSegments(term) {
  if (term === null) return null;
  if (term.kind === 'Ref') return [term.head.kind === 'Var' ? term.head.name : null, ...term.path];
  return null;
}

/** The terms of `ParseRef(text)`: null when it fails. */
export function parseRefText(text) {
  const term = parseTermText(text);
  const segments = refSegments(term);
  return segments === null || segments[0] === null ? null : segments;
}

// Ref.toArray keeps strings unquoted. Every other segment uses its AST spelling,
// including the canonical operator name and the original wildcard.
function segmentText(t) {
  return t.kind === 'Scalar' ? refPathText([t.value]).slice(4) : `[${termText(t)}]`;
}

// OPA's term_appenders.go uses parenthesized infix notation only in comprehension
// heads. A body prints equality with '=', and other calls with the operator's name.
function headText(t) {
  if (t.kind === 'Call' && t.args.length === 2) {
    const op = catalogueEntry(termText(t.fn))?.infix;
    if (op && op !== 'in') return `(${headText(t.args[0])} ${op} ${headText(t.args[1])})`;
  }
  return termText(t);
}

function literalText(e) {
  if (e.kind === 'Some') return 'some ' + e.vars.map(termText).join(', ');
  if (e.kind === 'SomeIn' || e.kind === 'Every') {
    const key = e.key ? termText(e.key) + ', ' : '';
    const domain = `${key}${termText(e.value)} in ${termText(e.domain)}`;
    return e.kind === 'SomeIn' ? 'some ' + domain : `every ${domain} { ${bodyText(e.body)} }`;
  }
  if (e.kind !== 'Expr') return e.text;
  const v = e.term;
  if (v.kind === 'Call' && v.args.length === 2 && termText(v.fn) === 'eq') return v.args.map(termText).join(' = ');
  return termText(v);
}

function bodyText(body) {
  return body.map((e) => {
    const mods = e.with.map((w) => ` with ${termText(w.target)} as ${termText(w.value)}`).join('');
    return (e.negated ? 'not ' : '') + literalText(e) + mods;
  }).join('; ');
}

function comprehension(t) {
  const head = t.kind === 'ObjectCompr' ? `${headText(t.key)}: ${headText(t.value)}` : headText(t.term);
  const text = `${head} | ${bodyText(t.body)}`;
  return t.kind === 'ArrayCompr' ? `[${text}]` : `{${text}}`;
}

function termText(t) {
  const list = (terms) => terms.map(termText).join(', ');
  switch (t.kind) {
    case 'Scalar': return textOf(t.value);
    case 'Var': return t.name.startsWith('_$') ? '_' : t.name;
    case 'Ref': return termText(t.head) + t.path.map(segmentText).join('');
    case 'Call': return `${termText(t.fn)}(${list(t.args)})`;
    case 'ArrayTerm': return `[${list(t.items)}]`;
    case 'SetTerm': return t.items.length ? `{${list(inOrder(t.items))}}` : 'set()';
    case 'ObjectTerm': {
      const pairs = entriesInOrder(t.entries).map(([k, v]) => `${termText(k)}: ${termText(v)}`);
      return `{${pairs.join(', ')}}`;
    }
    default: return t.kind.endsWith('Compr') ? comprehension(t) : t.text;
  }
}

export function segmentValues([head, ...terms]) {
  return [head, ...terms.map((t) => t.kind === 'Scalar' && typeof t.value === 'string' ? t.value : termText(t))];
}

// getKeys converts each key with ast.JSON, descending into collections but refusing
// calls and variables, and using illegalResolver for a nested reference.
function keyError(t) {
  switch (t.kind) {
    case 'Scalar': return null;
    case 'Ref': return `illegal value: ${termText(t)}`;
    case 'ArrayTerm': return pathError(t.items);
    case 'SetTerm': return pathError(inOrder(t.items));
    case 'ObjectTerm': return pathError(entriesInOrder(t.entries).flat());
    default: {
      const name = t.kind === 'Template' ? 'templatestring' : t.kind.toLowerCase().replace(/compr$/, 'comprehension');
      return `${name} requires evaluation`;
    }
  }
}

export function pathError(terms) {
  for (const t of terms) {
    const message = keyError(t);
    if (message !== null) return message;
  }
  return null;
}
