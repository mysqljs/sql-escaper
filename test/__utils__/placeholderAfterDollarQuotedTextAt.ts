export const placeholderAfterDollarQuotedTextAt = (
  position: number,
  textStart: number
) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} after the dollar-quoted text that starts at position ${textStart}, which holds a quote, a backtick, #, --, /*, or */ that other servers read as the start or the end of a string, an identifier, or a comment: pass the text as a value instead`,
});
