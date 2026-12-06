export type SwarmGoal = {
  id: string;
  slug: string;
  label: string;
  title: string;
  mode: "external" | "internal";
  sourceUrl?: string;
  joinUrl?: string;
  siteUrl?: string;
  repoUrl?: string;
  brief: string;
  defaultActive?: boolean;
  stages: string[][];
};

export declare const SWARM_GOALS: SwarmGoal[];
export declare function getDefaultSwarmGoal(): SwarmGoal | null;
export declare function getSwarmGoalById(id: string): SwarmGoal | null;
