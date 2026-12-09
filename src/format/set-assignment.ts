import type { SetListReader, SetListSearch } from '../types.js';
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
  createSetListReader,
  findSetKeyword,
  isInSetAssignmentList,
} from './set-assignment-list.js';

export const rejectUnmarkedObjectToSet = (): never => {
  throw invalidValue(
    new TypeError(
      'an object where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs is not marked to expand, so it would be written as a string that sets no column: mark it with expand() and the columns it may set'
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

export const createSetListSearch = (
  sql: string,
  modeFlags: number
): SetListSearch => ({
  sql,
  modeFlags,
  setIndex: NOT_SEARCHED,
  nextSetIndex: -1,
  list: undefined,
});

/**
 * Returns where the placeholder sits, as `isPlacedInSetList` reads it: whether in an assignment list, and the ambiguous quote, if any, that the search for SET and ON DUPLICATE KEY UPDATE met around it.
 *
 * Each call on the same search must pass a later placeholder, and its answer is the same whichever placeholders came before it.
 */
export const placeInSetList = (
  search: SetListSearch,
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

  const quoteAhead =
    setIndex < -1 ? ~setIndex : nextSetIndex < -1 ? ~nextSetIndex : -1;
  const placement = (quoteAhead + 1) * 2;

  if (setIndex < 0 || setIndex > placeholderPosition) return placement;
  if (search.list === undefined || search.list.setEnd !== setIndex)
    search.list = createSetListReader(setIndex);

  return isInSetAssignmentList(
    sql,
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
