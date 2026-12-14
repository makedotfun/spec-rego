// L063-json-remove: `json.remove(object, paths)` (part of claim group G03-json-paths).

import { defineBuiltin } from '../core/registry.js';
import { applyTrie, buildPathTrie } from './json-filter/paths.js';

defineBuiltin('json.remove', {
  fn: ([obj, paths]) => applyTrie(obj, buildPathTrie('json.remove', obj, paths), false),
});
