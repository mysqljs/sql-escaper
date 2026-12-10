import type { DollarQuoteReader } from '../types.js';
import { ambiguousSql } from '../errors.js';
import {
  charCode,
  skipNameCharacters,
  skipNameCharactersBefore,
} from '../scanning/characters.js';
import {
  createDollarQuoteReader,
  dollarQuotedTextLocation,
  locateInDollarQuotedText,
} from '../scanning/dollar-quoted-text.js';
import { findNextPlaceholder } from './positional.js';

// Only name characters stand between the placeholder and a $, on either side, or before a dot right before a $ after it
const touchesDollarSign = (
  sql: string,
  placeholderPosition: number,
  placeholderEnd: number
): boolean => {
  const after = skipNameCharacters(sql, placeholderEnd);
  const nextCode = sql.charCodeAt(after);

  return (
    sql.charCodeAt(skipNameCharactersBefore(sql, placeholderPosition)) ===
      charCode.dollar ||
    nextCode === charCode.dollar ||
    (nextCode === charCode.dot && sql.charCodeAt(after + 1) === charCode.dollar)
  );
};

// Returns the position of the first placeholder that takes one of the first valueCount values where servers would read it differently, or -1
const findValueAt = (reader: DollarQuoteReader, valueCount: number): number => {
  const sql = reader.sql;
  const scanFlags = reader.scanFlags;
  let valuesIndex = 0;
  let placeholderPosition = findNextPlaceholder(sql, 0, scanFlags);

  while (placeholderPosition !== -1) {
    let placeholderEnd = placeholderPosition + 1;

    while (sql.charCodeAt(placeholderEnd) === charCode.questionMark)
      placeholderEnd++;

    if (placeholderEnd - placeholderPosition <= 2) {
      if (
        locateInDollarQuotedText(reader, placeholderPosition) !==
          dollarQuotedTextLocation.outside ||
        touchesDollarSign(sql, placeholderPosition, placeholderEnd)
      )
        return placeholderPosition;

      valuesIndex++;

      if (valuesIndex === valueCount) return -1;
    }

    placeholderPosition = findNextPlaceholder(sql, placeholderEnd, scanFlags);
  }

  return -1;
};

/** Throws the error for the placeholder at `placeholderPosition`, whose value servers would read differently around the dollar-quoted text that `reader` read. */
export const rejectValueAt = (
  reader: DollarQuoteReader,
  placeholderPosition: number
): never => {
  switch (locateInDollarQuotedText(reader, placeholderPosition)) {
    case dollarQuotedTextLocation.inside:
      throw ambiguousSql(
        new TypeError(
          `argument sql has a placeholder at position ${placeholderPosition} inside the dollar-quoted text that starts at position ${reader.textStart}, which MySQL 8.1 and later read as text and other servers read as SQL: move the placeholder out of the text, or pass the whole text as a value`
        )
      );
    case dollarQuotedTextLocation.afterText:
      throw ambiguousSql(
        new TypeError(
          `argument sql has a placeholder at position ${placeholderPosition} after the dollar-quoted text that starts at position ${reader.textStart}, which holds a quote, a backtick, #, --, /*, or */ that other servers read as the start or the end of a string, an identifier, or a comment: pass the text as a value instead`
        )
      );
    case dollarQuotedTextLocation.afterDollarSign:
      throw ambiguousSql(
        new TypeError(
          `argument sql has a placeholder at position ${placeholderPosition} after the $ at position ${reader.divergence}, which servers may read as part of a name or as the start of dollar-quoted text: quote the name with backticks, or start the text after a space with a tag of ASCII letters, digits, and _`
        )
      );
    default:
      throw ambiguousSql(
        new TypeError(
          `argument sql has a placeholder at position ${placeholderPosition} next to a $, to a name that holds one, or to a dot right before one, so its value could decide whether MySQL 8.1 and later start dollar-quoted text there: separate them with a space or parentheses`
        )
      );
  }
};

/** The position of the first placeholder, among those that take the first `valueCount` values, whose value servers would read differently around dollar-quoted text, or -1. */
export const findValueAtDollarQuotedText = (
  sql: string,
  modeFlags: number,
  valueCount: number
): number => findValueAt(createDollarQuoteReader(sql, modeFlags), valueCount);

/** Throws for the first placeholder, among those that take the first `valueCount` values, whose value servers would read differently around dollar-quoted text. */
export const rejectValuesAtDollarQuotedText = (
  sql: string,
  modeFlags: number,
  valueCount: number
): void => {
  const reader = createDollarQuoteReader(sql, modeFlags);
  const rejected = findValueAt(reader, valueCount);

  if (rejected !== -1) rejectValueAt(reader, rejected);
};
