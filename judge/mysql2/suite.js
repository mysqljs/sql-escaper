import {
  access,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
} from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { environmentWith, runCommand, runOrThrow } from './commands.js';

const repository = 'https://github.com/sidorares/node-mysql2.git';
const installedPackage = fileURLToPath(
  new URL('../node_modules/mysql2', import.meta.url)
);
const adapter = fileURLToPath(new URL('adapter', import.meta.url));
const commonJsBuild = new URL('../../lib/index.js', import.meta.url);
const releaseVersion = /^\d+\.\d+\.\d+$/;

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

const isSameFile = async (published, cloned) => {
  const [publishedBytes, clonedBytes] = await Promise.all([
    readFile(published),
    readFile(cloned).catch(() => null),
  ]);

  return clonedBytes !== null && publishedBytes.equals(clonedBytes);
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
  const verdicts = await Promise.all(
    files.map((file) =>
      isSameFile(join(installedPackage, file), join(clone, file))
    )
  );

  return files.filter((_file, index) => !verdicts[index]);
};

const swapSqlEscaper = async (clone) => {
  const installed = join(clone, 'node_modules', 'sql-escaper');

  try {
    await access(join(installed, 'package.json'));
  } catch (error) {
    throw new Error(
      'MySQL2 installed no sql-escaper, so the adapter would replace nothing: check how this version of MySQL2 escapes values',
      { cause: error }
    );
  }

  await rm(installed, { recursive: true });
  await symlink(adapter, installed, 'dir');
};

/** Clones MySQL2 at the release judge/node_modules holds, checks that the clone holds that package, installs its dependencies, and swaps its sql-escaper for the adapter. */
export const prepareSuite = async (workDirectory) => {
  await checkBuild();

  const version = await readInstalledVersion();
  const clone = join(workDirectory, 'mysql2');
  const temporary = join(workDirectory, 'tmp');

  await mkdir(temporary);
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
    {
      cwd: workDirectory,
      env: environmentWith({ GIT_TERMINAL_PROMPT: '0' }),
    }
  );

  const changedFiles = await findChangedFiles(clone);

  if (changedFiles.length > 0)
    throw new Error(
      `The tag v${version} of MySQL2 differs from the package the lockfile pins, in ${changedFiles.join(', ')}: the suite would test other code than the release`
    );

  const npmEnvironment = environmentWith({
    npm_config_cache: join(workDirectory, 'npm-cache'),
    TMPDIR: temporary,
  });

  await runOrThrow(
    'install the dependencies of MySQL2',
    'npm',
    ['ci', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: clone, env: npmEnvironment }
  );
  await swapSqlEscaper(clone);

  return { version, clone, npmEnvironment };
};

/** Runs MySQL2's unit and integration suites with its own configuration, against the server at the given address. */
export const runSuite = ({ clone, npmEnvironment }, { host, port }) =>
  runCommand('npm', ['test'], {
    cwd: clone,
    env: {
      ...npmEnvironment,
      CI: '1',
      MYSQL_HOST: host,
      MYSQL_PORT: String(port),
      MYSQL_USER: 'root',
      MYSQL_DATABASE: 'test',
    },
  });
