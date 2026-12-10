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

const openSession = async (server, deadline, noBackslashEscapes) => {
  const connection = await connect(server, deadline);

  if (noBackslashEscapes)
    await connection.query(
      "SET SESSION sql_mode = CONCAT(@@SESSION.sql_mode, ',NO_BACKSLASH_ESCAPES')"
    );

  const [[[version]]] = await connection.query({
    sql: 'SELECT VERSION()',
    rowsAsArray: true,
  });

  return { name: server.name, version, connection };
};

export const openSessions = (noBackslashEscapes, chosen = servers) => {
  const deadline = Date.now() + readinessTimeout;

  return Promise.all(
    chosen.map((server) => openSession(server, deadline, noBackslashEscapes))
  );
};

export const closeSessions = (sessions) => {
  for (const { connection } of sessions) connection.destroy();
};

export const isRejectedQuery = (error) =>
  typeof error.sqlState === 'string' && error.fatal !== true;

export const firstRowOf = async ({ name, connection }, sql) => {
  try {
    const [rows] = await connection.query({
      sql,
      rowsAsArray: true,
      timeout: queryTimeout,
    });

    return Array.isArray(rows[0]) ? rows[0] : [];
  } catch (error) {
    if (isRejectedQuery(error)) return null;

    throw new ServerFailure(`${name} stopped answering: ${error.message}`, {
      cause: error,
    });
  }
};
