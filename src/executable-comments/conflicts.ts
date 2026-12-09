import { ambiguousSql } from '../errors.js';
import { formsCommentDelimiter } from '../scanning/comment-syntax.js';

export const commentConflict = {
  hiddenDelimiter: 0,
  overlappingEnd: 1,
  overlappingStart: 2,
  divergentEnd: 3,
} as const;

const writesCommentDelimiter = (
  text: string,
  before: number,
  after: number
): boolean => {
  const length = text.length;
  let previous = before;

  for (let index = 0; index < length; index++) {
    const code = text.charCodeAt(index);

    if (formsCommentDelimiter(previous, code)) return true;

    previous = code;
  }

  return formsCommentDelimiter(previous, after);
};

export const rejectCommentDelimiter = (
  sql: string,
  placeholderPosition: number,
  placeholderEnd: number,
  text: string
): void => {
  if (
    writesCommentDelimiter(
      text,
      sql.charCodeAt(placeholderPosition - 1),
      sql.charCodeAt(placeholderEnd)
    )
  )
    throw ambiguousSql(
      new TypeError(
        `argument sql has a placeholder at position ${placeholderPosition} inside an executable comment or optimizer hint, and its value forms */ or /*, which a server that skips the comment reads as comment syntax: move the placeholder out of the comment`
      )
    );
};

/** Rejects as `rejectCommentDelimiter` does, given the codes of the characters around the placeholder, `NaN` past either end of the query. */
export const rejectCommentDelimiterBetween = (
  text: string,
  before: number,
  after: number,
  placeholderPosition: number
): void => {
  if (writesCommentDelimiter(text, before, after))
    throw ambiguousSql(
      new TypeError(
        `argument sql has a placeholder at position ${placeholderPosition} inside an executable comment or optimizer hint, and its value forms */ or /*, which a server that skips the comment reads as comment syntax: move the placeholder out of the comment`
      )
    );
};

export const rejectPlaceholderInVersion = (position: number): never => {
  throw ambiguousSql(
    new TypeError(
      `argument sql has a placeholder at position ${position} in the version of an executable comment, where its value would decide which servers run the comment: move the placeholder out of the version`
    )
  );
};

export const rejectCommentConflict = (
  sql: string,
  conflict: number,
  position: number
): never => {
  switch (conflict) {
    case commentConflict.hiddenDelimiter:
      throw ambiguousSql(
        new TypeError(
          `argument sql has ${sql.slice(position, position + 2)} at position ${position} in a string, identifier, or line comment inside an executable comment or optimizer hint, which a server that skips the comment reads as comment syntax: remove it from the comment`
        )
      );
    case commentConflict.overlappingEnd:
      throw ambiguousSql(
        new TypeError(
          `argument sql has */* at position ${position}, where a server ends an executable comment or optimizer hint but format reads the start of another comment: put a space between */ and *`
        )
      );
    case commentConflict.overlappingStart:
      throw ambiguousSql(
        new TypeError(
          `argument sql has /*/ at position ${position}, where a server that does not nest comments ends one but format reads the start of another: put a space between / and */`
        )
      );
    default:
      throw ambiguousSql(
        new TypeError(
          `argument sql has */ at position ${position}, which servers that run the executable comments around it and servers that skip them read as the end of different comments: remove the comment nested in the executable comment or optimizer hint`
        )
      );
  }
};
