import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { host, servers } from './servers.js';

const composeFile = fileURLToPath(new URL('compose.yaml', import.meta.url));
const removeArguments = ['down', '--volumes', '--remove-orphans'];
const startArguments = ['up', '--detach', '--wait'];

let running = null;
let removal = null;

const compose = (commandArguments) =>
  new Promise((resolve, reject) => {
    const command = `docker compose ${commandArguments[0]}`;
    // A process group of its own keeps a terminal's Ctrl+C from cutting the removal short.
    const child = spawn(
      'docker',
      ['compose', '--file', composeFile, ...commandArguments],
      { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }
    );

    running = child;
    child.once('error', (error) => {
      reject(
        new Error(
          `${command} could not run (${error.message}): install Docker with Compose`,
          { cause: error }
        )
      );
    });
    child.once('close', (code, signal) => {
      running = null;

      if (code === 0) resolve();
      else
        reject(
          new Error(`${command} failed with ${signal ?? `exit code ${code}`}`)
        );
    });
  });

const interrupt = async () => {
  const child = running;

  if (child === null) return;

  const closed = new Promise((resolve) => {
    child.once('close', resolve);
  });

  child.kill('SIGTERM');
  await closed;
};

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
  removal ??= interrupt().then(() => compose(removeArguments));

  return removal;
};

export const startServers = async () => {
  await compose(removeArguments);
  await checkPorts();

  if (removal !== null)
    throw new Error('The judge stopped before it started the servers');

  await compose(startArguments);
};
