# L028-object-compr — object comprehensions

`{k: v | body}` builds one entry for each body solution. The same key with the same value is one entry; the same key with two different values throws `eval_conflict_error` ("object keys must be unique"). Closed scope as for the other comprehensions; an empty body is a parse error.
