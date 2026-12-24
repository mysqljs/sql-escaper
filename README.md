# SQL Escaper

[![NPM Version](https://img.shields.io/npm/v/sql-escaper.svg?label=&color=70a1ff&logo=npm&logoColor=white)](https://www.npmjs.com/package/sql-escaper)
[![NPM Downloads](https://img.shields.io/npm/dm/sql-escaper.svg?label=&logo=npm&logoColor=white&color=45aaf2)](https://www.npmjs.com/package/sql-escaper)
[![Coverage](https://img.shields.io/codecov/c/github/mysqljs/sql-escaper?label=&logo=codecov&logoColor=white&color=98cc00)](https://app.codecov.io/gh/mysqljs/sql-escaper)<br />
[![GitHub Workflow Status (Node.js)](https://img.shields.io/github/actions/workflow/status/mysqljs/sql-escaper/ci_node.yml?event=push&label=&branch=main&logo=nodedotjs&logoColor=535c68&color=badc58)](https://github.com/mysqljs/sql-escaper/actions/workflows/ci_node.yml?query=branch%3Amain)
[![GitHub Workflow Status (Bun)](https://img.shields.io/github/actions/workflow/status/mysqljs/sql-escaper/ci_bun.yml?event=push&label=&branch=main&logo=bun&logoColor=ffffff&color=f368e0)](https://github.com/mysqljs/sql-escaper/actions/workflows/ci_bun.yml?query=branch%3Amain)
[![GitHub Workflow Status (Deno)](https://img.shields.io/github/actions/workflow/status/mysqljs/sql-escaper/ci_deno.yml?event=push&label=&branch=main&logo=deno&logoColor=ffffff&color=079992)](https://github.com/mysqljs/sql-escaper/actions/workflows/ci_deno.yml?query=branch%3Amain)

## Motivation

**SQL Escaper** is a rework of [**sqlstring**](https://github.com/mysqljs/sqlstring) (created by [**Douglas Wilson**](https://github.com/dougwilson)) that reads the structure of each query to decide how its values are formatted.

### Rework includes:

- **TypeScript** by default.
- Support for `Uint8Array`, `BigInt`, and `Temporal`.
- Support for both **CJS** and **ESM** exports.
- Up to [**~35% faster**](#performance) than **sqlstring**.
- Tells a real `SET` or `ON DUPLICATE KEY UPDATE` clause apart from the same words in a value, a column name, or another statement.
- Support for the [`NO_BACKSLASH_ESCAPES`](#sql-mode) SQL mode.
- Support from **Node.js 12** onward _(**sqlstring** supports **Node.js 0.6**)_.

> [!IMPORTANT]
>
> 🔐 **SQL Escaper** is intended to fix a potential [**SQL Injection vulnerability**](https://flattsecurity.medium.com/finding-an-unseen-sql-injection-by-bypassing-escape-functions-in-mysqljs-mysql-90b27f6542b4) reported in 2022. When the original [**sqlstring**](https://github.com/mysqljs/sqlstring) is combined with [**mysqljs/mysql**](https://github.com/mysqljs/mysql) or [**MySQL2**](https://github.com/sidorares/node-mysql2), objects passed as values can be expanded into SQL fragments, potentially allowing attackers to manipulate the query structure. See [sidorares/node-mysql2#4051](https://github.com/sidorares/node-mysql2/issues/4051) for details.

---

## Install

```bash
# Node.js
npm i sql-escaper
```

```bash
# Bun
bun add sql-escaper
```

```bash
# Deno
deno add npm:sql-escaper
```

---

### [MySQL2](https://github.com/sidorares/node-mysql2)

**MySQL2** uses **SQL Escaper** as its default escaping library since version `3.17.0`, so you only need to update it to the latest version:

```bash
npm i mysql2@latest
```

---

## Usage

For _up-to-date_ documentation, always follow the [**README.md**](https://github.com/mysqljs/sql-escaper?tab=readme-ov-file#readme) in the **GitHub** repository.

### Quickstart

```js
import { escape, escapeId, expand, format, raw } from 'sql-escaper';

escape("Hello 'World'");
// => "'Hello \\'World\\''"

escapeId('users');
// => '`users`'

format('SELECT * FROM ?? WHERE id = ?', ['users', 42]);
// => 'SELECT * FROM `users` WHERE id = 42'

format('INSERT INTO users SET ?', [
  expand(
    { name: 'foo', email: 'bar@test.com' },
    { columns: ['name', 'email'] }
  ),
]);
// => "INSERT INTO users SET `name` = 'foo', `email` = 'bar@test.com'"

format('SELECT * FROM users WHERE ?', [
  expand({ id: 42 }, { columns: ['id'] }),
]);
// => 'SELECT * FROM users WHERE `id` = 42'

escape(raw('NOW()'));
// => 'NOW()'
```

With **CommonJS**, load the same functions with `require`:

```js
const { escape, escapeId, expand, format, raw } = require('sql-escaper');
```

---

## API

### Options

`escape`, `format`, and `compile` take their settings in one options object:

```ts
type EscapeOptions = {
  timezone?: Timezone;
  sqlMode?: SqlMode;
  unsafe?: UnsafeUses;
};
```

- `timezone`: the timezone [dates](#dates) are written in, `'local'` by default.
- `sqlMode`: the [SQL mode](#sql-mode) of the server.
- `unsafe`: every use the package does not recommend is asked for here, by name, as [Unsafe uses](#unsafe-uses) describes.

`escapeId` takes only `unsafe: { qualifiedNames }`, and `toPositional` only `sqlMode`.

Each call reads only the object's own properties, as they are at that call, unless the object came from [`createOptions`](#createoptions). A value of the wrong type throws a `TypeError`, and so does an unknown name, inside `sqlMode` and `unsafe` too, without its value being read. The exceptions are `format` with no values or an empty array, and `toPositional` on a query without a placeholder, which only check that the options are an object, without reading them.

> [!NOTE]
>
> **1.x** took these settings as positional arguments, which now throw a `TypeError`. The [**migration guide**](https://github.com/mysqljs/sql-escaper/blob/main/MIGRATION.md) shows the **2.0** call for each one.

---

### createOptions

Reads the options once and returns them as a frozen object, which every function that takes options uses without reading them again. Create one for each set of settings passed on every call, as a driver keeps one for each connection or SQL mode:

```ts
createOptions(options?: EscapeOptions): PreparedOptions<EscapeOptions>
createOptions(options: EscapeIdOptions): PreparedOptions<EscapeIdOptions>
```

```js
const options = createOptions({
  timezone: 'Z',
  sqlMode: { noBackslashEscapes: true },
});

format('SELECT * FROM users WHERE name = ?', ["it's"], options);
// => "SELECT * FROM users WHERE name = 'it''s'"

escape(new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2)), options);
// => "'2012-05-07 11:42:03.002'"
```

It validates every option when it is called, as strictly as each call does, so an invalid setting throws a `TypeError` there, even one that a call would not have read, such as `format` with no values.

The prepared object is a snapshot: later changes to the object passed in, or to what its getters return, are ignored, so create a new one to change a setting. A function given an option or an unsafe use it does not take still throws a `TypeError`, as it does for the same plain object, so `escapeId` takes an object of its own, holding at most `qualifiedNames`. Another copy of the package, such as the CommonJS build loaded next to the ESM one, reads a prepared object as plain options and writes the same output.

---

### escape

Escapes a value for safe use in SQL queries.

```ts
escape(value: SqlValue, options?: EscapeOptions): string
```

```js
escape(undefined); // 'NULL'
escape(null); // 'NULL'
escape(true); // 'true'
escape(false); // 'false'
escape(5); // '5'
escape("Hello 'World"); // "'Hello \\'World'"
```

#### Dates

Dates are converted to `YYYY-MM-DD HH:mm:ss.sss` format:

```js
escape(new Date(2012, 4, 7, 11, 42, 3, 2));
// => "'2012-05-07 11:42:03.002'"
```

Invalid dates return `NULL`:

```js
escape(new Date(NaN)); // 'NULL'
```

The `timezone` option writes them in another timezone: `'Z'` for UTC, or a UTC offset from `-23:59` to `+23:59` written as `'+01'`, `'+0100'`, or `'+01:00'`:

```js
const date = new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2));

escape(date, { timezone: 'Z' }); // "'2012-05-07 11:42:03.002'"
escape(date, { timezone: '+01' }); // "'2012-05-07 12:42:03.002'"
escape(date, { timezone: '-05:00' }); // "'2012-05-07 06:42:03.002'"
```

Apart from `'local'`, the default, any other string throws a `TypeError`, such as `'UTC'`, a timezone name, or an empty string:

```js
escape(date, { timezone: 'UTC' }); // throws TypeError
```

#### Temporal

Among [Temporal](https://tc39.es/proposal-temporal/) values, `Temporal.Instant` and `Temporal.ZonedDateTime` are absolute points in time and honor the `timezone` option exactly like `Date`, with millisecond precision:

```js
const instant = Temporal.Instant.from('2012-05-07T11:42:03.002Z');

escape(instant, { timezone: 'Z' }); // "'2012-05-07 11:42:03.002'"
escape(instant, { timezone: '+0200' }); // "'2012-05-07 13:42:03.002'"
```

`Temporal.PlainDateTime`, `Temporal.PlainDate`, and `Temporal.PlainTime` are wall-clock values and are emitted verbatim as `DATETIME` / `DATE` / `TIME` literals, ignoring `timezone`:

```js
escape(Temporal.PlainDate.from('2012-05-07')); // "'2012-05-07'"
escape(Temporal.PlainTime.from('11:42:03')); // "'11:42:03'"
```

#### Buffers

Buffers are converted to hex strings:

```js
escape(Buffer.from([0, 1, 254, 255]));
// => "X'0001feff'"
```

#### Objects

An object not marked with [`expand`](#expand) is written as a quoted string, so an object that reaches a value, such as a request body parsed from JSON, cannot reshape the query:

```js
escape({ a: 'b' });
// => "'[object Object]'"
```

An object without a `toString` method, such as `Object.create(null)` or `JSON.parse('{"toString": 1}')`, has no text to write and throws a `TypeError`.

Only a value created by [`raw`](#raw) is written as SQL. An object with a `toSqlString` method is written like any other object, unless the call passes the unsafe use [`toSqlString`](#tosqlstring):

```js
escape({ toSqlString: () => 'NOW()' });
// => "'[object Object]'"
```

An object marked with [`expand`](#expand) is converted to `key = value` pairs, limited to the columns it names:

```js
escape(expand({ a: 'b', c: 'd' }, { columns: ['a', 'c'] }));
// => "`a` = 'b', `c` = 'd'"
```

Function properties in a marked object are ignored **(discouraged)**, and a marked object left without a `key = value` pair throws a `TypeError`:

```js
escape(expand({ a: 'b', c: () => {} }, { columns: ['a', 'c'] }));
// => "`a` = 'b'"

escape(expand({ c: () => {} }, { columns: ['c'] })); // throws TypeError
```

A key holding an array or a `Set` sets its column to the list's only value, and an empty list or one with several values throws a `TypeError`:

```js
escape(expand({ tags: ['a'] }, { columns: ['tags'] }));
// => "`tags` = 'a'"

escape(expand({ tags: ['a', 'b'] }, { columns: ['tags'] })); // throws TypeError
```

#### Arrays

Arrays are turned into comma-separated lists:

```js
escape([1, 2, 'c']);
// => "1, 2, 'c'"
```

Nested arrays are turned into grouped lists (useful for bulk inserts):

```js
escape([
  [1, 2, 3],
  [4, 5, 6],
]);
// => '(1, 2, 3), (4, 5, 6)'
```

#### Sets

Sets are treated like arrays:

```js
escape(new Set([1, 2, 3]));
// => '1, 2, 3'
```

---

### escapeId

Escapes an identifier (database, table, or column name).

```ts
escapeId(value: SqlValue, options?: EscapeIdOptions): string
```

```js
escapeId('id');
// => '`id`'

escapeId('i`d');
// => '`i``d`'
```

A name is quoted whole, so a dot stays part of it and a name taken from input cannot reach another table or database. The same holds for `??` in [`format`](#format) and for each key of an [expanded](#expand) object:

```js
escapeId('app.users');
// => '`app.users`'
```

Quote each part of a qualified name on its own, or bind each part to its own `??` in [`format`](#format):

```js
`${escapeId('users')}.${escapeId('name')}`;
// => '`users`.`name`'

format('SELECT ??.?? FROM ??', ['users', 'name', 'users']);
// => 'SELECT `users`.`name` FROM `users`'
```

The unsafe use [`qualifiedNames`](#qualifiednames) splits a name or a key on each dot instead.

Arrays are turned into comma-separated identifier lists:

```js
escapeId(['a', 'b', 't.c']);
// => '`a`, `b`, `t.c`'
```

A value with no name of its own throws a `TypeError` instead of being quoted as a name like `` `undefined` `` or `` `[object Object]` ``: `undefined`, `null`, a boolean, a `Symbol`, or an object or function whose text is missing, is its source code, or is only its type, as it is for a plain object, a `Map`, or an [`expand`](#expand) mark. Any other value is quoted as its text, like a number or an object with its own `toString` or `Symbol.toPrimitive`. The same holds for each item of an array, for `??` in [`format`](#format), and for the keys of a `Map` expanded into `key = value` pairs:

```js
escapeId(42);
// => '`42`'

escapeId({ toString: () => 'users' });
// => '`users`'

escapeId(undefined); // throws TypeError
escapeId({ id: 1 }); // throws TypeError
```

---

### format

Formats a SQL query by replacing `?` placeholders with escaped values and `??` with escaped identifiers.

```ts
format(sql: string, values?: SqlValue[], options?: EscapeOptions): string
```

```js
format('SELECT * FROM ?? WHERE id = ?', ['users', 42]);
// => 'SELECT * FROM `users` WHERE id = 42'

format('? and ?', ['a', 'b']);
// => "'a' and 'b'"
```

The values go in an array, each one taking the next placeholder. A value given outside an array, `null` included, throws a `TypeError`, so a single value is never mistaken for a list of values:

```js
format('SELECT * FROM users WHERE id = ?', 42); // throws TypeError
```

Triple (or more) question marks are ignored:

```js
format('? or ??? and ?', ['foo', 'bar', 'fizz', 'buzz']);
// => "'foo' or ??? and 'bar'"
```

If no values are provided, the SQL is returned unchanged:

```js
format('SELECT ??');
// => 'SELECT ??'
```

A query that is not a string, a `String` object included, throws a `TypeError`, with values or without:

```js
format(42); // throws TypeError
```

#### Objects and lists in SET clauses

In `SET` or `ON DUPLICATE KEY UPDATE` contexts, an object marked with [`expand`](#expand) is expanded into `key = value` pairs [as `escape` expands it](#objects):

```js
format('UPDATE users SET ?', [
  expand(
    { name: 'foo', email: 'bar@test.com' },
    { columns: ['name', 'email'] }
  ),
]);
// => "UPDATE users SET `name` = 'foo', `email` = 'bar@test.com'"

format(
  'INSERT INTO users (name, email) VALUES (?, ?) ON DUPLICATE KEY UPDATE ?',
  [
    'foo',
    'bar@test.com',
    expand(
      { name: 'foo', email: 'bar@test.com' },
      { columns: ['name', 'email'] }
    ),
  ]
);
// => "INSERT INTO users (name, email) VALUES ('foo', 'bar@test.com') ON DUPLICATE KEY UPDATE `name` = 'foo', `email` = 'bar@test.com'"
```

An unmarked object or `Map` throws a `TypeError` there instead of producing a query the server rejects. An array, a `Set`, a `Buffer`, a `Uint8Array`, a `Date`, or a `Temporal` value throws a `TypeError` too, since it has no `key = value` pair to expand. Only an array or a `Set` that holds [`raw`](#raw) SQL, or with the unsafe use [`toSqlString`](#tosqlstring) an object with that method, is written as it is, since that SQL may set the columns:

```js
format('UPDATE users SET ?', [{ name: 'foo' }]); // throws TypeError
format('UPDATE users SET ?', [['foo', 'bar@test.com']]); // throws TypeError
format('UPDATE users SET ?', [new Date()]); // throws TypeError
```

A list bound to `column = ?` there sets the column to its only value, as a key of a marked object does. An empty list, one with several values, or one whose only value is such a list throws a `TypeError`, unless it holds SQL written as it is, as above. A placeholder is `column = ?` when only whitespace separates it from the first `=` of its assignment before it, and from the end of that assignment after it: a comma, a semicolon, a word that ends the clause, such as `WHERE`, or the end of the query. It is not `column = ?` when a closing parenthesis comes right before that `=`, as in `(a, b) = ?`, or when the opener of an executable comment or optimizer hint comes anywhere before it, since some servers skip that text. A list inside an expression, such as `COALESCE(?, 0)`, is written as a list:

```js
format('UPDATE posts SET tags = ? WHERE id = 1', [['a']]);
// => "UPDATE posts SET tags = 'a' WHERE id = 1"

format('UPDATE posts SET tags = ? WHERE id = 1', [['a', 'b']]); // throws TypeError

format('UPDATE t SET a = COALESCE(?, 0) WHERE id = 1', [[1, 2]]);
// => 'UPDATE t SET a = COALESCE(1, 2, 0) WHERE id = 1'
```

`format` finds these clauses in the query as written. A `SET` that is part of a name, such as `t.set` or `@set`, or that follows `CHARACTER` or `CHAR`, opens none, and SQL written as it is, from a raw value or a `toSqlString` method, neither opens nor ends one.

#### Maps in SET clauses

A marked `Map` is expanded like a plain object:

```js
format('UPDATE users SET ?', [
  expand(
    new Map([
      ['name', 'foo'],
      ['email', 'bar@test.com'],
    ]),
    { columns: ['name', 'email'] }
  ),
]);
// => "UPDATE users SET `name` = 'foo', `email` = 'bar@test.com'"
```

Outside of `SET` or `ON DUPLICATE KEY UPDATE`, a `Map` is stringified as `'[object Map]'` unless marked with [`expand`](#expand):

```js
format('SELECT * FROM users WHERE data = ?', [new Map([['id', 1]])]);
// => "SELECT * FROM users WHERE data = '[object Map]'"
```

#### SQL mode

When the server runs with the [`ANSI_QUOTES`](https://dev.mysql.com/doc/refman/5.7/en/sql-mode.html#sqlmode_ansi_quotes) SQL mode, double quotes delimit identifiers instead of strings. Set `ansiQuotes` so `format` reads them the same way, or a double-quoted identifier that ends in a backslash can misplace the values after it:

```js
const sqlMode = { ansiQuotes: true };

format('SELECT "dir\\" FROM t WHERE id = ?', [1], { sqlMode });
// => 'SELECT "dir\\" FROM t WHERE id = 1'
```

When the server runs with the [`NO_BACKSLASH_ESCAPES`](https://dev.mysql.com/doc/refman/5.7/en/sql-mode.html#sqlmode_no_backslash_escapes) SQL mode, a backslash in a string is an ordinary character, so the default escaping lets a value end its string early. Set `noBackslashEscapes` to write every value in a form both modes read the same way, in `escape` and `format`:

```js
const sqlMode = { noBackslashEscapes: true };

format('SELECT ? AS dir, ? AS name', ['C:\\', "it's"], { sqlMode });
// => "SELECT REPLACE('C:\\%', '\\%', LEFT('\\%', 1)) AS dir, 'it''s' AS name"

format("SELECT 'C:\\' AS dir, ? AS name", ["it's"], { sqlMode });
// throws TypeError
```

Also set `noBackslashEscapes` whenever the mode cannot be known for sure, for example when it comes from the `SERVER_STATUS_NO_BACKSLASH_ESCAPES` status flag, which can lag behind the session. A value holding a backslash is written as an expression that rebuilds it, which **MySQL** rejects where only a quoted string is allowed, such as `IDENTIFIED BY`.

A string written in the query itself reads differently in each mode when it holds a backslash, so pass that text as a value instead. With the option set, `format` throws a `TypeError` where a quote follows an odd number of backslashes, as in the last query above. Past a `*/*` or `/*/` at which a server ends a comment that `format` reads on, it throws for such a quote only when a placeholder follows it in either mode.

`format` does not throw this error when no values are provided, and an empty array counts as none.

Text escaped before the outer call, such as a query formatted into a [`raw`](#raw) value, must be given the same mode by hand:

```js
const sqlMode = { noBackslashEscapes: true };
const author = raw(
  format('SELECT id FROM users WHERE name = ?', ["it's"], { sqlMode })
);

format('SELECT * FROM posts WHERE author_id IN (?)', [author], { sqlMode });
// => "SELECT * FROM posts WHERE author_id IN (SELECT id FROM users WHERE name = 'it''s')"
```

---

### compile

Reads a query once and returns a plan that writes it with each array of values as [`format`](#format) writes it. Compile a query the application formats again and again, so each call skips reading its text:

```ts
compile(sql: string, options?: EscapeOptions): QueryPlan
```

```js
const findUser = compile('SELECT * FROM ?? WHERE id = ?');

findUser.format(['users', 42]);
// => 'SELECT * FROM `users` WHERE id = 42'

findUser.format(['admins', 7]);
// => 'SELECT * FROM `admins` WHERE id = 7'
```

For any values, the plan's `format` returns what `format` returns for the same query, values, and options, or throws the same error, with the same type, `code`, and message.

`compile` itself throws only for an argument after the options, for options that `format` rejects when it has values to write, and for a query that is not a string, in that order and with the same errors as `format`. Every other error comes from the plan's `format`, for the values that reach the check that throws it, as in `format`: a value that writes `*/` inside an [executable comment](#executable-comments), and even a quote after an odd number of backslashes under `noBackslashEscapes`, which `format` rejects whatever the values once it has one to write. Unlike `format` with no values or an empty array, which reads no option, `compile` reads the options even for a query without a placeholder.

The plan keeps the options as `compile` read them, as [`createOptions`](#createoptions) does, so it writes each value for the SQL mode it was compiled with: keep one plan for each query and each connection or SQL mode, and compile the query again to change a setting. The plan is frozen, and its `format` takes only the values: an argument after them, such as options meant for `compile`, throws a `TypeError`.

---

### raw

Creates a raw SQL value that will not be escaped.

```ts
raw(sql: string): Raw
```

```js
escape(raw('NOW()'));
// => 'NOW()'
```

`format` and `escape` write as SQL only a value `raw` created, by any copy of **SQL Escaper**, and read its SQL without calling any of its methods. Its `toSqlString` method returns the SQL, for code that reads it outside **SQL Escaper**. To write the SQL of an object of your own, wrap it:

```js
const point = { toSqlString: () => 'POINT(1, 2)' };

format('SELECT ?', [raw(point.toSqlString())]);
// => 'SELECT POINT(1, 2)'
```

A method that returns anything other than a string, such as a number, is wrapped as `raw(String(value.toSqlString()))`.

Inside an expanded object, raw values are preserved **(discouraged)**:

```js
escape(expand({ id: raw('LAST_INSERT_ID()') }, { columns: ['id'] }));
// => '`id` = LAST_INSERT_ID()'
```

Only accepts strings:

```js
raw(42); // throws TypeError
```

---

### expand

Marks an object or a `Map` to be expanded into `key = value` pairs in any position of the statement, limited to the columns it names.

```ts
expand(value: Record<string, unknown> | Map<string, SqlValue>, options: ExpandOptions): Expand
```

```ts
type ExpandOptions =
  | { columns: readonly string[]; unsafe?: { allColumns?: false } }
  | { unsafe: { allColumns: true } };
```

- `columns`: the keys that become columns, in this order. Only the value's own keys that it names expand, and a column the value lacks is left out instead of set to `NULL`, so a value holding none of them [throws a `TypeError`](#objects).
- `unsafe`: [`allColumns`](#allcolumns) expands every own key instead.

Giving neither `columns` nor `unsafe: { allColumns: true }`, or both, throws a `TypeError`. The options are read as strictly as [those of `escape`](#options).

Each key becomes one column name, quoted [as `escapeId` quotes a name](#escapeid):

```js
escape(expand({ 'app.id': 1 }, { columns: ['app.id'] }));
// => '`app.id` = 1'
```

> [!WARNING]
>
> The keys of a marked object become column names. For an object your code did not build, such as a request body, name only the columns it may set, or the client chooses which columns the query reads or changes:
>
> ```js
> const body = { name: 'foo', role: 'admin' }; // e.g. a request body
>
> format('UPDATE users SET ? WHERE id = ?', [
>   expand(body, { columns: ['name', 'email'] }),
>   1,
> ]);
> // => "UPDATE users SET `name` = 'foo' WHERE id = 1"
> ```

```js
format('SELECT ?? FROM ?? WHERE ? AND status IN (?) LIMIT ?', [
  ['id', 'name'],
  'users',
  expand({ role: 'admin' }, { columns: ['role'] }),
  ['active', 'pending'],
  10,
]);
// => "SELECT `id`, `name` FROM `users` WHERE `role` = 'admin' AND status IN ('active', 'pending') LIMIT 10"

format('UPDATE users SET ? WHERE id = ?', [
  expand({ name: 'foo' }, { columns: ['name'] }),
  { id: true },
]);
// => "UPDATE users SET `name` = 'foo' WHERE id = '[object Object]'"

escape(expand({ id: 1 }, { columns: ['id'] }));
// => '`id` = 1'
```

A marked object produces the same text it produces in a `SET` clause. Only the marked value expands, so other objects in the statement stay quoted strings, and a mark nested inside an array, a `Set`, an object, or a `Map` is stringified like any nested object:

```js
format('SELECT * FROM users WHERE id IN (?)', [
  [expand({ id: 1 }, { columns: ['id'] })],
]);
// => "SELECT * FROM users WHERE id IN ('[object Object]')"
```

Only accepts an object or a `Map`, with the allowed columns as an array of strings in the options:

```js
expand('id = 1', { columns: ['id'] }); // throws TypeError
expand([{ id: 1 }], { columns: ['id'] }); // throws TypeError
expand(Temporal.PlainDate.from('2012-05-07'), { columns: ['id'] }); // throws TypeError
expand(raw('NOW()'), { columns: ['id'] }); // throws TypeError
expand({ id: 1 }, { columns: 'id' }); // throws TypeError
expand({ id: 1 }, ['id']); // throws TypeError
expand({ id: 1 }); // throws TypeError
```

- A value marked by one copy of **SQL Escaper** (for example, your own dependency) expands in another (for example, the one **MySQL2** uses), limited to the columns given when it was marked.

---

### isExpand

Tells whether a value is marked by [`expand`](#expand) in any copy of **SQL Escaper**, so code that cannot expand a mark, such as a prepared statement, can refuse it.

```ts
isExpand(value: unknown): value is Expand
```

```js
isExpand(expand({ id: 1 }, { columns: ['id'] }));
// => true

isExpand({ id: 1 });
// => false
```

---

### toPositional

Turns named placeholders into positional ones, `:name` into `?` and `::name` into `??`, and returns the values in placeholder order. It reads the query by the same rules as `format` and escapes nothing, so the result can go to `format` or to a prepared statement.

```ts
toPositional(sql: string, values?: object, options?: { sqlMode?: SqlMode }): PositionalQuery
```

```js
toPositional('SELECT ::column FROM users WHERE id = :id -- :note', {
  column: 'email',
  id: 42,
});
// => { sql: 'SELECT ?? FROM users WHERE id = ? -- :note', values: ['email', 42] }

const { sql, values } = toPositional(
  'UPDATE users SET name = :name WHERE id = :id',
  { name: 'foo', id: 42 }
);

format(sql, values);
// => "UPDATE users SET name = 'foo' WHERE id = 42"
```

A missing name takes `undefined`, a repeated name repeats its value, and a value the object inherits is read too. A `?` mixed with names takes the next numbered value (`values[0]`, `values[1]`, and so on), as in [**named-placeholders**](https://github.com/mysqljs/named-placeholders).

A query without a placeholder is returned as written with no values, whatever `values` holds. A query with one throws a `TypeError` when `values` is `undefined` or `null`.

With `noBackslashEscapes` set in the [SQL mode](#sql-mode), a quote after an odd number of backslashes throws the same `TypeError` as in `format` only when a placeholder follows it in either mode, including past a `*/*` or `/*/` at which a server ends a comment, since only then could the two modes place a value differently.

Around executable comments and optimizer hints, it throws a `TypeError` with the code `ERR_SQL_ESCAPER_AMBIGUOUS_SQL` for a placeholder that servers read differently, as [Executable comments](#executable-comments) and [Dollar-quoted text](#dollar-quoted-text) detail. It still converts a placeholder in the version of an executable comment, which `format` rejects since the value it writes there would decide which servers run the comment.

---

### Unsafe uses

Each of these uses is turned on by name, inside the `unsafe` option of a call that takes it, and an unknown name throws a `TypeError`. Each one brings back a behavior of **1.x** that the default leaves out. The name does not mean the package is vulnerable: SQL Escaper runs on the client side and gives autonomy to code with advanced needs. Turning a use on means you apply the protection the default gives, and you handle the trade-offs that come with it.

#### expandObjects

`escape`, `format`, `compile`, and `createOptions` take `unsafe: { expandObjects: true }`, which expands an object not marked with [`expand`](#expand) into `key = value` pairs. `escape` expands it, and `format` expands it where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects those pairs and writes it as a quoted string elsewhere:

```js
const options = { unsafe: { expandObjects: true } };

format('UPDATE users SET ?', [{ name: 'foo', email: 'bar@test.com' }], options);
// => "UPDATE users SET `name` = 'foo', `email` = 'bar@test.com'"

format('SELECT * FROM users WHERE id = ?', [{ id: true }], options);
// => "SELECT * FROM users WHERE id = '[object Object]'"

escape({ name: 'foo' }, options);
// => "`name` = 'foo'"
```

> [!CAUTION]
>
> The object's keys become column names, so an object built from a request lets the client choose which columns the query changes. With `escape`, an object that reaches a value also reshapes the query:
>
> ```js
> const userInput = { id: true }; // e.g. JSON.parse('{"id":true}')
>
> 'DELETE FROM entries WHERE id = ' + escape(userInput, options);
> // => "DELETE FROM entries WHERE id = `id` = true"
> // `id` = `id` is always true, so every row is deleted ❗️
> ```
>
> Mark each object to expand with [`expand`](#expand) and the columns it may set instead.

It is deprecated: it keeps the expansion that code written for **1.x** relies on while that code moves to `expand`, and it goes away in a later major version.

#### allColumns

`expand` takes `unsafe: { allColumns: true }` in place of `columns`, which expands every own key of the value:

```js
escape(
  expand({ name: 'foo', role: 'admin' }, { unsafe: { allColumns: true } })
);
// => "`name` = 'foo', `role` = 'admin'"
```

> [!CAUTION]
>
> Every key becomes a column name, so a value built from a request lets the client choose which columns the query reads or changes. Name the columns to expand with `columns` instead.

#### toSqlString

`escape`, `format`, `compile`, and `createOptions` take `unsafe: { toSqlString: true }`, which writes any object with a `toSqlString` method as the SQL that method returns, without escaping. The method receives the SQL mode of the call, or `undefined` when no mode is on, to pass on to the `escape` or `format` calls that build its SQL:

```js
const options = { unsafe: { toSqlString: true } };
const point = { toSqlString: () => 'POINT(1, 2)' };

format('SELECT ?', [point], options);
// => 'SELECT POINT(1, 2)'
```

A result that cannot be written as SQL, such as `undefined`, `NaN`, a `Date`, a `Temporal` value, a `Symbol`, a function, or an object whose text is missing or is only its type, like a plain object or a `Promise`, throws a `TypeError`:

```js
escape({ toSqlString: async () => 'NOW()' }, options); // throws TypeError
```

> [!CAUTION]
>
> The method is looked up through the prototype chain, so code that sets a function on `Object.prototype.toSqlString` makes every plain object, such as a request body parsed from JSON, write the SQL that function returns. Wrap the SQL your code builds with [`raw`](#raw) instead.

It is deprecated: it keeps the output of code written for **1.x** while that code moves to `raw`, and it goes away in a later major version.

#### qualifiedNames

`escape`, `format`, `compile`, `escapeId`, and `createOptions` take `unsafe: { qualifiedNames: true }`, which splits a name given to `escapeId` or bound to `??`, and each key of an expanded object, on each dot into qualified parts:

```js
const options = { unsafe: { qualifiedNames: true } };

escapeId('app.users', options);
// => '`app`.`users`'

format('SELECT * FROM ??', ['app.users'], options);
// => 'SELECT * FROM `app`.`users`'

escape(expand({ 'app.id': 1 }, { columns: ['app.id'] }), options);
// => '`app`.`id` = 1'
```

> [!CAUTION]
>
> A name or a key taken from a request can hold a dot and name a column of another table, or a table of another database:
>
> ```js
> const column = 'orders.total'; // e.g. a column name from a request
>
> format('SELECT ?? FROM users', [column], options);
> // => 'SELECT `orders`.`total` FROM users'
> ```
>
> Write a qualified name as `??.??`, or quote each part with `escapeId`, instead.

It is deprecated: it keeps the output of code written for **1.x** while that code moves to separate parts, and it goes away in a later major version.

---

### Errors

Every error the package's own checks throw is a `TypeError` with a `code`, which stays the same when its message is reworded and tells who has to fix what:

| Code                               | Meaning                                                                                                                                                 | Example                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `ERR_SQL_ESCAPER_INVALID_ARGUMENT` | An argument or an option of the call is wrong, so the call fails whatever the data.                                                                     | An unknown option, or a number given to `raw`.                                 |
| `ERR_SQL_ESCAPER_INVALID_VALUE`    | A value has no SQL form, anywhere or where it was placed.                                                                                               | `NaN`, or an unmarked object where a `SET` clause expects `key = value` pairs. |
| `ERR_SQL_ESCAPER_AMBIGUOUS_SQL`    | A position in the SQL text is one that servers or SQL modes would read differently, or one where the value would change how the text around it is read. | A value that writes `*/` inside an [executable comment](#executable-comments). |

```js
try {
  format('SELECT * FROM t LIMIT ?', [Number('abc')]);
} catch (error) {
  error.code;
  // => 'ERR_SQL_ESCAPER_INVALID_VALUE'
}
```

As a value, an object that passes for a built-in type without being one throws a `TypeError` with the code `ERR_SQL_ESCAPER_INVALID_VALUE`: a `Date` that holds no date, such as an object that names `Date` in `Symbol.toStringTag`; a `Buffer` or a `Uint8Array` that is not one, a proxy of one included; and a `Set` or a `Map` where `Set.prototype` or `Map.prototype` itself refuses it, such as an object that only inherits from it. Where `expand` reads such a `Map`, it throws `ERR_SQL_ESCAPER_INVALID_ARGUMENT` instead.

Any other error that your own code throws while the package reads what it was given, from a `toString`, a `toSqlString`, a getter, an iterator, or the handler of a proxy, passes through as it is, with no code, and so does the runtime's error at its stack limit. In **TypeScript**, `ErrorCode` is the union of the three codes.

---

### TypeScript

You can import the available types:

```ts
import type {
  ErrorCode,
  EscapeIdOptions,
  EscapeOptions,
  Expand,
  ExpandOptions,
  ExpandUnsafeUses,
  PositionalQuery,
  PreparedOptions,
  QueryPlan,
  Raw,
  SqlMode,
  SqlValue,
  TemporalValue,
  Timezone,
  UnsafeUses,
} from 'sql-escaper';
```

---

## Performance

Each benchmark formats `10,000` queries using `format` with `100` values, comparing **SQL Escaper** against the original [**sqlstring**](https://github.com/mysqljs/sqlstring) through [**hyperfine**](https://github.com/sharkdp/hyperfine):

|   # | Benchmark                                | sqlstring | SQL Escaper |       Difference |
| --: | ---------------------------------------- | --------: | ----------: | ---------------: |
|   1 | Select 100 values                        |  219.2 ms |    164.5 ms | **1.33x faster** |
|   2 | Insert 100 values                        |  218.7 ms |    168.9 ms | **1.29x faster** |
|   3 | Insert 100 strings requiring escape      |  406.4 ms |    262.5 ms | **1.55x faster** |
|   4 | Insert 100 dates                         |  504.0 ms |    359.5 ms | **1.40x faster** |
|   5 | SET with 100 values                      |  224.6 ms |    188.8 ms | **1.19x faster** |
|   6 | SET with 100 objects                     |  302.6 ms |    212.6 ms | **1.42x faster** |
|   7 | ON DUPLICATE KEY UPDATE with 100 values  |  394.2 ms |    316.4 ms | **1.25x faster** |
|   8 | ON DUPLICATE KEY UPDATE with 100 objects |  475.1 ms |    373.5 ms | **1.27x faster** |
|   9 | Multi-statement SET with 100 objects     |  305.7 ms |    211.3 ms | **1.45x faster** |

- See how the benchmarks are run in the [**benchmark**](https://github.com/mysqljs/sql-escaper/tree/main/benchmark) directory.

> [!NOTE]
>
> Benchmarks ran on [**GitHub Actions**](https://github.com/mysqljs/sql-escaper/blob/main/.github/workflows/ci_benchmark.yml) (`ubuntu-latest`) using **Node.js LTS**. Results may vary depending on runner hardware and runtime version.

---

## Caution

### Client-side escaping

This library performs **client-side escaping** to generate SQL strings. The syntax for `format` may look similar to a prepared statement, but it is not one, and neither is a plan from [`compile`](#compile): it escapes each value in the client as `format` does, and the server receives one SQL string. The escaped SQL is safe only on a connection where:

- The character set cannot turn another character into a quote, a backslash, or a backtick, as with `utf8mb4`.
- The [`NO_BACKSLASH_ESCAPES`](https://dev.mysql.com/doc/refman/5.7/en/sql-mode.html#sqlmode_no_backslash_escapes) SQL mode is disabled (the default for **MySQL** servers), unless `noBackslashEscapes` is set in the [SQL mode](#sql-mode) option.

### Structured user input

Validate the shape of structured user input before escaping it, since the escaped result may hold more than a single value.

### Raw SQL

`raw` **skips all escaping**, so give it only SQL your code wrote, never user input.

### `NaN` and `Infinity`

SQL has no literal for `NaN`, `Infinity`, or `-Infinity`. Written as they are, **MySQL** and **MariaDB** read `NaN` and `Infinity` as column names: the query fails, or it uses a column with that name. `escape` and `format` throw a `TypeError` for these numbers in any value, including inside arrays, `Set`s, objects and `Map`s expanded into `key = value` pairs, and [`expand`](#expand) marks. Untrusted input produces them easily:

```js
format('SELECT * FROM t LIMIT ?', [Number('abc')]); // throws TypeError
format('UPDATE t SET ?', [
  expand(JSON.parse('{"a": 1e999}'), { columns: ['a'] }),
]); // throws TypeError
```

Pass a finite number instead, or `null` for no value.

As an identifier (`??`, `escapeId`, or a `Map` key), `NaN` is a name like any other and is quoted as `` `NaN` ``.

### Placeholders in strings and comments

`format` and `toPositional` leave placeholders as they are inside strings (`'...'` and `"..."`), backtick identifiers, and comments (`#`, `/* */`, and `--` followed by an ASCII whitespace or control character).

#### Executable comments

Executable comments (`/*! */` and `/*M! */`) and optimizer hints (`/*+ */`) are read as SQL, so their placeholders are replaced, even in a `/*M! */`, which **MySQL** always skips. This includes the reversed `/*!!NNNNN */` and `/*M!!NNNNN */`, which **MariaDB** 13.0 and later run only when their version is lower than `NNNNN`. A `/*M! */` that every server ends right before `*`, as in `/*M! STRAIGHT_JOIN */*`, stays the plain comment **MySQL** reads. A current or later **MariaDB** may still run it and read a placeholder inside it, so the two would take the values differently: `toPositional` throws a `TypeError` for such a placeholder, and `format` does when a value is left over. Inside an optimizer hint, or a `/*!NNNNN */` from `50700` to `99999` that every **MariaDB** since 10.0.7 skips, no server runs it, so neither throws, unless a comment ends at the `*` right before that hint or comment, as in `/*!50000 2 */*!50700`, where that `/` ends the comment and opens nothing. `/*!99997` is not among them, since a **MariaDB** with Galera runs it. With `noBackslashEscapes`, a hint or comment that opens right after `*` past a quote after an odd number of backslashes does not count either, since a server in the default mode may read a string or a comment over that `*`.

No server reads a parameter inside an optimizer hint, or inside an executable comment that it skips. `toPositional` still converts `SELECT /*+ MAX_EXECUTION_TIME(:ms) */ :id AS id` into `SELECT /*+ MAX_EXECUTION_TIME(?) */ ? AS id` with both values, which `format` fills, while a prepared statement of it fails, since the server reads one parameter fewer than the values. `toPositional` throws a `TypeError` for such a placeholder when some version of a server may skip it and some version of the same server may read a `?` that `toPositional` leaves as written, as inside [dollar-quoted text](#dollar-quoted-text): a version that does both may read as many parameters as values, and then binds a value to another parameter. The versions that count are the oldest current series, **MySQL** 5.7 and **MariaDB** 10.6, and every later version. Every **MySQL** among them runs a `/*!` comment versioned up to `50701`, since the first release of 5.7 is 5.7.1, and 8.1 and later run one versioned up to `80100`. Every **MariaDB** among them runs a `/*!` comment versioned below `50700` or from `100000` to `100600`, and a `/*M!` comment versioned up to `100600`. **MySQL** 8.1 and later read a sixth version digit only before whitespace, which a character outside ASCII may be in the character set of the connection, so such a character counts both ways.

A server may still skip an executable comment as a plain comment. Every server ends an optimizer hint at its first `*/`, whether it runs the hint or skips it, so a quote, a backtick, `#`, or `--` inside a hint never hides that `*/` from any server. `format` throws a `TypeError` when `*/` or `/*` could end the comment somewhere else: in a value written inside it, `raw` included, or in a string, identifier, or line comment inside it that a placeholder follows. When a value is left over, a placeholder that `format` leaves as it is counts too if a server that ends the comment there reads it as SQL, even past a later `*/*` or `/*/` at which that server ends a comment too. `toPositional` throws for such a placeholder whatever the values, and with `noBackslashEscapes` for one that a server in the default mode, which reads a quote after an odd number of backslashes as escaped, reads past a `*/` that a string, identifier, or line comment hides from it, even where `noBackslashEscapes` reads that `*/` as the end of the comment.

`format` also throws for a placeholder in the version of an executable comment, since its value would decide which servers run the comment.

#### Where a comment ends

Servers do not nest these comments alike:

- An executable comment that runs inside another adds no level, so the first `*/` ends both.
- A skipped versioned comment holds any number of comments of any kind nested one level deep, and none nested deeper.
- An optimizer hint, like a `/*M! */` on **MySQL**, holds none.

`format` throws for every placeholder after a `*/` that servers read as the end of different comments. It also throws for a placeholder after a `*/*` that ends a comment, or after a `/*/` that ends one which does not nest, since a server ends the comment there but `format` reads the start of another. `toPositional` converts the placeholders after such a `*/*` or `/*/` as a server that reads SQL there does, even where another skips a versioned comment around them, as in any executable comment. It throws the same `TypeError` as `format` for a placeholder that only `format` reads there, and for every placeholder after one past which a server reads a comment, other than a skipped versioned one, where another reads SQL. For a placeholder after a `*/` that servers read as the end of different comments, it throws only where one of them skips the text that another reads as SQL.

When the first such `*/*` or `/*/` in the query is a `/*/` right before `*`, as in `/*+ a /*/* 2`, the server that ends the comment there reads that `*` as SQL. With a value left over, `format` also throws for a placeholder past that `*` that it leaves as it is and that this server reads. `toPositional` throws where it reads the placeholders past that `*` otherwise than this server. Past a second `*/*` or `/*/`, or past a `*/` that a string, identifier, line comment, or dollar-quoted text hides after the first, both may read the placeholders otherwise than the servers, so put a space between a `*/` and a `*` after it.

#### Values that start a comment

`format` throws a `TypeError` when a value forms `/*` or a `--` comment with the characters around its placeholder, since that would start a comment the query does not have. An empty value, such as an empty array, an empty `Set`, or `raw('')`, lets the characters on each side of its placeholder meet, as in `a/?*2`.

The first and last characters of `raw` and `toSqlString` text count too, but a comment entirely inside that text is written as it is. A `/` that closes a comment opened in the query or in that same text starts none, as in `/* c */*`, but only where every server ends a comment.

### Dollar-quoted text

**MySQL** 8.1 and later read `$tag$ ... $tag$` as quoted text, as in `$$ ... $$` or `$js$ ... $js$`, and accept it as the body of a stored routine written in a language such as JavaScript. **MySQL** 8.0 and **MariaDB** read the same characters as SQL, with `$` as part of a name. A `$` inside a string, a backtick identifier, or a comment that no server runs, as in the JSON path `'$.name'`, starts no such text, and neither does a `$` right after a letter, `_`, `@`, or another `$`, as in the name `price$usd`, unless that `$` closes text: in `$a$ x $a$$b$ y $b$`, a second text starts right after the first. Inside an executable comment that a server runs, the text can hold the `*/`, as in `/*! $$ */ $$ */`.

So that no value lands where one server reads text and another reads SQL, `format` and plans from [`compile`](#compile) throw a `TypeError` for a placeholder that would take a value:

- Inside dollar-quoted text. Text that never closes runs to the end of the query.
- After dollar-quoted text that holds a quote, a backtick, `#`, `--` followed by whitespace, `/*`, or `*/`, since other servers read the rest of the query differently.
- After a `$tag$` right after a digit, a dot, or a character outside ASCII, or with a character outside ASCII in its tag, since servers may disagree on whether it starts dollar-quoted text.
- Next to a `$`, next to a name that holds one, or before a dot right before a `$`, since its value could decide whether dollar-quoted text starts there: `1.$t$` starts text, and `` `a`.$t$ `` does not.

**MySQL** also accepts a routine body written as a string, so the whole body can be a value, as in `CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS ?`.

`toPositional` leaves the placeholders inside dollar-quoted text as written, and throws the same `TypeError` as `format` for a placeholder after text or a `$` that servers read differently. Inside an optimizer hint, or an executable comment that a server may skip, a `*/` in such text ends the comment for a server that does not read the text, and a `/*` nests one in a versioned comment that it skips, so `toPositional` throws for a placeholder past it that `format` reads when it reads on from there as SQL, as that server does, even where a `*/*` or `/*/` in the text opens a comment for `format`.

---

## Security Policy

[![GitHub Workflow Status (with event)](https://img.shields.io/github/actions/workflow/status/mysqljs/sql-escaper/ci_codeql.yml?event=push&label=&branch=main&logo=github&logoColor=white&color=f368e0)](https://github.com/mysqljs/sql-escaper/actions/workflows/ci_codeql.yml?query=branch%3Amain)

Please check the [**SECURITY.md**](https://github.com/mysqljs/sql-escaper/blob/main/SECURITY.md).

---

## Contributing

See the [**Contributing Guide**](https://github.com/mysqljs/sql-escaper/blob/main/CONTRIBUTING.md) and please follow our [**Code of Conduct**](https://github.com/mysqljs/sql-escaper/blob/main/CODE_OF_CONDUCT.md) 🚀

---

## Acknowledgements

- [![Contributors](https://img.shields.io/github/contributors/mysqljs/sql-escaper?label=Contributors)](https://github.com/mysqljs/sql-escaper/graphs/contributors)
- **SQL Escaper** is adapted from [**sqlstring**](https://github.com/mysqljs/sqlstring) ([**MIT**](https://github.com/mysqljs/sqlstring/blob/master/LICENSE)).
- Special thanks to [**Douglas Wilson**](https://github.com/dougwilson) for the original **sqlstring** project and its [**contributors**](https://github.com/mysqljs/sqlstring/graphs/contributors).

---

## License

**SQL Escaper** is under the [**MIT License**](https://github.com/mysqljs/sql-escaper/blob/main/LICENSE).
