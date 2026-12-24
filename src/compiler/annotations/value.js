// An Annotations record as the Rego value OPA's `Annotations.toTerm` makes of it (v1/ast/annotations.go): the object
// `rego.metadata.rule()` returns and each link of `rego.metadata.chain()` holds. A field with nothing in it is left
// out, as OPA leaves it. Numbers of a `custom`, `labels` or schema `definition` value are written as Go writes the
// float64 or integer the YAML gave (`strconv.FormatFloat(f, 'g', -1, 64)`; encoding/json for a definition).
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors) and Go (BSD-3-Clause, Copyright The Go Authors).

import { num, RegoNumber } from '../../core/number.js';
import { roundTrip } from './json-marshal.js';
import { ConversionError, formatG, formatJsonFloat } from './value-text.js';
import { arrayOf, objectOf } from '../../core/value.js';

/** The Rego value of a generic YAML value; `float` formats a float as OPA's path to it does. */
export function genericValue(x, float = formatG, native = float === formatG) {
  if (x === null || typeof x === 'boolean' || typeof x === 'string') return x;
  if (Array.isArray(x)) return arrayOf(x.map((item) => genericValue(item, float, native)));
  // A uint64 above the int64 range is wrapped by OPA's own conversion, never by a JSON round trip.
  if ('int' in x) return num(native ? BigInt.asIntN(64, x.int) : x.int);
  if ('float' in x) {
    if (!Number.isFinite(x.float)) return RegoNumber.nonFinite(x.float);
    return num(float(x.float));
  }
  if ('time' in x) return roundTrip(x).time;
  if ('strmap' in x) return objectOf(x.strmap.map(([k, v]) => [k, genericValue(v, float, native)]));
  return genericValue(roundTrip(x), formatJsonFloat);
}

const str = (name, value) => (value === '' ? [] : [[name, value]]);

const authorValue = (a) => objectOf([...str('name', a.name), ...str('email', a.email)]);
const resourceValue = (r) => objectOf([...str('ref', r.ref), ...str('description', r.description)]);

function schemaValue(s) {
  const pairs = [['path', arrayOf(s.path)]];
  if (s.schema !== undefined) pairs.push(['schema', arrayOf(s.schema)]);
  if (s.definition !== undefined) pairs.push(['definition', genericValue(roundTrip(s.definition), formatJsonFloat)]);
  return objectOf(pairs);
}

const mapField = (name, m, label) => {
  if (m === undefined || m.strmap.length === 0) return [];
  try {
    return [[name, genericValue(m)]];
  } catch (error) {
    if (error instanceof ConversionError) throw new ConversionError(`invalid ${label} annotation ${error.message}`);
    throw error;
  }
};

/** The object value of the annotations `a` (its scope already defaulted). Throws a ConversionError OPA would return. */
export function annotationsValue(a) {
  try {
    return annotationFields(a);
  } catch (error) {
    if (error instanceof ConversionError && error.at === undefined) error.at = a;
    throw error;
  }
}

function annotationFields(a) {
  const pairs = [...str('scope', a.scope), ...str('title', a.title)];
  if (a.entrypoint) pairs.push(['entrypoint', true]);
  pairs.push(...str('description', a.description));
  if (a.organizations.length > 0) pairs.push(['organizations', arrayOf(a.organizations)]);
  if (a.relatedResources.length > 0) pairs.push(['related_resources', arrayOf(a.relatedResources.map(resourceValue))]);
  if (a.authors.length > 0) pairs.push(['authors', arrayOf(a.authors.map(authorValue))]);
  if (a.schemas.length > 0) {
    try {
      pairs.push(['schemas', arrayOf(a.schemas.map(schemaValue))]);
    } catch (error) {
      if (error instanceof ConversionError) throw new ConversionError(`invalid schema annotation ${error.message}`);
      throw error;
    }
  }
  pairs.push(...mapField('custom', a.custom, 'custom'), ...mapField('labels', a.labels, 'labels'));
  return objectOf(pairs);
}

export { ConversionError };
