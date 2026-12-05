CREATE TABLE "swarm_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"item_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"state" text NOT NULL,
	"started_at" bigint NOT NULL,
	"expires_at" bigint NOT NULL,
	"report" text,
	"evidence" text,
	"note" text,
	"worker" text,
	"agent_name" text,
	CONSTRAINT "swarm_attempts_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "swarm_attempt_state" CHECK ("swarm_attempts"."state" in ('working', 'expired', 'released', 'review', 'accepted', 'returned', 'stopped'))
);
--> statement-breakpoint
CREATE TABLE "swarm_items" (
	"id" text PRIMARY KEY NOT NULL,
	"task_id" text NOT NULL,
	"position" integer NOT NULL,
	"stage" integer NOT NULL,
	"brief" text NOT NULL,
	"state" text NOT NULL,
	"feedback" text,
	"local_ok" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "swarm_item_position" UNIQUE("task_id","position"),
	CONSTRAINT "swarm_item_state" CHECK ("swarm_items"."state" in ('queued', 'working', 'review', 'accepted')),
	CONSTRAINT "swarm_item_local" CHECK ("swarm_items"."local_ok" in (0, 1))
);
--> statement-breakpoint
CREATE TABLE "swarm_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"sequence" integer GENERATED ALWAYS AS IDENTITY (sequence name "swarm_tasks_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"title" text NOT NULL,
	"brief" text NOT NULL,
	"repo" text,
	"revision" text,
	"state" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "swarm_tasks_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "swarm_task_state" CHECK ("swarm_tasks"."state" in ('active', 'completed', 'stopped'))
);
--> statement-breakpoint
ALTER TABLE "swarm_attempts" ADD CONSTRAINT "swarm_attempts_item_id_swarm_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."swarm_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swarm_items" ADD CONSTRAINT "swarm_items_task_id_swarm_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."swarm_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "swarm_live_attempt" ON "swarm_attempts" USING btree ("item_id") WHERE "swarm_attempts"."state" in ('working', 'review', 'accepted');--> statement-breakpoint
CREATE INDEX "swarm_attempt_expiry" ON "swarm_attempts" USING btree ("expires_at") WHERE "swarm_attempts"."state" = 'working';--> statement-breakpoint
CREATE UNIQUE INDEX "swarm_one_active" ON "swarm_tasks" USING btree ("state") WHERE "swarm_tasks"."state" = 'active';