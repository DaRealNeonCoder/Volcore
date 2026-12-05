import { sql } from "drizzle-orm";
import { bigint, check, index, integer, pgTable, text, unique, uniqueIndex } from "drizzle-orm/pg-core";

export const swarmTasks = pgTable("swarm_tasks", {
  id: text().primaryKey(),
  sequence: integer().generatedAlwaysAsIdentity().notNull().unique(),
  title: text().notNull(),
  brief: text().notNull(),
  repo: text(),
  revision: text(),
  state: text().notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  check("swarm_task_state", sql`${table.state} in ('active', 'completed', 'stopped')`),
  uniqueIndex("swarm_one_active").on(table.state).where(sql`${table.state} = 'active'`),
]);

export const swarmItems = pgTable("swarm_items", {
  id: text().primaryKey(),
  taskId: text("task_id").notNull().references(() => swarmTasks.id),
  position: integer().notNull(),
  stage: integer().notNull(),
  brief: text().notNull(),
  state: text().notNull(),
  feedback: text(),
  localOk: integer("local_ok").notNull().default(0),
}, (table) => [
  unique("swarm_item_position").on(table.taskId, table.position),
  check("swarm_item_state", sql`${table.state} in ('queued', 'working', 'review', 'accepted')`),
  check("swarm_item_local", sql`${table.localOk} in (0, 1)`),
]);

export const swarmAttempts = pgTable("swarm_attempts", {
  id: text().primaryKey(),
  itemId: text("item_id").notNull().references(() => swarmItems.id),
  tokenHash: text("token_hash").notNull().unique(),
  state: text().notNull(),
  startedAt: bigint("started_at", { mode: "number" }).notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  report: text(),
  evidence: text(),
  note: text(),
  worker: text(),
  agentName: text("agent_name"),
}, (table) => [
  check("swarm_attempt_state", sql`${table.state} in ('working', 'expired', 'released', 'review', 'accepted', 'returned', 'stopped')`),
  uniqueIndex("swarm_live_attempt").on(table.itemId).where(sql`${table.state} in ('working', 'review', 'accepted')`),
  index("swarm_attempt_expiry").on(table.expiresAt).where(sql`${table.state} = 'working'`),
]);
