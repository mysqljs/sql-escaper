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

The judge starts the servers in containers and removes them when it ends, whether it passes, fails, or is stopped.

To try queries other than those **CI** runs, set `JUDGE_SEED` to replace the seed of every batch, `JUDGE_TEXTS` to replace how many texts each batch generates, or both:

```sh
JUDGE_SEED=7 JUDGE_TEXTS=1000 bun run judge
```

### Parity with 1.x

The parity check calls **1.10.3** and **2.0** on a fixed, seeded corpus, each call translated as the migration guide says, once with local time in UTC and once in a zone whose offset is not a whole number of hours. It fails when **2.0** writes something else, or refuses a call the guide does not say it refuses. It prints how many calls reach each verdict and each guide entry, and the smallest calls that reproduce each difference. **CI** runs it next to the judge, on every pull request and on each push to `main` and `next`. It needs only **Bun**:

```sh
bun --bun run build:esm
bun run parity
```

The check explains a difference only through a guide entry it names by its heading, and fails when that heading is gone from the guide. It also pins how many calls reach each verdict and each entry, and fails when a count moves, so a call that changes verdict shows up even when the guide explains its new one. When a change moves a count on purpose, pin the new counts and commit them with it:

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
