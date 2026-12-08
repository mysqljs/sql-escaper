const shownAround = 16;

/** The parts of two strings around the first index where they differ, with a message that locates them. Equal strings give equal parts. */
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
