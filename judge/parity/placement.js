import { format as formatV1, isExpand } from 'sql-escaper-v1';
import { isUnmarkedObject } from './kinds.js';

const writtenStandIn = /\uE000(\d+)\uE001/g;
const expandedStandIn = /\uE002(\d+)\uE003/g;
const quote = "'";
const executableOpener = /\/\*(?:[!+]|M!)/;
const assignmentEnd =
  /^\s*(?:$|[,;]|(?:where|order|group|having|limit|union|returning|into|for|lock|offset|window|procedure|on)\b)/i;
const clauseEnd =
  /^(?:;|where|order|group|having|limit|union|returning|into|for|lock|offset|window|procedure|on)$/i;
const sqlToken =
  /'(?:[^'\\]|\\[\s\S]|'')*'|"(?:[^"\\]|\\[\s\S]|"")*"|`(?:[^`]|``)*`|\/\*[\s\S]*?\*\/|(?:--(?=[\x00-\x20]|$)|#)[^\n]*|\w+|\S/g;
const commentToken = /^(?:\/\*|--|#)/;
const joinsNameBefore = /[.@$\u0080-\uFFFF]/;
const joinsNameAfter = /^(?:[$\u0080-\uFFFF]|\.[\w$\u0080-\uFFFF])/;

/** The objects and the `Map`s 2.x writes as `key = value` pairs: the object of each mark, and each unmarked object too when `expandsObjects`. */
const expandedAmong = (values, expandsObjects) =>
  values.flatMap((value) => {
    if (isExpand(value)) return [value.value];

    return expandsObjects && isUnmarkedObject(value) ? [value] : [];
  });

/** Where a call places each value it receives: written as a value, where a SET or ON DUPLICATE KEY UPDATE clause expects `key = value` pairs, as a name, or nowhere, with the objects 2.x expands into pairs and the values written as the whole value of a column. */
export const nothingPlaced = {
  values: [],
  pairs: [],
  names: [],
  expanded: [],
  columnValues: [],
};

/** Whether the text ends with an `=` and whitespace, with no closing parenthesis right before the `=`. */
const endsWithColumnEquals = (text) => {
  const trimmed = text.trimEnd();

  return trimmed.endsWith('=') && !trimmed.slice(0, -1).trimEnd().endsWith(')');
};

const partAfter = (part, token) => {
  if (token === ',') return 'before';
  if (part !== 'before') return 'value';

  return token === '=' ? 'operator' : 'before';
};

/** A SET the servers read as a keyword: not after CHAR or CHARACTER, and not joined to a name by a dot, an @, a $, or a character past ASCII before it, or by a $, a character past ASCII, or a dot and a name character after it. */
const isSetKeyword = (text, index, previousWord) =>
  previousWord !== 'char' &&
  previousWord !== 'character' &&
  !(
    joinsNameBefore.test(text.charAt(index - 1)) ||
    joinsNameAfter.test(text.slice(index + 3, index + 5))
  );

/** "A list as the value of a column": the value written from `start` to `end` is the whole value of an assignment in a SET or ON DUPLICATE KEY UPDATE clause, right after the first `=` of its assignment, which no closing parenthesis comes right before, and before its end, with no executable comment or optimizer hint before it. */
const isColumnValueAt = (written, start, end) => {
  const before = written.slice(0, start);

  if (
    !endsWithColumnEquals(before) ||
    executableOpener.test(before) ||
    !assignmentEnd.test(written.slice(end))
  )
    return false;

  let inClause = false;
  let depth = 0;
  let part = 'before';
  let previous = '';

  for (const { 0: token, index } of before.matchAll(sqlToken)) {
    const lower = token.toLowerCase();

    if (
      (lower === 'set' && isSetKeyword(before, index, previous)) ||
      (lower === 'update' && previous === 'key')
    ) {
      inClause = true;
      depth = 0;
      part = 'before';
    } else if (inClause && depth === 0 && clauseEnd.test(token))
      inClause = false;
    else if (inClause) {
      if (depth === 0) part = partAfter(part, token);
      if (token === '(') depth++;
      if (token === ')' && --depth < 0) inClause = false;
    }

    if (!commentToken.test(token)) previous = lower;
  }

  return inClause && depth === 0 && part === 'operator';
};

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
    asColumnValue:
      written[match.index - 1] === quote &&
      isColumnValueAt(
        written,
        match.index - 1,
        match.index + match[0].length + 1
      ),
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
    columnValues: textual
      .filter(({ asColumnValue }) => asColumnValue)
      .map(({ value }) => value),
  };
};
