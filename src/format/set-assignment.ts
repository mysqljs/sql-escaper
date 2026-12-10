import type {
  AssignmentReader,
  SetListReader,
  SetListSearch,
} from '../types.js';
import { invalidValue } from '../errors.js';
import { scanFlag } from '../mode-flags.js';
import {
  charCode,
  isAsciiLetter,
  isWhitespace,
  toLower,
} from '../scanning/characters.js';
import { rejectAmbiguousQuote } from '../scanning/sql-context.js';
import { NOT_SEARCHED } from '../sentinels.js';
import {
  createAssignmentReader,
  createSetListReader,
  endsAssignmentAt,
  findSetKeyword,
  followsAssignmentOperator,
  isInSetAssignmentList,
} from './set-assignment-list.js';

export const regex = {
  setOrKeyUpdate: /\b(?:set|key\s+update)\b/i,
} as const;

export const rejectUnmarkedObjectToSet = (): never => {
  throw invalidValue(
    new TypeError(
      'an object where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs is not marked to expand, so it would be written as a string that sets no column: mark it with expand() and the columns it may set'
    )
  );
};

export const rejectListAsColumnValue = (): never => {
  throw invalidValue(
    new TypeError(
      'a value bound to column = ? in a SET or ON DUPLICATE KEY UPDATE clause is a list of zero or several values, which cannot be the value of one column: join them into one string, such as with JSON.stringify, or write one row per value'
    )
  );
};

export const followsLetterOrComma = (
  sql: string,
  chunkIndex: number,
  placeholderPosition: number
): boolean => {
  let previous = placeholderPosition - 1;
  let previousCode = previous >= chunkIndex ? sql.charCodeAt(previous) : 0;

  while (isWhitespace(previousCode)) {
    previous--;
    previousCode = previous >= chunkIndex ? sql.charCodeAt(previous) : 0;
  }

  return isAsciiLetter(previousCode) || previousCode === charCode.comma;
};

/** Only a comma, whitespace, or the last letter of SET or UPDATE comes right before a placeholder that starts an assignment. */
export const mayStartAssignment = (
  sql: string,
  placeholderPosition: number
): boolean => {
  const before = sql.charCodeAt(placeholderPosition - 1);
  const previousCode =
    before === charCode.space
      ? sql.charCodeAt(placeholderPosition - 2)
      : before;
  const previousLower = toLower(previousCode);

  return (
    previousCode === charCode.comma ||
    previousCode <= charCode.space ||
    previousLower === charCode.lowercaseT ||
    previousLower === charCode.lowercaseE
  );
};

/** Whether a closing parenthesis comes right before the `=` that comes right before the placeholder, with at most one space after each. */
export const closesBeforeEquals = (
  sql: string,
  placeholderPosition: number,
  before: number
): boolean => {
  const equals =
    before === charCode.space
      ? placeholderPosition - 2
      : placeholderPosition - 1;
  const beforeEquals = sql.charCodeAt(equals - 1);

  return (
    (beforeEquals === charCode.space
      ? sql.charCodeAt(equals - 2)
      : beforeEquals) === charCode.closeParenthesis
  );
};

/** Whether the character before the placeholder, past at most one space, is an `=` with no `)` right before it, or whitespace: the test `format` runs before it reads the shape of a list bound to the placeholder. */
export const mayFollowColumnEquals = (
  sql: string,
  placeholderPosition: number
): boolean => {
  const before = sql.charCodeAt(placeholderPosition - 1);
  const previousCode =
    before === charCode.space
      ? sql.charCodeAt(placeholderPosition - 2)
      : before;

  return previousCode === charCode.equals
    ? !closesBeforeEquals(sql, placeholderPosition, before)
    : previousCode <= charCode.space;
};

export const createSetListSearch = <Reader = SetListReader>(
  sql: string,
  modeFlags: number
): SetListSearch<Reader> => ({
  sql,
  modeFlags,
  setIndex: NOT_SEARCHED,
  nextSetIndex: -1,
  list: undefined,
});

/** Moves the search to the last SET or ON DUPLICATE KEY UPDATE keyword that ends at or before the placeholder, and returns where that keyword ends, or a negative number where the search found none or met an ambiguous quote. Each call on the same search must pass a later placeholder. */
const advanceSetSearch = <Reader>(
  search: SetListSearch<Reader>,
  placeholderPosition: number
): number => {
  const sql = search.sql;
  const searchFlags = search.modeFlags | scanFlag.reportAmbiguousQuote;
  let setIndex = search.setIndex;
  let nextSetIndex = search.nextSetIndex;

  if (setIndex === NOT_SEARCHED) {
    setIndex = findSetKeyword(sql, 0, searchFlags);
    nextSetIndex =
      setIndex < 0 ? -1 : findSetKeyword(sql, setIndex, searchFlags);
  }

  while (nextSetIndex >= 0 && nextSetIndex <= placeholderPosition) {
    setIndex = nextSetIndex;
    nextSetIndex = findSetKeyword(sql, nextSetIndex, searchFlags);
  }

  search.setIndex = setIndex;
  search.nextSetIndex = nextSetIndex;

  return setIndex;
};

/**
 * Returns where the placeholder sits, as `isPlacedInSetList` reads it: whether in an assignment list, and the ambiguous quote, if any, that the search for SET and ON DUPLICATE KEY UPDATE met around it.
 *
 * Each call on the same search must pass a later placeholder, and its answer is the same whichever placeholders came before it.
 */
export const placeInSetList = (
  search: SetListSearch,
  placeholderPosition: number
): number => {
  const setIndex = advanceSetSearch(search, placeholderPosition);
  const nextSetIndex = search.nextSetIndex;
  const quoteAhead =
    setIndex < -1 ? ~setIndex : nextSetIndex < -1 ? ~nextSetIndex : -1;
  const placement = (quoteAhead + 1) * 2;

  if (setIndex < 0 || setIndex > placeholderPosition) return placement;
  if (search.list === undefined || search.list.setEnd !== setIndex)
    search.list = createSetListReader(setIndex);

  return isInSetAssignmentList(
    search.sql,
    search.list,
    placeholderPosition,
    search.modeFlags
  )
    ? placement + 1
    : placement;
};

/** Reads a placement as the test `createSetAssignmentTest` returns reads the same placeholder, throwing where it throws. */
export const isPlacedInSetList = (
  placement: number,
  rejectsQuoteAheadOutsideList: boolean
): boolean => {
  const quoteAhead = (placement >> 1) - 1;

  if (rejectsQuoteAheadOutsideList && quoteAhead !== -1)
    rejectAmbiguousQuote(quoteAhead);
  if ((placement & 1) === 0) return false;
  if (quoteAhead !== -1) rejectAmbiguousQuote(quoteAhead);

  return true;
};

/** An ambiguous quote that the search for the next keyword meets after the placeholder throws when the placeholder is in an assignment list, and with `rejectsQuoteAheadOutsideList` wherever it is. */
export const createSetAssignmentTest = (sql: string, modeFlags: number) => {
  const searchFlags = modeFlags | scanFlag.reportAmbiguousQuote;
  let setIndex = NOT_SEARCHED;
  let nextSetIndex = -1;
  let list: SetListReader | undefined;

  return (
    chunkIndex: number,
    placeholderPosition: number,
    rejectsQuoteAheadOutsideList: boolean
  ): boolean => {
    if (!followsLetterOrComma(sql, chunkIndex, placeholderPosition))
      return false;

    if (setIndex === NOT_SEARCHED) {
      setIndex = findSetKeyword(sql, 0, searchFlags);
      nextSetIndex =
        setIndex < 0 ? -1 : findSetKeyword(sql, setIndex, searchFlags);
    }

    while (nextSetIndex >= 0 && nextSetIndex <= placeholderPosition) {
      setIndex = nextSetIndex;
      nextSetIndex = findSetKeyword(sql, nextSetIndex, searchFlags);
    }

    if (rejectsQuoteAheadOutsideList) {
      if (setIndex < -1) rejectAmbiguousQuote(~setIndex);
      if (nextSetIndex < -1) rejectAmbiguousQuote(~nextSetIndex);
    }

    if (setIndex < 0 || setIndex > placeholderPosition) return false;
    if (list === undefined || list.setEnd !== setIndex)
      list = createSetListReader(setIndex);
    if (!isInSetAssignmentList(sql, list, placeholderPosition, modeFlags))
      return false;
    if (nextSetIndex < -1) rejectAmbiguousQuote(~nextSetIndex);

    return true;
  };
};

export const mayBeColumnValue = (
  sql: string,
  placeholderPosition: number,
  placeholderEnd: number,
  firstExecutableCommentOpener: number
): boolean => {
  let previous = placeholderPosition - 1;

  while (isWhitespace(sql.charCodeAt(previous))) previous--;

  if (sql.charCodeAt(previous) !== charCode.equals) return false;

  do previous--;
  while (isWhitespace(sql.charCodeAt(previous)));

  return (
    sql.charCodeAt(previous) !== charCode.closeParenthesis &&
    (firstExecutableCommentOpener === -1 ||
      firstExecutableCommentOpener > placeholderPosition) &&
    endsAssignmentAt(sql, placeholderEnd)
  );
};

/**
 * Whether a placeholder that `mayBeColumnValue` lets through is the whole value of an assignment in a SET or ON DUPLICATE KEY UPDATE clause: at the top level of the clause, right after the first `=` of its assignment.
 *
 * Each call on the same search must pass a later placeholder.
 */
export const isColumnValue = (
  search: SetListSearch<AssignmentReader>,
  placeholderPosition: number
): boolean => {
  const setIndex = advanceSetSearch(search, placeholderPosition);

  if (setIndex < 0 || setIndex > placeholderPosition) return false;
  if (search.list === undefined || search.list.setEnd !== setIndex)
    search.list = createAssignmentReader(setIndex);

  return followsAssignmentOperator(
    search.sql,
    search.list,
    placeholderPosition,
    search.modeFlags
  );
};
