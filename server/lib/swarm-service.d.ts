export class RequestError extends Error {
  constructor(status: number, message: string);
  status: number;
}

export type SwarmCommandInput = {
  params?: { taskId?: string; id?: string };
  body?: unknown;
  swarmTokenHash?: string;
};

type Query = {
  kind: "get" | "all" | "run";
  query: string;
  params: (string | number | null)[];
};

export function swarmCommands(taskOrder: "rowid" | "sequence"): (
  action: string, input: SwarmCommandInput, time: number,
) => Generator<Query, unknown, unknown>;
