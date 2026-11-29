export const placeholderInVersionAt = (position: number) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} in the version of an executable comment, where its value would decide which servers run the comment: move the placeholder out of the version`,
});
