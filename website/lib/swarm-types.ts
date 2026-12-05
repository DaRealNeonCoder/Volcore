export type SwarmCounts = Record<"queued" | "working" | "review" | "accepted", number>;
export type TaskState = "active" | "completed" | "stopped";
export type SwarmItem = {
  id: string;
  stage: number;
  brief: string;
  state: keyof SwarmCounts;
  agent: { id: string; name: string | null; worker: "llama.cpp" | null } | null;
};

export type SwarmTask = {
  id: string;
  title: string;
  brief: string;
  state: TaskState;
  counts: SwarmCounts;
  total: number;
  stage: number;
  stages: number;
  items?: SwarmItem[];
};

export type SwarmStatus = { task: SwarmTask | null };

export type OwnerView = {
  previousTaskId: string | null;
  nextTaskId: string | null;
  task: { id: string; title: string; brief: string; state: TaskState } | null;
  items: { id: string; brief: string; stage: number; state: keyof SwarmCounts;
    localOk: boolean; feedback: string | null; attemptId: string | null; report: string | null; evidence: string | null }[];
};
