import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const url = process.env.VOLCORE_SWARM_DATABASE_URL
  ? process.env.VOLCORE_SWARM_DATABASE_URL_UNPOOLED || process.env.VOLCORE_SWARM_DATABASE_URL
  : process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
let connection;
try {
  connection = new URL(url);
} catch {
  throw new Error("Set a Postgres connection URL to migrate swarm storage.");
}
if (!["postgres:", "postgresql:"].includes(connection.protocol)) {
  throw new Error("Set a Postgres connection URL to migrate swarm storage.");
}
if (connection.hostname.endsWith(".neon.tech")) {
  connection.hostname = connection.hostname.replace(/-pooler./, ".");
}
if (process.env.VERCEL_ENV === "production" && !connection.hostname.endsWith(".neon.tech")) {
  throw new Error("Set the production DATABASE_URL to a Neon Postgres connection.");
}

const client = new Client({ connectionString: connection.href, connectionTimeoutMillis: 10_000 });
const migrationLock = 294084750;
await client.connect();
try {
  // Serialize builds targeting the same database because Drizzle checks the journal before applying DDL.
  await client.query("SELECT pg_advisory_lock($1)", [migrationLock]);
  await migrate(drizzle(client), {
    migrationsFolder: resolve("drizzle"),
    migrationsSchema: "volcore_swarm_migrations",
  });
  console.log("Swarm database migrations are current.");
} finally {
  await client.end();
}
