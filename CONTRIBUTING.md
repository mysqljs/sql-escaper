# Contributing

If you're thinking of contributing, thank you, and _naturally_, please **be respectful** 🙋🏻‍♂️

## Issues

By opening an **Issue**, please describe the problem. If you can share a basic repro, it will be great.

---

## Pull Requests

By opening a **Pull Request**, please describe the proposed solution and what it solves.

---

## Developing

### Environment

You will need these tools installed on your system:

- [**Node.js**](https://nodejs.org/en/download/package-manager)
- [**Bun**](https://bun.sh/docs/installation) (optional)
- [**Deno**](https://docs.deno.com/runtime/manual/getting_started/installation) (optional)

> **Bun**, **Deno** and **Node.js** versions are tested using **Docker** official images.

---

Fork this project, download your forked repository locally and create a new branch from `main`.
Then run `npm ci` to clean install the node modules.

> Please, do not change the _package-lock.json_.

### Fixes

Where possible, provide an error test case that the fix covers.

### Features

It's better to discuss an **API** before actually start implementing it. You can open an [**Issue on Github**](https://github.com/mysqljs/sql-escaper/issues/new), so we can discuss the **API** design implementation ideas.

> Please ensure test cases to cover new features.

---

## Testing

```sh
npm run test:node
bun run test:bun
deno task test:deno
```

Also, run `npm run build` to compile the project.

### Real servers

The judge formats generated queries with fixed seeds and runs them on every supported **MySQL** and **MariaDB** version, to check that each server reads every formatted value as a value. **CI** runs it on every pull request and on each push to `main` and `next`. To run it locally, install **Bun** and **Docker** with **Compose**, then run:

```sh
bun --bun run build:esm
bun run judge
```

The judge starts the servers in containers and removes them when it ends, whether it passes, fails, or is stopped, and prints their state and logs first when a server does not start, accept connections, or answer, ends a session or interrupts a query, or rejects a query of the judge's own, such as one that prepares a session. Docker Compose prints its progress only when the judge runs with `--verbose`, and its errors on every run.

The judge's batches pair the SQL modes of the servers with the `sqlMode` option of `format`: servers in the default mode with no `sqlMode` and with `noBackslashEscapes`, servers with `NO_BACKSLASH_ESCAPES` with `noBackslashEscapes`, servers with `ANSI_QUOTES` with `ansiQuotes`, and servers with both modes with both options. Another batch, in the default mode, puts dollar signs that start text, a name, or neither among comments, hints, `*/*`, and `/*/`. That batch and the two with `noBackslashEscapes` open with a few texts that servers prepare and their generators seldom write, each with a placeholder that the README has a reader refuse: in a `/*!` comment that a version of **MySQL** skips, before a `?` that `toPositional` leaves in dollar-quoted text, among them versions that a character outside ASCII follows after five or six digits, and near `/*M!` comments and hints that hold a quote after an odd number of backslashes or a `*/` that a `#` comment hides. Another batch creates routines whose bodies are dollar-quoted text, with values that mostly hold the tag of the body, on the servers that read such text, and checks that each stored body holds every value where its placeholder was. A last batch writes names at `??`, a third of its queries with `unsafe.qualifiedNames`, as the columns of a derived table, among strings in both quotes, backtick names, and comments of every kind that hold placeholders and dollar signs `format` must leave as they are, and executable comments and hints whose placeholders `format` fills. Each query reads every column back by its name, and about half also compare columns with their values in a `WHERE` clause, some of them inside executable comments. That batch fails unless `format` refuses with `ERR_SQL_ESCAPER_AMBIGUOUS_SQL` exactly the queries that put a placeholder right before or after a name that holds a `$`, or before a dot right before a `$`, and writes every other one, and unless every server answers each written query with every column under the name written and with the value of the column that name holds, which a name written as a string does not return.

Every batch but those of routines and names also asks every server how many parameters it reads in each text, through a statement it prepares on a connection of its own, which runs nothing, and compares them with the placeholders the package reads in the same text, `?` by `?`: the values `format` writes when it gets one more value than the text has `?`, so a value is always left over and it reads the whole query, and the placeholders `toPositional` converts, which it must return in the text as written, since these batches hold no `:name`, and which the judge finds by converting the text again with each `?` written as a name. The judge also reads each text itself, as the lexer of each server reads it in the source of the release the judge runs, which its code cites line by line, and as the README says `format` and `toPositional` read it. To find the `*/*` and `/*/` that the package reads past, it reads the comments as the package does, following every reading of a server past a string, quoted name, or line comment that holds `*/` too. The judge fails the batch when a server reads another number of parameters than the judge's reading of it, when a reader reads other placeholders than the README's reading of it, or when a reader reads a text that the README says it refuses:

- Both readers refuse a placeholder inside a `/*M!` comment that every server ends right before `*` and that a **MariaDB** may run, also read past the first `*/*` or `/*/` as a **MariaDB** that ends a comment there reads it, other than one that `toPositional` leaves in dollar-quoted text.
- With `noBackslashEscapes`, each reader refuses a placeholder that follows, in either mode, a quote that a string it reads, or a string inside a `/*M!` comment that it reads as plain, holds after an odd number of backslashes, also past any `*/*` or `/*/` at which a server reading in that mode ends a comment, and `format` refuses, whatever follows it, such a quote that its own reading reads, where the `/` of each `*/*` and `/*/` starts a comment.
- Both readers refuse a placeholder that they read past a `*/` that a string, quoted name, or line comment hides from them, where a server, or a version of the package's own reader, reading in the package's mode ends a hint or a comment that it skips.
- `toPositional` refuses a placeholder that `format` reads past dollar-quoted text, or a `$`, that servers read differently, in the query and past the `*/*` and `/*/` at which a server ends a comment, and with `noBackslashEscapes` in either mode.
- `toPositional` refuses a placeholder that it converts inside a hint or an executable comment that a version of a server family skips, when a version of the same family reads a `?` that it leaves as written in dollar-quoted text. Besides the servers of the batch, the versions that count are **MySQL** 5.7.1 and 8.1.0, **MariaDB** 10.6.0 and 13.0.0, and the latest of each family, **MariaDB** 10.6.0 and the latest also with Galera, and **MySQL** from 8.1.0 also with a character outside ASCII after a sixth version digit read as whitespace, as a connection in another character set than the judge's utf8mb4 may read it.

Where a server and the package read different placeholders, each `?` that only one side reads must sit where a rule of the README puts it:

- A `?` that only the package reads may sit inside an executable comment or hint that the server skips.
- A `?` that only the server reads may sit inside dollar-quoted text that `toPositional` leaves as written.
- A `?` that only the server reads may also sit past a `*/` or `/*` in such text inside a hint or an executable comment that this server skips, when `format` does not read it either as it reads on as SQL where that server does.
- A `?` that either side reads alone may sit past a second `*/*` or `/*/`, or past a `*/` hidden after the first.
- Where the package reads no backslash escapes and the server does, a `?` that either side reads alone may sit past a quote that a string holds after an odd number of backslashes. For `toPositional`, a quote that only the server reads counts only before any `$` at which `toPositional` stops reading.

The package does not yet refuse six cases that the README covers, and the judge compares their placeholders as in any other text. It still expects the refusal in two of them, whose texts no server prepares: `toPositional` past dollar-quoted text that holds `*/` inside a `/*!` comment that **MySQL** 8.1 and later run and end at a later `*/*`, and `format` past such a text for a placeholder in a `/*M!` comment inside a hint that opens at that `*/*`. A third, `1.$a$ -- $a$ , ?`, where only **MySQL** 8.1 and later read the `?` past the text, falls outside the refusal past a `$`, since `format` reads no placeholder there. The judge leaves the other three, all with `noBackslashEscapes`, out of the refusals it expects, and only where the package refuses neither by another rule nor through another reading of a quote:

- `format` past a `*/*` or `/*/` that follows a hint which a server ends, inside a comment that it runs, at a `*/` that `format` reads inside a `#` or `--` comment. The judge reads no comment end of that server past the hint, unless `format` or any server reads a `?` past that `*/`, and expects the refusal of a quote that `format`'s own reading reads anyway.
- `toPositional` past a quote inside a `/*M!` comment that the default mode ends right before `*`, after a placeholder in that comment, where it reads the default mode from right after the last such placeholder and reads the `/` of the `*/*` that ends the comment as the start of another. The judge expects no refusal past the quote when neither that reading, also with the other `*/*` and `/*/` at which a server ends a comment read past, nor the declared mode reads a `?` past it, no reading in the declared mode, of a server of the batch, a version that counts above, or a version of the package's own reader, reads a `?` that only the default mode reads from the start of the comment, and such a reading reads every `?` that `toPositional` converts past the first `*/` that it reads inside a string, quoted name, line comment, or dollar-quoted text.
- `toPositional` past a quote inside a `/*M!` comment that the declared mode ends right before `*`, where it reads the `/` of the `*/*` that ends the comment as the start of another. The judge expects no refusal past the quote when the query holds no other `*/*` or `/*/` at which a server ends a comment, neither that comment nor the default mode holds a `?` past the quote, and `toPositional`'s own check of the quote reaches no `?`, so that only the declared mode reads one, past that `*/*`. That check reads dollar-quoted text as SQL, in the declared mode from right after the quote, and in the default mode from right after the last placeholder before the quote in the comment, or from the start of the comment. The judge then expects the refusal past the next such quote that `toPositional` reads past the comment, and keeps the one past the first quote where its check of that next quote, from right after the comment or its last placeholder before that quote, reaches a `?`.

The judge applies neither of the last two where `toPositional` refuses a placeholder past a `*/` that a string, quoted name, or line comment hides from it, as it checks it in the declared mode and in the default mode: where a version of **MySQL** or of **MariaDB** ends a comment at that `*/`, a version of the same family reads a `?` past it, and a `?` follows the first `*/` past the last placeholder that `toPositional` converts.

A text the package refuses counts apart, since a refusal is no misreading, and so does one the server cannot prepare, so a build that refuses more than the README asks moves only the pinned counts. Any other difference fails the batch, whatever the seed and number of texts, naming the template, the server, and where each side reads its parameters. **MySQL** 8.4 and 9.7 accept dollar-quoted text only as a routine body, so they prepare no text in which they read such text, and the judge compares such a text only on the other servers. The batch of routines and the batch of names prepare nothing, since **MySQL** 8.4 and 9.7 do not prepare `CREATE PROCEDURE`, and every server reads `??` as two parameters, not as the name the package writes there.

A call counts as a refusal of `format` or `toPositional` only when it throws a `TypeError` whose `code` is one of the package's codes that the judge lists, and each batch counts the refusals of `format` by code. Any other error stops the judge with the batch, the template, the values, and the error, and says whether the error has no code, a code the judge does not list, or a code of the package on an error that is not a `TypeError`. A call to `format` or to a plan that returns anything other than a string, or to `toPositional` that returns anything other than the query and an array of values, stops it the same way.

Every batch also fails when a server answers fewer queries, or returns fewer intact values, routines, or names, than a floor share of the queries the batch formats, one for each text and kind of canary, whether `format` refuses them, leaves them unchanged, or writes them wrong, or the server rejects them. Every batch but those of routines and names also fails when every server prepares fewer of its texts than a floor share of them, whatever the package does with them, and when a server prepares fewer of the texts that `format` or `toPositional` reads without refusing than a floor share of them, for each reader. Each floor is about three quarters of the lowest share reached with the default seeds and numbers of texts, and for the batch of dollar signs, whose shares at 1,000 texts of another seed can fall to half of those of the default run, of the lowest share that 1,000 texts reached over a few dozen seeds. A batch of fewer than 1,000 texts, as `JUDGE_TEXTS` can make it, skips its floors and the check that something came back, since chance alone can fail them there.

The judge also pins every count it prints, for each batch and each server, and the version each server reports, and fails when one moves, when a count is not a whole number, or when a version is not a string, naming the batch, the server, and the count or version. When a change moves the counts on purpose, pin them and commit them with it, and say in the pull request why each one moved. The judge pins them only from a run that fails no other check:

```sh
bun run judge --write-counts
```

To try queries other than those **CI** runs, set `JUDGE_SEED` to replace the seed of every batch, `JUDGE_TEXTS` to replace how many texts each batch generates, or both. The judge then does not compare its counts with the pinned ones:

```sh
JUDGE_SEED=7 JUDGE_TEXTS=1000 bun run judge
```

### Parity with 1.x

The parity check calls **1.x** and **2.x** on a fixed, seeded corpus, each call translated as the migration guide says, with local time in UTC, in `Asia/Kolkata`, five and a half hours east of UTC, and in `America/St_Johns`, three and a half hours west of UTC, or two and a half in daylight saving time. It fails when **2.x** writes other SQL than **1.x**, or writes where **1.x** throws, unless a documented change of the guide explains it, and when **2.x** refuses a call that **1.x** writes with an error that no guide entry explains for that call. A passing run prints how many calls reach each verdict, and a failing one, or a run with `--verbose`, also prints how many calls reach each guide entry, with examples, and the smallest calls that reproduce each difference. **CI** runs it next to the judge. It needs **Bun** 1.4 or later, which has `Temporal`:

```sh
bun --bun run build:esm
bun run parity
```

The check explains a difference only through a guide entry it names by its heading, and fails when that heading is gone from the guide. An entry about a value explains a refusal only when the call places a value the entry names where **2.x** writes it, and never looks inside a value written as its text. Where each value of `format` lands, as a value, where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects `key = value` pairs, as a name, or nowhere, is where **1.x** puts it when it formats the query. The entries about the query, the values argument, a setting, or a mark that names no columns read those arguments as the call gives them. No entry knows which value **2.x** refused: it reads the whole call for a value it names, so a build that refuses another value of a call that holds one, with the same error, passes it, and only the pinned counts and digests below catch it, when the call reached another verdict or entry before. When both versions refuse a call, the check counts an error from **2.x** with a code of the package apart from one without. A documented change explains only SQL that **2.x** writes: where **2.x** refuses, **1.x** must refuse the call the change describes too, or a guide entry must explain the error.

The check also pins how many calls reach each verdict and each entry, and, for each section of the corpus in each zone, a digest of the verdict, the entries, and, when **2.x** refuses, the code of its error, for every comparison, in order. It fails when a count or a digest moves, so a call that moves to another verdict, entry, or code, such as one that **2.x** wrote and now refuses, shows up even when the guide explains the new one and every count stays the same. It does not compare error messages, which may be reworded and which the unit suite pins: it reads only the start of one, to pick the entry that explains it. When a change moves the counts or digests on purpose, pin them and commit them with the change. The check names each count that moved and each section and zone whose digest moved, not the calls behind them, so say in the pull request why each one moved:

```sh
bun run parity --write-counts
```

### MySQL2 on 2.x

The **MySQL2** check runs, on **2.x**, the unit, integration, and global suites of the **MySQL2** release that the judge's lockfile pins, through an adapter that translates the calls of **1.x** that **MySQL2** and its tests make as the guide's **Drivers** section says. It shows that every test file of those suites passes on **2.x**, apart from the files it lists, each under the guide entry that explains why it fails, for an output **2.x** removed on purpose. It clones that release, stops unless the clone is the commit npm records for it and holds the same files as the package the lockfile pins, installs its dependencies without their install scripts or your npm user configuration, stops unless **MySQL2** loads the adapter and no other copy of `sql-escaper` is installed, and runs the suites with **MySQL2**'s own **Poku** configuration, against the server that its own Compose file defines, passing them no variable of your environment beyond the few the commands need. **CI** runs it next to the parity check. To run it locally, install **Node.js**, **Bun**, **Git**, and **Docker** with **Compose**, then run:

```sh
bun --bun run build:cjs
bun run mysql2
```

A passing run prints the version of the server, how many test files pass and fail, and the files each guide entry explains. A failing run, or one with `--verbose`, also prints the output of the suites. When the check ends, whether it passes, fails, or is stopped, it removes the server and the clone, and a stopped check first stops the suites with every process they started.

The check reads whether each test file passes from the reporters of **Poku**, not from the text they print. It fails when those results do not cover every file **Poku** counted, when a test file fails and the list does not name it, when a listed file passes or no longer runs, and when a listed heading is gone from the guide. It does not look inside a listed file: another failure in a file the list already names, such as a new error or other SQL written, passes it, and the parity check and the unit suite are what catch it. It also misses a file listed under a heading whose entry does not explain its failures, since it reads only that the guide has the heading, and a change in what **2.x** writes for a call that no test of **MySQL2** makes. To update the list, add each failing file the check names under the heading of the guide entry that explains why it fails, or, when no entry does, fix the guide or **2.x** instead, and remove each listed file it names as passing or gone. A lockfile update that brings a new release of **MySQL2** brings its suites too, so update the list in the same pull request.

---

### Lint

```sh
npm run lint
```

> Also
>
> ```sh
> npm run lint:fix
> ```
