// L062-json-filter: json.filter. Its row is in DESIGN.md "Leaves". The path syntax, the path tree and the
// filtering walk are G03-json-paths' shared core in ./json-filter/paths.js, which L063-json-remove reads too;
// this leaf only registers the name and checks the operands in OPA's order (target first, then paths).

import { defineBuiltin } from '../core/registry.js';
import { filterPaths, pathTree, targetObject } from './json-filter/paths.js';

defineBuiltin('json.filter', {
  fn: ([target, paths]) => filterPaths(targetObject('json.filter', target), pathTree('json.filter', paths)),
});
