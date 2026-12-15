// L062-json-filter: `json.filter(object, paths)` (part of claim group G03-json-paths).

import { defineBuiltin } from '../core/registry.js';
import { applyTrie, buildPathTrie } from './json-filter/paths.js';

defineBuiltin('json.filter', {
  fn: ([obj, paths]) => applyTrie(obj, buildPathTrie('json.filter', obj, paths), true),
});
