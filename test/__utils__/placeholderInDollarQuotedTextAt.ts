export const placeholderInDollarQuotedTextAt = (
  position: number,
  textStart: number
) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} inside the dollar-quoted text that starts at position ${textStart}, which MySQL 8.1 and later read as text and other servers read as SQL: move the placeholder out of the text, or pass the whole text as a value`,
});
