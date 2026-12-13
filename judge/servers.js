import { setTimeout as delay } from 'node:timers/promises';
import { createConnection } from 'mysql2/promise';

export const host = '127.0.0.1';
const readinessTimeout = 180_000;
const retryInterval = 2000;
const queryTimeout = 5000;
export const servers = [
  { name: 'MySQL 5.7', port: 3357 },
  { name: 'MySQL 8.0', port: 3380 },
  { name: 'MySQL 8.4', port: 3384, readsDollarQuotedText: true },
  { name: 'MySQL 9.7', port: 3390, readsDollarQuotedText: true },
  { name: 'MariaDB 10.6', port: 3406 },
  { name: 'MariaDB 11.8', port: 3418 },
  { name: 'MariaDB 12.3', port: 3423 },
  { name: 'MariaDB 13.0', port: 3430 },
];

/** A server that did not start, accept a connection, or answer, which the state and logs of its container explain. */
export class ServerFailure extends Error {}

const connect = async ({ name, port }, deadline) => {
  let lastError;

  while (Date.now() < deadline) {
    try {
      return await createConnection({ host, port, user: 'root' });
    } catch (error) {
      lastError = error;
    }

    await delay(retryInterval);
  }

  throw new ServerFailure(
    `${name} accepted no connection on ${host}:${port} within ${readinessTimeout / 1000} seconds`,
    { cause: lastError }
  );
};

/** Runs a query of the judge's own, which prepares a session or a batch, or reads what a server stored: a server that rejects it fails the judge, with the logs of its container, and never counts as a rejected query. */
export const runJudgeQuery = async ({ name, connection }, query) => {
  try {
    return await connection.query(query);
  } catch (error) {
    throw new ServerFailure(
      `${name} failed a query of the judge, ${JSON.stringify(typeof query === 'string' ? query : query.sql)}: ${error.message}`,
      { cause: error }
    );
  }
};

const openSession = async (server, deadline, sqlModes) => {
  const session = {
    name: server.name,
    version: undefined,
    connection: await connect(server, deadline),
  };

  if (sqlModes.length > 0)
    await runJudgeQuery(
      session,
      `SET SESSION sql_mode = CONCAT(@@SESSION.sql_mode, ',${sqlModes.join(',')}')`
    );

  const [[[version]]] = await runJudgeQuery(session, {
    sql: 'SELECT VERSION()',
    rowsAsArray: true,
  });

  session.version = version;

  return session;
};

/** Opens a session on each server, with the SQL modes given added to the session's own. */
export const openSessions = (sqlModes, chosen = servers) => {
  const deadline = Date.now() + readinessTimeout;

  return Promise.all(
    chosen.map((server) => openSession(server, deadline, sqlModes))
  );
};

export const closeSessions = (sessions) => {
  for (const { connection } of sessions) connection.destroy();
};

const isRejectedQuery = (error) =>
  typeof error.sqlState === 'string' && error.fatal !== true;

/** Runs a formatted query, and returns its result, or null when the server rejects it. */
export const runFormattedQuery = async ({ name, connection }, query) => {
  try {
    return await connection.query(query);
  } catch (error) {
    if (isRejectedQuery(error)) return null;

    throw new ServerFailure(`${name} stopped answering: ${error.message}`, {
      cause: error,
    });
  }
};

/** The first row and the fields of what a formatted query returns, or null when the server rejects it. */
export const resultOf = async (session, sql) => {
  const result = await runFormattedQuery(session, {
    sql,
    rowsAsArray: true,
    timeout: queryTimeout,
  });

  if (result === null) return null;

  const [rows, fields = []] = result;

  return { row: Array.isArray(rows[0]) ? rows[0] : [], fields };
};
