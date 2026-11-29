export type CommentDelimiter = '*/' | '/*';

export const hiddenCommentDelimiterAt = (
  delimiter: CommentDelimiter,
  position: number
) => ({
  name: 'TypeError',
  message: `argument sql has ${delimiter} at position ${position} in a string, identifier, or line comment inside an executable comment or optimizer hint, which a server that skips the comment reads as comment syntax: remove it from the comment`,
});
