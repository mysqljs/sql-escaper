import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { docker } from '@pokujs/docker';
import { host, servers } from './servers.js';

const project = docker.compose({
  file: fileURLToPath(new URL('compose.yaml', import.meta.url)),
  verbose: true,
});

let lastCommand = Promise.resolve(true);
let removal = null;

const run = async (command, purpose) => {
  lastCommand = command();

  if (!(await lastCommand))
    throw new Error(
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

  await run(() => project.up(), 'start the servers');
};
