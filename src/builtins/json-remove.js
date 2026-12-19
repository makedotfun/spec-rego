// L063-json-remove. Drop paths together so indexes always refer to the original array.
import { defineBuiltin } from '../core/registry.js';
import { project } from './json-filter/paths.js';

defineBuiltin('json.remove', { fn: (args) => project('json.remove', args, false) });
