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

/** Runs a command without a shell and resolves with its exit code and its output, standard error included. */
export const runCommand = (command, commandArguments, { cwd, env }) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, commandArguments, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];

    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.once('error', reject);
    child.once('close', (code) =>
      resolve({ code, output: Buffer.concat(chunks).toString() })
    );
  });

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
