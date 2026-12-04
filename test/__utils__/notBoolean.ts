export const notBoolean = (path: string, received: string) => ({
  name: 'TypeError',
  message: `${path} must be a boolean, received ${received}`,
});
