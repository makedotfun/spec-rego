# L022-some

`some x, y` declares locals for the rest of the body; the literal always holds and
binds nothing. `some x in xs` / `some k, v in xs` is handed to L024-some-in. A
comparison whose right side is a ref mentioning an unbound declared local
(`foo == input.foos[foo]`) is answered by evaluating the ref first, so it binds the
local to each key before comparing.
