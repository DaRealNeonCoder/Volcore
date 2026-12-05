import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { swarmCommands, type SwarmCommandInput } from "../../server/lib/swarm-service.js";

const command = swarmCommands("sequence");
let pool: Pool | undefined;

export async function runSwarmCommand(action: string, input: SwarmCommandInput = {}) {
  if (!pool) {
    const connectionString = process.env.VOLCORE_SWARM_DATABASE_URL || process.env.DATABASE_URL;
    if (!connectionString) throw new Error("Configure DATABASE_URL or VOLCORE_SERVER_URL to connect the swarm.");
    pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 5_000 });
    if (process.env.VERCEL) attachDatabasePool(pool);
  }
  return drizzle(pool).transaction(async (tx) => {
    // Mirror SQLite's single-writer transactions across Vercel instances.
    await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(294084751)`);
    const steps = command(action, input, Date.now());
    let step = steps.next();
    while (!step.done) {
      const { kind, query, params } = step.value;
      const fragments = query.split("?");
      const statement = sql.raw(fragments[0]);
      for (const [index, param] of params.entries()) {
        statement.append(sql`${param}`).append(sql.raw(fragments[index + 1]));
      }
      const { rows, rowCount } = await tx.execute(statement);
      const result = kind === "run" ? { changes: rowCount } : kind === "get" ? rows[0] : rows;
      step = steps.next(result);
    }
    return step.value;
  });
}
