import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

export const DEMO_ID = "public-demo";
export const DEMO_SLUG = "sip-and-play-demo";

export function openStore(
  connectionString = process.env.DATABASE_URL,
  options = {},
) {
  if (!connectionString)
    throw new Error("DATABASE_URL is required. See docs/deployment.md.");
  const context = new AsyncLocalStorage();
  const pool = new pg.Pool({
    connectionString,
    types: {
      getTypeParser(oid, format) {
        if (oid !== 20) return pg.types.getTypeParser(oid, format);
        return (value) => {
          const number = Number(value);
          if (!Number.isSafeInteger(number))
            throw new Error("Database integer exceeds the safe numeric range");
          return number;
        };
      },
    },
    max: 5,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    query_timeout: 20000,
    ...options,
  });
  pool.on("error", (error) =>
    console.error("PostgreSQL pool error:", error.code || "unknown"),
  );
  const query = (sql, params = []) =>
    (context.getStore() || pool).query(sql, params);
  const db = {
    pool,
    query,
    prepare(sql) {
      return {
        async get(...params) {
          return (await query(sql, params)).rows[0];
        },
        async all(...params) {
          return (await query(sql, params)).rows;
        },
        async run(...params) {
          const result = await query(sql, params);
          return {
            changes: result.rowCount,
            lastInsertRowid: result.rows[0]?.id,
          };
        },
      };
    },
    exec: (sql) => query(sql),
    async transaction(work) {
      if (context.getStore()) return work();
      const client = await pool.connect();
      let releaseError;
      try {
        await client.query("BEGIN");
        // Transaction-local settings work with Neon's transaction pooler.
        await client.query("SET LOCAL statement_timeout = '15s'");
        const result = await context.run(client, work);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          releaseError = rollbackError;
        }
        throw error;
      } finally {
        client.release(releaseError);
      }
    },
    async lock(key) {
      if (!context.getStore()) throw new Error("Locks require a transaction");
      await query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        key,
      ]);
    },
    close: () => pool.end(),
  };
  return db;
}

// A mutation's success response must wait until its transaction commits.
export function atomicRoute(db, handler, keys = () => []) {
  return async (req, res) => {
    let body;
    let status = 200;
    const headers = [];
    const reply = {
      status(code) {
        status = code;
        return reply;
      },
      append(...args) {
        headers.push(args);
        return reply;
      },
      json(value) {
        body = value;
        return reply;
      },
    };
    await db.transaction(async () => {
      for (const key of [...new Set(await keys(req))].sort())
        await db.lock(key);
      if (req.user) {
        const user = await db
          .prepare(
            "SELECT users.*, sessions.authenticated_at, sessions.token AS session_token FROM users JOIN sessions ON sessions.user_id = users.id WHERE sessions.token = $1 AND sessions.expires > $2 AND users.status = 'active'",
          )
          .get(req.user.session_token, Date.now());
        if (!user)
          throw Object.assign(new Error("Please sign in again."), {
            status: 401,
          });
        if (req.user.role === "operator" && user.role !== "operator")
          throw Object.assign(new Error("Operator access is required."), {
            status: 403,
          });
        req.user = user;
      }
      await handler(req, reply);
    });
    for (const args of headers) res.append(...args);
    res.status(status).json(body);
  };
}

export async function pruneDemoAttempts(db) {
  await db
    .prepare("DELETE FROM event_access_sessions WHERE expires <= $1")
    .run(Date.now());
  await db
    .prepare(
      "DELETE FROM attempts WHERE event_id = $1 AND created <= CURRENT_TIMESTAMP - INTERVAL '24 hours'",
    )
    .run(DEMO_ID);
  await db
    .prepare("DELETE FROM auth_challenges WHERE expires <= $1")
    .run(Date.now());
  await db.prepare("DELETE FROM sessions WHERE expires <= $1").run(Date.now());
  await db
    .prepare("DELETE FROM rate_limits WHERE expires <= $1")
    .run(Date.now());
  await db
    .prepare(
      "DELETE FROM attempts WHERE event_id IN (SELECT id FROM events WHERE status = 'closed' AND retention_days IS NOT NULL AND closed_at + retention_days::bigint * 86400000 <= $1)",
    )
    .run(Date.now());
}
