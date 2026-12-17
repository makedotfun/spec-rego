// L065-json-marshal: json.marshal: Go's encoding of a value. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/encoding.go (builtinJSONMarshal) with ast.JSON and encoding/json Marshal
// under the v1 defaults, copyright The OPA Authors, Apache License 2.0 (NOTICE.md). See
// json-marshal/value.js for the conversion and ordering, and json-marshal/string.js for the
// escaping.

import { defineBuiltin } from '../core/registry.js';
import { marshal } from './json-marshal/value.js';

export { marshal };

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
