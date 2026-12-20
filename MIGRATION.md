# Migrating from 1.x to 2.0

Each entry shows a call from **1.x** and the **2.0** call that writes the same output. Where **2.0** removed an output on purpose, the entry says why and shows what **2.0** does instead.

---

## Options object

The settings that **1.x** took as positional arguments now go in one options object. A **1.x** call that passes one throws a `TypeError`.

> [!TIP]
>
> When every call passes the same settings, as a driver does for each connection, read them once with [`createOptions`](https://github.com/mysqljs/sql-escaper#createoptions) and pass the object it returns instead. It validates every option when it is called, even one that a call would not have read, and ignores later changes to the object passed in, so create a new one to change a setting.

The examples below write this date:

```js
const seen = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
```

### format

See [Objects](#objects) for `stringifyObjects`:

```js
// 1.x
format(sql, values, stringifyObjects, timezone, sqlMode);

// 2.0
format(sql, values, { timezone, sqlMode });
```

```js
// 1.x
format(
  'UPDATE users SET ? WHERE id = ?',
  [{ name: "it's", seen }, 1],
  false,
  'Z',
  { noBackslashEscapes: true }
);

// 2.0
format(
  'UPDATE users SET ? WHERE id = ?',
  [expand({ name: "it's", seen }, { columns: ['name', 'seen'] }), 1],
  { timezone: 'Z', sqlMode: { noBackslashEscapes: true } }
);

// => "UPDATE users SET `name` = 'it''s', `seen` = '2026-01-02 03:04:05.000' WHERE id = 1"
```

### escape

See [Objects](#objects) for `stringifyObjects`:

```js
// 1.x
escape(value, stringifyObjects, timezone, sqlMode);

// 2.0
escape(value, { timezone, sqlMode });
```

```js
// 1.x
escape(seen, true, '+02:00', { noBackslashEscapes: true });

// 2.0
escape(seen, { timezone: '+02:00', sqlMode: { noBackslashEscapes: true } });

// => "'2026-01-02 05:04:05.000'"
```

### toPositional

The SQL mode moves inside `sqlMode`:

```js
// 1.x
toPositional(
  'SELECT "dir\\" FROM t WHERE id = :id',
  { id: 1 },
  {
    ansiQuotes: true,
  }
);

// 2.0
toPositional(
  'SELECT "dir\\" FROM t WHERE id = :id',
  { id: 1 },
  {
    sqlMode: { ansiQuotes: true },
  }
);

// => { sql: 'SELECT "dir\\" FROM t WHERE id = ?', values: [1] }
```

### A function passed to map

Passed straight to `map`, `escapeId` and `escape` receive each item's index where the options go, which throws a `TypeError` now. **1.x** read the index as a setting, and `escape` read the list after it as the timezone: `escapeId` quoted every name after the first as one identifier, and `escape` threw a `TypeError` for a valid date, a `Temporal.Instant`, or a `Temporal.ZonedDateTime`, alone or in a list, a `Set`, or a mark, and wrote every other object as `stringifyObjects: true` writes it, a plain object or a `Map` as a string. Wrap the call instead, or pass the whole list for one comma-separated list, with [`qualifiedNames`](#names) to split every name:

```js
// 1.x
['app.users', 'app.posts'].map(escapeId);
// => ['`app`.`users`', '`app.posts`']

// 2.0
['app.users', 'app.posts'].map((name) => escapeId(name));
// => ['`app.users`', '`app.posts`']

escapeId(['app.users', 'app.posts']);
// => '`app.users`, `app.posts`'

escapeId(['app.users', 'app.posts'], { unsafe: { qualifiedNames: true } });
// => '`app`.`users`, `app`.`posts`'
```

```js
// 1.x
["it's", { id: 1 }].map(escape);
// => ["'it\\'s'", "'[object Object]'"]

// 2.0
["it's", { id: 1 }].map((value) => escape(value));
// => ["'it\\'s'", "'[object Object]'"]

escape(["it's", { id: 1 }]);
// => "'it\\'s', '[object Object]'"
```

---

## Query

`format` takes its query only as a string, as `toPositional` and `raw` do, so any other value throws a `TypeError`, with values or without. **1.x** returned it as it was given when there were no values, so `format(42)` returned the number `42`, and with values it read a `String` object as its text. Pass the text instead:

```js
const query = new String('SELECT * FROM users WHERE id = ?');

// 1.x
format(query, [42]);

// 2.0
format(String(query), [42]);

// => 'SELECT * FROM users WHERE id = 42'
```

---

## Dollar-quoted text

`format` throws a `TypeError` for a placeholder that would take a value inside `$tag$ ... $tag$` text, after such text or a `$` that servers read differently, or next to a `$`, as [Dollar-quoted text](https://github.com/mysqljs/sql-escaper#dollar-quoted-text) details. It is removed on purpose: **1.x** read such text as SQL, as **MySQL** 8.0 and **MariaDB** do. `toPositional` leaves the placeholders inside the text as written, where **1.x** converted them, and throws the same `TypeError` for a placeholder after text or a `$` that servers read differently, past a `*/*` or `/*/` at which a server ends a comment too, and under `noBackslashEscapes` for one that follows it in either mode. Past a `*/` or `/*` in text that ends or nests an optimizer hint or an executable comment for a server that does not read the text, it throws a `TypeError` with the same code, `ERR_SQL_ESCAPER_AMBIGUOUS_SQL`, even where a `*/*` or `/*/` in the text opens a comment for `format`. Pass the whole body as a value instead:

```js
// 1.x
format('CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS $$return ?$$', [
  'hello',
]);
// => "CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS $$return 'hello'$$"

// 2.0
format('CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS ?', ["return 'hello'"]);
// => "CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS 'return \\'hello\\''"
```

Both store the body `return 'hello'`.

---

## Executable comments

`toPositional` throws a `TypeError` where `format` does for a placeholder that servers read differently around an executable comment or optimizer hint, as [Executable comments](https://github.com/mysqljs/sql-escaper#executable-comments) details: after a `*/` or `/*` in a string, identifier, or line comment inside the comment, after a `*/` that servers read as the end of different comments, and after a `*/*` or `/*/` where only `format` reads the placeholder, or past which a server reads a comment, other than a skipped versioned one, where another reads SQL. It is removed on purpose: **1.x** read the comment as SQL, so the values it returned could miss a placeholder that a server reads, or hold one that no server reads. Keep `*/` and `/*` out of the strings, identifiers, and line comments inside the comment, nest no comment in it, and put a space between its `*/` and a `*` after it:

```js
// 1.x
toPositional(
  'SELECT * FROM posts /*!80000 FORCE INDEX (created) -- 8.0 and later */ WHERE author_id = :id',
  { id: 1 }
);
// => { sql: 'SELECT * FROM posts /*!80000 FORCE INDEX (created) -- 8.0 and later */ WHERE author_id = :id', values: [] }

// 2.0
toPositional(
  'SELECT * FROM posts /*!80000 FORCE INDEX (created) */ WHERE author_id = :id -- 8.0 and later',
  { id: 1 }
);
// => { sql: 'SELECT * FROM posts /*!80000 FORCE INDEX (created) */ WHERE author_id = ? -- 8.0 and later', values: [1] }
```

Past a `*/` that a string, identifier, or line comment inside the comment hides from the package, each server reads the rest of the query its own way: it skips a comment that it does not run without reading the quotes in it, ends an optimizer hint at its first `*/`, and on **MySQL** 8.1 and later reads dollar-quoted text. `format` throws for a placeholder that a server reads there, even past a later `*/*` or `/*/` at which that server ends a comment too, when a value is left over, where **1.x** returned the query with that placeholder left in it, and `toPositional` throws for it, where **1.x** returned values that a server binds to other placeholders:

```js
// 1.x
toPositional(
  "UPDATE t SET a = ? /*M! , b = ? */ /*+ -- */ /*!99999 ' */ , c = ? WHERE id = 1",
  ['first', 'second']
);
// => { sql: "UPDATE t SET a = ? /*M! , b = ? */ /*+ -- */ /*!99999 ' */ , c = ? WHERE id = 1", values: ['first', 'second'] }
// MySQL skips the /*M! comment and sets c to 'second'
```

Under `noBackslashEscapes`, `toPositional` also throws for a placeholder that a server in the default mode, which reads a quote after an odd number of backslashes as escaped, reads past a `*/` that a string, identifier, or line comment hides from this server, even where `noBackslashEscapes` reads that `*/` as the end of the comment, where **1.x** returned values that this server binds to other placeholders.

A `/*M! */` that every server ends right before `*` stays the plain comment **MySQL** reads, but a current or later **MariaDB** may run it and read a placeholder inside it, unless the comment sits inside a `/*!NNNNN */` from `50700` to `99999` other than `/*!99997`, which every **MariaDB** since 10.0.7 skips, or inside an optimizer hint, and no comment ends at the `*` right before either. `toPositional` throws a `TypeError` for such a placeholder, and `format` does when a value is left over, where **1.x** converted or filled only the placeholders outside the comment, so **MariaDB** could bind a value to another placeholder. Move the placeholder out of the comment:

```js
// 1.x
toPositional('SELECT 10 /*M!100100 + ? */* 2 AS c /*!99999 , ? AS z */', [7]);
// => { sql: 'SELECT 10 /*M!100100 + ? */* 2 AS c /*!99999 , ? AS z */', values: [7] }
// MariaDB binds 7 to the ? inside /*M!100100 and returns 24
```

When the first `*/*` or `/*/` at which a server ends a comment is a `/*/` right before `*`, that server reads the `*` as SQL. With a value left over, `format` also throws for a placeholder past that `*` that it leaves as it is and that this server reads, where **1.x** returned the query with that placeholder left in it. `toPositional` throws where it reads the placeholders past that `*` otherwise than this server, where **1.x** returned values that did not match the placeholders this server reads.

Under `noBackslashEscapes`, `format` and `toPositional` also throw for a quote after an odd number of backslashes past a `*/*` or `/*/` at which a server ends a comment, when a placeholder follows it in either mode. **1.x** read on without checking that quote, so a server in the other mode could read those placeholders differently. Pass the string that holds the backslash as a value instead.

`toPositional` throws a `TypeError` for a placeholder that it converts inside an optimizer hint, or inside an executable comment that some version of **MySQL** or **MariaDB** may skip, when some version of the same server may read a `?` that `toPositional` leaves as written, such as one in dollar-quoted text, in its place. **1.x** converted such a query with a value for that `?` too, so a version that skips the placeholder read fewer parameters than the values, or, where it also read that `?`, gave a value to another parameter. Move the placeholder out of the comment, or the `?` out of the query:

```js
// 1.x
toPositional('SELECT :a AS a /*!99999 , :b AS b */ , 1 $t$ , ? AS c', {
  a: 'A',
  b: 'B',
  0: 'C',
});
// => { sql: 'SELECT ? AS a /*!99999 , ? AS b */ , 1 $t$ , ? AS c', values: ['A', 'B', 'C'] }
// MySQL 8.0 and MariaDB skip the /*!99999 comment and read two parameters
```

---

## Values

`format` takes its values in an array, or `undefined` for none. A single value, which **1.x** wrapped in an array, throws a `TypeError`:

```js
// 1.x
format('SELECT * FROM users WHERE id = ?', 42);

// 2.0
format('SELECT * FROM users WHERE id = ?', [42]);

// => 'SELECT * FROM users WHERE id = 42'
```

So does `null`, which **1.x** read as no values. Leave the values out instead:

```js
// 1.x
format('SELECT * FROM users WHERE id = ?', null);

// 2.0
format('SELECT * FROM users WHERE id = ?');

// => 'SELECT * FROM users WHERE id = ?'
```

---

## NaN and Infinity

A number that is not finite (`NaN`, `Infinity`, or `-Infinity`) throws a `TypeError` wherever it is written as a value, as [`NaN` and `Infinity`](https://github.com/mysqljs/sql-escaper#nan-and-infinity) shows. It is removed on purpose: **1.x** wrote it as it is, and SQL has no literal for these numbers, so every server reads `NaN` and `Infinity` as column names, which fails when the table has no such column, and rejects `LIMIT NaN`. Pass a finite number instead, or `null` for no value:

```js
// 1.x
format('SELECT * FROM t LIMIT ?', [Number('abc')]); // 'SELECT * FROM t LIMIT NaN'
format('SELECT * FROM t WHERE a = ?', [Infinity]); // 'SELECT * FROM t WHERE a = Infinity'

// 2.0
format('SELECT * FROM t LIMIT ?', [Number('abc')]); // throws TypeError
format('SELECT * FROM t WHERE a = ?', [Infinity]); // throws TypeError
```

To compare with a column named `NaN` on purpose, bind its name to `??`, which quotes it:

```js
// 1.x
format('SELECT * FROM t WHERE a = ?', [Number.NaN]); // 'SELECT * FROM t WHERE a = NaN'

// 2.0
format('SELECT * FROM t WHERE a = ??', ['NaN']); // 'SELECT * FROM t WHERE a = `NaN`'
```

---

## Helpers

**2.0** no longer exports `arrayToList`, `bufferToString`, `dateToString`, `temporalToString`, and `objectToValues`. `escape` writes what each one wrote, with the timezone and the SQL mode in its [options](#options-object).

### arrayToList

```js
// 1.x
arrayToList(["it's", seen], 'Z', { noBackslashEscapes: true });

// 2.0
escape(["it's", seen], {
  timezone: 'Z',
  sqlMode: { noBackslashEscapes: true },
});

// => "'it''s', '2026-01-02 03:04:05.000'"
```

### bufferToString

```js
// 1.x
bufferToString(Buffer.from([0, 1, 254, 255]));

// 2.0
escape(Buffer.from([0, 1, 254, 255]));

// => "X'0001feff'"
```

### dateToString

```js
// 1.x
dateToString(seen, '+02:00', { noBackslashEscapes: true });

// 2.0
escape(seen, { timezone: '+02:00', sqlMode: { noBackslashEscapes: true } });

// => "'2026-01-02 05:04:05.000'"
```

With the timezone left out, `escape` writes local time, where `dateToString` threw a `TypeError`. `dateToString` read an empty timezone as UTC, which `'Z'` writes:

```js
// 1.x
dateToString(seen, '');

// 2.0
escape(seen, { timezone: 'Z' });

// => "'2026-01-02 03:04:05.000'"
```

### temporalToString

```js
const instant = Temporal.Instant.from('2026-01-02T03:04:05Z');

// 1.x
temporalToString(instant, '+02:00', { noBackslashEscapes: true });

// 2.0
escape(instant, { timezone: '+02:00', sqlMode: { noBackslashEscapes: true } });

// => "'2026-01-02 05:04:05.000'"
```

### objectToValues

Mark the object with [`expand`](https://github.com/mysqljs/sql-escaper#expand), naming its columns or keeping every own key as [expand](#expand) shows. Named columns are written in the order they are named:

```js
// 1.x
objectToValues({ name: "it's", seen }, 'Z', { noBackslashEscapes: true });

// 2.0
escape(expand({ name: "it's", seen }, { columns: ['name', 'seen'] }), {
  timezone: 'Z',
  sqlMode: { noBackslashEscapes: true },
});

// => "`name` = 'it''s', `seen` = '2026-01-02 03:04:05.000'"
```

An object with no column to set throws a `TypeError`, where `objectToValues` returned an empty string. A clause with no `key = value` pair is one the server rejects, so the error now comes before the query is sent:

```js
// 1.x
objectToValues({}); // ''

// 2.0
escape(expand({}, { columns: [] })); // throws TypeError
```

---

## Objects

**2.0** expands only an object or a `Map` marked with [`expand`](https://github.com/mysqljs/sql-escaper#expand) into `key = value` pairs. An unmarked object or `Map` throws a `TypeError` where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects such pairs, and anywhere else its text is written as a quoted string. **2.0** finds these clauses in the query as written, so the SQL a [`raw`](https://github.com/mysqljs/sql-escaper#raw) value writes neither opens nor ends one. `stringifyObjects` is no longer an option, so passing it throws a `TypeError`, as any unknown option does.

To keep the expansion of an unmarked object while the code moves to `expand`, pass the unsafe use [`expandObjects`](https://github.com/mysqljs/sql-escaper#expandobjects). It is deprecated and goes away in a later major version.

### stringifyObjects: true

Leave it out. **1.x** read any truthy value, such as `1`, as `true`:

```js
// 1.x
escape({ id: 1 }, true);
format('SELECT * FROM t WHERE a = ?', [{ id: 1 }], 1);

// 2.0
escape({ id: 1 });
format('SELECT * FROM t WHERE a = ?', [{ id: 1 }]);

// => "'[object Object]'"
// => "SELECT * FROM t WHERE a = '[object Object]'"
```

Where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects `key = value` pairs, **1.x** wrote an unmarked object or `Map` as a string too, whatever its text, which sets no column, so the servers reject the query as a syntax error. That output is removed on purpose, and [with `stringifyObjects` left out or false](#format-with-stringifyobjects-left-out-or-false) shows how to mark the object:

```js
// 1.x
format('UPDATE users SET ? WHERE id = ?', [{ name: 'Ana' }, 1], true);
// => "UPDATE users SET '[object Object]' WHERE id = 1"

// 2.0
format('UPDATE users SET ? WHERE id = ?', [{ name: 'Ana' }, 1]); // throws TypeError
```

### format with stringifyObjects left out or false

Where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects `key = value` pairs, **1.x** expanded an unmarked object. Mark it with `expand` and the columns it may set. **1.x** read `null` and any other falsy value, such as `0` or `''`, as `false`:

```js
// 1.x
format('UPDATE users SET ? WHERE id = ?', [{ name: 'Ana' }, 1]);
format('UPDATE users SET ? WHERE id = ?', [{ name: 'Ana' }, 1], false);

// 2.0
format('UPDATE users SET ? WHERE id = ?', [
  expand({ name: 'Ana' }, { columns: ['name'] }),
  1,
]);

// => "UPDATE users SET `name` = 'Ana' WHERE id = 1"
```

To keep expanding the unmarked object, pass `unsafe: { expandObjects: true }`:

```js
// 2.0
format('UPDATE users SET ? WHERE id = ?', [{ name: 'Ana' }, 1], {
  unsafe: { expandObjects: true },
});

// => "UPDATE users SET `name` = 'Ana' WHERE id = 1"
```

Unlike **1.x**, it expands the object only in a clause the servers read, so not after a `SET` that is part of a name, such as `u.set`.

### escape with stringifyObjects left out

**1.x** expanded an unmarked object. Mark it with `expand` and the columns it may set. **1.x** read `null` as left out:

```js
// 1.x
escape({ name: 'Ana' });
escape({ name: 'Ana' }, null);

// 2.0
escape(expand({ name: 'Ana' }, { columns: ['name'] }));

// => "`name` = 'Ana'"
```

To keep expanding the unmarked object, pass `unsafe: { expandObjects: true }`:

```js
// 2.0
escape({ name: 'Ana' }, { unsafe: { expandObjects: true } });

// => "`name` = 'Ana'"
```

### escape with stringifyObjects false

Leave it out. **1.x** read any other falsy value, such as `0` or `''`, as `false`:

```js
// 1.x
escape({ id: 1 }, false);
escape({ id: 1 }, 0);

// 2.0
escape({ id: 1 });

// => "'[object Object]'"
```

### expand

Pass the columns in an options object:

```js
// 1.x
escape(expand({ name: 'Ana', role: 'admin' }, ['name']));

// 2.0
escape(expand({ name: 'Ana', role: 'admin' }, { columns: ['name'] }));

// => "`name` = 'Ana'"
```

Without the columns, **1.x** expanded every own key, and **2.0** throws a `TypeError`. Pass the columns, or `unsafe: { allColumns: true }` to keep expanding every own key:

```js
// 1.x
escape(expand({ name: 'Ana', role: 'admin' }));

// 2.0
escape(expand({ name: 'Ana', role: 'admin' }, { columns: ['name', 'role'] }));
escape(
  expand({ name: 'Ana', role: 'admin' }, { unsafe: { allColumns: true } })
);

// => "`name` = 'Ana', `role` = 'admin'"
```

### A list as the value of a column

A list bound to `column = ?` in a `SET` or `ON DUPLICATE KEY UPDATE` clause, or held by a key of an expanded object or `Map`, throws a `TypeError` when it is empty or holds several values, and so does a list of one value that is itself such a list, at any depth, such as `[[1, 2]]` or `[new Set([1, 2])]`. It is removed on purpose: **1.x** wrote the whole list after the column, which the servers reject as a syntax error, or for a nested list, such as `` `a` = (1, 2) `` for `[[1, 2]]`, as an operand with the wrong number of columns. Any other list of one value still sets the column to that value, so `['a']` writes `'a'` and `[[1]]` writes `(1)`. Join the values into one string, or write one row per value:

```js
// 1.x
format('UPDATE posts SET `tags` = ? WHERE id = 1', [['a', 'b']]);
format('UPDATE posts SET ? WHERE id = 1', [
  expand({ tags: ['a', 'b'] }, ['tags']),
]);
// => "UPDATE posts SET `tags` = 'a', 'b' WHERE id = 1"

// 2.0
format('UPDATE posts SET `tags` = ? WHERE id = 1', [['a', 'b']]); // throws TypeError
format('UPDATE posts SET ? WHERE id = 1', [
  expand({ tags: ['a', 'b'] }, { columns: ['tags'] }),
]); // throws TypeError
format('UPDATE posts SET `tags` = ? WHERE id = 1', [['a', 'b'].join(',')]);
format('UPDATE posts SET ? WHERE id = 1', [
  expand({ tags: ['a', 'b'].join(',') }, { columns: ['tags'] }),
]);

// => "UPDATE posts SET `tags` = 'a,b' WHERE id = 1"
```

[Objects and lists in SET clauses](https://github.com/mysqljs/sql-escaper#objects-and-lists-in-set-clauses) tells which placeholders are `column = ?`. A list inside an expression, such as `COALESCE(?, 0)`, or in `WHERE id IN (?)` is still written as a list, and so is a list bound to `column = ?` that holds [`raw`](https://github.com/mysqljs/sql-escaper#raw) SQL, or with the unsafe use [`toSqlString`](https://github.com/mysqljs/sql-escaper#tosqlstring) an object with that method, since its SQL may set other columns.

### A list, a buffer, or a date in a SET clause

Where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects `key = value` pairs, an array, a `Set`, a `Buffer`, a `Uint8Array`, a `Date`, or a `Temporal` value throws a `TypeError`. It is removed on purpose: **1.x** wrote a list or a buffer there as its values, and a date or a `Temporal` value too with `stringifyObjects: true`, which sets no column, so the servers reject the query as a syntax error. Assign the value to its column instead:

```js
// 1.x
format('UPDATE files SET ? WHERE id = 1', [Buffer.from([1, 2])]);
// => "UPDATE files SET X'0102' WHERE id = 1"

// 2.0
format('UPDATE files SET ? WHERE id = 1', [Buffer.from([1, 2])]); // throws TypeError
format('UPDATE files SET data = ? WHERE id = 1', [Buffer.from([1, 2])]);

// => "UPDATE files SET data = X'0102' WHERE id = 1"
```

A list that holds [`raw`](https://github.com/mysqljs/sql-escaper#raw) SQL, or with the unsafe use [`toSqlString`](https://github.com/mysqljs/sql-escaper#tosqlstring) an object with that method, is still written as it is, since its SQL may set the columns.

### An object with no toString method

An object with no `toString` method, such as `Object.create(null)`, has no text to write as a string. **1.x** failed on it with the runtime's own `TypeError`, and **2.0** throws a `TypeError` of its own, with the code `ERR_SQL_ESCAPER_INVALID_VALUE` and a message that says to convert the value first. Convert it to a string, such as with `JSON.stringify`:

```js
const filters = Object.create(null);

// 1.x
format('SELECT * FROM t WHERE a = ?', [filters]); // throws TypeError

// 2.0
format('SELECT * FROM t WHERE a = ?', [JSON.stringify(filters)]);

// => "SELECT * FROM t WHERE a = '{}'"
```

### An object that passes for a Date, a Set, or a Map

An object that passes for a `Date` without holding a date, such as one that names `Date` in `Symbol.toStringTag`, has no date to write. **1.x** failed on it with the runtime's own `TypeError`, or wrote a date from the methods it found on it, and **2.0** throws a `TypeError` of its own, with the code `ERR_SQL_ESCAPER_INVALID_VALUE`. So does an object that passes for a `Set` or a `Map` where `Set.prototype` or `Map.prototype` refuses it, such as one that only inherits from it, where **1.x** threw the runtime's error. Pass a value of the type itself:

```js
const seen = {
  [Symbol.toStringTag]: 'Date',
  toJSON: () => '2026-01-02T03:04:05.000Z',
};

// 1.x
format('SELECT ?', [seen]); // throws TypeError

// 2.0
format('SELECT ?', [new Date(seen.toJSON())], { timezone: 'Z' });

// => "SELECT '2026-01-02 03:04:05.000'"
```

---

## Names

**2.0** quotes each name as one identifier, so a dot stays part of it: a name given to `escapeId` or bound to `??`, as `forbidQualified: true` quoted it, and each key of an object expanded into `key = value` pairs. `forbidQualified` is no longer an option, so passing it throws a `TypeError`, as any unknown option does.

To keep splitting names and keys on each dot while the code moves to separate parts, pass the unsafe use [`qualifiedNames`](https://github.com/mysqljs/sql-escaper#qualifiednames). It is deprecated and goes away in a later major version.

### escapeId with forbidQualified left out or falsy

Quote each part on its own, or pass `unsafe: { qualifiedNames: true }`. **1.x** read any falsy value, such as `0`, as `false`:

```js
// 1.x
escapeId('app.users');
escapeId('app.users', 0);

// 2.0
`${escapeId('app')}.${escapeId('users')}`;
escapeId('app.users', { unsafe: { qualifiedNames: true } });

// => '`app`.`users`'
```

### escapeId with forbidQualified truthy

Leave it out. **1.x** read any truthy value, such as `1`, as `true`:

```js
// 1.x
escapeId('app.users', true);
escapeId('app.users', 1);

// 2.0
escapeId('app.users');

// => '`app.users`'
```

### ?? in format

Bind each part to its own `??`, or pass `unsafe: { qualifiedNames: true }`:

```js
// 1.x
format('SELECT * FROM ??', ['app.users']);

// 2.0
format('SELECT * FROM ??.??', ['app', 'users']);
format('SELECT * FROM ??', ['app.users'], {
  unsafe: { qualifiedNames: true },
});

// => 'SELECT * FROM `app`.`users`'
```

### Keys of an object marked with expand

Write the qualified column in the query, or pass `unsafe: { qualifiedNames: true }`:

```js
// 1.x
format('UPDATE users JOIN accounts ON accounts.id = users.id SET ?', [
  expand({ 'accounts.balance': 0 }, ['accounts.balance']),
]);

// 2.0
format('UPDATE users JOIN accounts ON accounts.id = users.id SET ??.?? = ?', [
  'accounts',
  'balance',
  0,
]);
format(
  'UPDATE users JOIN accounts ON accounts.id = users.id SET ?',
  [expand({ 'accounts.balance': 0 }, { columns: ['accounts.balance'] })],
  { unsafe: { qualifiedNames: true } }
);

// => 'UPDATE users JOIN accounts ON accounts.id = users.id SET `accounts`.`balance` = 0'
```

### Keys of an object expanded with expandObjects

Pass `qualifiedNames` next to `expandObjects`:

```js
// 1.x
format('UPDATE users JOIN accounts ON accounts.id = users.id SET ?', [
  { 'accounts.balance': 0 },
]);
escape({ 'accounts.balance': 0 });

// 2.0
format(
  'UPDATE users JOIN accounts ON accounts.id = users.id SET ?',
  [{ 'accounts.balance': 0 }],
  { unsafe: { expandObjects: true, qualifiedNames: true } }
);
escape(
  { 'accounts.balance': 0 },
  { unsafe: { expandObjects: true, qualifiedNames: true } }
);

// => 'UPDATE users JOIN accounts ON accounts.id = users.id SET `accounts`.`balance` = 0'
// => '`accounts`.`balance` = 0'
```

### Keys of a Map

A key of a `Map`, marked or expanded with `expandObjects`, is quoted as the key of an object is:

```js
const balances = new Map([['accounts.balance', 0]]);

// 1.x
escape(expand(balances, ['accounts.balance']));
escape(balances);

// 2.0
escape(expand(balances, { columns: ['accounts.balance'] }), {
  unsafe: { qualifiedNames: true },
});
escape(balances, { unsafe: { expandObjects: true, qualifiedNames: true } });

// => '`accounts`.`balance` = 0'
```

### objectToValues with a dotted key

`objectToValues` split its keys on each dot too. Pass `qualifiedNames` to the `escape` call that [replaces it](#objecttovalues):

```js
// 1.x
objectToValues({ 'accounts.balance': 0, note: "it's" });

// 2.0
escape(
  expand(
    { 'accounts.balance': 0, note: "it's" },
    { columns: ['accounts.balance', 'note'] }
  ),
  { unsafe: { qualifiedNames: true } }
);

// => "`accounts`.`balance` = 0, `note` = 'it\\'s'"
```

### A value with no name of its own

An identifier with no name of its own throws a `TypeError` in `escapeId`, in `??`, in each item of an array, and in each key of an expanded `Map`: `undefined`, `null`, a boolean, a `Symbol`, or an object or function whose text is missing, is its source code, or is only its type, such as `{}`, a `Map`, or an `expand` mark. It is removed on purpose: **1.x** quoted its text as the name, such as `` `undefined` `` or `` `true` ``, which every server rejects unless a column or table has that name, or the query creates it, as in `` CREATE TABLE `[object Object]` ``:

```js
// 1.x
format('SELECT ?? FROM users', [undefined]); // 'SELECT `undefined` FROM users'
escapeId(true); // '`true`'

// 2.0
format('SELECT ?? FROM users', [undefined]); // throws TypeError
escapeId(true); // throws TypeError
```

To write such a name on purpose, pass the text of the value:

```js
const table = {};

// 1.x
escapeId(table);

// 2.0
escapeId(String(table));

// => '`[object Object]`'
```

---

## Raw SQL

**2.0** writes as SQL, without escaping, only a value created by [`raw`](https://github.com/mysqljs/sql-escaper#raw). Any other object with a `toSqlString` method is written as any other object, so a value **1.x** wrote as SQL is now a quoted string, or in a `SET` clause the same `TypeError` as any object not marked with `expand`. With `unsafe: { expandObjects: true }` and without `toSqlString`, such an object in a `SET` clause expands into its own keys, leaving the method out, and one with no other key throws a `TypeError` for having no column to set.

To keep writing the SQL of a value's `toSqlString` method, wrap it with `raw`, or pass the unsafe use [`toSqlString`](https://github.com/mysqljs/sql-escaper#tosqlstring) for the whole call. The unsafe use is deprecated and goes away in a later major version.

### An object with a toSqlString method

```js
const point = { toSqlString: () => 'POINT(1, 2)' };

// 1.x
format('SELECT ?', [point]);

// 2.0
format('SELECT ?', [raw(point.toSqlString())]);
format('SELECT ?', [point], { unsafe: { toSqlString: true } });

// => 'SELECT POINT(1, 2)'
```

A method that returns something other than a string is wrapped as `raw(String(value.toSqlString()))`, which writes what **1.x** wrote for every result, such as `42`, `true`, a `bigint`, `null`, a list, or an object with text of its own:

```js
const total = { toSqlString: () => 42 };

// 1.x
format('SELECT ?', [total]);

// 2.0
format('SELECT ?', [raw(String(total.toSqlString()))]);
format('SELECT ?', [total], { unsafe: { toSqlString: true } });

// => 'SELECT 42'
```

`expand` marks an object with a `toSqlString` method like any other object, where **1.x** threw a `TypeError`:

```js
// 1.x
expand({ id: 1, toSqlString: () => 'NOW()' }, ['id']); // throws TypeError

// 2.0
escape(expand({ id: 1, toSqlString: () => 'NOW()' }, { columns: ['id'] }));

// => '`id` = 1'
```

A mark built by hand around such an object, in the shape `expand` returns, is a mark too, wherever `format` and `escape` expand a mark: `isExpand` returns `true` for it, where **1.x** returned `false`, and they expand the keys of the object it wraps, even with every unsafe use. **1.x** wrote the mark as it wrote an unmarked object, expanding the mark itself, with the SQL of the method, where it expanded such an object, and quoting its text anywhere else:

```js
const mark = {
  [Symbol.for('sql-escaper.expand')]: true,
  value: { id: 1, toSqlString: () => 'NOW()' },
};
const unsafe = { expandObjects: true, toSqlString: true, qualifiedNames: true };

// 1.x
isExpand(mark); // false
format('UPDATE t SET ?', [mark]); // 'UPDATE t SET `value` = NOW()'
format('SELECT * FROM t WHERE ?', [mark]); // "SELECT * FROM t WHERE '[object Object]'"
escape(mark); // '`value` = NOW()'

// 2.0
isExpand(mark); // true
format('UPDATE t SET ?', [mark], { unsafe }); // 'UPDATE t SET `id` = 1'
format('SELECT * FROM t WHERE ?', [mark], { unsafe }); // 'SELECT * FROM t WHERE `id` = 1'
escape(mark, { unsafe }); // '`id` = 1'
```

`arrayToList` and `objectToValues` wrote that SQL too. Wrap each value with `raw` in the `escape` call that [replaces them](#helpers):

```js
// 1.x
objectToValues({ at: point });

// 2.0
escape(expand({ at: raw(point.toSqlString()) }, { columns: ['at'] }));

// => '`at` = POINT(1, 2)'
```

### A toSqlString method that formats its own query

With `unsafe: { toSqlString: true }`, the method still receives the SQL mode of the call, and passes it on as an option. It receives no other option, such as the timezone:

```js
// 1.x
const author = {
  toSqlString: (sqlMode) =>
    format(
      'SELECT id FROM users WHERE name = ?',
      ["it's"],
      false,
      'local',
      sqlMode
    ),
};

// 2.0
const author = {
  toSqlString: (sqlMode) =>
    format('SELECT id FROM users WHERE name = ?', ["it's"], { sqlMode }),
};
```

Without the unsafe use, format the query with the SQL mode of the outer call and wrap it with `raw`:

```js
const sqlMode = { noBackslashEscapes: true };

// 1.x
format(
  'SELECT * FROM posts WHERE author_id IN (?)',
  [author],
  false,
  'local',
  sqlMode
);

// 2.0
format(
  'SELECT * FROM posts WHERE author_id IN (?)',
  [raw(format('SELECT id FROM users WHERE name = ?', ["it's"], { sqlMode }))],
  { sqlMode }
);

// => "SELECT * FROM posts WHERE author_id IN (SELECT id FROM users WHERE name = 'it''s')"
```

### A toSqlString result that is not SQL

With `unsafe: { toSqlString: true }`, a result that [cannot be written as SQL](https://github.com/mysqljs/sql-escaper#tosqlstring), such as `undefined`, `NaN`, `{}`, a `Date`, a Temporal value, or the `Promise` of an `async` method, throws a `TypeError`. It is removed on purpose: **1.x** wrote its text as SQL. Every server rejects that text, as an unknown column for `undefined` and `NaN` unless the table has one of that name, and as a syntax error for `[object Object]` and the text of a `Date`, or reads it as other SQL, such as `2026-01-02`, the text of a `Temporal.PlainDate`, as a subtraction. A string, a finite number, a boolean, a `bigint`, `null`, and an object with text of its own, other than a `Date` or a Temporal value, are still written:

```js
const missing = { toSqlString: () => undefined };

// 1.x
format('SELECT * FROM t WHERE a = ?', [missing]); // 'SELECT * FROM t WHERE a = undefined'

// 2.0
format('SELECT * FROM t WHERE a = ?', [missing], {
  unsafe: { toSqlString: true },
}); // throws TypeError
```

To compare with a column of that name on purpose, wrap the result with `raw`:

```js
// 2.0
format('SELECT * FROM t WHERE a = ?', [raw(String(missing.toSqlString()))]);

// => 'SELECT * FROM t WHERE a = undefined'
```

### The Raw type

In **TypeScript**, `Raw` describes only a value `raw` creates. Give an object of your own its own type, and wrap its SQL with `raw` to pass it as a `Raw`.

---

## Drivers

A driver that passes the settings of its connection on every call, as **MySQL2** does, keeps the output of **1.x** with the unsafe uses, apart from the changes this guide documents. Read the options once per connection and SQL mode with [`createOptions`](https://github.com/mysqljs/sql-escaper#createoptions), in separate objects for `format`, `escape`, and `escapeId`, since `escape` expands no unmarked object, as `false` in `stringifyObjects` asked, and `escapeId` takes only `qualifiedNames`:

```js
// 1.x
format(sql, values, stringifyObjects, timezone, sqlMode);
escape(value, false, timezone, sqlMode);
escapeId(name);

// 2.0
const formatOptions = createOptions({
  timezone,
  sqlMode,
  unsafe: {
    expandObjects: !stringifyObjects,
    toSqlString: true,
    qualifiedNames: true,
  },
});
const escapeOptions = createOptions({
  timezone,
  sqlMode,
  unsafe: { toSqlString: true, qualifiedNames: true },
});
const escapeIdOptions = createOptions({ unsafe: { qualifiedNames: true } });

format(sql, values, formatOptions);
escape(value, escapeOptions);
escapeId(name, escapeIdOptions);
```

A driver that re-exports these functions to its users, as **MySQL2** does, translates each of their calls as the entries above say, such as `escape` with [`stringifyObjects` left out](#escape-with-stringifyobjects-left-out) and a [single value](#values) in `format`.

---

## Strict options

Each option is read on every call, or once by `createOptions`, and only from the object's own properties. A value of the wrong type throws a `TypeError`, and so does an unknown name, inside `sqlMode` too. These are the strict forms of what **1.x** read leniently. The exceptions are `format` with no values or an empty array, and `toPositional` on a query without a placeholder, which only check that the options are an object, without reading them.

### timezone

Leave it out instead of a value that is not a string. **1.x** read `null`, `0`, or `false` as local time, and ignored any timezone when no date was written:

```js
// 1.x
escape(new Date(2026, 0, 2, 3, 4, 5), true, 0);
escape("it's", true, 120);

// 2.0
escape(new Date(2026, 0, 2, 3, 4, 5));
escape("it's");

// => "'2026-01-02 03:04:05.000'"
// => "'it\\'s'"
```

A timezone is `'local'`, `'Z'`, or a UTC offset from `-23:59` to `+23:59` written as `'+02'`, `'+0200'`, or `'+02:00'`. Any other string throws a `TypeError`, where **1.x** read the first offset it found anywhere in the string, and UTC when it found none. Pass `'Z'` instead of a string with no offset in it, such as `'UTC'` or `'GMT'`:

```js
// 1.x
escape(seen, true, 'UTC');
escape(seen, true, 'GMT');

// 2.0
escape(seen, { timezone: 'Z' });

// => "'2026-01-02 03:04:05.000'"
```

Leave the timezone out instead of an empty string, which **1.x** read as local time everywhere but in [`dateToString`](#datetostring):

```js
// 1.x
escape(new Date(2026, 0, 2, 3, 4, 5), true, '');

// 2.0
escape(new Date(2026, 0, 2, 3, 4, 5));

// => "'2026-01-02 03:04:05.000'"
```

Write the `+` of an offset as it is. **1.x** also read a space in its place, which is what a `+` in the query of a URL decodes to:

```js
// 1.x
escape(seen, true, ' 05:30');

// 2.0
escape(seen, { timezone: '+05:30' });

// => "'2026-01-02 08:34:05.000'"
```

An offset of `24:00` or more, or with a minute past `59`, throws too. It is removed on purpose, since no UTC offset has that form. **1.x** added whatever hours and minutes it read, so `'+05:60'` wrote what `'+06:00'` writes, and `'+24:00'` wrote the date a day later, which no timezone writes now:

```js
// 1.x
escape(seen, true, '+05:60'); // "'2026-01-02 09:04:05.000'"
escape(seen, true, '+24:00'); // "'2026-01-03 03:04:05.000'"

// 2.0
escape(seen, { timezone: '+06:00' }); // "'2026-01-02 09:04:05.000'"
escape(seen, { timezone: '+24:00' }); // throws TypeError
```

### sqlMode

Leave it out instead of a value that is not an object, such as `null`, a string, or `true`, which **1.x** read as the default mode:

```js
// 1.x
escape("it's", true, 'local', 'STRICT_TRANS_TABLES');
toPositional('SELECT :id', { id: 1 }, true);

// 2.0
escape("it's");
toPositional('SELECT :id', { id: 1 });

// => "'it\\'s'"
// => { sql: 'SELECT ?', values: [1] }
```

Set `ansiQuotes` on the SQL mode itself, since an inherited one no longer counts:

```js
// 1.x
format(
  'SELECT "dir\\" FROM t WHERE id = ?',
  [1],
  false,
  'local',
  Object.create({ ansiQuotes: true })
);

// 2.0
format('SELECT "dir\\" FROM t WHERE id = ?', [1], {
  sqlMode: { ansiQuotes: true },
});

// => 'SELECT "dir\\" FROM t WHERE id = 1'
```

Pass `false` instead of a value other than a boolean, which **1.x** read as off:

```js
// 1.x
format('SELECT "dir\\" FROM t WHERE id = ?', [1], false, 'local', {
  ansiQuotes: 'yes',
});

// 2.0
format('SELECT "dir\\" FROM t WHERE id = ?', [1], {
  sqlMode: { ansiQuotes: false },
});

// => 'SELECT "dir\\" FROM t WHERE id = ?'
```

Remove every name other than `ansiQuotes` and `noBackslashEscapes`, which **1.x** ignored:

```js
// 1.x
escape("it's", true, 'local', { noBackslashEscapes: true, charset: 'utf8mb4' });

// 2.0
escape("it's", { sqlMode: { noBackslashEscapes: true } });

// => "'it''s'"
```
