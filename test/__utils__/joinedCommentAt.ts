export const joinedCommentAt = (position: number) => ({
  name: 'TypeError',
  message: `argument sql has a placeholder at position ${position} whose value forms /* or -- with the characters around it, which starts a comment: separate the placeholder from those characters with a space or parentheses`,
});
