// L074-regex-find: regex.find_n, regex.find_all_string_submatch_n (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, Go's regexp FindAllString and
// FindAllStringSubmatch underneath: successive non-overlapping matches, empty matches
// abutting a preceding match ignored, a group that did not take part as "".

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr, input) => JSON.parse(rego({ query: `x := ${expr}`, input }))[0].bindings.x;
const quoted = (s) => JSON.stringify(s);
const find = (pattern, s, n) => value(`regex.find_n(${quoted(pattern)}, ${quoted(s)}, ${n})`);
const sub = (pattern, s, n) => value(
  `regex.find_all_string_submatch_n(${quoted(pattern)}, ${quoted(s)}, ${n})`,
);
const fails = (expr, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('find_n: successive matches, the count, and no match', () => {
  assert.deepEqual(find('a.', 'paranormal', -1), ['ar', 'an', 'al']);
  assert.deepEqual(find('a.', 'paranormal', 2), ['ar', 'an']);
  assert.deepEqual(find('a.', 'paranormal', 1), ['ar']);
  assert.deepEqual(find('a.', 'paranormal', 0), []);
  assert.deepEqual(find('a.', 'paranormal', -2), ['ar', 'an', 'al']);
  assert.deepEqual(find('a.', 'paranormal', 100), ['ar', 'an', 'al']);
  assert.deepEqual(find('z+', 'paranormal', -1), []);
  assert.deepEqual(find('a+', 'aaabaaa', -1), ['aaa', 'aaa']);
  assert.deepEqual(find('[0-9]+', 'a1b22c333', -1), ['1', '22', '333']);
  assert.deepEqual(find('a|ab', 'ab', -1), ['a']);
  assert.deepEqual(find('(?i)ab', 'Ab aB', -1), ['Ab', 'aB']);
  assert.deepEqual(find('^b', 'ab\nb', -1), []);
  assert.deepEqual(find('(?m)^b', 'ab\nb', -1), ['b']);
  assert.deepEqual(find('.', '😀b', -1), ['😀', 'b']);
  assert.deepEqual(find('a$', 'a\n', -1), []);
});

test('find_n: empty matches as Go walks them', () => {
  assert.deepEqual(find('', 'ab', -1), ['', '', '']);
  assert.deepEqual(find('', '', -1), ['']);
  assert.deepEqual(find('', 'ab', 2), ['', '']);
  assert.deepEqual(find('a*', 'baa', -1), ['', 'aa']);
  assert.deepEqual(find('a*', 'aaa', -1), ['aaa']);
  assert.deepEqual(find('x*', 'axbx', -1), ['', 'x', 'x']);
  assert.deepEqual(find('b*', 'acb', -1), ['', '', 'b']);
  assert.deepEqual(find('$', 'ab', -1), ['']);
  assert.deepEqual(find('a*?', 'aa', -1), ['', '', '']);
});

test('find_all_string_submatch_n: whole match, then every group', () => {
  assert.deepEqual(sub('a(x*)b', '-ab-axxb-', -1), [['ab', ''], ['axxb', 'xx']]);
  assert.deepEqual(sub('a(x*)b', '-ab-axxb-', 1), [['ab', '']]);
  assert.deepEqual(sub('a(x*)b', '-ab-axxb-', 0), []);
  assert.deepEqual(sub('(a)|(b)', 'ab', -1), [['a', 'a', ''], ['b', '', 'b']]);
  assert.deepEqual(sub('([0-9]+)-([0-9]+)', 'x 12-34 y 5-6', -1),
    [['12-34', '12', '34'], ['5-6', '5', '6']]);
  assert.deepEqual(sub('(?P<word>[a-z]+)', 'hi there', -1), [['hi', 'hi'], ['there', 'there']]);
  assert.deepEqual(sub('(?:ab)+', 'ababab', -1), [['ababab']]);
  assert.deepEqual(sub('z(z)', 'abc', -1), []);
  assert.deepEqual(sub('(a*)', 'baa', -1), [['', ''], ['aa', 'aa']]);
  assert.deepEqual(sub('((a)|b)*', 'ab', -1), [['ab', 'b', 'a']]);
});

test('the count is an integer number as OPA reads one', () => {
  assert.deepEqual(find('a', 'aaa', '2.0'), ['a', 'a']);
  assert.deepEqual(find('a', 'aaa', '-1.0'), ['a', 'a', 'a']);
  assert.deepEqual(find('a', 'aaa', '9223372036854775807'), ['a', 'a', 'a']);
  const bad = 'must be integer number but got floating-point number';
  fails('regex.find_n("a", "aaa", 1.5)', `regex.find_n: operand 3 ${bad}`);
  fails('regex.find_n("a", "aaa", 2e0)', `regex.find_n: operand 3 ${bad}`);
  fails('regex.find_n("a", "aaa", 9223372036854775808)', `regex.find_n: operand 3 ${bad}`);
  fails('regex.find_all_string_submatch_n("a", "aaa", 0.5)',
    `regex.find_all_string_submatch_n: operand 3 ${bad}`);
});

test('operand errors are OPA\'s, before a bad pattern is reported', () => {
  fails('regex.find_n(input, "a", 1)',
    'regex.find_n: operand 1 must be string but got number', '1');
  fails('regex.find_n("a", input, 1)',
    'regex.find_n: operand 2 must be string but got number', '1');
  fails('regex.find_n("a", "a", input)',
    'regex.find_n: operand 3 must be number but got string', '"x"');
  fails('regex.find_n("[", "a", input)',
    'regex.find_n: operand 3 must be number but got string', '"x"');
  fails('regex.find_all_string_submatch_n("a", "a", input)',
    'regex.find_all_string_submatch_n: operand 3 must be number but got boolean', 'true');
  fails('regex.find_n("[", "a", 1)',
    'regex.find_n: error parsing regexp: missing closing ]: `[`');
  fails('regex.find_all_string_submatch_n("a(", "a", -1)',
    'regex.find_all_string_submatch_n: error parsing regexp: missing closing ): `a(`');
  assert.deepEqual(JSON.parse(rego({ query: 'x := regex.find_n("[", "a", 1)' })), []);
});
