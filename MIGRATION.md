# Migrating from 1.x to 2.0

Each entry shows a call from **1.x** and the **2.0** call that writes the same output.

---

## Options object

The settings that **1.x** took as positional arguments now go in one options object. A **1.x** call throws a `TypeError` that links to this guide.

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

A `toSqlString` method still receives the SQL mode, and passes it on as an option:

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

### escapeId

```js
// 1.x
escapeId('app.users', true);

// 2.0
escapeId('app.users', { forbidQualified: true });

// => '`app.users`'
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

### arrayToList

```js
// 1.x
arrayToList(["it's", seen], 'Z', { noBackslashEscapes: true });

// 2.0
arrayToList(["it's", seen], {
  timezone: 'Z',
  sqlMode: { noBackslashEscapes: true },
});

// => "'it''s', '2026-01-02 03:04:05.000'"
```

### objectToValues

```js
// 1.x
objectToValues({ name: "it's", seen }, 'Z', { noBackslashEscapes: true });

// 2.0
objectToValues(
  { name: "it's", seen },
  { timezone: 'Z', sqlMode: { noBackslashEscapes: true } }
);

// => "`name` = 'it''s', `seen` = '2026-01-02 03:04:05.000'"
```

### dateToString

```js
// 1.x
dateToString(seen, '+02:00', { noBackslashEscapes: true });

// 2.0
dateToString(seen, {
  timezone: '+02:00',
  sqlMode: { noBackslashEscapes: true },
});

// => "'2026-01-02 05:04:05.000'"
```

A timezone left out or empty now means local time, as it does in `escape` and `format`. Left out, **1.x** threw a `TypeError`:

```js
// 1.x
dateToString(new Date(2026, 0, 2, 3, 4, 5)); // throws TypeError

// 2.0
dateToString(new Date(2026, 0, 2, 3, 4, 5));

// => "'2026-01-02 03:04:05.000'"
```

Empty, **1.x** wrote UTC time, which `'Z'` writes now:

```js
// 1.x
dateToString(seen, '');

// 2.0
dateToString(seen, { timezone: 'Z' });

// => "'2026-01-02 03:04:05.000'"
```

### temporalToString

```js
const instant = Temporal.Instant.from('2026-01-02T03:04:05Z');

// 1.x
temporalToString(instant, '+02:00', { noBackslashEscapes: true });

// 2.0
temporalToString(instant, {
  timezone: '+02:00',
  sqlMode: { noBackslashEscapes: true },
});

// => "'2026-01-02 05:04:05.000'"
```

### A function passed to map

Passed straight to `map`, `escapeId` and `escape` receive each item's index where the options go, which throws a `TypeError` now. **1.x** read the index as a setting: `escapeId` quoted every name after the first as one identifier, and `escape` wrote every object as a string. Wrap the call instead, or pass the whole list for one comma-separated list:

```js
// 1.x
['app.users', 'app.posts'].map(escapeId);
// => ['`app`.`users`', '`app.posts`']

// 2.0
['app.users', 'app.posts'].map((name) => escapeId(name));
// => ['`app`.`users`', '`app`.`posts`']

escapeId(['app.users', 'app.posts']);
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

## Objects

**2.0** expands only an object or a `Map` marked with [`expand`](https://github.com/mysqljs/sql-escaper#expand) into `key = value` pairs, and writes any other object as a quoted string, as `stringifyObjects: true` did. `stringifyObjects` is no longer an option, so passing it throws a `TypeError` that links to this guide.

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

### format with stringifyObjects left out or false

Where a `SET` or `ON DUPLICATE KEY UPDATE` clause expects `key = value` pairs, **1.x** expanded an unmarked object, which now throws a `TypeError`. Mark it with `expand` and the columns it may set. **1.x** read `null` and any other falsy value, such as `0` or `''`, as `false`:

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

Anywhere else, an unmarked object is still written as a quoted string.

### escape with stringifyObjects left out

**1.x** expanded an unmarked object, which is now written as a quoted string. Mark it with `expand` and the columns it may set. **1.x** read `null` as left out:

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

### forbidQualified

Pass `true` instead of another truthy value, such as `1`, and leave it out instead of a falsy one, such as `0`:

```js
// 1.x
escapeId('app.users', 1);
escapeId('app.users', 0);

// 2.0
escapeId('app.users', { forbidQualified: true });
escapeId('app.users');

// => '`app.users`'
// => '`app`.`users`'
```
