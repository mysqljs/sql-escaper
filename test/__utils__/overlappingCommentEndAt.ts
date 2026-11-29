export const overlappingCommentEndAt = (position: number) => ({
  name: 'TypeError',
  message: `argument sql has */* at position ${position}, where a server ends an executable comment or optimizer hint but format reads the start of another comment: put a space between */ and *`,
});
