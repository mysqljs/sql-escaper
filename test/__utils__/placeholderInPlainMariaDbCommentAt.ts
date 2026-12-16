export const placeholderInPlainMariaDbCommentAt = (
  position: number,
  opener: number
) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} inside the /*M! comment at position ${opener}, which MySQL reads as a plain comment, since it ends right before *, and MariaDB may run: move the placeholder out of the comment`,
});
