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

The parity check calls **1.10.3** and **2.0** on a fixed, seeded corpus, each call translated as the migration guide says, with local time in UTC, in `Asia/Kolkata`, five and a half hours east of UTC, and in `America/St_Johns`, three and a half hours west of UTC, or two and a half in daylight saving time. It fails when **2.0** writes other SQL than **1.10.3**, or writes where **1.10.3** throws, unless a documented change of the guide explains it, and when **2.0** refuses a call that **1.10.3** writes with an error that no guide entry explains for that call. A passing run prints how many calls reach each verdict, and a failing one, or a run with `--verbose`, also prints how many calls reach each guide entry, with examples, and the smallest calls that reproduce each difference. **CI** runs it next to the judge. It needs **Bun** 1.4 or later, which has `Temporal`:

```sh
bun --bun run build:esm
bun run parity
```

The check explains a difference only through a guide entry it names by its heading, and fails when that heading is gone from the guide. An entry about a value explains a refusal only when the call places a value the entry names where **2.0** writes it, and never looks inside a value written as its text. Where each value of `format` lands, as a value, where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects `key = value` pairs, as a name, or nowhere, is where **1.10.3** puts it when it formats the query. The entries about the query, the values argument, a setting, or a mark that names no columns read those arguments as the call gives them. No entry knows which value **2.0** refused: it reads the whole call for a value it names, so a build that refuses another value of a call that holds one, with the same error, passes it, and only the pinned counts and digests below catch it, when the call reached another verdict or entry before. When both versions refuse a call, the check counts an error from **2.0** with a code of the package apart from one without. A documented change explains only SQL that **2.0** writes: where **2.0** refuses, **1.10.3** must refuse the call the change describes too, or a guide entry must explain the error.

The check also pins how many calls reach each verdict and each entry, and, for each section of the corpus in each zone, a digest of the verdict, the entries, and, when **2.0** refuses, the code of its error, for every comparison, in order. It fails when a count or a digest moves, so a call that moves to another verdict, entry, or code, such as one that **2.0** wrote and now refuses, shows up even when the guide explains the new one and every count stays the same. It does not compare error messages, which may be reworded and which the unit suite pins: it reads only the start of one, to pick the entry that explains it. When a change moves the counts or digests on purpose, pin them and commit them with the change. The check names each count that moved and each section and zone whose digest moved, not the calls behind them, so say in the pull request why each one moved:

```sh
bun run parity --write-counts
```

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
