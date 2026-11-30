export const overlappingCommentStartAt = (position: number) => ({
  name: 'TypeError',
  message: `argument sql has /*/ at position ${position}, where a server that does not nest comments ends one but format reads the start of another: put a space between / and */`,
});
