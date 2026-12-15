# L019-virtual-docs

Virtual documents: the `extent` hook materialises a rule-tree node as an object of its defined children's
documents (undefined rules and functions contribute nothing; empty partial sets and objects stand), and variable
segments in a `data` ref iterate the merged virtual and base keys lazily, child by child, so dynamic dispatch
evaluates only the documents the rest of the ref reads.
