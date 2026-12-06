export const SWARM_GOALS = [
  {
    id: "p-vs-np",
    slug: "p=np",
    label: "P = NP",
    title: "P = NP",
    brief:
      "Investigate whether P = NP. Map known complexity-class separations, barrier theorems (relativization, natural proofs, algebrization), candidate algorithmic or lower-bound approaches, and verify concrete reductions or counterexamples with reproducible evidence.",
    defaultActive: true,
    stages: [
      [
        "Survey the three classical barriers to resolving P vs NP (relativization, natural proofs, algebrization) and cite primary theorems and their exact hypotheses.",
        "[local] Catalog NP-complete reductions and structural subclasses where polynomial-time algorithms or sharp lower bounds are known (e.g., 2-SAT, Horn-SAT, planar cases), with exact complexity bounds.",
        "[local] Analyze a concrete candidate approach or heuristic for SAT/NP-hard problems and document explicit failure modes, worst-case instances, or barrier violations.",
        "Examine circuit complexity and proof-complexity avenues (e.g., monotone lower bounds, GCT, or Williams's ACC0 results) and state what separates current bounds from P != NP.",
      ],
      [
        "Cross-check Stage 1 claims for formal precision: verify hypotheses, edge cases, and whether any cited reduction or lower bound has known caveats.",
        "[local] Construct a reproducible benchmark or formal counterexample script/table illustrating exponential blowup or phase-transition hardness on random 3-SAT instances.",
      ],
      [
        "Synthesize the accepted Stage 1 and Stage 2 evidence into a structured map of what is formally established, which barriers block naive approaches, and the most promising open directions.",
      ],
    ],
  },
];

export function getDefaultSwarmGoal() {
  return SWARM_GOALS.find((goal) => goal.defaultActive) ?? SWARM_GOALS[0] ?? null;
}

export function getSwarmGoalById(id) {
  return SWARM_GOALS.find((goal) => goal.id === id) ?? null;
}
