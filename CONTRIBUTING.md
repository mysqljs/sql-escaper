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

The judge starts the servers in containers and removes them when it ends, whether it passes, fails, or is stopped, and prints their state and logs first when a server does not start, accept connections, or answer. Docker Compose prints its progress only when the judge runs with `--verbose`, and its errors on every run.

To try queries other than those **CI** runs, set `JUDGE_SEED` to replace the seed of every batch, `JUDGE_TEXTS` to replace how many texts each batch generates, or both:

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

The **MySQL2** check runs, on **2.x**, the unit and integration suites of the **MySQL2** release that the judge's lockfile pins, through an adapter that turns each call of **1.x** into the call the guide gives: the positional settings become the options of its **Drivers** section, with the unsafe uses that keep what **1.x** wrote, and `format` takes its values in an array, as its **Values** section says. It proves that **MySQL2** keeps working on **2.x** with that adapter alone, apart from the failures it lists, each under the guide entry that explains it, for an output **2.x** removed on purpose. It clones that release, stops unless the clone holds the same code as the package the lockfile pins, installs its dependencies without their install scripts, and runs the suites against the server that **MySQL2**'s own Compose file defines, passing them no variable of your environment beyond the few the commands need. **CI** runs it next to the parity check. To run it locally, install **Node.js**, **Bun**, **Git**, and **Docker** with **Compose**, then run:

```sh
bun --bun run build:cjs
bun run mysql2
```

A passing run prints the version of the server, how many test files pass and fail, and how many failures each guide entry explains. A failing run, or one with `--verbose`, also prints the output of the suites. The check removes the server and the clone when it ends, whether it passes, fails, or is stopped.

The list pins, for each test file that fails, every test, group, and assertion that **Poku** reports as failed, and every error that an anonymous test throws, which **Poku** reports by its message alone. The check fails when a failure is not listed, when a listed one no longer happens or its file no longer runs, and when a listed heading is gone from the guide. Since an error is pinned by its message, rewording a message of **2.x** that a listed failure prints changes the list too. To update it, copy each failure the check names, as it prints it, under the heading of the guide entry that explains it, or, when no entry does, fix the guide or **2.x** instead, and remove each listed failure it names as gone. A lockfile update that brings a new release of **MySQL2** brings its suites too, so update the list in the same pull request.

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
