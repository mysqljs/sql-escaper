export const placeholderAfterDollarSignAt = (
  position: number,
  dollar: number
) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} after the $ at position ${dollar}, which servers may read as part of a name or as the start of dollar-quoted text: quote the name with backticks, or start the text after a space with a tag of ASCII letters, digits, and _`,
});
