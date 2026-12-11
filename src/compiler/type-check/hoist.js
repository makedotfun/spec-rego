// OPA's hoisting walk for local numbering (L035-type-check): the locals its rewrites
// allocate after the declared ones.

// The hoisting walk: a ref whose head is a composite, a call, or a comprehension
// allocates a local for the ref, after the locals of the calls hoisted out of a
// composite head (post-order); a some-in without a key allocates two locals and one
// more for a non-ref domain, an every two without a key and one with.
export function hoistRule(rule, state) {
  for (const s of rule.ref.path) hoistTerm(s, state);
  for (const a of rule.args ?? []) hoistTerm(a, state);
  if (rule.key) hoistHeadTerm(rule.key, state);
  if (rule.value) hoistHeadTerm(rule.value, state);
  hoistBody(rule.body, state);
  if (rule.else) hoistRule(rule.else, state);
}

// A call in a rule's head key or value allocates a local (OPA rewrites head calls
// into the body), post-order, as do the refs among them.
function hoistHeadTerm(term, state) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Call') {
    hoistTerm(term.fn, state);
    for (const a of term.args) hoistHeadTerm(a, state);
    state.callIndex.set(term, state.counter++);
  } else if (term.kind === 'Ref') {
    hoistRef(term, state);
  } else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) hoistHeadTerm(item, state);
  } else if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      hoistHeadTerm(k, state);
      hoistHeadTerm(v, state);
    }
  } else if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    if (term.kind === 'ObjectCompr') {
      hoistHeadTerm(term.key, state);
      hoistHeadTerm(term.value, state);
    } else hoistHeadTerm(term.term, state);
    hoistBody(term.body, state);
  } else if (term.kind === 'Template') {
    for (const part of term.parts) if (typeof part !== 'string') hoistHeadTerm(part, state);
  }
}

export function hoistBody(body, state) {
  for (const lit of body) {
    if (lit.kind === 'Expr') hoistTerm(lit.term, state);
    else if (lit.kind === 'SomeIn') {
      if (!lit.key) state.counter += 2;
      if (lit.domain.kind !== 'Ref' && lit.domain.kind !== 'Var') state.counter += 1;
      hoistTerm(lit.domain, state);
      if (lit.key) hoistTerm(lit.key, state);
      hoistTerm(lit.value, state);
    } else if (lit.kind === 'Every') {
      state.counter += lit.key ? 1 : 2;
      hoistTerm(lit.domain, state);
      if (lit.key) hoistTerm(lit.key, state);
      hoistTerm(lit.value, state);
      hoistBody(lit.body, state);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      hoistBody(lit.left, state);
      hoistBody(lit.right, state);
    }
    for (const m of lit.with ?? []) hoistTerm(m.value, state);
  }
}

function hoistTerm(term, state) {
  if (!term || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Ref':
      hoistRef(term, state);
      break;
    case 'Call':
      hoistTerm(term.fn, state);
      for (const a of term.args) hoistTerm(a, state);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) hoistTerm(item, state);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        hoistTerm(k, state);
        hoistTerm(v, state);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      if (term.kind === 'ObjectCompr') {
        hoistTerm(term.key, state);
        hoistTerm(term.value, state);
      } else hoistTerm(term.term, state);
      hoistBody(term.body, state);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') hoistTerm(part, state);
      break;
    default:
      break;
  }
}

function hoistRef(ref, state) {
  const head = ref.head;
  if (head.kind === 'ArrayTerm' || head.kind === 'ObjectTerm' || head.kind === 'SetTerm') {
    hoistComposite(head, state);
    state.counter += 1;
  } else if (head.kind === 'Call' || head.kind === 'ArrayCompr' || head.kind === 'SetCompr' || head.kind === 'ObjectCompr') {
    hoistTerm(head, state);
    state.counter += 1;
  } else if (head.kind === 'Ref') {
    hoistRef(head, state);
  }
  for (const seg of ref.path) hoistTerm(seg, state);
}

function hoistComposite(term, state) {
  const elems = term.kind === 'ObjectTerm' ? term.entries.flat() : term.items;
  for (const e of elems) hoistElem(e, state);
}

function hoistElem(term, state) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Call') {
    for (const a of term.args) hoistElem(a, state);
    state.callIndex.set(term, state.counter++);
  } else if (term.kind === 'ArrayTerm' || term.kind === 'ObjectTerm' || term.kind === 'SetTerm') {
    hoistComposite(term, state);
  } else if (term.kind === 'Ref') {
    hoistRef(term, state);
  } else {
    hoistTerm(term, state);
  }
}
