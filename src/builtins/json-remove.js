// L063-json-remove: delete all selected paths from a single snapshot.
import { defineBuiltin } from '../core/registry.js';
import { applyPaths } from './json-filter/paths.js';

function remove(args, { name }) {
  return applyPaths(args, name, true);
}

defineBuiltin('json.remove', { fn: remove });
