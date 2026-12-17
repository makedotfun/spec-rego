// L095-annotations: Rego values from metadata output into AST constant terms, for
// rewriting rego.metadata.* calls inside rules (OPA rewriteRegoMetadataCalls).

import { isArray, isObject, isSet } from '../../core/value.js';

export function termFromRego(value) {
  if (isArray(value)) return { kind: 'ArrayTerm', text: '', items: value.map(termFromRego) };
  if (isObject(value)) {
    return {
      kind: 'ObjectTerm',
      text: '',
      entries: value.entries().map(([k, v]) => [termFromRego(k), termFromRego(v)]),
    };
  }
  if (isSet(value)) return { kind: 'SetTerm', text: '', items: value.values().map(termFromRego) };
  return { kind: 'Scalar', text: '', value };
}
