// The simple-key and indentation bookkeeping of the YAML scanner (scannerc.go of go.yaml.in/yaml/v3 v3.0.6; MIT and
// Apache-2.0, Copyright (c) 2006-2010 Kirill Simonov, (c) 2011-2019 Canonical Ltd): the base class of Scanner.

import { fail } from './yaml-reader.js';

const MAX_DEPTH = 10000;

export class KeyTracker {
  keyValid(key) {
    if (!key.possible) return false;
    if (key.line < this.line || key.index + 1024 < this.pos) {
      if (key.required) fail("could not find expected ':'");
      key.possible = false;
      return false;
    }
    return true;
  }

  saveSimpleKey() {
    if (!this.keyAllowed) return;
    const required = this.flowLevel === 0 && this.indent === this.col;
    this.removeSimpleKey();
    this.keys[this.keys.length - 1] = { possible: true, required, number: this.parsed + this.tokens.length - this.head, line: this.line, index: this.pos, column: this.col };
  }

  removeSimpleKey() {
    const key = this.keys[this.keys.length - 1];
    if (!key.possible) return;
    if (key.required) fail("could not find expected ':'");
    key.possible = false;
  }

  increaseFlowLevel() {
    this.keys.push({ possible: false, required: false, number: this.parsed + this.tokens.length - this.head });
    this.flowLevel += 1;
    if (this.flowLevel > MAX_DEPTH) fail(`exceeded max depth of ${MAX_DEPTH}`);
  }

  decreaseFlowLevel() {
    if (this.flowLevel > 0) {
      this.flowLevel -= 1;
      this.keys.pop();
    }
  }

  rollIndent(column, number, type) {
    if (this.flowLevel > 0 || this.indent >= column) return;
    this.indents.push(this.indent);
    this.indent = column;
    if (this.indents.length > MAX_DEPTH) fail(`exceeded max depth of ${MAX_DEPTH}`);
    const at = number > -1 ? number - this.parsed + this.head : this.tokens.length;
    this.tokens.splice(at, 0, { type });
  }

  unrollIndent(column) {
    if (this.flowLevel > 0) return;
    while (this.indent > column) {
      this.push('block-end');
      this.indent = this.indents.pop();
    }
  }
}
