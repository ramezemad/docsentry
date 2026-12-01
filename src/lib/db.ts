import pg from "pg";
import { config } from "./config";

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: config().DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 10_000,
    });
  }
  return pool;
}

export type Tx = pg.PoolClient;

async function inTransaction<T>(setup: (c: Tx) => Promise<void>, fn: (c: Tx) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await setup(client);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Runs `fn` as tenant `userId`. Inside the transaction the connection drops
 * to the restricted `docsentry_app` role and `app.user_id` is set, so
 * row-level security policies only expose that user's rows. Both settings
 * are transaction-local and vanish on commit or rollback, so a pooled
 * connection never leaks one tenant's identity to the next request.
 */
export function withUser<T>(userId: string, fn: (c: Tx) => Promise<T>): Promise<T> {
  return inTransaction(async (c) => {
    await c.query("set local role docsentry_app");
    await c.query("select set_config('app.user_id', $1, true)", [userId]);
  }, fn);
}

/** Runs `fn` with the owner role. Only for auth, rate limits and maintenance. */
export function withSystem<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
  return inTransaction(async () => {}, fn);
}

export async function closePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
