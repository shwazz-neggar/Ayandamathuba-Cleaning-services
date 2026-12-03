/**
 * Test-only: a minimal PostgREST-compatible query builder that runs the real server code's
 * Supabase queries against a real Postgres database (with the real migrations applied),
 * so constraints, defaults, triggers and RPCs behave exactly as in production.
 *
 * Supports only the subset of the supabase-js API the outreach engine uses.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

type Sql = postgres.Sql;
type PgError = { message: string; code?: string };
type Result = { data: unknown; error: PgError | null; count: number | null };

const ident = (s: string) => {
  const t = s.trim();
  if (!/^[a-z_][a-z0-9_]*$/i.test(t)) throw new Error(`Unsupported identifier: ${s}`);
  return `"${t}"`;
};

function pgTypes() {
  const iso = (x: string) =>
    new Date(x.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).toISOString();
  return {
    numeric: {
      to: 1700,
      from: [1700],
      serialize: (x: unknown) => String(x),
      parse: (x: string) => Number(x),
    },
    int8: {
      to: 20,
      from: [20],
      serialize: (x: unknown) => String(x),
      parse: (x: string) => Number(x),
    },
    timestamptz: {
      to: 1184,
      from: [1184, 1114],
      serialize: (x: unknown) => (x instanceof Date ? x.toISOString() : String(x)),
      parse: iso,
    },
    date: { to: 1082, from: [1082], serialize: (x: unknown) => String(x), parse: (x: string) => x },
  };
}

class Query implements PromiseLike<Result> {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private cols = "*";
  private returning = false;
  private countMode = false;
  private head = false;
  private where: { sql: string; params: unknown[] }[] = [];
  private orders: string[] = [];
  private limitN: number | null = null;
  private singleMode: "one" | "maybe" | null = null;
  private values: Record<string, unknown>[] = [];
  private onConflict: string | null = null;
  private ignoreDuplicates = false;

  constructor(
    private sql: Sql,
    private table: string,
  ) {}

  select(cols = "*", opts: { count?: "exact"; head?: boolean } = {}) {
    if (this.op === "select") {
      this.cols = cols;
      this.countMode = opts.count === "exact";
      this.head = !!opts.head;
    } else {
      this.returning = true;
      this.cols = cols;
    }
    return this;
  }
  insert(v: Record<string, unknown> | Record<string, unknown>[]) {
    this.op = "insert";
    this.values = Array.isArray(v) ? v : [v];
    return this;
  }
  upsert(
    v: Record<string, unknown> | Record<string, unknown>[],
    o: { onConflict?: string; ignoreDuplicates?: boolean } = {},
  ) {
    this.op = "upsert";
    this.values = Array.isArray(v) ? v : [v];
    this.onConflict = o.onConflict ?? "id";
    this.ignoreDuplicates = !!o.ignoreDuplicates;
    return this;
  }
  update(v: Record<string, unknown>) {
    this.op = "update";
    this.values = [v];
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  private f(sql: string, ...params: unknown[]) {
    this.where.push({ sql, params });
    return this;
  }
  eq(c: string, v: unknown) {
    return this.f(`@.${ident(c)} = $?`, v);
  }
  neq(c: string, v: unknown) {
    return this.f(`@.${ident(c)} is distinct from $?`, v);
  }
  gt(c: string, v: unknown) {
    return this.f(`@.${ident(c)} > $?`, v);
  }
  gte(c: string, v: unknown) {
    return this.f(`@.${ident(c)} >= $?`, v);
  }
  lt(c: string, v: unknown) {
    return this.f(`@.${ident(c)} < $?`, v);
  }
  lte(c: string, v: unknown) {
    return this.f(`@.${ident(c)} <= $?`, v);
  }
  in(c: string, v: unknown[]) {
    return this.f(`@.${ident(c)}::text = any($?::text[])`, v.map(String));
  }
  is(c: string, v: null | boolean) {
    return this.f(`@.${ident(c)} is ${v === null ? "null" : v ? "true" : "false"}`);
  }
  not(c: string, op: string, v: unknown) {
    if (op === "is")
      return this.f(
        `@.${ident(c)} is not ${v === null || v === "null" ? "null" : v ? "true" : "false"}`,
      );
    if (op === "eq") return this.f(`@.${ident(c)} is distinct from $?`, v);
    throw new Error(`Unsupported not() operator ${op}`);
  }
  order(c: string, o: { ascending?: boolean } = {}) {
    this.orders.push(
      `${ident(c)} ${o.ascending === false ? "desc nulls first" : "asc nulls last"}`,
    );
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  maybeSingle() {
    this.singleMode = "maybe";
    return this;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  single(): any {
    this.singleMode = "one";
    return this;
  }

  private build(): { text: string; params: unknown[] } {
    const params: unknown[] = [];
    const t = ident(this.table);
    const cols = this.cols.trim() === "*" ? "*" : this.cols.split(",").map(ident).join(", ");
    const where = this.where.length
      ? ` where ${this.where
          .map((w) => {
            let i = 0;
            return w.sql.replace(/@\./g, `${t}.`).replace(/\$\?/g, () => {
              params.push(w.params[i++]);
              return `$${params.length}`;
            });
          })
          .join(" and ")}`
      : "";
    const ret = this.returning ? ` returning ${cols}` : "";
    if (this.op === "select") {
      if (this.head) return { text: `select count(*)::int as n from ${t}${where}`, params };
      const order = this.orders.length ? ` order by ${this.orders.join(", ")}` : "";
      const lim = this.limitN != null ? ` limit ${Number(this.limitN)}` : "";
      return { text: `select ${cols} from ${t}${where}${order}${lim}`, params };
    }
    if (this.op === "delete") return { text: `delete from ${t}${where}${ret}`, params };
    const keys = [...new Set(this.values.flatMap((v) => Object.keys(v)))];
    const keyList = keys.map(ident).join(", ");
    params.push(this.values);
    const p = `$${params.length}::jsonb`;
    if (this.op === "update") {
      const set = keys.map((k) => `${ident(k)} = r.${ident(k)}`).join(", ");
      const retQ = this.returning
        ? ` returning ${
            cols === "*"
              ? `${t}.*`
              : cols
                  .split(", ")
                  .map((c) => `${t}.${c}`)
                  .join(", ")
          }`
        : "";
      return {
        text: `update ${t} set ${set} from jsonb_populate_record(null::${t}, (${p})->0) r${where}${retQ}`,
        params,
      };
    }
    const base = `insert into ${t} (${keyList}) select ${keyList} from jsonb_populate_recordset(null::${t}, ${p})`;
    if (this.op === "insert") return { text: `${base}${ret}`, params };
    const conflict = this.onConflict!.split(",").map(ident).join(", ");
    const action = this.ignoreDuplicates
      ? "do nothing"
      : `do update set ${keys.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(", ")}`;
    return { text: `${base} on conflict (${conflict}) ${action}${ret}`, params };
  }

  private async run(): Promise<Result> {
    try {
      const { text, params } = this.build();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rows = (await this.sql.unsafe(text, params as any[])) as unknown as Record<
        string,
        unknown
      >[];
      if (this.op === "select" && this.head)
        return { data: null, error: null, count: Number(rows[0]?.["n"] ?? 0) };
      const isRead = this.op === "select" || this.returning;
      if (!isRead) return { data: null, error: null, count: null };
      const list = [...rows];
      const count = this.countMode ? list.length : null;
      if (this.singleMode) {
        if (list.length > 1 || (this.singleMode === "one" && list.length === 0))
          return {
            data: null,
            error: {
              message: `JSON object requested, ${list.length} rows returned`,
              code: "PGRST116",
            },
            count,
          };
        return { data: list[0] ?? null, error: null, count };
      }
      return { data: list, error: null, count };
    } catch (e) {
      const err = e as { message: string; code?: string };
      return {
        data: null,
        error: { message: err.message, ...(err.code ? { code: err.code } : {}) },
        count: null,
      };
    }
  }

  then<A = Result, B = never>(
    ok?: ((v: Result) => A | PromiseLike<A>) | null,
    bad?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.run().then(ok, bad);
  }
}

export function pgClient(sql: Sql) {
  return {
    from: (table: string) => new Query(sql, table),
    async rpc(fn: string, args: Record<string, unknown> = {}): Promise<Result> {
      try {
        const keys = Object.keys(args);
        const call = keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(", ");
        const rows = await sql.unsafe(
          `select * from public.${ident(fn)}(${call})`,
          keys.map((k) => args[k]) as postgres.ParameterOrJSON<never>[],
        );
        // PostgREST returns a bare value for scalar functions and an array for set-returning ones.
        const first = rows[0] as Record<string, unknown> | undefined;
        const scalar = rows.length === 1 && first && Object.keys(first).length === 1 && fn in first;
        return { data: scalar ? first[fn] : [...rows], error: null, count: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message }, count: null };
      }
    },
  };
}

/** Creates a fresh database with the Supabase stub and every migration applied. */
export async function createTestDatabase(): Promise<{
  sql: Sql;
  drop: () => Promise<void>;
} | null> {
  if (!process.env["PGHOST"]) return null;
  const root = path.resolve(__dirname, "../..");
  const name = `wc_engine_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = postgres({ database: "postgres", onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);
  const sql = postgres({
    database: name,
    onnotice: () => {},
    types: pgTypes(),
    connection: { TimeZone: "UTC" },
  });
  await sql.unsafe(readFileSync(path.join(root, "scripts/sql-tests/00_supabase_stub.sql"), "utf8"));
  const dir = path.join(root, "drizzle/migrations");
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith(".sql"))
    .sort())
    await sql.unsafe(readFileSync(path.join(dir, f), "utf8"));
  return {
    sql,
    drop: async () => {
      await sql.end();
      await admin.unsafe(`drop database if exists ${name}`);
      await admin.end();
    },
  };
}
