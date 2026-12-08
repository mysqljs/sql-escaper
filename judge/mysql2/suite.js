import {
  access,
  copyFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { environmentWith, runCommand, runOrThrow } from './commands.js';

const repository = 'https://github.com/sidorares/node-mysql2.git';
const registry = 'https://registry.npmjs.org';
const registryTimeout = 30_000;
const installedPackage = fileURLToPath(
  new URL('../node_modules/mysql2', import.meta.url)
);
const adapter = fileURLToPath(new URL('adapter', import.meta.url));
const pokuConfig = fileURLToPath(new URL('poku.config.cjs', import.meta.url));
const commonJsBuild = new URL('../../lib/index.js', import.meta.url);
const swappedCopy = join('node_modules', 'sql-escaper');
const releaseVersion = /^\d+\.\d+\.\d+$/;
const commitHash = /^[\da-f]{40}$/;
const gitEnvironment = environmentWith({ GIT_TERMINAL_PROMPT: '0' });

const checkBuild = async () => {
  try {
    await access(commonJsBuild);
  } catch (error) {
    throw new Error(
      'The adapter loads the CommonJS build of 2.x, which is missing: build it with `bun --bun run build:cjs`',
      { cause: error }
    );
  }
};

const readInstalledVersion = async () => {
  const { version } = JSON.parse(
    await readFile(join(installedPackage, 'package.json'), 'utf8')
  );

  if (typeof version !== 'string' || !releaseVersion.test(version))
    throw new Error(
      `judge/node_modules/mysql2 holds version ${JSON.stringify(version)}, which names no release of MySQL2: reinstall it with \`bun ci\` in judge`
    );

  return version;
};

const filterAsync = async (items, predicate) => {
  const verdicts = await Promise.all(items.map(predicate));

  return items.filter((_item, index) => verdicts[index]);
};

const isChanged = async (published, cloned) => {
  const [publishedBytes, clonedBytes] = await Promise.all([
    readFile(published),
    readFile(cloned).catch(() => null),
  ]);

  return clonedBytes === null || !publishedBytes.equals(clonedBytes);
};

/** Returns each file of the package the lockfile pins whose copy in the clone is missing or holds other bytes. */
const findChangedFiles = async (clone) => {
  const entries = await readdir(installedPackage, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      relative(installedPackage, join(entry.parentPath, entry.name))
    );

  return filterAsync(files, (file) =>
    isChanged(join(installedPackage, file), join(clone, file))
  );
};

const fetchPublished = async (version) => {
  try {
    return await fetch(`${registry}/mysql2/${version}`, {
      signal: AbortSignal.timeout(registryTimeout),
    });
  } catch (error) {
    throw new Error(
      `The check needs the npm registry to confirm the commit of MySQL2 ${version}, and could not reach ${registry} within ${registryTimeout / 1000} seconds: ${error.message}`,
      { cause: error }
    );
  }
};

const readPublishedCommit = async (version) => {
  const response = await fetchPublished(version);

  if (!response.ok)
    throw new Error(
      `The npm registry answered ${response.status} when asked for MySQL2 ${version}, so the check cannot read the commit of the release`
    );

  const { gitHead } = await response.json();

  if (typeof gitHead !== 'string' || !commitHash.test(gitHead))
    throw new Error(
      `npm records no commit for MySQL2 ${version}, so the check cannot confirm that the tag v${version} holds the release it tests`
    );

  return gitHead;
};

/** Clones the tag of the release, and stops unless it is the commit npm records for it and holds the files of the package the lockfile pins. */
const cloneRelease = async (version, clone) => {
  const publishedCommit = await readPublishedCommit(version);

  await runOrThrow(
    `clone MySQL2 ${version}`,
    'git',
    [
      'clone',
      '--quiet',
      '--depth=1',
      `--branch=v${version}`,
      '--config=advice.detachedHead=false',
      repository,
      clone,
    ],
    { cwd: dirname(clone), env: gitEnvironment }
  );

  const clonedCommit = await runOrThrow(
    'read the commit of the clone',
    'git',
    ['rev-parse', 'HEAD'],
    { cwd: clone, env: gitEnvironment }
  ).then((output) => output.trim());

  if (clonedCommit !== publishedCommit)
    throw new Error(
      `The tag v${version} of MySQL2 points at commit ${clonedCommit}, and npm records ${publishedCommit} for the release: the suite would test other code than the release`
    );

  const changedFiles = await findChangedFiles(clone);

  if (changedFiles.length > 0)
    throw new Error(
      `The tag v${version} of MySQL2 differs from the package the lockfile pins, in ${changedFiles.join(', ')}: the suite would test other code than the release`
    );
};

const holdsSqlEscaper = (directory) =>
  readFile(join(directory, 'package.json'), 'utf8')
    .then((text) => JSON.parse(text).name === 'sql-escaper')
    .catch(() => false);

/** Returns, relative to the clone, each directory that holds a package named sql-escaper. */
const findCopies = async (clone) => {
  const entries = await readdir(join(clone, 'node_modules'), {
    recursive: true,
    withFileTypes: true,
  });
  const packages = entries
    .filter((entry) => entry.isFile() && entry.name === 'package.json')
    .map((entry) => entry.parentPath);
  const copies = await filterAsync(packages, holdsSqlEscaper);

  return copies.map((directory) => relative(clone, directory));
};

const swapSqlEscaper = async (clone) => {
  try {
    await access(join(clone, swappedCopy, 'package.json'));
  } catch (error) {
    throw new Error(
      'MySQL2 installed no sql-escaper, so the adapter would replace nothing: check how this version of MySQL2 escapes values',
      { cause: error }
    );
  }

  await rm(join(clone, swappedCopy), { recursive: true });
  await symlink(adapter, join(clone, swappedCopy), 'dir');
};

/** Stops unless Node.js loads the adapter when MySQL2 asks for sql-escaper, and no other copy of sql-escaper is installed in the clone. */
const checkAdapterLoads = async (clone, env) => {
  const [resolved, adapterDirectory, copies] = await Promise.all([
    runOrThrow(
      'tell which sql-escaper MySQL2 loads',
      'node',
      ['--print', "require.resolve('sql-escaper')"],
      { cwd: clone, env }
    ).then((output) => output.trim()),
    realpath(adapter),
    findCopies(clone),
  ]);

  if (dirname(resolved) !== adapterDirectory)
    throw new Error(
      `MySQL2 loads sql-escaper from ${resolved}, not from the adapter: the suites would not run on 2.x`
    );

  const otherCopies = await filterAsync(
    copies,
    async (directory) =>
      (await realpath(join(clone, directory))) !== adapterDirectory
  );

  if (otherCopies.length > 0)
    throw new Error(
      `MySQL2 installed other copies of sql-escaper, in ${otherCopies.join(', ')}: the suites could load 1.x instead of the adapter`
    );
};

/** Clones MySQL2 at the release judge/node_modules holds, checks that the clone is that release, installs its dependencies, swaps its sql-escaper for the adapter, and adds the check's Poku configuration. */
export const prepareSuite = async (workDirectory) => {
  await checkBuild();

  const version = await readInstalledVersion();
  const clone = join(workDirectory, 'mysql2');
  const temporary = join(workDirectory, 'tmp');
  const userConfig = join(workDirectory, 'npmrc');

  await mkdir(temporary);
  await writeFile(userConfig, '');
  await cloneRelease(version, clone);

  const npmEnvironment = environmentWith({
    npm_config_cache: join(workDirectory, 'npm-cache'),
    npm_config_userconfig: userConfig,
    TMPDIR: temporary,
  });

  await runOrThrow(
    'install the dependencies of MySQL2',
    'npm',
    ['ci', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: clone, env: npmEnvironment }
  );
  await swapSqlEscaper(clone);
  await checkAdapterLoads(clone, npmEnvironment);
  await copyFile(pokuConfig, join(clone, basename(pokuConfig)));

  return {
    version,
    clone,
    npmEnvironment,
    resultsFile: join(workDirectory, 'results.json'),
  };
};

/** Runs MySQL2's unit, integration, and global suites with its own configuration, whose reporters the check's configuration wraps to record the result of each test file, against the server at the given address. */
export const runSuite = (
  { clone, npmEnvironment, resultsFile },
  { host, port }
) =>
  runCommand('npm', ['test', '--', `--config=${basename(pokuConfig)}`], {
    cwd: clone,
    env: {
      ...npmEnvironment,
      CI: '1',
      MYSQL_HOST: host,
      MYSQL_PORT: String(port),
      MYSQL_USER: 'root',
      MYSQL_DATABASE: 'test',
      SQL_ESCAPER_RESULTS_FILE: resultsFile,
    },
  });
