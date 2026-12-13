import type { CommentDelimiter } from './hiddenCommentDelimiterAt.ts';

export const dollarQuotedCommentDelimiterAt = (
  delimiter: CommentDelimiter,
  position: number
) => ({
  name: 'TypeError',
  message: `argument sql has ${delimiter} at position ${position} in dollar-quoted text inside an executable comment or optimizer hint, which a server that skips the comment reads as comment syntax: move the text out of the comment`,
});
