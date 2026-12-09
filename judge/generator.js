import { canaries } from './canaries.js';
import { createRandom } from './random.js';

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
  const { random, pick, chance } = createRandom(seed);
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

const tags = ['', '', 't', 't', 'T', '1', 'é', '_', 'tt'];
const pairedQuestionMark = /\?(?=\?)/g;
// Text, quotes, comment markers, placeholders in several places, and $ that mostly does not close the text
const bodyWords = [
  'a',
  'x y',
  'return 1;',
  '15',
  '1.5',
  "'",
  '"',
  '`',
  "'q'",
  '"q"',
  '`q`',
  "''",
  '#',
  '-- ',
  '--',
  '/*',
  '*/',
  '/* c */',
  '*/*',
  '?',
  '?',
  '?',
  '?',
  '?',
  '$?',
  '?$',
  '$?$',
  '15?',
  '1.5?',
  '?15',
  '$',
  '$a$',
  '$ $',
];
const routineHeads = [
  'CREATE PROCEDURE routine() LANGUAGE JAVASCRIPT',
  'CREATE PROCEDURE routine() LANGUAGE JAVASCRIPT',
  'CREATE PROCEDURE routine() LANGUAGE JAVASCRIPT',
  'CREATE PROCEDURE routine() LANGUAGE JAVASCRIPT',
  'CREATE PROCEDURE routine() COMMENT ? LANGUAGE JAVASCRIPT',
  'CREATE PROCEDURE routine() LANGUAGE JAVASCRIPT COMMENT ?',
];
const routineTails = [
  '',
  '',
  '',
  '',
  '',
  ' -- end',
  ' # end',
  ' /* end */',
  ' -- ?',
  ' /* ? */',
  ' # ?',
  ' ?',
  '?',
  ' 15?',
  ' 1.5?',
];

const swapCase = (tag) =>
  tag.toUpperCase() === tag ? tag.toLowerCase() : tag.toUpperCase();

// Near closers of the tag, which MySQL does not take as the end of the text
const tagWordsOf = (tag) => {
  if (tag === '') return ['$1$', '$t$', '$x$'];

  const tagWords = [
    `$$${tag}$`,
    `$${tag}`,
    `${tag}$`,
    `$${tag}x$`,
    `$${tag}?`,
    `?$${tag}`,
  ];

  if (swapCase(tag) !== tag) tagWords.push(`$${swapCase(tag)}$`);
  if (tag === 'tt') tagWords.push('$t$tt$', '$t$');

  return tagWords;
};

/** Creates a generator of `CREATE PROCEDURE` texts whose body is dollar-quoted text, which MySQL 8.1 and later accept for a routine in a language other than SQL, each with a value for every placeholder and one more: mostly a canary that holds the tag of the body. */
export const createRoutineGenerator = (seed) => {
  const { random, pick, chance } = createRandom(seed);
  const textOf = (tag) => {
    const textWords = bodyWords.concat(tagWordsOf(tag));
    const count = 1 + (random() % 6);
    const parts = Array.from({ length: count }, () => pick(textWords));

    if (chance(3)) parts.push(`$${tag}$`);
    if (!parts.some((part) => part.includes('?')) && chance(85))
      parts.splice(random() % (parts.length + 1), 0, '?');

    const body = parts.join(chance(15) ? '' : ' ');

    return `$${tag}$${chance(80) ? ' ' : ''}${body}${chance(80) ? ' ' : ''}$${tag}$`;
  };
  const valueOf = (tag, slot) => {
    const roll = random() % 100;

    if (roll < 65) return canaries.dollar(tag, slot);
    if (roll < 75) return canaries.dollar(pick(tags), slot);
    if (roll < 85) return `plain ${slot}`;
    if (roll < 93) return pick([1, 15]);

    return 1.5;
  };

  return () => {
    const tag = pick(tags);
    const roll = random() % 100;
    let text = textOf(tag);

    if (roll < 12) text = `/*! ${text} */`;
    else if (roll < 17) text = `/*!80000 ${text} */`;
    else if (roll < 30) text = `/*!999999 ${textOf(pick(tags))} */ ${text}`;

    // Two question marks take a name, which the values here are not
    const template =
      `${pick(routineHeads)} AS ${text}${pick(routineTails)}`.replace(
        pairedQuestionMark,
        '? '
      );
    // One value more than the placeholders: format runs stricter checks when values are left over
    const valueCount = template.split('?').length;
    const values = Array.from({ length: valueCount }, (_, index) =>
      valueOf(tag, index + 1)
    );

    return { template, values };
  };
};
