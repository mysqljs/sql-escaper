import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const colors = /\u001b\[[\d;]*m/g;
const colorCode = /\u001b\[([\d;]*)m/g;
const fileVerdict = /^ (PASS|FAIL) {2}(\S+)$/gm;
const totals = /PASS › (\d+) +FAIL › (\d+)/;
const failedFilesHeading = 'test file(s) failed:';
/** Poku ends the output of the failed files with a line of these. */
const failedFilesEnd = '\u2500'.repeat(10);
const failedFileHeading = /^\d+\) (\S+)$/;
/** Poku colors the end of a failed test or group, and a failed assertion, in this red. */
const failedColor = '\u001b[91m\u001b[1m';
const reset = '\u001b[0m';
const failedTestOrGroup = /\u001b\[91m\u001b\[1m(● [^\u001b]*)\u001b\[0m/g;
const assertionLabel = /^\s*\u001b\[2m\s*([^\u001b\s][^\u001b]*):\u001b\[0m$/;
const assertionValue =
  /^\s*\u001b\[(?:91|32)m\u001b\[1m([^\u001b]*)\u001b\[0m$/;
const assertionDetail = /^\s*\u001b\[2m[^\u001b]*\u001b\[0m /;
const pokuMark = /^[✔✘●◌◯] /;
const stackFrame = /^\s*at /;
const propertiesEnd = /^\s*\}$/;
const codeProperty = /^\s*code: '([^']*)',?$/;
const processId = /\(node:\d+\)/g;
const trailingSlash = /\/$/;
const pathNameCharacter = /^[\w.-]/;
const repository = fileURLToPath(new URL('../..', import.meta.url));

/** Reads each assertion Poku reports as failed, with each value it prints for it, such as the actual and the expected one. */
const readAssertions = (lines) => {
  const assertions = [];
  let reading = 'nothing';

  for (const line of lines) {
    const assertion = assertions.at(-1);

    if (reading === 'title') {
      const end = line.indexOf(reset);

      assertion.title += `\n${end === -1 ? line : line.slice(0, end)}`;
      reading = end === -1 ? 'title' : 'values';
      continue;
    }

    const start = line.indexOf(`${failedColor}✘ `);

    if (start !== -1) {
      const text = line.slice(start + failedColor.length);
      const end = text.indexOf(reset);

      assertions.push({
        title: end === -1 ? text : text.slice(0, end),
        values: [],
      });
      reading = end === -1 ? 'title' : 'values';
      continue;
    }

    if (reading !== 'values') continue;

    const label = line.match(assertionLabel)?.[1];

    if (label !== undefined) {
      assertion.values.push({ label, valueLines: [] });
      continue;
    }

    const value = line.match(assertionValue)?.[1];

    if (
      value !== undefined &&
      assertion.values.length > 0 &&
      !pokuMark.test(value)
    ) {
      assertion.values.at(-1).valueLines.push(value);
      continue;
    }

    if (!assertionDetail.test(line)) reading = 'nothing';
  }

  return assertions.map(({ title, values }) =>
    [
      title,
      ...values.map(
        ({ label, valueLines }) => `${label}: ${valueLines.join('\n')}`
      ),
    ].join('\n')
  );
};

/** Returns the lines of a failed file's output that Poku prints as the file wrote them, without colors of its own. */
const uncoloredLines = (lines) => {
  const kept = [];
  let open = false;

  for (const line of lines) {
    const codes = Array.from(line.matchAll(colorCode), (match) => match[1]);

    if (codes.length === 0 && !open && line.trim() !== '') kept.push(line);
    if (codes.length > 0) open = codes.at(-1) !== '0';
  }

  return kept;
};

const withCode = ({ text, code }) => {
  if (code === undefined || text.includes(`[${code}]`)) return text;

  const separator = text.indexOf(': ');

  return separator === -1
    ? `${text} [${code}]`
    : `${text.slice(0, separator)} [${code}]${text.slice(separator)}`;
};

/** Splits what a failed file wrote into one text per error its tests threw: the lines before its stack, with the code it holds, as Node.js writes an error with a `code` of its own. */
const readErrors = (lines) => {
  const errors = [];
  let inStack = false;
  let inProperties = false;

  for (const line of lines) {
    const error = errors.at(-1);

    if (inProperties) {
      inProperties = !propertiesEnd.test(line);
      error.code = line.match(codeProperty)?.[1] ?? error.code;
      continue;
    }

    if (stackFrame.test(line)) {
      inStack = true;
      inProperties = line.endsWith('{');
      continue;
    }

    if (inStack || error === undefined) {
      errors.push({ text: line.trim(), code: undefined });
      inStack = false;
      continue;
    }

    error.text += `\n${line.trim()}`;
  }

  return errors.map(withCode);
};

const failuresIn = (lines) => [
  ...Array.from(
    lines.join('\n').matchAll(failedTestOrGroup),
    (match) => match[1]
  ),
  ...readAssertions(lines),
  ...readErrors(uncoloredLines(lines)),
];

/** Replaces each place the text names the path, and not a longer name that starts with it. */
const replacePath = (text, path, placeholder) =>
  text
    .split(path)
    .reduce(
      (result, part) =>
        `${result}${pathNameCharacter.test(part) ? path : placeholder}${part}`
    );

/** Returns a function that replaces what depends on the run or the machine, a process ID and the absolute path of the repository or the work folder, so a failure reads the same everywhere. */
const createNormalizer = async (workDirectory) => {
  const replacements = await Promise.all(
    [
      [repository, '<repository>'],
      [workDirectory, '<work folder>'],
    ].flatMap(([path, placeholder]) => [
      [path, placeholder],
      realpath(path)
        .catch(() => path)
        .then((real) => [real, placeholder]),
    ])
  );
  const longestFirst = replacements
    .map(([path, placeholder]) => [
      path.replace(trailingSlash, ''),
      placeholder,
    ])
    .sort(([left], [right]) => right.length - left.length);

  return (text) =>
    longestFirst.reduce(
      (normalized, [path, placeholder]) =>
        replacePath(normalized, path, placeholder),
      text.replace(processId, '(node:PID)')
    );
};

/** Reads, for each failed test file, the tests and groups Poku reports as failed, each failed assertion with the values Poku prints for it, and every error its tests threw. */
const readFailures = (output, normalize) => {
  const start = output.indexOf(failedFilesHeading);
  const end = output.indexOf(failedFilesEnd, start);
  const lines =
    start === -1
      ? []
      : output.slice(start, end === -1 ? output.length : end).split('\n');
  const headings = lines.flatMap((line, index) => {
    const match = line.replace(colors, '').match(failedFileHeading);

    return match === null ? [] : [{ path: match[1], index }];
  });

  return new Map(
    headings.map(({ path, index }, position) => [
      path,
      failuresIn(
        lines.slice(index + 1, headings[position + 1]?.index ?? lines.length)
      )
        .map(normalize)
        .sort((left, right) => left.localeCompare(right)),
    ])
  );
};

/** Reads the verdict of each test file and the failures of each failed one from Poku's compact report, or returns `undefined` when the verdicts it finds disagree with the totals it prints. */
export const readResults = async (output, workDirectory) => {
  const text = output.replace(colors, '');
  const verdicts = Array.from(text.matchAll(fileVerdict), (match) => ({
    passed: match[1] === 'PASS',
    path: match[2],
  }));
  const passed = new Set(
    verdicts.filter((verdict) => verdict.passed).map(({ path }) => path)
  );
  const failed = new Set(
    verdicts.filter((verdict) => !verdict.passed).map(({ path }) => path)
  );
  const printed = text.match(totals);

  if (
    printed === null ||
    Number(printed[1]) !== passed.size ||
    Number(printed[2]) !== failed.size
  )
    return;

  return {
    passed,
    failed,
    failures: readFailures(output, await createNormalizer(workDirectory)),
  };
};
