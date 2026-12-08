// The low bits of this linear congruential generator repeat in short cycles.
export const createRandom = (seed) => {
  let state = seed;

  const random = () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;

    return state >>> 16;
  };

  return {
    random,
    pick: (list) => list[random() % list.length],
    chance: (percent) => random() % 100 < percent,
  };
};
