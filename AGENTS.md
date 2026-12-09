# SQL Escaper

> This file orients any AI agent (and human) working in this repository. Read it before making changes: it points to the skill that keeps new code secure and sets the project's engineering approaches.

## Skills

- Whenever you build or change code, including its tests and documentation, use the `/lagune` skill, to improve safety by default.
- Use the `/engineering` skill whenever you build or change code, so it follows the project's approaches.

## Development

When you write or change code in `./src`, apply the approaches below so new code matches how the rest of it is already built.

Don't cause a regression: every input, security vectors included, must come out byte-identical, and the full suite must stay green. These approaches change how the code runs, never what it produces.

- **Character codes over strings:** classify and compare characters by their numeric code, never by cutting substrings or running a regex to inspect a single character.
- **Bitwise case folding:** normalize ASCII case with a bit operation instead of allocating a lowercased copy.
- **Lookup tables over branch chains:** index a small preallocated table by character code to branch in one load instead of a chain of equality checks, and group candidate keywords under a cheap key so a match tests a handful rather than the whole set.
- **Constants built once at module load:** keep every table, map, and regex at module scope so none is rebuilt on a call.
- **Early-return the common path:** detect the no-work case first and return the input essentially unchanged, so the costly path runs only when there is real work.
- **Chunk in bulk, handle only the exceptions:** copy untouched runs with a single slice and emit a replacement only at each character that needs one, instead of appending character by character or looping once per regex match.
- **Compute the expensive thing lazily and once:** defer a costly scan behind a sentinel, run it only when a value actually needs it, then reuse and advance that result rather than scanning again from the start.
- **Cheap checks before expensive ones:** order type and shape tests so the cheap intrinsic checks run before anything that stringifies or allocates, and dispatch on the primitive type first.
- **Hoist loop invariants:** read lengths and other values that do not change into locals once before iterating, not on every pass.
- **Scan by hand, reuse the regex:** walk characters directly for parsing, and where a regex is unavoidable reuse a single instance instead of allocating one per call.
- **Own-property, monomorphic iteration:** iterate only own keys behind a hoisted ownership guard that checks before it reads, so inherited getters never fire and property access stays monomorphic.
- **Integer sentinels and numeric range tests:** encode absent or not-yet-computed state as reserved integers instead of null or a boxed option, and test character ranges with plain numeric comparisons.
- **Manual padding over general calls:** pad fixed-width numbers by magnitude with branches and concatenation instead of a general-purpose padding call.

### Layers

The modules are stacked in layers. A module imports only from its own layer or a lower one, type-only imports included, and the imports within a layer never form a cycle. From the bottom up:

1. The shared types, the sentinels, the symbols of the expand and raw marks, the checks that tell value kinds apart, and the functions that give each error its code and name what it received.
2. Character and syntax scanning (strings, identifiers, and comments), and the reading of the options each call runs with.
3. Placeholder search and value escaping.
4. The reading of executable comments and optimizer hints.
5. The operations the package offers: formatting, compiled queries, positional conversion, expansion, and raw values.
6. The package entry, which re-exports by name everything the package makes public.

A new module joins the layer whose description fits what it does.

### Intentional choices

- **The options are read strictly, on every call:** only own properties count, enumerable or not, a value of the wrong type throws a `TypeError`, and so does an unknown name, inside `sqlMode` and `unsafe` too. They are never cached by object identity, since a caller may change the same object between calls and a stale `noBackslashEscapes` escapes strings for the wrong mode. Caching only frozen objects measured no faster on Node than reading them. Only an object `createOptions` returned skips the read, in a function that takes every option it holds: `createOptions` freezes the object and records the flags it read in a module-private `WeakMap` that nothing else writes. The object also carries a module-private symbol, so only an object that carries it pays for that lookup. Any code can learn the symbol from a prepared object, or from a proxy passed as options, and copy it: an object that carries it but is not in the `WeakMap` is read like any other. `format` with no values or an empty array, and `toPositional` on a query without a placeholder, keep their early return and only check that the options are an object. `compile` reads its options once, as `createOptions` does, and its plan keeps the flags it read: compiling a query again is how a setting changes.
- **The options reader walks the list of own names and reads each known option by its literal name:** `for...in` misses a non-enumerable property, and reading by the listed name, or `for...in` followed by a search for the names it missed, measured slower on Node.
- **`format` reads its options apart from its placeholder loop:** the loop runs in a function of its own, since the options reader inlined into it took the inlining budget of the loop's callees and made a call with options up to 2% slower on Node.
- **Some nesting, duplication, and check ordering on the hottest paths stays on purpose:** `format` keeps the nested branches of its placeholder loop and calls its checks for a placeholder left without a value one by one, the named placeholder scanner keeps its own digit loop, and expansion reads its unsafe uses apart from the other operations, since one shared reader cost about 5% more CPU instructions in a process that formats and expands. Writing an object and deciding whether to expand it keep separate tests for the unsafe use `toSqlString`, since one shared test cost about 1.4% more for objects written as column values. The mark of a raw value is tested with `in` before the own-property check, since that check alone cost about 5% more for objects that are not raw. Each was measured against the flatter, shared, or shorter form, which ran slower on Node, so changing any of them needs a benchmark that shows no loss. On Node, compare CPU instructions process by process, not only the median time: a change anywhere in `format`'s placeholder loop, even code that never runs, can make V8 compile `format` into a slower mode in part of the runs.
- **`format` checks that `sql` is a string after its other arguments:** on its early return, after the check that the options are an object, and otherwise at the start of the placeholder loop, after the options are read. An argument after the options, a wrong `values`, or options that are not an object is reported before a query that is not a string, and so is any other error in the options when there are values to write, while the early return reads no option, not even an unknown name. `toPositional` reports the query first. For a call with an empty array and options from `createOptions`, the check cost about two CPU instructions on Node, and about two more when checked before every other argument, so changing it needs a benchmark that shows no loss.
- **A plan reads the query with the scanners `format` uses, and keeps its own copy of only the checks that cost `format` more to share:** `format` and the plan share the test for a value that joins a comment, which made a query with 100 raw values cost `format` 3.5% fewer CPU instructions on Node, and the test for a value that writes `*/` or `/*` inside an executable comment, which measured the same. Each of the four the plan keeps cost `format` more when shared, compared process by process: placing a placeholder among the executable comments, 0.1% to 0.2% for queries with comments; placing it in a `SET` clause, 0.3% for objects in `SET` and `ON DUPLICATE KEY UPDATE` clauses; the checks for a value left over, 0.8% for a query with one; and an ambiguous quote reported by `format`'s placeholder search, 0.6% for a query with strings and comments, so the plan finds its placeholders with `toPositional`'s search instead. `format` does not go through a plan either: compiling one on every call cost 4% to 120% more CPU instructions per process on the benchmark cases with values to write, and 7.7 times as many for an empty array, which `format` returns at once. A change to a check the plan copies needs the same change in the plan: the unit suite, the judge, and the parity check compare the two on every query they format.
- **The search for the SET keyword tests whether a SET opens a clause only where it finds one:** a SET that is part of a name, such as `u.set`, `@set`, or `set.a`, or that follows CHAR or CHARACTER opens no clause, and the search looks back past whitespace for CHAR or CHARACTER, rescanning from where it started only when a line break or a block comment comes between. Testing each word for CHAR or CHARACTER inside the scanning loop cost objects in an `ON DUPLICATE KEY UPDATE` clause up to 3.6% more CPU instructions per process on Node, reading the query a word at a time cost a long SET clause 10.5% more, and correcting the search in a function around it cost up to 3.8 points more than correcting it in place. Every SET check reads the keyword with it, which still costs `format` about 2% more per process for a short query with an object in a SET clause and about 1% with a hundred objects, while a call measured the same once its code was compiled.
- **The refusal of a list bound to `column = ?` tests the cheap facts first:** in `format`, a value reaches the reading of the placeholder's surroundings only after the test that it is not a date, the character before the placeholder that the SET check already read, a test that no closing parenthesis comes right before the `=`, and the list's type and shape, and it reaches the clauses only after the keyword search `format` already keeps. A plan tests the date first, then a flag `compile` sets for each placeholder whose surroundings may make it `column = ?`. Each was measured against the order without it, process by process on Node: without the date test first, a query with dates bound to `column = ?` cost up to 0.84% more CPU instructions through `format` and 0.96% through a plan; without the character read above, a list in `IN (?)` cost up to 1.9% more; testing the list after the surroundings cost a list of one value bound to `column = ?` 19% more; without the keyword search, a list after `=` in a query with no SET clause cost 14% more; and without the flag, a list in `IN (?)` cost a plan up to 2% more. The parenthesis test is a trade: it cut a row comparison such as `WHERE (a, b) = ?` from 7% to 2% more than without the refusal, and raised a list of one value bound to `column = ?` from 2.3% to 3.7%.
- **An error is created where the input is rejected, and its code is assigned unless a prototype holds a `code`:** created in the function that gives the code, its stack would start there, with frames that push the caller's own out of the ten that Node keeps, so every `new TypeError` is the direct argument of one of the three functions that give a code. Each of them assigns the code, or defines it with `Object.defineProperty` when a prototype of the error holds a `code`, since an assignment is taken by a `code` accessor, or stopped by a read-only `code`, that a prototype defines, and defining the code of every error cost a call that throws and is caught 8% to 11% more CPU instructions than looking for that `code` and assigning. The three descriptors are built once and inherit nothing, since a `get` or a `set` on `Object.prototype` turns a descriptor literal into an invalid one, and the engine's error would replace the package's.

### Tests

- `npm run test:node`
- `bun run test:bun`
- `deno task test:deno`

### Linter and Formatter

- `npm run lint`
- `npm run lint:fix`
