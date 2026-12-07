import { format as formatV1 } from 'sql-escaper-v1';

const expandSymbol = Symbol.for('sql-escaper.expand');
const writtenStandIn = /\uE000(\d+)\uE001/g;
const expandedStandIn = /\uE002(\d+)\uE003/g;
const quote = "'";

export const typeOf = (value) => Object.prototype.toString.call(value);

export const isObject = (value) => typeof value === 'object' && value !== null;

const isMark = (value) =>
  isObject(value) &&
  Object.hasOwn(value, expandSymbol) &&
  value[expandSymbol] === true;

export const isList = (value) => Array.isArray(value) || value instanceof Set;

export const isDateOrTemporal = (value) =>
  typeOf(value) === '[object Date]' ||
  typeOf(value).startsWith('[object Temporal.');

export const isListBufferOrDate = (value) =>
  isList(value) || value instanceof Uint8Array || isDateOrTemporal(value);

export const hasSqlStringMethod = (value) =>
  isObject(value) && typeof value.toSqlString === 'function';

/** An object or a `Map` not marked with `expand`, other than a list, a buffer, a date, and an object whose SQL the unsafe use `toSqlString` writes. */
export const isUnmarkedObject = (value) =>
  isObject(value) &&
  !isMark(value) &&
  !isListBufferOrDate(value) &&
  !hasSqlStringMethod(value);

/** The objects and the `Map`s 2.0 writes as `key = value` pairs: the object of each mark, and each unmarked object too when `expandsObjects`. */
const expandedAmong = (values, expandsObjects) =>
  values.flatMap((value) => {
    if (isMark(value)) return [value.value];

    return expandsObjects && isUnmarkedObject(value) ? [value] : [];
  });

/** Where a call places each value it receives: written as a value, where a SET or ON DUPLICATE KEY UPDATE clause expects `key = value` pairs, as a name, or nowhere, with the objects 2.0 expands into pairs. */
export const nothingPlaced = { values: [], pairs: [], names: [], expanded: [] };

/** Places values where 2.0 writes them as values, expanding the object of each mark, and each unmarked object too when `expandsObjects`. */
export const placeValues = (values, expandsObjects = false) => ({
  ...nothingPlaced,
  values,
  expanded: expandedAmong(values, expandsObjects),
});

export const placeNames = (names) => ({ ...nothingPlaced, names });

export const placeExpanded = (object) => ({
  ...nothingPlaced,
  expanded: [object],
});

/** A value 1.10.3 writes as a column named after its index where it expands objects, and as its index elsewhere, each between characters of a private use that no query of the corpus holds. */
const standIn = (_value, index) => ({
  [`\uE002${index}\uE003`]: 1,
  toString: () => `\uE000${index}\uE001`,
});

/**
 * Places the values of a `format` call as 1.10.3 reads its query in the call's SQL mode: 1.10.3 formats it with a stand-in for each value, expanding objects as `stringifyObjects` left false asks, and the stand-ins it writes tell where each value lands.
 *
 * `expandsObjects` tells whether the 2.0 call expands an unmarked object where a SET clause expects pairs.
 */
export const placeInFormat = (sql, values, sqlMode, expandsObjects) => {
  let written;

  try {
    written = formatV1(
      sql,
      Array.from(values, standIn),
      false,
      undefined,
      sqlMode
    );
  } catch {
    return nothingPlaced;
  }

  const textual = Array.from(written.matchAll(writtenStandIn), (match) => ({
    value: values[Number(match[1])],
    asValue: written[match.index - 1] === quote,
  }));
  const placedValues = textual
    .filter(({ asValue }) => asValue)
    .map(({ value }) => value);
  const pairs = Array.from(
    written.matchAll(expandedStandIn),
    (match) => values[Number(match[1])]
  );

  return {
    values: placedValues,
    pairs,
    names: textual.filter(({ asValue }) => !asValue).map(({ value }) => value),
    expanded: [
      ...expandedAmong(placedValues, false),
      ...expandedAmong(pairs, expandsObjects),
    ],
  };
};
