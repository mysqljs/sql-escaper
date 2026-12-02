import type { SetListReader } from '../types.js';
import { rejectListBufferOrDateToSet } from '../escaping/value.js';
import { scanFlag } from '../mode-flags.js';
import {
  charCode,
  isAsciiLetter,
  isWhitespace,
} from '../scanning/characters.js';
import { rejectAmbiguousQuote } from '../scanning/sql-context.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { isExpandable, isTemporal } from '../value-kinds.js';
import {
  createSetListReader,
  findSetKeyword,
  isInSetAssignmentList,
} from './set-assignment-list.js';

const rejectUnmarkedObjectToSet = (): never => {
  throw new TypeError(
    'an object where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs is not marked to expand, so stringifyObjects would write it as a string that sets no column: mark it with expand() and the columns it may set'
  );
};

export const rejectValueToSet = (value: object): never =>
  isExpandable(value) && !isTemporal(value)
    ? rejectUnmarkedObjectToSet()
    : rejectListBufferOrDateToSet();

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
