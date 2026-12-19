// L063-json-remove: json.remove. Its row is in DESIGN.md "Leaves". The path syntax, the path tree and the
// removing walk are G03-json-paths' shared core in ./json-filter/paths.js, which L062-json-filter reads too;
// this leaf only registers the name and checks the operands in OPA's order (target first, then paths).

import { defineBuiltin } from '../core/registry.js';
import { pathTree, removePaths, targetObject } from './json-filter/paths.js';

defineBuiltin('json.remove', {
  fn: ([target, paths]) => removePaths(targetObject('json.remove', target), pathTree('json.remove', paths)),
});
