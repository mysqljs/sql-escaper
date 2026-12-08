import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';
import { environmentWith, runCommand, runOrThrow } from './commands.js';

/** The address compose.yaml publishes the server on. */
export const address = { host: '127.0.0.1', port: 3316 };
const service = 'mysql';
const readinessTimeout = 180_000;
const retryInterval = 1000;
const addressFile = fileURLToPath(new URL('compose.yaml', import.meta.url));
const dockerEnvironment = environmentWith({ COMPOSE_PROGRESS: 'quiet' });

/** MySQL2's own Compose file defines the server, and compose.yaml only moves it to an address of its own. */
const composeArguments = (clone) => [
  'compose',
  '--project-name=sql-escaper-mysql2',
  `--file=${join(clone, 'test', 'docker-compose.yml')}`,
  `--file=${addressFile}`,
];

const readVersion = async () => {
  const connection = await createConnection({ ...address, user: 'root' });

  try {
    const [[[version]]] = await connection.query({
      sql: 'SELECT VERSION()',
      rowsAsArray: true,
    });

    return version;
  } finally {
    connection.destroy();
  }
};

/** Resolves with the version of the server once it answers on its address. */
export const waitForServer = async (clone) => {
  const deadline = Date.now() + readinessTimeout;
  let lastError;

  while (Date.now() < deadline) {
    try {
      return await readVersion();
    } catch (error) {
      lastError = error;
    }

    await delay(retryInterval);
  }

  const { output } = await runCommand(
    'docker',
    [...composeArguments(clone), 'logs', service],
    { cwd: clone, env: dockerEnvironment }
  );

  throw new Error(
    `MySQL2's server accepted no connection on ${address.host}:${address.port} within ${readinessTimeout / 1000} seconds. Its logs:\n${output}`,
    { cause: lastError }
  );
};

export const removeServer = (clone) =>
  runOrThrow(
    "remove MySQL2's server",
    'docker',
    [...composeArguments(clone), 'down', '--volumes'],
    { cwd: clone, env: dockerEnvironment, cleanup: true }
  );

/** Starts the server MySQL2's Compose file defines, after removing one an interrupted run left. */
export const startServer = async (clone) => {
  await removeServer(clone);
  await runOrThrow(
    "start MySQL2's server",
    'docker',
    [...composeArguments(clone), 'up', '--detach', service],
    { cwd: clone, env: dockerEnvironment }
  );
};
