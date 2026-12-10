import type { DollarQuoteReader } from '../types.js';
import { scanFlag } from '../mode-flags.js';
import { MAY_OPEN_QUOTE_OR_COMMENT } from './characters.js';
import {
  dollarSign,
  findOpenedTagEnd,
  findTextEnd,
  holdsContextDelimiter,
  indexOfDollarTag,
} from './dollar-tags.js';
import { skipSqlContext } from './sql-context.js';

export const dollarQuotedTextLocation = {
  outside: 0,
  inside: 1,
  afterText: 2,
  afterDollarSign: 3,
} as const;

const diverge = (
  reader: DollarQuoteReader,
  at: number,
  location: number
): void => {
  reader.divergence = at;
  reader.divergenceLocation = location;
};

// Returns where reading goes on after the $
const readDollarSign = (reader: DollarQuoteReader, dollar: number): number => {
  const sql = reader.sql;
  const tagEnd = findOpenedTagEnd(sql, dollar, dollar === reader.textEnd);

  if (tagEnd === dollarSign.inName) return dollar + 1;
  if (tagEnd === dollarSign.divergent) {
    diverge(reader, dollar, dollarQuotedTextLocation.afterDollarSign);

    return dollar + 1;
  }

  const textEnd = findTextEnd(sql, dollar, tagEnd);

  reader.textStart = dollar;

  if (textEnd === -1) {
    reader.textEnd = sql.length;

    return sql.length;
  }

  reader.textEnd = textEnd;

  if (holdsContextDelimiter(sql, tagEnd + 1, textEnd - (tagEnd - dollar) - 1))
    diverge(reader, textEnd, dollarQuotedTextLocation.afterText);

  return textEnd;
};

/** Reads the query as MySQL 8.1 and later do, with strings and comments read as the declared mode reads them. */
export const createDollarQuoteReader = (
  sql: string,
  modeFlags: number
): DollarQuoteReader => ({
  sql,
  scanFlags: modeFlags | scanFlag.readAmbiguousQuoteInMode,
  position: 0,
  nextTag: indexOfDollarTag(sql, 0),
  textStart: -1,
  textEnd: -1,
  divergence: -1,
  divergenceLocation: dollarQuotedTextLocation.outside,
});

// Reads every dollar-quoted text that starts before limit, up to the first point from which servers read the query differently
const readDollarQuotedTextBefore = (
  reader: DollarQuoteReader,
  limit: number
): void => {
  const sql = reader.sql;
  const scanFlags = reader.scanFlags;
  let position = reader.position;
  let tag = reader.nextTag;

  while (tag !== -1 && tag < limit && reader.divergence === -1) {
    while (position < tag) {
      const code = sql.charCodeAt(position);
      const contextEnd =
        code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]
          ? skipSqlContext(sql, position, scanFlags)
          : -1;

      position = contextEnd === -1 ? position + 1 : contextEnd;
    }

    if (position === tag) position = readDollarSign(reader, tag);

    tag = indexOfDollarTag(sql, position);
  }

  reader.position = position;
  reader.nextTag = tag;
};

/** Where the placeholder at `placeholderPosition` sits among the dollar-quoted text, read up to it. */
export const locateInDollarQuotedText = (
  reader: DollarQuoteReader,
  placeholderPosition: number
): number => {
  readDollarQuotedTextBefore(reader, placeholderPosition);

  if (
    placeholderPosition > reader.textStart &&
    placeholderPosition < reader.textEnd
  )
    return dollarQuotedTextLocation.inside;

  if (reader.divergence === -1 || placeholderPosition < reader.divergence)
    return dollarQuotedTextLocation.outside;

  return reader.divergenceLocation;
};

/** Reads the query through the `$` at `dollar`, from which servers read the rest of it differently, and returns where that rest starts: after the text the `$` opens, or right after the `$`. */
export const readThroughDivergence = (
  reader: DollarQuoteReader,
  dollar: number
): number => {
  readDollarQuotedTextBefore(reader, dollar + 1);

  return reader.divergenceLocation === dollarQuotedTextLocation.afterText
    ? reader.divergence
    : dollar + 1;
};
