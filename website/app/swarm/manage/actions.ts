"use server";

import { revalidatePath } from "next/cache";
import { ownerRequest } from "@/lib/swarm-server";

export async function manageTask(_: string, data: FormData) {
  const field = (name: string) => String(data.get(name) ?? "").trim();
  const intent = field("intent");
  try {
    if (intent === "create") {
      const assignments = field("assignments").replace(/\r\n?/g, "\n");
      const stages = assignments ? assignments.split(/\n[ \t]*\n(?:[ \t]*\n)*/).map(block => block.split("\n").map(line => line.trim())) : undefined;
      await ownerRequest("create", { title: field("title"), brief: field("brief"), repo: field("repo"), revision: field("revision"), stages });
    } else if (intent === "stop") {
      await ownerRequest("stop", { taskId: field("taskId") });
    } else if (intent === "accept" || intent === "return") {
      await ownerRequest("review", { attemptId: field("attemptId"), decision: intent, note: field("note") });
    } else {
      return "Unknown action.";
    }
    revalidatePath("/swarm/manage");
    revalidatePath("/");
    return { create: "Task published.", stop: "Task stopped.", accept: "Assignment accepted.", return: "Assignment reopened with feedback." }[intent];
  } catch (error) {
    return error instanceof Error ? error.message : "The task could not be updated.";
  }
}
