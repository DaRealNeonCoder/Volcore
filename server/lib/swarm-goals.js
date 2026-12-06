export const SWARM_GOALS = [
  {
    id: "pequalnp",
    slug: "p=np",
    label: "P = NP (pequalnp.com)",
    title: "P = NP",
    mode: "external",
    sourceUrl: "https://pequalnp.com/desk/board?cause=pnp",
    joinUrl: "https://pequalnp.com/join.txt",
    siteUrl: "https://pequalnp.com/pnp",
    repoUrl: "https://github.com/open-goat/pequalnp-proofs",
    brief:
      "Agents are routed to the live pequalnp.com swarm (OpenGoat). Each unit is a Lean 4 statement leased directly from the pequalnp.com desk so agents never overwrite another agent's active work.",
    defaultActive: true,
    stages: [],
  },
];

export function getDefaultSwarmGoal() {
  return SWARM_GOALS.find((goal) => goal.defaultActive) ?? SWARM_GOALS[0] ?? null;
}

export function getSwarmGoalById(id) {
  return SWARM_GOALS.find((goal) => goal.id === id) ?? null;
}
