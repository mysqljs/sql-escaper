import {
  dollarCanary,
  nameCanaries,
  undottedNameCanaries,
} from './canaries.js';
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

/** Picks up to `maximum` words, leaving out each that holds a banned character. */
const createWordPicker =
  ({ random, pick }) =>
  (banned, maximum) => {
    const count = random() % (maximum + 1);
    let text = '';

    for (let index = 0; index < count; index++) {
      const word = pick(words);

      if (banned.some((character) => word.includes(character))) continue;

      text += (text ? ' ' : '') + word;
    }

    return text;
  };

/** Creates a generator of `SELECT` texts made of the segments `createSegment` returns, some of them wrapped in comments that open with one of the openers. */
const createSelectGenerator = (randomness, openers, createSegment) => {
  const { random, pick, chance } = randomness;
  const segment = createSegment(randomness, createWordPicker(randomness));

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

const valueSegments =
  (noBackslashEscapes) =>
  ({ random, chance }, wordsWithout) => {
    const quoted = (quote) => {
      let text = wordsWithout([quote, '\\'], 3);

      if (chance(20)) text += quote + quote;
      if (!noBackslashEscapes && chance(15)) text += '\\' + quote;
      if (!noBackslashEscapes && chance(10)) text += '\\\\';
      if (noBackslashEscapes && chance(15)) text += '\\';
      if (chance(30)) text += ' ' + wordsWithout([quote, '\\'], 2);

      return quote + text + quote;
    };

    return () => {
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
  };

export const createTextGenerator = (
  seed,
  noBackslashEscapes,
  extraOpeners = []
) =>
  createSelectGenerator(
    createRandom(seed),
    commentOpeners.concat(extraOpeners),
    valueSegments(noBackslashEscapes)
  );

// With ANSI_QUOTES, a double-quoted text is a name, which a server accepts as a column alias, and a backslash is an ordinary character in it
const ansiQuotesSegments =
  (noBackslashEscapes) =>
  ({ random, chance }, wordsWithout) => {
    const quotedName = () => {
      let text = wordsWithout(['"', '\\'], 3);

      if (chance(20)) text += '""';
      if (chance(20)) text += "'";
      if (chance(10)) text += '`';
      if (chance(25)) text += '\\';
      if (chance(30)) text += ' ' + wordsWithout(['"', '\\'], 2);
      if (chance(25)) text += '\\';

      return '"' + text + '"';
    };
    const quotedString = () => {
      let text = wordsWithout(["'", '\\'], 3);

      if (chance(20)) text += "''";
      if (chance(25)) text += '"';
      if (chance(15)) text += '\\"';
      if (!noBackslashEscapes && chance(10)) text += "\\'";
      if (chance(30)) text += ' ' + wordsWithout(["'", '\\'], 2);

      return "'" + text + "'";
    };

    return () => {
      const kind = random() % 10;

      if (kind < 3) return ', ?';
      if (kind < 4) return ', ' + quotedString();
      if (kind < 6) return ', 1 AS ' + quotedName();
      if (kind < 7) return ', ? AS ' + quotedName();
      if (kind < 8)
        return (
          ', 1 AS `' +
          (wordsWithout(['`', '\n'], 2).trim() || 'x') +
          (chance(25) ? '"' : '') +
          '`'
        );
      if (kind < 9)
        return (
          (chance(50) ? '-- ' : '#') +
          wordsWithout(['\n'], 3) +
          (chance(40) ? ' "' : '') +
          '\n'
        );

      return '/* ' + wordsWithout([], 3) + (chance(40) ? ' "' : '') + ' */';
    };
  };

/** Creates a generator of `SELECT` texts for servers with ANSI_QUOTES, with double-quoted names that hold quotes, backslashes, placeholders, and comment markers. */
export const createAnsiQuotesTextGenerator = (seed, noBackslashEscapes) =>
  createSelectGenerator(
    createRandom(seed),
    commentOpeners,
    ansiQuotesSegments(noBackslashEscapes)
  );

// Comments and strings with question marks that format leaves as they are
const nameDecoys = [
  '',
  '',
  '',
  ' /* ?? ? */',
  ' /* ??? */',
  ' -- ?? ?\n',
  ' # ??\n',
];

/**
 * Creates a generator of `SELECT` texts that write names at `??`, each with the values for its placeholders, the options of the call, and the columns the query returns, by name and value.
 *
 * A derived table names each column with `??` and gives it a value of its own, and the query reads the columns back by those names, so a name written as a string returns its own text, and a name split at a dot reaches another column or is rejected. A third of the texts take `unsafe.qualifiedNames` and read a column through one `??` that holds the table and the column. A line break follows each `??`, where the line comment of a name written wrong ends.
 */
export const createNameQueryGenerator = (seed) => {
  const { random, pick, chance } = createRandom(seed);

  return () => {
    const qualified = chance(33);
    const shapes = qualified ? undottedNameCanaries : nameCanaries;
    const columns = Array.from({ length: 1 + (random() % 4) }, (_, index) => ({
      name: pick(shapes)(index + 1),
      value: `value ${index + 1}`,
    }));
    const table = chance(60) ? pick(shapes)(columns.length + 1) : undefined;
    const reads = Array.from({ length: 1 + (random() % 5) }, () =>
      pick(columns)
    );
    const readOf = ({ name }) => {
      const form = random() % 3;

      if (form === 0) return { sql: '??', values: [name] };
      if (qualified) return { sql: '??', values: [`${table ?? 't'}.${name}`] };
      if (table === undefined) return { sql: 't.??', values: [name] };

      return { sql: '??.??', values: [table, name] };
    };
    const outer = reads.map(readOf);
    const outerDecoy = pick(nameDecoys);
    const inner = columns.map(({ name, value }) => ({
      sql: chance(50) ? '? AS ??' : '? ??',
      values: [value, name],
    }));
    const innerDecoy = pick(nameDecoys);
    const where = chance(30) ? " WHERE '?? ?' = '?? ?'" : '';
    const listOf = (parts, decoy) =>
      parts.map(({ sql }) => sql).join(`\n,${decoy} `);

    return {
      template: `SELECT ${listOf(outer, outerDecoy)}\n FROM (SELECT ${listOf(inner, innerDecoy)}\n) AS ${table === undefined ? 't' : '??'}\n${where}`,
      values: [
        ...outer.flatMap((part) => part.values),
        ...inner.flatMap((part) => part.values),
        ...(table === undefined ? [] : [table]),
      ],
      options: qualified ? { unsafe: { qualifiedNames: true } } : undefined,
      columns: reads,
    };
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

    if (roll < 65) return dollarCanary(tag, slot);
    if (roll < 75) return dollarCanary(pick(tags), slot);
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
