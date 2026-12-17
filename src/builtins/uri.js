// L072-uri: uri.parse and uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/uri.go (builtinURIParse, builtinURIIsValid) and Go's net/url.Parse. uri.parse
// returns only the non-empty pieces: scheme, hostname, port, path and raw_path (the input path
// when the decoded path does not round-trip under Go's default path escaping, else the path),
// raw_query and fragment. An error is `parse "<url>": <net/url error>`. uri.is_valid is false
// for a non-string and for the empty string, otherwise true when Parse succeeds.

import { objectOf, isString } from '../core/value.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { hostnameOf, parseURL, portOf } from './uri/url.js';

defineBuiltin('uri.parse', {
  fn: ([value]) => {
    const name = 'uri.parse';
    if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
    const r = parseURL(value);
    if (r.error !== undefined) throw builtinError(name, r.error);
    const u = r.url;
    const pairs = [];
    if (u.scheme !== '') pairs.push(['scheme', u.scheme]);
    const hostname = hostnameOf(u.host);
    if (hostname !== '') pairs.push(['hostname', hostname]);
    const port = portOf(u.host);
    if (port !== '') pairs.push(['port', port]);
    if (u.path !== '') {
      pairs.push(['path', u.path]);
      pairs.push(['raw_path', u.rawPath === '' ? u.path : u.rawPath]);
    }
    if (u.rawQuery !== '') pairs.push(['raw_query', u.rawQuery]);
    if (u.fragment !== '') pairs.push(['fragment', u.fragment]);
    return objectOf(pairs);
  },
});

defineBuiltin('uri.is_valid', {
  fn: ([value]) => {
    if (!isString(value) || value === '') return false;
    return parseURL(value).error === undefined;
  },
});
