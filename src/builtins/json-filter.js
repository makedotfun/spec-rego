// L062-json-filter: json.filter, the part of an object its paths name. The path syntax, the path tree and the
// walk are G03's shared helper in ./json-filter/paths.js, which json.remove (L063) reads the same way.

import { defineBuiltin } from '../core/registry.js';
import { applyJsonPaths } from './json-filter/paths.js';

defineBuiltin('json.filter', {
  fn: ([object, paths]) => applyJsonPaths('json.filter', object, paths, false),
});
