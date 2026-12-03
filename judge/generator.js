const words = [
  'a',
  'b c',
  '?',
  '?',
  '*/',
  '/*',
  '*/*',
  '/*/',
  '/*!',
  '/*!50000',
  '/*M!',
  '/*+',
  '--',
  '-- x',
  '#',
  '!',
  ';',
  ',',
  '\n',
  '*',
  '/',
];
const commentOpeners = [
  '/*',
  '/*',
  '/*!',
  '/*!50000',
  '/*!99999',
  '/*!50700',
  '/*!100000 ',
  '/*M!',
  '/*M!100100',
  '/*M!999999',
  '/*+',
  '/*!!50000',
  '/*!!999999',
  '/*!!',
];
const selectModifiers = [
  '',
  '',
  '',
  '/*! DISTINCT */',
  '/*!50000 DISTINCT */',
  '/*!99999 DISTINCT */',
  '/*M! DISTINCT */',
  '/*M!100100 DISTINCT */',
  '/*+ NO_ICP(t) */',
  '/*+ ? */',
  '/*!!50000 DISTINCT */',
  '/* ? */',
];

export const createTextGenerator = (
  seed,
  noBackslashEscapes,
  extraOpeners = []
) => {
  const openers = commentOpeners.concat(extraOpeners);
  let state = seed;

  // The low bits of this linear congruential generator repeat in short cycles.
  const random = () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;

    return state >>> 16;
  };
  const pick = (list) => list[random() % list.length];
  const chance = (percent) => random() % 100 < percent;
  const wordsWithout = (banned, maximum) => {
    const count = random() % (maximum + 1);
    let text = '';

    for (let index = 0; index < count; index++) {
      const word = pick(words);

      if (banned.some((character) => word.includes(character))) continue;

      text += (text ? ' ' : '') + word;
    }

    return text;
  };
  const quoted = (quote) => {
    let text = wordsWithout([quote, '\\'], 3);

    if (chance(20)) text += quote + quote;
    if (!noBackslashEscapes && chance(15)) text += '\\' + quote;
    if (!noBackslashEscapes && chance(10)) text += '\\\\';
    if (noBackslashEscapes && chance(15)) text += '\\';
    if (chance(30)) text += ' ' + wordsWithout([quote, '\\'], 2);

    return quote + text + quote;
  };
  const segment = () => {
    const kind = random() % 10;

    if (kind < 4) return ', ?';
    if (kind < 6) return ', ' + quoted("'");
    if (kind < 7) return ', ' + quoted('"');
    if (kind < 8)
      return ', 1 AS `' + (wordsWithout(['`', '\n'], 2).trim() || 'x') + '`';
    if (kind < 9)
      return (chance(50) ? '-- ' : '#') + wordsWithout(['\n'], 3) + '\n';

    return '/* ' + wordsWithout([], 3) + ' */';
  };

  return () => {
    const count = 2 + (random() % 6);
    const segments = Array.from({ length: count }, segment);
    const wraps = random() % 3;

    for (let wrap = 0; wrap < wraps; wrap++) {
      const from = random() % count;
      const to = from + (random() % (count - from));

      segments[from] = pick(openers) + ' ' + segments[from];
      segments[to] += (chance(8) ? '*/' : ' */') + (chance(5) ? '*' : '');
    }

    return (
      'SELECT ' +
      pick(selectModifiers) +
      ' 0 ' +
      segments.join(chance(10) ? '' : ' ')
    );
  };
};
