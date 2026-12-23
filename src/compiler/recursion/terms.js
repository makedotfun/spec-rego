// Term helpers for L033-recursion: the constant value of a ground term, the Rego text of a
// term or a data ref as OPA's ast.Ref/Term String() writes it, and walks over refs and vars.

import { walk } from '../../core/ast-walk.js';
import { RegoNumber } from '../../core/number.js';
import { KEYWORDS } from '../../core/syntax.js';
import { quote, textOf } from '../../core/text.js';
import { arrayOf, equal, isNumber, objectOf, RegoObject, RegoSet, setOf } from '../../core/value.js';

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);

/** A variable's shown name: a wildcard is `_`, as OPA rewrites it back. */
export const displayVar = (name) => (name.startsWith('_$') ? '_' : name);

/** The value of a ground term, or undefined when the term is not constant. */
export function constantValue(term) {
  if (term === null || term === undefined) return undefined;
  switch (term.kind) {
    case 'Scalar': return term.value;
    case 'ArrayTerm': return collect(term.items, (values) => arrayOf(values));
    case 'SetTerm': return collect(term.items, (values) => setOf(values));
    case 'ObjectTerm': {
      const pairs = [];
      for (const [k, v] of term.entries) {
        const key = constantValue(k);
        const value = constantValue(v);
        if (key === undefined || value === undefined) return undefined;
        pairs.push([key, value]);
      }
      return objectOf(pairs);
    }
    default: return undefined;
  }
}

function collect(items, build) {
  const values = [];
  for (const item of items) {
    const value = constantValue(item);
    if (value === undefined) return undefined;
    values.push(value);
  }
  return build(values);
}

/** Whether a term is constant (OPA's IsConstant over a term's value). */
export const isConstantTerm = (term) => constantValue(term) !== undefined;

/** The members of a collection value: array or set elements, object values; else null. */
export function membersOf(value) {
  if (Array.isArray(value)) return [...value];
  if (value instanceof RegoSet) return [...value.values()];
  if (value instanceof RegoObject) return value.entries().map((entry) => entry[1]);
  return null;
}

/** The keys of a collection value: array indices, object keys, set elements; else null. */
export function keysOf(value) {
  if (Array.isArray(value)) return value.map((_, i) => new RegoNumber(String(i)));
  if (value instanceof RegoSet) return [...value.values()];
  if (value instanceof RegoObject) return value.keys();
  return null;
}

/** The member of `value` under `key`, or undefined when there is none. */
export function memberValue(value, key) {
  if (Array.isArray(value)) {
    if (!isNumber(key)) return undefined;
    const index = Number(key.text);
    return Number.isInteger(index) && index >= 0 && index < value.length ? value[index] : undefined;
  }
  if (value instanceof RegoObject) return value.get(key);
  if (value instanceof RegoSet) return value.has(key) ? key : undefined;
  return undefined;
}

function segmentText(term) {
  if (term.kind === 'Scalar' && typeof term.value === 'string'
    && IDENT.test(term.value) && !KEYWORD_SET.has(term.value)) return `.${term.value}`;
  return `[${termText(term)}]`;
}

function literalText(literal) {
  const negated = literal.negated ? 'not ' : '';
  let text;
  switch (literal.kind) {
    case 'Expr': text = termText(literal.term); break;
    case 'Some': text = `some ${literal.vars.map((v) => displayVar(v.name)).join(', ')}`; break;
    case 'SomeIn': {
      const key = literal.key ? `${termText(literal.key)}, ` : '';
      text = `some ${key}${termText(literal.value)} in ${termText(literal.domain)}`;
      break;
    }
    case 'Every': {
      const key = literal.key ? `${termText(literal.key)}, ` : '';
      text = `every ${key}${termText(literal.value)} in ${termText(literal.domain)} { ${bodyText(literal.body)} }`;
      break;
    }
    case 'And': text = `${bodyText(literal.left)} and ${bodyText(literal.right)}`; break;
    case 'Or': text = `${bodyText(literal.left)} or ${bodyText(literal.right)}`; break;
    default: text = literal.text ?? literal.kind;
  }
  const withText = (literal.with ?? []).map((m) => ` with ${termText(m.target)} as ${termText(m.value)}`).join('');
  return `${negated}${text}${withText}`;
}

const bodyText = (body) => body.map(literalText).join('; ');

/** The Rego text of a term, as OPA writes it in an error message. */
export function termText(term) {
  switch (term.kind) {
    case 'Scalar': return textOf(term.value);
    case 'Var': return displayVar(term.name);
    case 'Ref': return termText(term.head) + term.path.map(segmentText).join('');
    case 'Call': {
      if (term.infix !== null && term.infix !== undefined && term.args.length === 2) {
        return `${termText(term.args[0])} ${term.infix} ${termText(term.args[1])}`;
      }
      return `${termText(term.fn)}(${term.args.map(termText).join(', ')})`;
    }
    case 'ArrayTerm': return `[${term.items.map(termText).join(', ')}]`;
    case 'SetTerm':
      return term.items.length === 0 ? 'set()' : `{${term.items.map(termText).join(', ')}}`;
    case 'ObjectTerm':
      return `{${term.entries.map(([k, v]) => `${termText(k)}: ${termText(v)}`).join(', ')}}`;
    case 'ArrayCompr': return `[${termText(term.term)} | ${bodyText(term.body)}]`;
    case 'SetCompr': return `{${termText(term.term)} | ${bodyText(term.body)}}`;
    case 'ObjectCompr': return `{${termText(term.key)}: ${termText(term.value)} | ${bodyText(term.body)}}`;
    case 'Template':
      return `$${quote(term.parts.map((p) => (typeof p === 'string' ? p : `{${termText(p)}}`)).join(''))}`;
    default: return term.text ?? term.kind;
  }
}

/** The text of the data ref whose segments after `data` are `segments`. */
export const dataRefText = (segments) => `data${segments.map(segmentText).join('')}`;

/** The constant prefix of a ref, as text: `input.path` of `input.path[x]`. */
export function constantPrefixText(ref) {
  let text = displayVar(ref.head.name);
  for (const seg of ref.path) {
    if (!isConstantTerm(seg)) break;
    text += segmentText(seg);
  }
  return text;
}

/** Every Ref node under `node`, outermost first, in field order. */
export function refsIn(node) {
  const out = [];
  walk([node], (inner) => {
    if (inner.kind === 'Ref') out.push(inner);
  });
  return out;
}

/** The names of every Var under `node`, added to `out`. */
export function varsIn(node, out = new Set()) {
  if (node === null || node === undefined) return out;
  walk([node], (inner) => {
    if (inner.kind === 'Var') out.add(inner.name);
  });
  return out;
}

const SKIP_FIELDS = new Set(['text', 'target', 'module', 'infix', 'line', 'source']);

/** Whether two terms are the same term, as OPA's Term.Equal reads them. */
export function equalTerm(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length
      && a.every((item, i) => equalTerm(item, b[i]));
  }
  if (a.kind !== b.kind) return false;
  if (a.kind === 'Scalar') return equal(a.value, b.value);
  if (a.kind === 'Var') return a.name === b.name;
  const fields = Object.keys(a).filter((field) => !SKIP_FIELDS.has(field));
  return fields.length === Object.keys(b).filter((field) => !SKIP_FIELDS.has(field)).length
    && fields.every((field) => equalTerm(a[field], b[field]));
}
