export const invalidTimezone = (received: string) => ({
  name: 'TypeError',
  message: `timezone must be 'local', 'Z', or a UTC offset from -23:59 to +23:59 in the form '+02:00', '+0200', or '+02', received ${received}`,
});
