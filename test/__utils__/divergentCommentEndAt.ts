export const divergentCommentEndAt = (position: number) => ({
  name: 'TypeError',
  message: `argument sql has */ at position ${position}, which servers that run the executable comments around it and servers that skip them read as the end of different comments: remove the comment nested in the executable comment or optimizer hint`,
});
