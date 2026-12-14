// Where an `else` branch stands in its module (L017-else): the parser gives a
// branch no line of its own, and OPA's conflict error names the branch's line,
// so the branches are placed by finding each rule and its chain, in order, in
// the module's own text: the rule's text, then each branch's text after
// nothing but white space and comments.

const GAP = /^(\s|#[^\n]*(\n|$))*$/;

const newlines = (text) => text.split('\n').length - 1;

// Whether the occurrence at `at` in the module text, on line `line`, sits
// inside a comment of the module rather than in the program itself.
function inComment(module, text, at, line) {
  const col = at - text.lastIndexOf('\n', at - 1);
  return (module.comments ?? []).some((comment) => comment.line === line && comment.col <= col);
}

// The first place at or after `from` where `branch`'s text stands after
// nothing but white space and comments, or -1.
function branchPlace(module, rule, at, branch, from) {
  const text = module.text;
  for (let next = text.indexOf(branch.text, from); next >= 0; next = text.indexOf(branch.text, next + 1)) {
    if (!GAP.test(text.slice(from, next))) return -1;
    const line = rule.line + newlines(text.slice(at, next));
    if (!inComment(module, text, next, line)) return next;
  }
  return -1;
}

// The places of a rule and its branches in the module text at or after
// `from` (the end of the rule before it, so a chain written twice is placed
// twice), or null when the chain cannot be found there as written.
function placesOf(module, chain, from) {
  const text = module.text;
  const rule = chain[0];
  for (let at = text.indexOf(rule.text, from); at >= 0; at = text.indexOf(rule.text, at + 1)) {
    if (inComment(module, text, at, rule.line)) continue;
    const places = [at];
    let pos = at + rule.text.length;
    for (const branch of chain.slice(1)) {
      const next = branchPlace(module, rule, at, branch, pos);
      if (next < 0) break;
      places.push(next);
      pos = next + branch.text.length;
    }
    if (places.length === chain.length) return places;
  }
  return null;
}

/** Gives every `else` branch of the program the line it stands on. */
export function placeBranches(program) {
  for (const module of program.modules) {
    let from = 0;
    for (const rule of module.rules) {
      const chain = [];
      for (let branch = rule; branch !== null; branch = branch.else) chain.push(branch);
      const places = placesOf(module, chain, from);
      if (places !== null) {
        const last = chain[chain.length - 1];
        from = places[places.length - 1] + last.text.length;
      }
      if (rule.else === null) continue;
      let line = rule.line;
      chain.forEach((branch, i) => {
        if (places !== null) {
          line = rule.line + newlines(module.text.slice(places[0], places[i]));
        } else if (i > 0) {
          line += newlines(chain[i - 1].text);
        }
        if (i > 0) branch.line = line;
      });
    }
  }
}
