// L080-units: units.parse and units.parse_bytes (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's, taken from its units builtins and its conformance suite.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, strict = false) => {
  const rows = JSON.parse(rego({ query, strict }));
  return rows.length === 0 ? undefined : rows[0].bindings?.x;
};

test('units.parse multiplies by the SI suffix', () => {
  assert.equal(value('x := units.parse("1K")'), 1000);
  assert.equal(value('x := units.parse("1M")'), 1000000);
  assert.equal(value('x := units.parse("2G")'), 2000000000);
  assert.equal(value('x := units.parse("1T")'), 1e12);
  assert.equal(value('x := units.parse("1P")'), 1e15);
  assert.equal(value('x := units.parse("1E")'), 1e18);
  assert.equal(value('x := units.parse("42")'), 42);
  assert.equal(value('x := units.parse("1.5K")'), 1500);
});

test('units.parse reads a fraction exactly', () => {
  assert.equal(value('x := units.parse("500m")'), 0.5);
  assert.equal(value('x := units.parse("0.0005K")'), 0.5);
  assert.equal(value('x := units.parse("0.0000005M")'), 0.5);
  assert.equal(value('x := units.parse("250m")'), 0.25);
  assert.equal(value('x := units.parse("-500m")'), -0.5);
});

test('units.parse_bytes counts decimal bytes and binary bytes', () => {
  assert.equal(value('x := units.parse_bytes("1KB")'), 1000);
  assert.equal(value('x := units.parse_bytes("1KiB")'), 1024);
  assert.equal(value('x := units.parse_bytes("1.5KiB")'), 1536);
  assert.equal(value('x := units.parse_bytes("2MiB")'), 2097152);
  assert.equal(value('x := units.parse_bytes("1024")'), 1024);
  assert.equal(value('x := units.parse_bytes("1b")'), 1);
  assert.equal(value('x := units.parse_bytes("7gb")'), 7000000000);
  assert.equal(value('x := units.parse_bytes("1EiB")'), 1024 ** 6);
});

test('units.parse_bytes folds the suffix case', () => {
  assert.equal(value('x := units.parse_bytes("8kb")'), 8000);
  assert.equal(value('x := units.parse_bytes("8KB")'), 8000);
  assert.equal(value('x := units.parse_bytes("1kib")'), 1024);
  assert.equal(value('x := units.parse_bytes("1KIB")'), 1024);
});

test('a comparison over parsed bytes holds', () => {
  assert.equal(value('x := units.parse_bytes("8kb") > units.parse_bytes("7kb")'), true);
  assert.equal(value('x := units.parse_bytes("8gb") > units.parse_bytes("8mb")'), true);
  assert.equal(value('x := units.parse_bytes("1234kb") < units.parse_bytes("1gb")'), true);
  assert.equal(value('x := units.parse_bytes("1024") == units.parse_bytes("1KiB")'), true);
});

test('a malformed amount is undefined unless strict', () => {
  for (const text of ['', 'GB', 'foo', '0.0.0', '.5.2', '100 kb', ' 327MiB ', '1e999999']) {
    assert.equal(value(`x := units.parse_bytes(${JSON.stringify(text)})`), undefined, text);
  }
  for (const text of ['', 'G', 'foo', '0.0.0', '.5.2', '100 k', '1e999999']) {
    assert.equal(value(`x := units.parse(${JSON.stringify(text)})`), undefined, text);
  }
});

test('a malformed amount is refused in strict mode, in OPA words', () => {
  const message = (query) => {
    try {
      rego({ query, strict: true });
      return null;
    } catch (err) {
      return err.message;
    }
  };
  assert.match(message('x := units.parse_bytes("")'), /units\.parse_bytes: no byte amount provided/);
  assert.match(message('x := units.parse_bytes("0.0.0")'), /units\.parse_bytes: could not parse byte amount to a number/);
  assert.match(message('x := units.parse_bytes("100 kb")'), /units\.parse_bytes: spaces not allowed in resource strings/);
  assert.match(message('x := units.parse_bytes("1e999999")'), /units\.parse_bytes: exponent too large/);
  assert.match(message('x := units.parse("")'), /units\.parse: no amount provided/);
  assert.match(message('x := units.parse("0.0.0")'), /units\.parse: could not parse amount to a number/);
  assert.match(message('x := units.parse("100 k")'), /units\.parse: spaces not allowed in resource strings/);
  assert.match(message('x := units.parse("1e999999")'), /units\.parse: exponent too large/);
});
