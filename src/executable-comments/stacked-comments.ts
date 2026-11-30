import type { CommentReader } from '../types.js';
import { charCode, skipDigits } from '../scanning/characters.js';
import {
  COMMENT_VERSION_DIGITS,
  versionStartOf,
} from '../scanning/comment-syntax.js';

export const enterStackedComment = (
  reader: CommentReader,
  opener: number
): void => {
  const sql = reader.sql;
  const marker = sql.charCodeAt(opener + 2);
  const isHint = marker === charCode.plus;
  const isMariaDb = marker === charCode.uppercaseM;
  const versionStart = versionStartOf(sql, opener);
  const digitsEnd = isHint ? versionStart : skipDigits(sql, versionStart);
  const isVersioned = digitsEnd - versionStart >= COMMENT_VERSION_DIGITS;

  if (
    reader.stackedMariaDbDepth !== 0 ||
    (isMariaDb && reader.stackedDepth > 0)
  )
    reader.stacksWithMariaDbComment = true;

  reader.stackedDepth++;
  reader.stackedVersioned[reader.stackedDepth] = isVersioned;
  reader.stackedVersionEnd = isHint ? -1 : digitsEnd;

  if (isHint) reader.stackedHintDepth = reader.stackedDepth;
  if (isMariaDb && reader.stackedMariaDbDepth === 0)
    reader.stackedMariaDbDepth = reader.stackedDepth;
  if (
    reader.stackedSkippableDepth === 0 &&
    (isHint || isVersioned || isMariaDb)
  )
    reader.stackedSkippableDepth = reader.stackedDepth;
};

export const leaveStackedComment = (
  reader: CommentReader,
  end: number
): void => {
  const depth = reader.stackedDepth;

  if (reader.stackedHintDepth === depth) reader.stackedHintDepth = 0;
  if (reader.stackedSkippableDepth === depth) reader.stackedSkippableDepth = 0;
  if (reader.stackedMariaDbDepth === depth) reader.stackedMariaDbDepth = 0;

  reader.stackedDepth = depth - 1;

  if (depth > 1) return;

  // MySQL ends /*M! at its first */, and MariaDB ends a comment it runs at the first */ of a /*M! nested in it
  reader.stackedEnd = reader.stacksWithMariaDbComment ? -1 : end;
  reader.stacksWithMariaDbComment = false;
};

export const stackedSkipperNests = (reader: CommentReader): boolean =>
  reader.stackedSkippableDepth !== 0 &&
  reader.stackedHintDepth === 0 &&
  (reader.stackedVersioned[reader.stackedDepth] === true ||
    (reader.stacksWithMariaDbComment &&
      reader.stackedVersioned[reader.stackedSkippableDepth] === true));
