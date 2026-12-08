'use strict';

const sqlEscaper = require('../../../lib/index.js');

const escapeIdOptions = sqlEscaper.createOptions({
  unsafe: { qualifiedNames: true },
});

const toValues = (values) => {
  if (values === undefined || values === null) return;

  return Array.isArray(values) ? values : [values];
};

const toOptions = (expandObjects, timezone, sqlMode) =>
  sqlEscaper.createOptions({
    timezone,
    sqlMode,
    unsafe: { expandObjects, toSqlString: true, qualifiedNames: true },
  });

// biome-ignore lint/complexity/useMaxParams: 1.x takes the settings of format as positional arguments
exports.format = (sql, values, stringifyObjects, timezone, sqlMode) =>
  sqlEscaper.format(
    sql,
    toValues(values),
    toOptions(!stringifyObjects, timezone, sqlMode)
  );

exports.escape = (value, stringifyObjects, timezone, sqlMode) =>
  sqlEscaper.escape(
    value,
    toOptions(
      stringifyObjects === undefined || stringifyObjects === null,
      timezone,
      sqlMode
    )
  );

exports.escapeId = (name, forbidQualified) =>
  forbidQualified
    ? sqlEscaper.escapeId(name)
    : sqlEscaper.escapeId(name, escapeIdOptions);

exports.toPositional = (sql, values, sqlMode) =>
  sqlEscaper.toPositional(sql, values, { sqlMode });

exports.expand = (value, columns) =>
  sqlEscaper.expand(
    value,
    columns === undefined ? { unsafe: { allColumns: true } } : { columns }
  );

exports.isExpand = sqlEscaper.isExpand;
exports.raw = sqlEscaper.raw;
