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

/** Picks up to `maximum` words of the list, leaving out each that holds a banned text. */
const createWordPicker =
  ({ random, pick }, wordList) =>
  (banned, maximum) => {
    const count = random() % (maximum + 1);
    let text = '';

    for (let index = 0; index < count; index++) {
      const word = pick(wordList);

      if (banned.some((bannedText) => word.includes(bannedText))) continue;

      text += (text ? ' ' : '') + word;
    }

    return text;
  };

/** Creates a generator of `SELECT` texts made of the segments `createSegment` returns, some of them wrapped in comments that open with one of the openers. */
const createSelectGenerator = (randomness, openers, createSegment) => {
  const { random, pick, chance } = randomness;
  const segment = createSegment(
    randomness,
    createWordPicker(randomness, words)
  );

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

// Comments, hints, and overlaps around dollar signs that start text, a name, or neither: tags that hold placeholders, quotes, and comment markers, and a `$` after a name, a separator `.`, a decimal point, and a number
const dollarHeads = [
  'SELECT 1 ',
  'SELECT 0 ',
  'SELECT ?, 1 ',
  'SELECT 1 AS a ',
  'SELECT /*+ BKA(t) */ 1 ',
];
const dollarOpeners = [
  '/*+ ',
  '/*M! ',
  '/*M!100100 ',
  '/*!!100000 ',
  '/*!100000 ',
  '/*!50000 ',
  '/*!80000 ',
  '/*!99997 ',
  '/*!99999 ',
  '/*!50700 ',
  '/* ',
];
const dollarWords = [
  '?',
  ', ?',
  '2',
  "'s'",
  "'\\''",
  '$$',
  'a$b',
  't.$a$',
  '`t`.$a$',
  '1.$a$',
  '1.5$a$',
  '.5$a$',
  '1e5$a$',
  '1$a$',
  '$a$ x $a$',
  '$a$ ? $a$',
  '$$ # $$',
  '$$ /* $$',
  '$$ */ $$',
  '/*M! , ? */*',
];
const dollarClosers = [' /*/ ', ' */* ', ' */ * ', ' */ ', '/*/*', ' */*/ '];
const dollarTails = [
  '+ ?',
  ', ?',
  '2 + ?',
  ', ? , ?',
  '',
  '+ ? -- ?',
  ', ? /* ? */',
  ', 1 AS $$ # $$\n, ?',
  ', 1.5$a$ , ?',
  ', 1 AS a$b , ?',
];

/** Creates a generator of `SELECT` texts with one or two comments or hints that hold dollar signs and placeholders, each closed by a `*\/`, a `*\/*`, or a `/*\/`, and placeholders after them. */
export const createDollarTextGenerator = (seed) => {
  const { pick, chance } = createRandom(seed);
  const comment = () => {
    let text = pick(dollarOpeners);
    const count = 1 + (chance(60) ? 1 : 0) + (chance(40) ? 1 : 0);

    for (let index = 0; index < count; index++) text += `${pick(dollarWords)} `;

    return text + pick(dollarClosers) + pick(dollarTails);
  };

  return () =>
    pick(dollarHeads) + comment() + (chance(25) ? ` ${comment()}` : '');
};

/** Texts that the noBackslashEscapes batch with servers in that mode opens with, which servers prepare and its generator seldom writes, each with a placeholder that README, in SQL mode or Executable comments, has a reader refuse. */
export const noBackslashEscapesOpeningTexts = [
  // In a `/*M!` comment inside a `/*!50700` comment that opens right after `*` past a quote after an odd number of backslashes, since a server in the default mode may read a string over that `*`
  "SELECT 1 , 'a\\' , 2 */*!50700 5 /*M! + ? */* 3 */ + 4",
  // Past a `*\/` that a `#` comment hides inside a hint, and past a `/*M!` comment that ends right before `*` and holds such a quote
  "SELECT ? /*+ BKA(t) # */\n /*M! , 'a\\' */* ?",
  // Past such a `*\/`, in a query whose only backslash before a quote follows another backslash
  "SELECT ? /*+ BKA(t) # */\n , ? , 'a\\\\'",
  // Past such a `/*M!` comment, in a query with a later `*\/*`
  "SELECT 1 /*M! , '\\' */* 2 , ? /*!80000 3 */* 4",
  // Past a hint whose `*\/` a `#` comment hides, inside a `/*M!` comment that MariaDB runs and that holds such a quote before the hint
  "SELECT ? /*M! -- y\n , 3 , '\\' /*+ BKA(t) # */\n , 4*/* ?",
];

/** Texts that the noBackslashEscapes batch with servers in the default mode opens with, which servers prepare and its generator seldom writes: a placeholder past a `/*M!` comment that both SQL modes end right before `*` and that holds a quote after an odd number of backslashes, then a `#` comment, a string, dollar-quoted text, and a quoted name that hold a quote or a `?`, which README, SQL mode, has toPositional refuse. */
export const noBackslashEscapesDefaultOpeningTexts = [
  "SELECT 1 , ? /*M!!100100 , 'a\\' # '\n , '?' , $a$ x $a$ , `?` */* ?",
];

/** Texts that the batch of dollar signs opens with, which servers prepare and its generator seldom writes, each with a placeholder in a `/*!` comment that a version of MySQL skips, before a `?` in dollar-quoted text that toPositional leaves as written and MySQL 8.0 reads, which README, Executable comments, has toPositional refuse. */
export const dollarOpeningTexts = [
  // A version that MySQL 5.7.1 skips
  'SELECT /*!50702 ? , */ 1 /*!80000 AS $$ , ? $$ */',
  // Six digits before a character outside ASCII, which MySQL 8.1 and later read as whitespace in some character sets of the connection
  'SELECT /*!080101\u3000 ? , */ 1 /*!80000 AS $$ , ? $$ */',
  // Five digits before that character
  'SELECT /*!80101\u3000 ? , */ 1 /*!80000 AS $$ , ? $$ */',
];

/** Returns each of the texts, then the texts of `next`. */
export const openingWith = (texts, next) => {
  let index = 0;

  return () => (index < texts.length ? texts[index++] : next());
};

/** Creates a generator of `SELECT` texts for servers with ANSI_QUOTES, with double-quoted names that hold quotes, backslashes, placeholders, and comment markers. */
export const createAnsiQuotesTextGenerator = (seed, noBackslashEscapes) =>
  createSelectGenerator(
    createRandom(seed),
    commentOpeners,
    ansiQuotesSegments(noBackslashEscapes)
  );

// What the contexts around the names hold: placeholders that format must leave, comment markers, quotes, and dollar signs
const decoyWords = [
  '??',
  '?',
  '???',
  '?? ?',
  'a',
  '$',
  '$a$',
  '$?',
  '?$',
  '--',
  '-- x',
  '#',
  '/*',
  '*/',
  '/*!',
  '"',
  "'",
  '`',
  ';',
  ',',
];
const commentTokens = ['??', '?', '???', 'a', ','];
// MySQL and MariaDB run /*! and /*!50000, MariaDB runs /*M! and /*M!100100 that MySQL skips, and neither runs /*!99999, which MariaDB skips as it skips every version from 50700 to 99999, nor /*M!999999: none may hold a comment marker in a string or a name, nor dollar-quoted text
const executableOpeners = [
  '/*!',
  '/*!50000',
  '/*!99999',
  '/*M!',
  '/*M!100100',
  '/*M!999999',
];
const openersEveryServerRuns = executableOpeners.slice(0, 2);
const tableLiterals = ['t', 't$1'];
const decoyValue = 'decoy';

const sqlPart = (sql, ...values) => ({ sql, values });

const joinParts = (parts) => ({
  sql: parts.map(({ sql }) => sql).join(''),
  values: parts.flatMap(({ values }) => values),
});

// Placeholders next to a name that holds a `$`, or before a dot right before a `$`, where format must refuse them
const dollarReads = [
  ({ dollar, alias }) => sqlPart(`${dollar}??\n`, alias),
  ({ dollar, alias }) => sqlPart(`${dollar}?\n`, alias),
  ({ dollar, alias }) => sqlPart(`??${dollar}\n`, alias),
  ({ value }) => sqlPart('?.$t$\n', value),
];

const quoteWith = (text, mark) =>
  mark + text.split(mark).join(mark + mark) + mark;

const holdsCommentMarker = (text) => text.includes('/*') || text.includes('*/');

/**
 * Creates a generator of `SELECT` texts that write names at `??`, each with the values for its placeholders, the options of the call, whether format must refuse it, and the columns the query returns, by name and value.
 *
 * A derived table names each column at `??`, with a value of its own from a placeholder or a string in either quote, or names it with a backtick name that holds placeholders, with `??` right after a quoted name, which the server reads as one name with it, or with a name that holds a dollar sign. Some queries put a placeholder right after or right before such a name, or before a dot right before a `$`, which format must refuse. The query reads every column back, and the batch checks the name and the value of each column it returns: a name written as a string returns its own text in place of the column's value. About half of the texts also compare columns with their values in a `WHERE` clause, some of them inside executable comments that some servers run and others skip. Comments of every kind, holding placeholders, quotes, and dollar signs that format leaves as they are, and executable comments that no server runs and hints, whose placeholders format fills, stand at random between the parts. A third of the texts take `unsafe.qualifiedNames` and read some columns through one `??` that holds the table and the column. A line break ends each read and each column of the derived table, where the line comment of a name written wrong ends.
 */
export const createNameQueryGenerator = (seed) => {
  const randomness = createRandom(seed);
  const { random, pick, chance } = randomness;
  const wordsWithout = createWordPicker(randomness, decoyWords);
  const tokensOf = (tokens) =>
    joinParts(
      Array.from({ length: 1 + (random() % 3) }, () => {
        const token = pick(tokens);

        return token === '??' || token === '?'
          ? sqlPart(` ${token}`, decoyValue)
          : sqlPart(` ${token}`);
      })
    );
  const hint = () =>
    chance(25)
      ? joinParts([sqlPart(' /*+'), tokensOf(commentTokens), sqlPart(' */')])
      : sqlPart('');
  const gap = () => {
    const kind = random() % 10;

    if (kind === 0) return sqlPart(` /* ${wordsWithout(['*/', '/*'], 3)} */ `);
    if (kind === 1) return sqlPart(` -- ${wordsWithout(['\n'], 3)}\n`);
    if (kind === 2) return sqlPart(` # ${wordsWithout(['\n'], 3)}\n`);
    if (kind === 3)
      return joinParts([
        sqlPart(' /*M!999999'),
        tokensOf(commentTokens),
        sqlPart(' */ '),
      ]);

    return sqlPart(' ');
  };
  const textOf = (prefix, banned) => {
    const decoys = wordsWithout(['\n', ...banned], 3);

    return decoys === '' ? prefix : `${prefix} ${decoys}`;
  };
  const listOf = (items) =>
    joinParts(
      items.flatMap(({ item, plain }, index) => {
        if (index === 0) return [gap(), item];
        if (plain && chance(15))
          return [
            sqlPart(` ${pick(openersEveryServerRuns)} ,`),
            item,
            sqlPart(' */'),
          ];

        return [gap(), sqlPart(','), gap(), item];
      })
    );
  const executed = (comparison) =>
    joinParts([
      sqlPart(` ${pick(executableOpeners)}`),
      comparison,
      sqlPart(' */'),
    ]);

  return () => {
    const qualified = chance(33);
    const shapes = qualified ? undottedNameCanaries : nameCanaries;
    const columnOf = (slot) => {
      const kind = random() % 7;
      const value = `value ${slot}`;

      if (kind === 0) {
        const name = textOf(`n${slot}`, []);
        const literal = quoteWith(name, '`');

        return {
          name,
          value,
          sql: sqlPart(`? AS ${literal}\n`, value),
          plain: !holdsCommentMarker(name),
          literal,
        };
      }

      if (kind === 1) {
        const prefixed = pick(shapes)(slot);

        return {
          name: `p\`${prefixed}`,
          value,
          sql: sqlPart('? AS `p`??\n', value, prefixed),
          plain: true,
          prefixed,
        };
      }

      if (kind === 6) {
        const dollar = chance(50) ? `c${slot}$` : `c$${slot}`;

        return {
          name: dollar,
          value,
          sql: sqlPart(`? AS ${dollar}\n`, value),
          plain: true,
          dollar,
          alias: pick(shapes)(slot),
        };
      }

      const name = pick(shapes)(slot);

      if (kind < 4) {
        const text = textOf(`s${slot}`, []);

        return {
          name,
          value: text,
          sql: sqlPart(
            `${quoteWith(text, kind === 2 ? "'" : '"')} AS ??\n`,
            name
          ),
          plain: !holdsCommentMarker(text),
        };
      }

      return {
        name,
        value,
        sql: sqlPart(chance(50) ? '? AS ??\n' : '? ??\n', value, name),
        plain: true,
      };
    };
    const columns = Array.from({ length: 1 + (random() % 4) }, (_, index) =>
      columnOf(index + 1)
    );
    const tableName = chance(50) ? pick(shapes)(columns.length + 1) : undefined;
    const tableText = tableName ?? pick(tableLiterals);
    // The first read of a column is never the one `??` of the qualified form, which splits a name at its dots
    const readOf = (column, isFirst) => {
      const form = random() % 5;

      if (form === 4 && column.dollar !== undefined)
        return { ...pick(dollarReads)(column), mustBeRefused: true };
      if (form === 0 && column.literal !== undefined)
        return sqlPart(`${column.literal}\n`);
      if (form === 1 && column.prefixed !== undefined)
        return sqlPart('`p`??\n', column.prefixed);
      if (form === 2 && qualified && !isFirst)
        return sqlPart('??\n', `${tableText}.${column.name}`);
      if (form === 3 && tableName === undefined)
        return sqlPart(`${tableText}.??\n`, column.name);
      if (form === 3 && !qualified)
        return sqlPart('??.??\n', tableName, column.name);

      return sqlPart('??\n', column.name);
    };
    const reads = [
      ...columns
        .map((column) => ({ column, order: random() }))
        .sort((left, right) => left.order - right.order)
        .map(({ column }) => ({ column, isFirst: true })),
      ...Array.from({ length: random() % 4 }, () => ({
        column: pick(columns),
        isFirst: false,
      })),
    ];
    const conditionOf = () => {
      const column = pick(columns);

      if (chance(30)) {
        const text = textOf('??', ['/*', '*/']);
        const comparison = sqlPart(
          ` AND ${quoteWith(text, pick(["'", '"']))} = ${quoteWith(text, "'")}`
        );

        return chance(40) ? executed(comparison) : comparison;
      }

      const comparison = sqlPart(' AND ?? = ?', column.name, column.value);

      return column.plain && chance(40) ? executed(comparison) : comparison;
    };
    const where = chance(70)
      ? joinParts([
          sqlPart('\n WHERE 1 = 1'),
          ...Array.from({ length: random() % 5 }, () =>
            joinParts([gap(), conditionOf()])
          ),
        ])
      : sqlPart('');
    const readParts = reads.map(({ column, isFirst }) => ({
      column,
      read: readOf(column, isFirst),
    }));
    const query = joinParts([
      sqlPart('SELECT'),
      hint(),
      listOf(
        readParts.map(({ column, read }) => ({
          item: read,
          plain: column.plain,
        }))
      ),
      sqlPart('\n FROM'),
      gap(),
      sqlPart('(SELECT'),
      hint(),
      listOf(columns.map(({ sql, plain }) => ({ item: sql, plain }))),
      sqlPart('\n)'),
      gap(),
      sqlPart('AS '),
      sqlPart(
        tableName === undefined ? tableText : '??',
        ...(tableName === undefined ? [] : [tableName])
      ),
      where,
    ]);

    return {
      template: query.sql,
      values: query.values,
      options: qualified ? { unsafe: { qualifiedNames: true } } : undefined,
      mustBeRefused: readParts.some(({ read }) => read.mustBeRefused === true),
      columns: readParts.map(({ column }) => ({
        name: column.name,
        value: column.value,
      })),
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
    const valueCount = template.split('?').length;
    const values = Array.from({ length: valueCount }, (_, index) =>
      valueOf(tag, index + 1)
    );

    return { template, values };
  };
};
