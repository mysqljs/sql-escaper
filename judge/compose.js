import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { docker } from '@pokujs/docker';
import { host, ServerFailure, servers } from './servers.js';

const composeFile = fileURLToPath(new URL('compose.yaml', import.meta.url));
const project = docker.compose({ file: composeFile, verbose: true });

let lastCommand = Promise.resolve(true);
let removal = null;

if (!process.argv.includes('--verbose'))
  // biome-ignore lint/style/noProcessEnv: Docker Compose reads its progress mode from COMPOSE_PROGRESS, which its commands inherit
  process.env.COMPOSE_PROGRESS = 'quiet';

const run = async (command, purpose, Failure = Error) => {
  lastCommand = command();

  if (!(await lastCommand))
    throw new Failure(
      `Docker Compose could not ${purpose}: check that Docker with Compose is installed and running, and read Docker's output above`
    );
};

const remove = () => run(() => project.down(), 'remove the servers');

const isTaken = (port) =>
  new Promise((resolve, reject) => {
    const probe = createServer();

    probe.once('error', (error) => {
      if (error.code === 'EADDRINUSE') resolve(true);
      else reject(error);
    });
    probe.listen({ host, port }, () => {
      probe.close(() => resolve(false));
    });
  });

const checkPorts = async () => {
  for (const { name, port } of servers)
    if (await isTaken(port))
      throw new Error(
        `${name} needs ${host}:${port}, but another program is already listening there: stop it, then run the judge again`
      );
};

export const removeServers = () => {
  removal ??= lastCommand.then(remove);

  return removal;
};

export const startServers = async () => {
  await remove();
  await checkPorts();

  if (removal !== null)
    throw new Error('The judge stopped before it started the servers');

  await run(() => project.up(), 'start the servers', ServerFailure);
};

const printCompose = (...commandArguments) =>
  new Promise((resolve) => {
    const child = spawn(
      'docker',
      ['compose', '--file', composeFile, ...commandArguments],
      { stdio: ['ignore', 'inherit', 'inherit'] }
    );

    child.once('error', (error) => {
      console.error(error.message);
      resolve();
    });
    child.once('close', resolve);
  });

export const printContainers = async () => {
  console.log(
    '\nThe containers of the servers and their logs, before the judge removes them:'
  );

  await printCompose('ps', '--all');
  await printCompose('logs');
};
