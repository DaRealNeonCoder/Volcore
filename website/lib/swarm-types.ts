export type SwarmCounts = Record<"queued" | "working" | "review" | "accepted", number>;
export type TaskState = "active" | "completed" | "stopped";
export type SwarmStatus = { task: null | {
  id: string;
  title: string;
  brief: string;
  state: TaskState;
  counts: SwarmCounts;
  total: number;
  stage: number;
  stages: number;
} };

export type OwnerView = {
  previousTaskId: string | null;
  nextTaskId: string | null;
  task: { id: string; title: string; brief: string; state: TaskState } | null;
  items: { id: string; brief: string; stage: number; state: keyof SwarmCounts;
    localOk: boolean; feedback: string | null; attemptId: string | null; report: string | null; evidence: string | null }[];
};
