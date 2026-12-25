// METADATA blocks: an annotation made of the raw fields of its block, as OPA v1.23.0's metadataParser.Parse checks
// them: a related resource is a URL (not empty, one Go parses) or an object with a `ref` that is one; an author is
// text (the last word in `<…>` is the email) or an object with a name or an email; a schema names a document
// (`input`, `data.x`: a ref, kept as its names, each name that is no string as its text) and gives a schema ref
// (`schema`, `schema.x`) or a definition; under compile, an unknown is a ref and mask_rule a ref, a variable or a
// string. What does not fit is a YamlFault. The values of custom, labels and a schema definition are made Rego
// values as OPA's toTerm makes them (go-values.js); what it cannot make is the annotation's `fault`,
// OPA's rego_compile_error message, which stands once the annotation is asked for as a value.

import { isString } from '../value.js';
import { YamlFault, fieldsOf, trimSpace } from './characters.js';
import { UrlFault } from './go-url.js';
import { GoFault, convertKeys, entriesOf, isGoMap, jsonValue, member, regoOf } from './go-values.js';
import { termText, urlText } from './texts.js';

const isObject = isGoMap;
const stringAt = (object, key) => (isString(member(object, key)) ? trimSpace(member(object, key)) : '');

// The ref of a related resource as OPA keeps it: the URL Go parses, written back by its String().
function urlOf(text) {
  try {
    return urlText(text);
  } catch (error) {
    if (error instanceof UrlFault) throw new YamlFault(error.message);
    throw error;
  }
}

function relatedResource(raw) {
  const value = convertKeys(raw);
  if (isString(value)) {
    if (value === '') throw new YamlFault('ref URL may not be empty string');
    return { ref: urlOf(value), description: '' };
  }
  if (!isObject(value)) throw new YamlFault('invalid value type, must be string or map');
  if (stringAt(value, 'ref') === '') throw new YamlFault("'ref' value required in object");
  return { ref: urlOf(stringAt(value, 'ref')), description: stringAt(value, 'description') };
}

function author(raw) {
  const value = convertKeys(raw);
  if (isObject(value)) {
    const [name, email] = [stringAt(value, 'name'), stringAt(value, 'email')];
    if (name === '' && email === '') throw new YamlFault("'name' and/or 'email' values required in object");
    return { name, email };
  }
  if (!isString(value)) throw new YamlFault('invalid value type, must be string or map');
  const words = fieldsOf(value);
  if (words.length === 0) throw new YamlFault('author is an empty string');
  const last = words[words.length - 1];
  const mailed = last.length >= 2 && last.startsWith('<') && last.endsWith('>');
  return { name: (mailed ? words.slice(0, -1) : words).join(' '), email: mailed ? last.slice(1, -1) : '' };
}

// Whether a term is a ref whose head is a ref or a scalar in parentheses, which OPA's parser refuses; a variable
// there is no harm (`(x).y`), but `input` and `data` are refs.
const VARIABLE_HEAD = /^\(\s*(?!(?:input|data)\s*\))[A-Za-z_]\w*\s*\)/;
const hasBadHead = ({ kind, text, head }) => kind === 'Ref' && text.startsWith('(')
  && (head.kind === 'Scalar' || (head.kind === 'Var' && !VARIABLE_HEAD.test(text)));

// The one term `text` is as Rego, or null: OPA's ParseTerm, which looks at the term alone (`not input.x` and
// `input.x with input as 1` are `input.x`).
function termOf(text, parseQuery) {
  let body;
  try {
    body = parseQuery(text);
  } catch (error) {
    if (error?.code === undefined) throw error;
    return null;
  }
  const [literal] = body;
  return body.length === 1 && literal.kind === 'Expr' && !hasBadHead(literal.term) ? literal.term : null;
}

const headOf = (term) => (term?.kind === 'Ref' ? term.head.name : term?.kind === 'Var' ? term.name : null);
const isRef = (term) => term?.kind === 'Ref' || (term?.kind === 'Var' && (term.name === 'input' || term.name === 'data'));

// A name of a ref as OPA's Ref.toArray writes it: a string as it is, any other term as its Term.String text.
const nameOf = (segment) => (segment.kind === 'Scalar' && isString(segment.value) ? segment.value : termText(segment));

// The names of a ref, from its head on.
const namesOf = (term) => (term.kind === 'Var' ? [term.name] : [term.head, ...term.path].map(nameOf));

function schema([path, value], parseQuery) {
  const target = termOf(path, parseQuery);
  if (!isRef(target)) throw new YamlFault('invalid document reference');
  if (isObject(value) && !value.general) return { path: namesOf(target), definition: value };
  if (!isString(value)) throw new YamlFault(`invalid schema declaration for path "${path}"`);
  const named = termOf(value, parseQuery);
  if (headOf(named) !== 'schema') throw new YamlFault('invalid schema reference');
  return { path: namesOf(target), schema: namesOf(named), text: trimSpace(value) };
}

function checkCompile(map, parseQuery) {
  const unknowns = member(map, 'unknowns');
  for (const unknown of Array.isArray(unknowns) ? unknowns.filter(isString) : []) {
    if (!isRef(termOf(unknown, parseQuery))) throw new YamlFault(`invalid unknowns element "${unknown}"`);
  }
  const mask = member(map, 'mask_rule');
  const term = isString(mask) ? termOf(mask, parseQuery) : undefined;
  const fits = term === undefined || isRef(term) || term?.kind === 'Var' || (term?.kind === 'Scalar' && isString(term.value));
  if (!fits) throw new YamlFault(`invalid mask_rule annotation "${mask}"`);
}

// The schema of an item of schemas: its one pair (Go takes any when there are more), nothing for a null item.
const schemaItem = (item, parseQuery) => schema(item === null ? ['', null] : (entriesOf(item)[0] ?? ['', null]), parseQuery);

// A Rego value made as OPA's toTerm makes it; a value it cannot make is noted in `faults` under `field`.
function made(faults, field, make) {
  try {
    return make();
  } catch (error) {
    if (!(error instanceof GoFault)) throw error;
    faults.push(`invalid ${field} annotation ast: interface conversion: ${error.message}`);
    return null;
  }
}

// The [key, value] pairs of custom or labels, their keys made text where OPA makes them so.
const pairsOf = (map) => (map === null ? null : entriesOf(map).map(([key, value]) => [key, convertKeys(value)]));

/**
 * annotationOf(raw, {parseQuery}): the annotation of the raw fields `raw`: scope, title, description, entrypoint,
 * organizations, relatedResources ({ref, description}), authors ({name, email}), schemas ({path, schema, text} or
 * {path, definition}), custom and labels (pairs, or null) and `fault`; throws a YamlFault for a field OPA refuses.
 */
export function annotationOf(raw, { parseQuery }) {
  if (raw.compile) checkCompile(raw.compile, parseQuery);
  const resources = (raw.related_resources ?? []).map(relatedResource);
  const schemas = (raw.schemas ?? []).map((item) => schemaItem(item, parseQuery));
  const authors = (raw.authors ?? []).map(author);
  const [custom, labels] = [pairsOf(raw.custom ?? null), pairsOf(raw.labels ?? null)];
  const faults = [];
  const values = (field, pairs) => (pairs === null ? null : pairs.map(([key, value]) => [key, made(faults, field, () => regoOf(value))]));
  const schemaValue = ({ path, schema: ref, definition, text }) => (definition === undefined ? { path, schema: ref, text } : { path, definition: made(faults, 'schema', () => jsonValue(definition)) });
  const written = { schemas: schemas.map(schemaValue), custom: values('custom', custom), labels: values('labels', labels) };
  return {
    scope: raw.scope ?? '',
    title: raw.title ?? '',
    description: raw.description ?? '',
    entrypoint: raw.entrypoint ?? false,
    organizations: raw.organizations ?? [],
    relatedResources: resources,
    authors,
    ...written,
    fault: faults[0] ?? null,
  };
}
