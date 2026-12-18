// L062-json-filter: retain the selected paths and their ancestors.
import { defineBuiltin } from '../core/registry.js';
import { applyPaths } from './json-filter/paths.js';

function filter(args, { name }) {
  return applyPaths(args, name, false);
}

defineBuiltin('json.filter', { fn: filter });
