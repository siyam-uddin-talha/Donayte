import pg from "pg";
import { readdirSync, readFileSync } from "node:fs";

const apply = process.argv[2] === "apply";
const folder = "supabase/migrations/";
const files = readdirSync(folder)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((file) => {
    const [, version, name] = file.match(/^(\d+)_([a-z0-9_]+)\.sql$/);
    return { version, name, sql: readFileSync(folder + file, "utf8") };
  });
async function run() {
  const url = new URL(process.env.DIRECT_URL);
  const project = new URL(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  );
  const ref = project.hostname.split(".")[0];
  if (
    project.origin !== "https://" + ref + ".supabase.co" ||
    !(
      url.hostname === "db." + project.hostname ||
      (url.hostname.endsWith(".pooler.supabase.com") &&
        url.username.endsWith("." + ref))
    ) ||
    (url.port && url.port !== "5432")
  )
    throw Error("target");
  const db = new pg.Client({
    host: url.hostname,
    port: 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1) || "postgres",
    ssl: {
      rejectUnauthorized: true,
      ca: readFileSync("supabase/prod-ca-2021.crt", "utf8"),
    },
    connectionTimeoutMillis: 10000,
  });
  try {
    await db.connect();
    await db.query(apply ? "begin" : "begin read only");
    await db.query(
      "set local lock_timeout='5s'; set local statement_timeout='30s'"
    );
    if (apply)
      await db.query(
        "select pg_advisory_xact_lock(hashtext('donayte_migrations'))"
      );
    const query = async (sql) => (await db.query(sql)).rows;
    const [state] = await query(
      "select to_regclass('supabase_migrations.schema_migrations') is not null as tracked, (select count(*) from pg_tables where schemaname='public')::int as tables"
    );
    const history = state.tracked
      ? await query(
          "select version,name from supabase_migrations.schema_migrations order by version"
        )
      : [];
    if (
      history.some(
        ({ version, name }, i) =>
          files[i]?.version !== version || (name && files[i].name !== name)
      ) ||
      (!history.length && state.tables)
    )
      throw Error("history");
    const pending = files.slice(history.length);
    console.info(
      "Connected over TLS. Applied %d, pending %d.",
      history.length,
      pending.length
    );
    if (apply && pending.length) {
      await db.query(
        "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text)"
      );
      for (const { version, name, sql } of pending) {
        console.info("Applying", version, name);
        await db.query(sql);
        await db.query(
          "insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)",
          [version, name, [sql]]
        );
      }
      await db.query("notify pgrst, 'reload schema'");
    }
    if (apply || !pending.length) {
      const [result] = await query(
        `select count(*)::int as secured from pg_tables where schemaname='public' and rowsecurity and tablename in ('organizations','items','plans','payments','payment_events','billing_clock','report_settings','reports','receipts','prefills')`
      );
      if (result.secured !== 10) throw Error("rls");
      console.info("RLS enabled on all 10 application tables.");
    }
    await db.query("commit");
  } finally {
    await db.end();
  }
}
run().catch((e) => {
  const failures = {
    target: "Check the project URL and port 5432.",
    history: "Review conflicting migration history or untracked tables.",
    rls: "Missing application table or RLS.",
  };
  console.error(
    "Database check failed.",
    failures[e.message] || e.code || "Check DIRECT_URL and project settings."
  );
  process.exitCode = 1;
});
