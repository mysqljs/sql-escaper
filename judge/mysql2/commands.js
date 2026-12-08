import { spawn } from 'node:child_process';
import process from 'node:process';

/** The variables a command keeps from the caller's environment: Docker reads which daemon to reach from the last two, when the machine sets them. */
const keptVariables = ['PATH', 'HOME', 'DOCKER_HOST', 'DOCKER_CONTEXT'];

/** Returns only the variables a command needs, so no credential in the caller's environment reaches MySQL2's code or its Compose file. */
export const environmentWith = (variables) => ({
  ...Object.fromEntries(
    keptVariables
      // biome-ignore lint/style/noProcessEnv: each command keeps only these variables of the caller's environment
      .map((name) => [name, process.env[name]])
      .filter(([, value]) => value !== undefined)
  ),
  ...variables,
});

/** Each running command, with a promise that settles once it ends. */
const running = new Map();

/** Runs a command without a shell, in a process group of its own, and resolves with its exit code and its output, standard error included. Stopping the check stops it, unless it is a cleanup, which runs to its end. */
export const runCommand = (
  command,
  commandArguments,
  { cwd, env, cleanup = false }
) => {
  const child = spawn(command, commandArguments, {
    cwd,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const chunks = [];
  const ended = new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.once('error', reject);
    child.once('close', (code) =>
      resolve({ code, output: Buffer.concat(chunks).toString() })
    );
  }).finally(() => running.delete(child));

  if (!cleanup)
    running.set(
      child,
      ended.catch(() => undefined)
    );

  return ended;
};

const stopGroup = (child) => {
  if (child.pid === undefined) return;

  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
};

/** Stops each running command with every process it started, and resolves once they have ended. */
export const stopCommands = () => {
  const endings = Array.from(running.values());

  for (const child of running.keys()) stopGroup(child);

  return Promise.all(endings);
};

/** Runs a command and throws with its output when it fails. */
export const runOrThrow = async (
  purpose,
  command,
  commandArguments,
  options
) => {
  const { code, output } = await runCommand(command, commandArguments, options);

  if (code !== 0)
    throw new Error(
      `Could not ${purpose}: \`${command} ${commandArguments.join(' ')}\` exited with ${code}:\n${output}`
    );

  return output;
};
