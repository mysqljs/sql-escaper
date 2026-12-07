import {
  expand as expandV1,
  format as formatV1,
  raw as rawV1,
} from 'sql-escaper-v1';
import { expand, format, raw } from '../../lib/index.mjs';
import { sourceOf } from './source.js';

/** Marks the values that a documented change or a refusal concerns, so a guide entry explains only the values it names. */
export const tag = {
  none: 0,
  sqlStringMarked: 1,
  handBuiltMark: 2,
  inheritedSqlMode: 4,
  sqlStringNotSql: 8,
  sqlStringNotText: 16,
  refusedTimezone: 32,
  refusedSqlMode: 64,
  queryNotString: 128,
  markWithoutColumns: 256,
};

const expandSymbol = Symbol.for('sql-escaper.expand');

const withoutMethods = (object) =>
  Object.fromEntries(
    Object.entries(object).filter(([, value]) => typeof value !== 'function')
  );

const hasSqlStringMethod = (object) => typeof object.toSqlString === 'function';

const ownQueryOptions = '{ sqlMode }';

const v2Marks = {
  expand: (object, columns) =>
    columns === undefined ? expand(object) : expand(object, { columns }),
  expandSource: (objectSource, columns) =>
    columns === undefined
      ? `expand(${objectSource})`
      : `expand(${objectSource}, { columns: ${sourceOf(columns)} })`,
  raw,
};

const v1Values = {
  expand: (object, columns) => expandV1(object, columns),
  expandSource: (objectSource, columns) =>
    columns === undefined
      ? `expand(${objectSource})`
      : `expand(${objectSource}, ${sourceOf(columns)})`,
  raw: rawV1,
  sqlString: (object) => object,
  sqlStringSource: (source) => source,
  ownQuery: (sql, values) => ({
    toSqlString: (sqlMode) => formatV1(sql, values, false, 'local', sqlMode),
  }),
  ownQuerySource: (sql, values) =>
    `{ toSqlString: (sqlMode) => format(${sql}, ${values}, false, 'local', sqlMode) }`,
  handBuiltMark: (object) => ({ [expandSymbol]: true, value: object }),
  handBuiltMarkSource: (object) =>
    `{ [Symbol.for('sql-escaper.expand')]: true, value: ${sourceOf(object)} }`,
};

/**
 * How each side writes a value that the guide translates.
 *
 * - `v1`: the value as code written for 1.x builds it.
 * - `restated`: the value 1.x would need to write what "An object with a toSqlString method" says 2.0 writes, an object marked with `expand` and expanded without its methods.
 * - `drivers`: the value 2.0 receives with the unsafe uses of "Drivers", which still write the SQL of a `toSqlString` method.
 * - `helpers`: the value the `escape` call that replaces `arrayToList` or `objectToValues` receives, with that SQL wrapped by `raw`.
 */
export const dialects = {
  v1: v1Values,
  restated: {
    ...v1Values,
    expandSource: (objectSource, columns) =>
      v1Values.expandSource(`withoutMethods(${objectSource})`, columns),
    expand: (object, columns) =>
      expandV1(
        hasSqlStringMethod(object) ? withoutMethods(object) : object,
        columns
      ),
    handBuiltMark: (object) => {
      const columns = withoutMethods(object);

      return expandV1(columns, Object.keys(columns));
    },
    handBuiltMarkSource: (object) => {
      const columns = withoutMethods(object);

      return v1Values.expandSource(sourceOf(columns), Object.keys(columns));
    },
  },
  drivers: {
    ...v2Marks,
    handBuiltMark: v1Values.handBuiltMark,
    handBuiltMarkSource: v1Values.handBuiltMarkSource,
    sqlString: (object) => object,
    sqlStringSource: (source) => source,
    ownQuery: (sql, values) => ({
      toSqlString: (sqlMode) => format(sql, values, { sqlMode }),
    }),
    ownQuerySource: (sql, values) =>
      `{ toSqlString: (sqlMode) => format(${sql}, ${values}, ${ownQueryOptions}) }`,
  },
  helpers: {
    ...v2Marks,
    handBuiltMark: v1Values.handBuiltMark,
    handBuiltMarkSource: v1Values.handBuiltMarkSource,
    sqlString: (object) => raw(object.toSqlString()),
    sqlStringSource: (source) => `raw(${source}.toSqlString())`,
    ownQuery: (sql, values, sqlMode) => raw(format(sql, values, { sqlMode })),
    ownQuerySource: (sql, values) =>
      `raw(format(${sql}, ${values}, ${ownQueryOptions}))`,
  },
};

const sumOfSizes = (items) =>
  items.reduce((total, item) => total + item.size + 2, 0);

const tagsOf = (items) => items.reduce((tags, item) => tags | item.tags, 0);

/** A value written the same way by every side. */
export const constant = (value, source = sourceOf(value)) => ({
  size: source.length,
  tags: tag.none,
  source: () => source,
  build: () => value,
});

export const listOf = (items) => ({
  size: sumOfSizes(items),
  tags: tagsOf(items),
  source: (dialect) =>
    `[${items.map((item) => item.source(dialect)).join(', ')}]`,
  build: (dialect, sqlMode) =>
    items.map((item) => item.build(dialect, sqlMode)),
});

export const setOf = (items) => {
  const list = listOf(items);

  return {
    size: list.size + 10,
    tags: list.tags,
    source: (dialect) => `new Set(${list.source(dialect)})`,
    build: (dialect, sqlMode) => new Set(list.build(dialect, sqlMode)),
  };
};

export const objectOf = (entries) => {
  const items = entries.map(([, item]) => item);

  return {
    size: sumOfSizes(items) + entries.length * 4,
    tags: tagsOf(items),
    source: (dialect) =>
      entries.length === 0
        ? '{}'
        : `{ ${entries.map(([key, item]) => `${sourceOf(key)}: ${item.source(dialect)}`).join(', ')} }`,
    build: (dialect, sqlMode) =>
      Object.fromEntries(
        entries.map(([key, item]) => [key, item.build(dialect, sqlMode)])
      ),
  };
};

export const mapOf = (entries) => {
  const items = entries.map(([, item]) => item);

  return {
    size: sumOfSizes(items) + entries.length * 8 + 10,
    tags: tagsOf(items),
    source: (dialect) =>
      `new Map([${entries.map(([key, item]) => `[${sourceOf(key)}, ${item.source(dialect)}]`).join(', ')}])`,
    build: (dialect, sqlMode) =>
      new Map(
        entries.map(([key, item]) => [key, item.build(dialect, sqlMode)])
      ),
  };
};

/** An object marked with `expand`, given its columns as 1.x took them. */
export const marked = (object, columns, tags = tag.none) => ({
  size: object.size + (columns === undefined ? 8 : sourceOf(columns).length),
  tags:
    object.tags |
    tags |
    (columns === undefined ? tag.markWithoutColumns : tag.none),
  source: (dialect) =>
    dialects[dialect].expandSource(object.source(dialect), columns),
  build: (dialect, sqlMode) =>
    dialects[dialect].expand(object.build(dialect, sqlMode), columns),
});

/** An object that 1.x wrote as the SQL its `toSqlString` method returns, tagged with the kind of result the method returns. */
export const withSqlString = (
  object,
  source = sourceOf(object),
  tags = tag.none
) => ({
  size: source.length,
  tags,
  source: (dialect) => dialects[dialect].sqlStringSource(source),
  build: (dialect) => dialects[dialect].sqlString(object),
});

export const rawSql = (sql) => {
  const source = `raw(${sourceOf(sql)})`;

  return {
    size: source.length,
    tags: tag.none,
    source: () => source,
    build: (dialect) => dialects[dialect].raw(sql),
  };
};

/** An object whose `toSqlString` method formats a query of its own with the SQL mode it receives. */
export const formatsOwnQuery = (sql, values) => {
  const sqlSource = sourceOf(sql);
  const valuesSource = sourceOf(values);

  return {
    size: sqlSource.length + valuesSource.length + 40,
    tags: tag.none,
    source: (dialect) =>
      dialects[dialect].ownQuerySource(sqlSource, valuesSource),
    build: (dialect, sqlMode) =>
      dialects[dialect].ownQuery(sql, values, sqlMode),
  };
};

/** A mark built by hand in the shape `expand` returns, around an object of its own. */
export const handBuiltMark = (object) => ({
  size: v1Values.handBuiltMarkSource(object).length,
  tags: hasSqlStringMethod(object) ? tag.handBuiltMark : tag.none,
  source: (dialect) => dialects[dialect].handBuiltMarkSource(object),
  build: (dialect) => dialects[dialect].handBuiltMark(object),
});

export const withTags = (item, tags) => ({ ...item, tags: item.tags | tags });
