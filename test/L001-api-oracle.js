import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { URL } from 'node:url';
import { opaRecordText } from '../tools/canon.mjs';

const run = promisify(execFile);
const opa = '/home/hatch/workspace/makefun/desk-spec-rego-20261211/opa';
// G01 oracle cases: queries over input and base data only, kept in this
// file so the submission stays inside the leaf-owned paths.
const cases = [
  {"id": "g01-001", "query": "null"},
  {"id": "g01-002", "query": "true"},
  {"id": "g01-003", "query": "false"},
  {"id": "g01-004", "query": "0"},
  {"id": "g01-005", "query": "-0"},
  {"id": "g01-006", "query": "1.0"},
  {"id": "g01-007", "query": "1e0"},
  {"id": "g01-008", "query": "123456789012345678901234567890"},
  {"id": "g01-009", "query": "-123456789012345678901234567890"},
  {"id": "g01-010", "query": "\"hello\""},
  {"id": "g01-011", "query": "\"a\\n\\t\\\"b\""},
  {"id": "g01-012", "query": "\"\ud83d\ude00\\uFFFF\""},
  {"id": "g01-013", "query": "`raw\nstring`"},
  {"id": "g01-014", "query": "true; 1"},
  {"id": "g01-015", "query": "false; true"},
  {"id": "g01-016", "query": "true; false"},
  {"id": "g01-017", "query": "null; 0"},
  {"id": "g01-018", "query": "input"},
  {"id": "g01-019", "query": "data"},
  {"id": "g01-020", "query": "input.missing"},
  {"id": "g01-021", "query": "data.missing"},
  {"id": "g01-022", "query": "01"},
  {"id": "g01-023", "query": "\"unterminated"},
  {"id": "g01-024", "query": "@"},
  {"id": "g01-025", "query": "input."},
  {"id": "g01-026", "query": "true;"},
  {"id": "g01-027", "query": "(true"},
  {"id": "g01-028", "query": "input", "input": "null"},
  {"id": "g01-029", "query": "input", "input": "false"},
  {"id": "g01-030", "query": "input", "input": "true"},
  {"id": "g01-031", "query": "input", "input": "1.0"},
  {"id": "g01-032", "query": "input", "input": "123456789012345678901234567890"},
  {"id": "g01-033", "query": "input", "input": "\"\ud83d\ude00\""},
  {"id": "g01-034", "query": "input", "input": "[]"},
  {"id": "g01-035", "query": "input", "input": "{}"},
  {"id": "g01-036", "query": "input", "input": "[false,true,null,1.0,{\"deep\":[2]}]"},
  {"id": "g01-037", "query": "input", "input": "{\"b\":false,\"a\":{\"x\":[1,2]}}"},
  {"id": "g01-038", "query": "data.a", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-039", "query": "data.a[0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-040", "query": "data.a[1.0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-041", "query": "data.a[1e0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-042", "query": "data.a[\"1\"]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-043", "query": "data.a[\"01\"]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-044", "query": "data.a[-0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-045", "query": "data.a[-1]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-046", "query": "data.a[99999999999999999999999999999]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-047", "query": "data.a[i]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-048", "query": "data.a[_]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-049", "query": "data.a[i]; true", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-050", "query": "data.a[4].x[j]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-051", "query": "data.a[4].x[1]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-052", "query": "data.o[1]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-053", "query": "data.o[1.0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-054", "query": "data.o[\"1\"]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-055", "query": "data.o[k]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-056", "query": "data.o.x", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-057", "query": "data.n", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-058", "query": "data.dup", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-059", "query": "data[k]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-060", "query": "data[k]; true", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-061", "query": "input.a", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-062", "query": "input.a[0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-063", "query": "input.a[1.0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-064", "query": "input.a[1e0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-065", "query": "input.a[\"1\"]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-066", "query": "input.a[\"01\"]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-067", "query": "input.a[-0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-068", "query": "input.a[-1]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-069", "query": "input.a[99999999999999999999999999999]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-070", "query": "input.a[i]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-071", "query": "input.a[_]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-072", "query": "input.a[i]; true", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-073", "query": "input.a[4].x[j]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-074", "query": "input.a[4].x[1]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-075", "query": "input.o[1]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-076", "query": "input.o[1.0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-077", "query": "input.o[\"1\"]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-078", "query": "input.o[k]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-079", "query": "input.o.x", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-080", "query": "input.n", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-081", "query": "input.dup", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-082", "query": "input[k]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-083", "query": "input[k]; true", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}"},
  {"id": "g01-084", "query": "data.test", "modules": ["package test.sub"]},
  {"id": "g01-085", "query": "data", "modules": ["package test.sub"]},
  {"id": "g01-086", "query": "data.test.sub", "modules": ["package test.sub"]},
  {"id": "g01-087", "query": "data[k]", "modules": ["package test.sub"]},
  {"id": "g01-088", "query": "data.test[k]", "modules": ["package test.sub"]},
  {"id": "g01-089", "query": "data.test", "modules": ["package test", "package test"]},
  {"id": "g01-090", "query": "true", "modules": ["package test\np := 1", "package other\nf(x) := x"]},
  {"id": "g01-091", "query": "true", "modules": ["package"]},
  {"id": "g01-092", "query": "true", "modules": ["test"]},
  {"id": "g01-093", "query": "true", "modules": ["package test\np { true }"]},
  {"id": "g01-094", "query": "true", "modules": ["package test\np :="]},
  {"id": "g01-095", "query": "true", "modules": ["package test\np if { true"]},
  {"id": "g01-096", "query": "false", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": false},
  {"id": "g01-097", "query": "input.a[i]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": false},
  {"id": "g01-098", "query": "data.a[i]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": false},
  {"id": "g01-099", "query": "input.a[0]; true", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": false},
  {"id": "g01-100", "query": "false", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": true},
  {"id": "g01-101", "query": "input.a[i]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": true},
  {"id": "g01-102", "query": "data.a[i]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": true},
  {"id": "g01-103", "query": "input.a[0]; true", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false},\"n\":123456789012345678901234567890,\"dup\":1,\"dup\":2}", "strict": true},
  {"id": "g01-104", "query": "input.a[0.0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-105", "query": "input.a[-0.0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-106", "query": "input.a[1.00]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-107", "query": "input.a[1.5]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-108", "query": "input.a[\"-0\"]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-109", "query": "input.a[\"+1\"]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-110", "query": "input.a[\"1.0\"]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-111", "query": "input.a[true]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-112", "query": "input.a[null]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-113", "query": "input.a[0e0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-114", "query": "input.o[1e0]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-115", "query": "input.o[null]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-116", "query": "input.o[true]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-117", "query": "input.a[i]; input.a[i]", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-118", "query": "input.a[_]; true", "input": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-119", "query": "data.a[0.0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-120", "query": "data.a[-0.0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-121", "query": "data.a[1.00]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-122", "query": "data.a[1.5]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-123", "query": "data.a[\"-0\"]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-124", "query": "data.a[\"+1\"]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-125", "query": "data.a[\"1.0\"]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-126", "query": "data.a[true]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-127", "query": "data.a[null]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-128", "query": "data.a[0e0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-129", "query": "data.o[1e0]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-130", "query": "data.o[null]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-131", "query": "data.o[true]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-132", "query": "data.a[i]; data.a[i]", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-133", "query": "data.a[_]; true", "data": "{\"a\":[false,true,null,1.0,{\"x\":[10,20]}],\"o\":{\"1\":\"one\",\"01\":\"zero-one\",\"1.0\":\"decimal\",\"x\":false}}"},
  {"id": "g01-134", "query": "data.a[\"1e0\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-135", "query": "data.a[\"+1.0\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-136", "query": "data.a[\"01.0\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-137", "query": "data.a[\" 1\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-138", "query": "data.a[\"1.00\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-139", "query": "data.a[\"1.5\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-140", "query": "data.a[\"1e+0\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-141", "query": "data.a[\"0x1\"]", "data": "{\"a\":[0,1,2]}"},
  {"id": "g01-142", "query": "data.a[\"1.\"]", "data": "{\"a\":[0,1,2]}"},
];

test('every G01 record matches OPA v1.23.0', { skip: !existsSync(opa) }, async () => {
  const root = new URL('..', import.meta.url).pathname;
  const caseDir = mkdtempSync('/tmp/g01-cases-');
  writeFileSync(join(caseDir, 'pipeline.json'), JSON.stringify(cases));
  await run('node', ['tools/run.mjs', '--tree', '.', '--cases', caseDir, '--out', '/tmp/g01-result.json'], { cwd: root });
  rmSync(caseDir, { recursive: true, force: true });
  const records = JSON.parse(readFileSync('/tmp/g01-result.json', 'utf8')).records;
  const scratch = mkdtempSync('/tmp/g01-oracle-');
  const mismatches = [];
  try {
    for (const c of cases) {
      const dir = join(scratch, c.id);
      mkdirSync(dir);
      const args = ['eval', '--format', 'json'];
      if (c.strict) args.push('--strict-builtin-errors');
      for (const [i, source] of (c.modules ?? []).entries()) {
        const file = join(dir, `module-${i}.rego`);
        writeFileSync(file, source); args.push('-d', file);
      }
      for (const [key, flag] of [['data', '-d'], ['input', '-i']]) {
        if (c[key] === undefined) continue;
        const file = join(dir, `${key}.json`);
        writeFileSync(file, c[key]); args.push(flag, file);
      }
      args.push('--', c.query);
      const result = await run(opa, args, { encoding: 'utf8' }).catch((error) => error);
      const expected = opaRecordText(result.stdout);
      if (records[c.id] !== expected) mismatches.push({ id: c.id, query: c.query, expected, actual: records[c.id] });
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  writeFileSync('/tmp/g01-oracle-report.json', JSON.stringify({ matches: cases.length - mismatches.length, total: cases.length, mismatches }, null, 2));
  assert.deepEqual(mismatches, []);
});
