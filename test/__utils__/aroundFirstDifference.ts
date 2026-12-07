const shownAround = 16;

/** Cuts two strings around the first index where they differ, so a failed assertion shows where they part instead of both strings whole. Equal strings give equal cuts. */
export const aroundFirstDifference = (actual: string, expected: string) => {
  const shorter = Math.min(actual.length, expected.length);
  let firstDifference = 0;

  while (
    firstDifference < shorter &&
    actual.charCodeAt(firstDifference) === expected.charCodeAt(firstDifference)
  )
    firstDifference++;

  const start = Math.max(0, firstDifference - shownAround);
  const end = firstDifference + shownAround;

  return {
    actual: actual.slice(start, end),
    expected: expected.slice(start, end),
    where: `a string of ${actual.length} characters, where ${expected.length} were expected, first differs at index ${firstDifference}, shown from index ${start}`,
  };
};
