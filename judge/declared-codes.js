import { readFile } from 'node:fs/promises';

const typesFile = new URL('../src/types.ts', import.meta.url);
const typesName = 'src/types.ts';
const statementWords = ['export', 'type', 'interface', 'declare', 'import'];

const isSpace = (code) => code === 32 || (code >= 9 && code <= 13);

const isWordCharacter = (code) =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 95 ||
  code === 36;

const isQuote = (code) => code === 34 || code === 39 || code === 96;

/** Returns the text of the quoted literal that opens at `start`, with each escaped character taken as it is, and where the literal ends. */
const readQuoted = (source, start) => {
  const quote = source.charCodeAt(start);
  let text = '';
  let cursor = start + 1;

  while (cursor < source.length && source.charCodeAt(cursor) !== quote) {
    if (source.charCodeAt(cursor) === 92) cursor++;

    text += source.charAt(cursor);
    cursor++;
  }

  return { text, end: cursor + 1 };
};

/** Splits TypeScript source into words, quoted literals, and single marks, leaving out whitespace and comments. */
const tokensOf = (source) => {
  const tokens = [];
  let index = 0;

  while (index < source.length) {
    const code = source.charCodeAt(index);

    if (isSpace(code)) {
      index++;
      continue;
    }

    if (source.startsWith('//', index)) {
      const lineEnd = source.indexOf('\n', index);

      index = lineEnd === -1 ? source.length : lineEnd;
      continue;
    }

    if (source.startsWith('/*', index)) {
      const commentEnd = source.indexOf('*/', index + 2);

      index = commentEnd === -1 ? source.length : commentEnd + 2;
      continue;
    }

    if (isQuote(code)) {
      const { text, end } = readQuoted(source, index);

      tokens.push({ kind: code === 96 ? 'template' : 'string', text });
      index = end;
      continue;
    }

    if (!isWordCharacter(code)) {
      tokens.push({ kind: 'mark', text: source.charAt(index) });
      index++;
      continue;
    }

    let end = index + 1;

    while (end < source.length && isWordCharacter(source.charCodeAt(end)))
      end++;

    tokens.push({ kind: 'word', text: source.slice(index, end) });
    index = end;
  }

  return tokens;
};

const describeToken = (token) =>
  token === undefined
    ? 'the end of the file'
    : `the ${token.kind} ${JSON.stringify(token.text)}`;

const unreadable = (token) =>
  new Error(
    `The ErrorCode type in ${typesName} holds ${describeToken(token)} where the judge reads only string literals joined by |: list the codes of the package as string literals there, or teach the judge to read the type`
  );

/** Reads the string literals of a union from its first member, which ends at a semicolon, at the next statement, or at the end of the file. */
const membersFrom = (tokens, first) => {
  const members = [];

  for (let index = first; ; index += 2) {
    const member = tokens[index];
    const next = tokens[index + 1];

    if (member?.kind !== 'string') throw unreadable(member);

    members.push(member.text);

    if (next?.text === '|') continue;
    if (
      next === undefined ||
      next.text === ';' ||
      statementWords.includes(next.text)
    )
      return members;

    throw unreadable(next);
  }
};

/** Reads the codes that the `ErrorCode` type of the package lists, or throws an error that says why it cannot. */
export const readDeclaredCodes = async () => {
  const tokens = tokensOf(await readFile(typesFile, 'utf8'));
  const start = tokens.findIndex(
    (token, index) =>
      token.text === 'export' &&
      tokens[index + 1]?.text === 'type' &&
      tokens[index + 2]?.text === 'ErrorCode' &&
      tokens[index + 3]?.text === '='
  );

  if (start === -1)
    throw new Error(
      `${typesName} declares no \`export type ErrorCode =\`: point the judge at the type that lists the codes of the package`
    );

  return membersFrom(
    tokens,
    tokens[start + 4]?.text === '|' ? start + 5 : start + 4
  );
};
