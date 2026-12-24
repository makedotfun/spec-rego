// L095-annotations: schema annotations as OPA's type checker meets them. No schema files are loaded in this
// program (DESIGN.md: schemas from --schema are never in a case), so a schemas entry naming a schema ref is an
// undefined schema, and an inline schema closes the value it annotates: a ref into a property the schema does not
// declare, where it allows no others, is an undefined ref. Both are rego_type_error, judged once every compile
// stage has passed.

import { CODES, compileErrors } from '../../core/errors.js';

const typeError = (message) => ({ code: CODES.type, message });

// The annotations whose schemas apply to a rule: its own, its document's, its module's package scope, and every
// subpackages scope over its package.
function applicable(program, module, moduleIndex, rule, ruleIndex) {
  const pkg = module.package.path.map((seg) => seg.value);
  const docPath = [...pkg, rule.ref.head.name];
  return program.annotations.filter((record) => {
    if (record.schemas === undefined) return false;
    if (record.scope === 'rule') return record.module === moduleIndex && record.rule === ruleIndex;
    if (record.scope === 'document') return samePath(record.path.slice(0, docPath.length), docPath);
    if (record.scope === 'package') return record.module === moduleIndex;
    return samePath(pkg.slice(0, record.path.length), record.path);
  });
}

const samePath = (a, b) => a.length === b.length && a.every((seg, i) => seg === b[i]);

// Every ref in a rule, as segment lists, head first: input and data refs with scalar segments only.
function refsOf(rule) {
  const refs = [];
  const seen = new Set();
  const walk = (node) => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.kind === 'Ref' && (node.head?.name === 'input' || node.head?.name === 'data')) {
      const segments = [node.head.name];
      for (const seg of node.path ?? []) {
        if (seg.kind !== 'Scalar') break;
        segments.push(seg.value?.text === undefined ? seg.value : seg.value.text);
      }
      refs.push(segments);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk);
      else walk(value);
    }
  };
  walk({ body: rule.body, value: rule.value, key: rule.key, args: rule.args, else: rule.else });
  return refs;
}

const refText = (segments) => segments
  .map((seg, i) => (i === 0 ? seg : typeof seg === 'number' ? `[${seg}]` : /^[A-Za-z_][A-Za-z0-9_]*$/.test(seg) ? `.${seg}` : `[${JSON.stringify(seg)}]`))
  .join('');

// Whether `schema` leaves the ref's segments past `at` undefined: a closed object without the property, or an
// array indexed by a name. An open or undeclared shape leaves everything defined.
function undefinedIn(schema, segments, at) {
  if (at >= segments.length || schema === null || typeof schema !== 'object') return false;
  if (schema.$ref !== undefined || schema.allOf !== undefined || schema.anyOf !== undefined || schema.oneOf !== undefined) return false;
  const seg = segments[at];
  const properties = schema.properties;
  if (properties !== null && typeof properties === 'object') {
    if (Object.hasOwn(properties, seg)) return undefinedIn(properties[seg], segments, at + 1);
    if (schema.additionalProperties === false) return true;
    if (schema.additionalProperties !== null && typeof schema.additionalProperties === 'object') {
      return undefinedIn(schema.additionalProperties, segments, at + 1);
    }
    return false;
  }
  if (schema.items !== null && typeof schema.items === 'object' && typeof seg === 'number') {
    return undefinedIn(schema.items, segments, at + 1);
  }
  return false;
}

const SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array', 'null']);

// An inline schema's own shape, as far as OPA's conversion judges it: a type it knows, properties that are schemas.
function checkSchemaShape(schema, errors) {
  if (schema === null || typeof schema !== 'object') return;
  const types = Array.isArray(schema.type) ? schema.type : schema.type === undefined ? [] : [schema.type];
  for (const t of types) {
    if (!SCHEMA_TYPES.has(t)) errors.push(typeError(`invalid schema type: ${String(t)}`));
  }
  if (schema.properties !== undefined && (schema.properties === null || typeof schema.properties !== 'object')) {
    errors.push(typeError('invalid schema: properties must be an object'));
  }
}

/** Every schema annotation of the program judged against the rules it applies to; throws OPA's type errors. */
export function checkSchemas(program) {
  const errors = [];
  program.modules.forEach((module, moduleIndex) => {
    module.rules.forEach((rule, ruleIndex) => {
      const refs = refsOf(rule);
      for (const record of applicable(program, module, moduleIndex, rule, ruleIndex)) {
        for (const entry of record.schemas) {
          if (entry.schema !== null && typeof entry.schema === 'object' && entry.schema.ref !== undefined) {
            errors.push(typeError(`undefined schema: ${entry.schema.ref}`));
            continue;
          }
          checkSchemaShape(entry.schema, errors);
          for (const ref of refs) {
            if (samePath(ref.slice(0, entry.path.length), entry.path) && undefinedIn(entry.schema, ref, entry.path.length)) {
              errors.push(typeError(`undefined ref: ${refText(ref)}`));
            }
          }
        }
      }
    });
  });
  const unique = [...new Map(errors.map((e) => [e.message, e])).values()];
  if (unique.length > 0) throw compileErrors(unique);
}
