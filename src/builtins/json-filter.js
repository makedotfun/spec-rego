// L062-json-filter: json.filter builtin (G03-json-paths).

import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { buildPathTree, transformByTree } from './json-filter/paths.js';

function jsonFilter([obj, paths], { name }) {
  const tree = buildPathTree(name, obj, paths);
  if (tree.children.size === 0) return objectOf([]);
  return transformByTree(obj, tree, false);
}

defineBuiltin('json.filter', { fn: jsonFilter });
