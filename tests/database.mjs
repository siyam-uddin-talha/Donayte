import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import pg from "pg";
export const a = "10000000-0000-4000-a000-000000000001",
  b = "20000000-0000-4000-a000-000000000002";
export const example = {
  name: "Cooking Course",
  price: 120000,
  minimum: 1000,
  methods: ["full", "split", "monthly", "later"],
};
export async function database(t) {
  const host = mkdtempSync("/tmp/donayte-");
  const dir = host + "/db";
  const run = (name, ...args) =>
    execFileSync(name, ["-D", dir, ...args], { stdio: "pipe" });
  run("initdb", "--no-locale", "-E", "UTF8", "-U", "postgres", "-A", "trust");
  run("pg_ctl", "-l", host + "/log", "-o", "-h '' -k " + host, "start");
  const pool = new pg.Pool({
    host,
    user: "postgres",
    database: "postgres",
    max: 55,
  });
  t.after(async () => {
    await pool.end();
    run("pg_ctl", "stop");
    rmSync(host, { recursive: true });
  });
  const sql = async (q, args) => (await pool.query(q, args)).rows;
  await sql(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; grant usage on schema auth to authenticated,anon;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table auth.users(id uuid primary key);insert into auth.users values ('${a}'),('${b}')`);
  for (const file of readdirSync("supabase/migrations").sort())
    await sql(readFileSync("supabase/migrations/" + file, "utf8"));
  await sql(
    "insert into organizations values($1,'Good Table Soup Kitchen','acct_test1'),($2,'Demo Kitchen','acct_test2')",
    [a, b],
  );
  async function api(user, q, args) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query(
        user ? "set local role authenticated" : "set local role anon",
      );
      await c.query("select set_config('request.jwt.claim.sub',$1,true)", [
        user || "",
      ]);
      return (await c.query(q, args)).rows;
    } finally {
      await c.query("commit");
      c.release();
    }
  }
  const items = async (user, action, target, fields) =>
    (
      await api(user, "select item_api($1,$2,$3) as data", [
        action,
        target,
        fields || {},
      ])
    )[0].data;
  return { sql, api, items };
}
