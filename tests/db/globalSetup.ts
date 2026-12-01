import pg from "pg";
import { migrate } from "../../scripts/migrate-lib";

/** Creates the test database if needed and applies migrations. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/docsentry_test";
  const u = new URL(url);
  const name = u.pathname.slice(1);
  u.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: u.toString() });
  await admin.connect();
  const exists = await admin.query("select 1 from pg_database where datname = $1", [name]);
  if (!exists.rowCount) await admin.query(`create database "${name.replace(/"/g, "")}"`);
  await admin.end();
  await migrate(url, () => {});
}
