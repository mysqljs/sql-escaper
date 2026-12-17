import { setTimeout as delay } from 'node:timers/promises';
import { createConnection } from 'mysql2/promise';

export const host = '127.0.0.1';
const readinessTimeout = 180_000;
const retryInterval = 2000;
const queryTimeout = 5000;
export const servers = [
  { name: 'MySQL 5.7', family: 'MySQL', port: 3357 },
  { name: 'MySQL 8.0', family: 'MySQL', port: 3380 },
  {
    name: 'MySQL 8.4',
    family: 'MySQL',
    port: 3384,
    readsDollarQuotedText: true,
  },
  {
    name: 'MySQL 9.7',
    family: 'MySQL',
    port: 3390,
    readsDollarQuotedText: true,
  },
  { name: 'MariaDB 10.6', family: 'MariaDB', port: 3406 },
  { name: 'MariaDB 11.8', family: 'MariaDB', port: 3418 },
  { name: 'MariaDB 12.3', family: 'MariaDB', port: 3423 },
  { name: 'MariaDB 13.0', family: 'MariaDB', port: 3430 },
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

const prepareSession = async (session, sqlModes) => {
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
};

const openSession = async (server, deadline, sqlModes) => {
  const session = {
    name: server.name,
    family: server.family,
    version: undefined,
    connection: await connect(server, deadline),
  };

  try {
    await prepareSession(session, sqlModes);
  } catch (error) {
    session.connection.destroy();

    throw error;
  }

  return session;
};

export const closeSessions = (sessions) => {
  for (const { connection } of sessions) connection.destroy();
};

/** Opens a session on each server, with the SQL modes given added to the session's own, or closes every session it opened when one fails to open. */
export const openSessions = async (sqlModes, chosen = servers) => {
  const deadline = Date.now() + readinessTimeout;
  const opened = await Promise.allSettled(
    chosen.map((server) => openSession(server, deadline, sqlModes))
  );
  const failed = opened.find(({ status }) => status === 'rejected');

  if (failed === undefined) return opened.map(({ value }) => value);

  closeSessions(
    opened
      .filter(({ status }) => status === 'fulfilled')
      .map(({ value }) => value)
  );

  throw failed.reason;
};

// On both families, SQLSTATE class 08 is a lost connection and 70100 an interrupted query, as KILL gives with 1317 on MySQL and 1927 on MariaDB. These MySQL errors come with HY000 instead, and MariaDB gives their numbers to other errors or none: 3024 a query past max_execution_time, 3169 a killed session, and 4031 a session closed for inactivity.
const mySqlEndingErrnos = [3024, 3169, 4031];

const endsSession = (family, { sqlState, errno }) =>
  sqlState.startsWith('08') ||
  sqlState === '70100' ||
  (family === 'MySQL' && mySqlEndingErrnos.includes(errno));

/** Returns when the server rejected the query, and throws a `ServerFailure` for an error that ends the session or interrupts the query, which is no rejection. */
const expectRejection = ({ name, family }, error) => {
  if (typeof error.sqlState !== 'string' || error.fatal === true)
    throw new ServerFailure(`${name} stopped answering: ${error.message}`, {
      cause: error,
    });
  if (endsSession(family, error))
    throw new ServerFailure(
      `${name} ended the session or interrupted the query: ${error.message}`,
      { cause: error }
    );
};

/** Runs a formatted query, and returns its result, or null when the server rejects it: an error that ends the session or interrupts the query is no rejection, but a failure of the server. */
export const runFormattedQuery = async (
  { name, family, connection },
  query
) => {
  try {
    return await connection.query(query);
  } catch (error) {
    expectRejection({ name, family }, error);

    return null;
  }
};

// mysql2 takes a timeout for a query, but none for a prepare
const prepareWithin = async (connection, sql) => {
  let timer;
  const expiry = new Promise((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `the prepare got no answer within ${queryTimeout / 1000} seconds`
          )
        ),
      queryTimeout
    );
  });

  try {
    return await Promise.race([connection.prepare(sql), expiry]);
  } finally {
    clearTimeout(timer);
  }
};

/** Prepares a query on the server, which runs nothing, and returns how many parameters the server reads in it, or null when the server rejects it: a prepare that gets no answer in time is no rejection, but a failure of the server. */
export const countParameters = async ({ name, family, connection }, sql) => {
  let prepared;

  try {
    prepared = await prepareWithin(connection, sql);
  } catch (error) {
    expectRejection({ name, family }, error);

    return null;
  }

  // The count comes from the server's reply, and a statement prepared by hand stays open on the server, which limits how many are open, until it is closed
  const count = prepared.statement.parameterCount;

  await prepared.close();

  return count;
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
