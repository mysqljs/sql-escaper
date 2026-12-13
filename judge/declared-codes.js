import { readFile } from 'node:fs/promises';

const typesFile = new URL('../src/types.ts', import.meta.url);
const typesName = 'src/types.ts';
const charCode = {
  newLine: 10,
  doubleQuote: 34,
  dollar: 36,
  singleQuote: 39,
  slash: 47,
  backslash: 92,
  backtick: 96,
  openBrace: 123,
  closeBrace: 125,
};
const form =
  'a top-level `export type ErrorCode =` followed by string literals without escapes, joined by `|` and ended by a semicolon';
const declarationWords = [
  'type',
  'interface',
  'enum',
  'class',
  'namespace',
  'module',
  'const',
  'let',
  'var',
  'function',
];

const isSpace = (code) => code === 32 || (code >= 9 && code <= 13);

const isWordCharacter = (code) =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 95 ||
  code === charCode.dollar;

const isQuote = (code) =>
  code === charCode.singleQuote ||
  code === charCode.doubleQuote ||
  code === charCode.backtick;

/** Returns the text of the string literal that opens at `start`, where it ends, and whether it holds an escape, or -1 as its end when it never ends. */
const readString = (source, start) => {
  const quote = source.charCodeAt(start);
  let escaped = false;
  let text = '';
  let cursor = start + 1;

  while (cursor < source.length && source.charCodeAt(cursor) !== quote) {
    if (source.charCodeAt(cursor) === charCode.backslash) {
      escaped = true;
      cursor++;
    }

    text += source.charAt(cursor);
    cursor++;
  }

  return { text, escaped, end: cursor < source.length ? cursor + 1 : -1 };
};

/** Returns the end of the substitution that opens at `start`, or -1 when it never ends or holds a quote or a slash, which the reader cannot follow. */
const skipSubstitution = (source, start) => {
  let depth = 1;
  let cursor = start + 2;

  while (cursor < source.length && depth > 0) {
    const code = source.charCodeAt(cursor);

    if (isQuote(code) || code === charCode.slash) return -1;
    if (code === charCode.openBrace) depth++;
    if (code === charCode.closeBrace) depth--;

    cursor++;
  }

  return depth === 0 ? cursor : -1;
};

/** Returns the end of the template literal that opens at `start`, or -1 when it never ends or holds a substitution the reader cannot follow. */
const skipTemplate = (source, start) => {
  let cursor = start + 1;

  while (cursor < source.length) {
    const code = source.charCodeAt(cursor);

    if (code === charCode.backtick) return cursor + 1;
    if (code === charCode.backslash) {
      cursor += 2;
      continue;
    }

    if (
      code === charCode.dollar &&
      source.charCodeAt(cursor + 1) === charCode.openBrace
    ) {
      cursor = skipSubstitution(source, cursor);

      if (cursor === -1) return -1;

      continue;
    }

    cursor++;
  }

  return -1;
};

/**
 * Splits TypeScript source into words, string literals, template literals, and single marks, leaving out whitespace and comments.
 *
 * It stops at the first construct it cannot read with certainty, and says where and what: a slash outside a comment, which may start a regular expression, a literal that never ends, or a template substitution that holds a quote or a slash.
 */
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

    if (code === charCode.slash)
      return {
        tokens,
        stop: { at: index, what: 'a regular expression or a division' },
      };

    if (code === charCode.backtick) {
      const end = skipTemplate(source, index);

      if (end === -1)
        return {
          tokens,
          stop: {
            at: index,
            what: 'a template literal that never ends or whose substitution holds a quote or a slash',
          },
        };

      tokens.push({ kind: 'template', text: '', escaped: false, at: index });
      index = end;
      continue;
    }

    if (isQuote(code)) {
      const { text, escaped, end } = readString(source, index);

      if (end === -1)
        return {
          tokens,
          stop: { at: index, what: 'a string that never ends' },
        };

      tokens.push({ kind: 'string', text, escaped, at: index });
      index = end;
      continue;
    }

    if (!isWordCharacter(code)) {
      tokens.push({
        kind: 'mark',
        text: source.charAt(index),
        escaped: false,
        at: index,
      });
      index++;
      continue;
    }

    let end = index + 1;

    while (end < source.length && isWordCharacter(source.charCodeAt(end)))
      end++;

    tokens.push({
      kind: 'word',
      text: source.slice(index, end),
      escaped: false,
      at: index,
    });
    index = end;
  }

  return { tokens, stop: undefined };
};

const lineAt = (source, at) => {
  let line = 1;

  for (let index = 0; index < at; index++)
    if (source.charCodeAt(index) === charCode.newLine) line++;

  return line;
};

const cannotReadPast = (source, { at, what }) =>
  new Error(
    `The judge cannot read ${typesName} past line ${lineAt(source, at)}, where ${what} may start: it reads the whole file, which must declare ErrorCode once, as ${form}`
  );

const cannotRead = (source, token) => {
  const line = lineAt(source, token === undefined ? source.length : token.at);

  return new Error(
    `The judge cannot read the ErrorCode type in ${typesName} at line ${line}: it reads only ${form}`
  );
};

/** The index of each token that declares something named `ErrorCode`, with the depth of braces it stands at. */
const declarationsOf = (tokens) => {
  const declarations = [];
  let depth = 0;

  for (const [index, token] of tokens.entries()) {
    if (token.kind === 'mark' && token.text === '{') depth++;
    if (token.kind === 'mark' && token.text === '}') depth--;
    if (
      token.kind === 'word' &&
      declarationWords.includes(token.text) &&
      tokens[index + 1]?.kind === 'word' &&
      tokens[index + 1].text === 'ErrorCode'
    )
      declarations.push({ index, depth });
  }

  return declarations;
};

/** Reads the codes that the top-level `export type ErrorCode` of the package lists, or throws an error that says where the reader stopped and what it reads. */
export const readDeclaredCodes = async () => {
  const source = await readFile(typesFile, 'utf8');
  const { tokens, stop } = tokensOf(source);

  if (stop !== undefined) throw cannotReadPast(source, stop);

  const declarations = declarationsOf(tokens);

  if (declarations.length === 0)
    throw new Error(
      `${typesName} declares no ErrorCode type: point the judge at the type that lists the codes of the package`
    );
  if (declarations.length > 1)
    throw new Error(
      `The judge cannot read ${typesName}, which declares ErrorCode ${declarations.length} times, at lines ${declarations.map(({ index }) => lineAt(source, tokens[index].at)).join(', ')}: it reads ${form}, declared once`
    );

  const [{ index: start, depth }] = declarations;

  const exported =
    tokens[start - 1]?.text === 'export' ||
    (tokens[start - 1]?.text === 'declare' &&
      tokens[start - 2]?.text === 'export');

  if (depth !== 0 || tokens[start].text !== 'type' || !exported)
    throw cannotRead(source, tokens[start]);
  if (tokens[start + 2]?.text !== '=')
    throw cannotRead(source, tokens[start + 2]);

  const codes = [];

  for (
    let index = tokens[start + 3]?.text === '|' ? start + 4 : start + 3;
    ;
    index += 2
  ) {
    const member = tokens[index];
    const next = tokens[index + 1];

    if (member?.kind !== 'string' || member.escaped)
      throw cannotRead(source, member);

    codes.push(member.text);

    if (next?.text === ';') return codes;
    if (next?.text !== '|') throw cannotRead(source, next);
  }
};
