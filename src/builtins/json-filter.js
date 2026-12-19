// L062-json-filter. Keep only the selected paths, with their enclosing collections.
import { defineBuiltin } from '../core/registry.js';
import { project } from './json-filter/paths.js';

defineBuiltin('json.filter', { fn: (args) => project('json.filter', args, true) });
