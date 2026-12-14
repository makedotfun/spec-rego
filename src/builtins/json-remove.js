// L063-json-remove: json.remove builtin (G03-json-paths).

import { defineBuiltin } from '../core/registry.js';
import { buildPathTree, transformByTree } from './json-filter/paths.js';

function jsonRemove([obj, paths], { name }) {
  const tree = buildPathTree(name, obj, paths);
  return transformByTree(obj, tree, true);
}

defineBuiltin('json.remove', { fn: jsonRemove });
