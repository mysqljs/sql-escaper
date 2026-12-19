export const skippedPlaceholderAt = (
  position: number,
  questionMark: number,
  server: 'MySQL' | 'MariaDB'
) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} inside an executable comment or optimizer hint that ${server} may skip, and a ? at position ${questionMark} that toPositional leaves as written and that server may read as a parameter in its place: move the placeholder out of the comment, or the ? out of the query`,
});
