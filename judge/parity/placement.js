import { format as formatV1, isExpand } from 'sql-escaper-v1';
import { isUnmarkedObject } from './kinds.js';

const writtenStandIn = /\uE000(\d+)\uE001/g;
const expandedStandIn = /\uE002(\d+)\uE003/g;
const quote = "'";

/** The objects and the `Map`s 2.x writes as `key = value` pairs: the object of each mark, and each unmarked object too when `expandsObjects`. */
const expandedAmong = (values, expandsObjects) =>
  values.flatMap((value) => {
    if (isExpand(value)) return [value.value];

    return expandsObjects && isUnmarkedObject(value) ? [value] : [];
  });

/** Where a call places each value it receives: written as a value, where a SET or ON DUPLICATE KEY UPDATE clause expects `key = value` pairs, as a name, or nowhere, with the objects 2.x expands into pairs. */
export const nothingPlaced = { values: [], pairs: [], names: [], expanded: [] };

/** Places values where 2.x writes them as values, expanding the object of each mark, and each unmarked object too when `expandsObjects`. */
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

/** A value 1.x writes as a column named after its index where it expands objects, and as its index elsewhere, each between characters of a private use that no query of the corpus holds. */
const standIn = (_value, index) => ({
  [`\uE002${index}\uE003`]: 1,
  toString: () => `\uE000${index}\uE001`,
});

/**
 * Places the values of a `format` call as 1.x reads its query in the call's SQL mode: 1.x formats it with a stand-in for each value, expanding objects as `stringifyObjects` left false asks, and the stand-ins it writes tell where each value lands.
 *
 * `expandsObjects` tells whether the 2.x call expands an unmarked object where a SET clause expects pairs.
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
