export const commentDelimiterAt = (position: number) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} inside an executable comment or optimizer hint, and its value forms */ or /*, which a server that skips the comment reads as comment syntax: move the placeholder out of the comment`,
});
