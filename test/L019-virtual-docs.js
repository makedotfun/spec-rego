// L019-virtual-docs: virtual documents (DESIGN.md "Rules and documents"). A variable over a path
// that holds packages ranges over the packages' keys, in order, each evaluated only as far as the
// query reads it; base data under the same path is left to the core.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const answer = (text, bindings) => JSON.stringify(
  bindings.map((b) => ({ bindings: b, expressions: [{ text, value: true }] })),
);

const services = [
  'package svc.alpha\n\nallow if input.user == "a"\n\nname := "alpha"\n',
  'package svc.beta\n\nallow if input.user == "b"\n\nname := "beta"\n',
  'package main\n\nallowed contains n if { data.svc[s].allow; n := data.svc[s].name }\n\nnames := {s | data.svc[s]}\n',
];

test('a variable over packages ranges over their keys', () => {
  assert.equal(
    run(services, 'data.svc[_].name = n'),
    answer('data.svc[_].name = n', [{ n: 'alpha' }, { n: 'beta' }]),
  );
  assert.equal(
    run(services, 'data.main.names = x', { input: '{"user":"a"}' }),
    answer('data.main.names = x', [{ x: ['alpha', 'beta'] }]),
  );
  assert.equal(
    run(services, 'data.main.allowed = x', { input: '{"user":"b"}' }),
    answer('data.main.allowed = x', [{ x: ['beta'] }]),
  );
});

test('each package is read only as far as the query goes', () => {
  const modules = [
    'package a\n\np := 1\n',
    'package a.b\n\ns := "s"\n',
    'package a.b.c\n\nt := 3\n',
    'package a.k\n\nw := 1\nw := 2\n',
  ];
  assert.equal(run(modules, 'data.a[x].c.t = y'), answer('data.a[x].c.t = y', [{ x: 'b', y: 3 }]));
});

test('a package whose rules are all undefined is an empty object', () => {
  const modules = ['package u.a\n\np if false\n', 'package u.b\n\nq := 1\n'];
  assert.equal(run(modules, 'data.u = x'), answer('data.u = x', [{ x: { a: {}, b: { q: 1 } } }]));
});

test('a comprehension over packages sees with-replaced documents', () => {
  const modules = [
    'package a.b\n\ns := "s"\n',
    'package q\n\nall := {k: v | some k; v := data.a[k]}\n',
  ];
  const query = 'data.q.all = y with data.a.b.s as "z"';
  assert.equal(run(modules, query), answer(query, [{ y: { b: { s: 'z' } } }]));
});
