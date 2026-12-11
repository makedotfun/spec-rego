// Compilation and matching for L073-re2: the AST of parse.js becomes a Thompson program run by a Pike
// VM, which yields Go's leftmost-first match and captures in linear time. Counted repetitions are
// expanded (Go's Simplify does the same) under Go's size accounting: a repetition whose count times
// the size of its body (the tallest repeat product beneath it) passes 1000 is refused.

import { rangeClass } from './groups.js';

export { allMatches, execCompiled } from './vm.js';

class Compiler {
  constructor() {
    this.prog = [];
  }

  emit(inst) {
    this.prog.push(inst);
    return this.prog.length - 1;
  }

  // Compilation runs on an explicit task stack (a task is {node} to compile, or {act} to run a
  // patch-up once the tasks above it are done), so a deeply nested tree compiles without
  // recursing, as Go's compiler does.
  compile(root) {
    const stack = [{ node: root }];
    while (stack.length > 0) {
      const task = stack.pop();
      if (task.act !== undefined) {
        task.act();
        continue;
      }
      this.compileNode(task.node, stack);
    }
  }

  compileNode(node, stack) {
    switch (node.op) {
      case 'empty':
        return;
      case 'lit':
        for (const cp of node.runes) this.emit({ op: 'char', cls: rangeClass([[cp, cp]], node.fold) });
        return;
      case 'class':
        this.emit({ op: 'char', cls: node.cls });
        return;
      case 'assert':
        this.emit({ op: 'assert', kind: node.kind });
        return;
      case 'concat':
        for (let i = node.subs.length - 1; i >= 0; i--) stack.push({ node: node.subs[i] });
        return;
      case 'alt':
        this.compileAlt(node.subs, stack);
        return;
      case 'capture':
        this.emit({ op: 'save', slot: node.index * 2 });
        stack.push({ act: () => this.emit({ op: 'save', slot: node.index * 2 + 1 }) });
        stack.push({ node: node.sub });
        return;
      case 'star':
        this.compileStar(node, stack);
        return;
      case 'plus':
        this.compilePlus(node, stack);
        return;
      case 'quest':
        this.compileQuest(node, stack);
        return;
      case 'repeat':
        this.compileRepeat(node, stack);
        return;
      default:
        throw new Error(`unknown node ${node.op}`);
    }
  }

  compileAlt(subs, stack) {
    const jmps = [];
    const step = (i) => {
      if (i === subs.length - 1) {
        stack.push({ act: () => { for (const j of jmps) this.prog[j].x = this.prog.length; } });
        stack.push({ node: subs[i] });
        return;
      }
      const split = this.emit({ op: 'split', x: 0, y: 0 });
      this.prog[split].x = this.prog.length;
      stack.push({
        act: () => {
          jmps.push(this.emit({ op: 'jmp', x: 0 }));
          this.prog[split].y = this.prog.length;
          step(i + 1);
        },
      });
      stack.push({ node: subs[i] });
    };
    step(0);
  }

  compileStar(node, stack) {
    // Go's star shape: an entry split and a second split at the loop bottom, so a body that
    // matched empty reaches the bottom split (a fresh pc) and exits with its captures, instead
    // of dying against the entry split's visited mark.
    const entry = this.emit({ op: 'split', x: 0, y: 0 });
    const body = this.prog.length;
    stack.push({
      act: () => {
        const loop = this.emit({ op: 'split', x: 0, y: 0 });
        const next = this.prog.length;
        this.prog[entry].x = node.greedy ? body : next;
        this.prog[entry].y = node.greedy ? next : body;
        this.prog[loop].x = node.greedy ? body : next;
        this.prog[loop].y = node.greedy ? next : body;
      },
    });
    stack.push({ node: node.sub });
  }

  compilePlus(node, stack) {
    const body = this.prog.length;
    stack.push({
      act: () => {
        const split = this.emit({ op: 'split', x: 0, y: 0 });
        const next = this.prog.length;
        this.prog[split].x = node.greedy ? body : next;
        this.prog[split].y = node.greedy ? next : body;
      },
    });
    stack.push({ node: node.sub });
  }

  compileQuest(node, stack) {
    const split = this.emit({ op: 'split', x: 0, y: 0 });
    const body = this.prog.length;
    stack.push({
      act: () => {
        const next = this.prog.length;
        this.prog[split].x = node.greedy ? body : next;
        this.prog[split].y = node.greedy ? next : body;
      },
    });
    stack.push({ node: node.sub });
  }

  compileRepeat(node, stack) {
    const splits = [];
    const tail = () => {
      if (node.max < 0) {
        // Go's Simplify turns x{2,} into xx+ (and x{1,} into x+): the tail is a plus, whose
        // loop split is first reached from a completed body, not a star entered fresh.
        if (node.min === 0) this.compileStar(node, stack);
        else this.compilePlus(node, stack);
        return;
      }
      const step = (i) => {
        if (i >= node.max) {
          const next = this.prog.length;
          for (const split of splits) {
            if (node.greedy) this.prog[split].y = next;
            else {
              this.prog[split].x = next;
              this.prog[split].y = split + 1;
            }
          }
          return;
        }
        const split = this.emit({ op: 'split', x: 0, y: 0 });
        splits.push(split);
        this.prog[split].x = node.greedy ? this.prog.length : 0;
        stack.push({ act: () => step(i + 1) });
        stack.push({ node: node.sub });
      };
      step(node.min);
    };
    stack.push({ act: tail });
    const copies = node.max < 0 && node.min >= 1 ? node.min - 1 : node.min;
    for (let i = 0; i < copies; i++) stack.push({ node: node.sub });
  }
}

/** Compiles a parsed regex ({ast, numGroups, groupNames}) to a program for execCompiled. */
export function compileProgram(parsed) {
  const compiler = new Compiler();
  compiler.emit({ op: 'save', slot: 0 });
  compiler.compile(parsed.ast);
  compiler.emit({ op: 'save', slot: 1 });
  compiler.emit({ op: 'match' });
  return { prog: compiler.prog, numGroups: parsed.numGroups, groupNames: parsed.groupNames };
}

