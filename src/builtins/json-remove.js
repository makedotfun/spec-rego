// L063-json-remove: json.remove, an object with the branches its paths name dropped. It shares G03's path
// syntax, path tree and walk with json.filter (L062): the helper is in L062's owned directory, and the group
// lands as one pull request, so this file imports it from there.

import { defineBuiltin } from '../core/registry.js';
import { applyJsonPaths } from './json-filter/paths.js';

function jsonRemove([object, paths]) {
  return applyJsonPaths('json.remove', object, paths, true);
}

defineBuiltin('json.remove', { fn: jsonRemove });
