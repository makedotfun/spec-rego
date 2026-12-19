// L051. Key semantics follow OPA v1.23.0 v1/topdown/object.go and
// v1/ast/term.go. Copyright 2016, 2020 The OPA Authors. Apache-2.0, see NOTICE.md.
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject, isSet, objectOf, setOf } from '../core/value.js';

function project(name, [source, selector], keep) {
  operandOf(name, 1, source, 'object');
  operandOf(name, 2, selector, 'object', 'set', 'array');
  const keys = isSet(selector) ? selector : setOf(isObject(selector) ? selector.keys() : selector);
  // In a filter the larger object supplies the spelling of equal keys.
  // Values always come from the source. A null value is still present.
  if (keep && keys.size > source.size) {
    const pairs = [];
    for (const k of keys) if (source.has(k)) pairs.push([k, source.get(k)]);
    return objectOf(pairs);
  }
  return objectOf(source.entries().filter(([k]) => keys.has(k) === keep));
}

defineBuiltin('object.remove', { fn: (args) => project('object.remove', args, false) });
defineBuiltin('object.filter', { fn: (args) => project('object.filter', args, true) });
