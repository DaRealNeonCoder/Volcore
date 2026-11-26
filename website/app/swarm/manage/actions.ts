"use server";

import { revalidatePath } from "next/cache";
import { ownerRequest } from "@/lib/swarm-server";

export type ManageResult = { ok: boolean; message: string };

export async function manageTask(_: ManageResult | null, data: FormData): Promise<ManageResult> {
  const field = (name: string) => String(data.get(name) ?? "").trim();
  const intent = field("intent");
  const done: Record<string, string> = {
    create: "Task published.",
    local: "Local model setting saved.",
    stop: "Task stopped.",
    accept: "Assignment accepted.",
    return: "Assignment reopened with feedback.",
  };
  if (!Object.hasOwn(done, intent)) return { ok: false, message: "Unknown action." };
  try {
    if (intent === "create") {
      const assignments = field("assignments").replace(/\r\n?/g, "\n");
      const stages = assignments ? assignments.split(/\n[ \t]*\n(?:[ \t]*\n)*/).map(block => block.split("\n").map(line => line.trim())) : undefined;
      await ownerRequest("create", { title: field("title"), brief: field("brief"), repo: field("repo"), revision: field("revision"), stages });
    } else if (intent === "local") {
      await ownerRequest("local", { itemId: field("itemId"), allowed: field("allowed") === "yes" });
    } else if (intent === "stop") {
      await ownerRequest("stop", { taskId: field("taskId") });
    } else {
      await ownerRequest("review", { attemptId: field("attemptId"), decision: intent, note: field("note") });
    }
    revalidatePath("/swarm/manage");
    revalidatePath("/");
    return { ok: true, message: done[intent] };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "The task could not be updated." };
  }
}
