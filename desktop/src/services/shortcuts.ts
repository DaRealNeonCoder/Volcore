export type ShortcutAction =
  | "startLocalInference"
  | "startLocalVolunteer"
  | "stopLocalAi"
  | "toggleSharing";

export type ShortcutMap = Record<ShortcutAction, string>;

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  startLocalInference: "Ctrl+Shift+I",
  startLocalVolunteer: "Ctrl+Shift+V",
  stopLocalAi: "Ctrl+Shift+X",
  toggleSharing: "Ctrl+Shift+S",
};

export const SHORTCUT_LABELS: Array<{ action: ShortcutAction; label: string; description: string }> = [
  {
    action: "startLocalInference",
    label: "Start personal inference",
    description: "Opens Local AI and starts private local chat & API inference",
  },
  {
    action: "startLocalVolunteer",
    label: "Start volunteering on swarm",
    description: "Opens Local AI and starts volunteering your GPU on the swarm",
  },
  {
    action: "stopLocalAi",
    label: "Stop Local AI",
    description: "Stops the active Local AI inference or volunteering session",
  },
  {
    action: "toggleSharing",
    label: "Toggle marketplace sharing",
    description: "Starts or pauses paid marketplace sharing",
  },
];

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta"]);

/** Formats a KeyboardEvent into a normalized combo string like "Ctrl+Shift+I", or null if only modifiers were pressed. */
export function comboFromEvent(event: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  parts.push(key);
  return parts.join("+");
}

/** True when a KeyboardEvent matches a stored shortcut combo string. */
export function matchesShortcut(event: KeyboardEvent, combo: string): boolean {
  if (!combo) return false;
  const actual = comboFromEvent(event);
  return actual !== null && actual.toLowerCase() === combo.trim().toLowerCase();
}

export function sanitizeShortcuts(stored: Partial<ShortcutMap> | undefined): ShortcutMap {
  const result = { ...DEFAULT_SHORTCUTS };
  if (!stored || typeof stored !== "object") return result;
  for (const key of Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]) {
    if (typeof stored[key] === "string") {
      result[key] = stored[key] as string;
    }
  }
  return result;
}
