export type HardwareStatus = "verified" | "changed" | "unavailable";

export interface HardwareCheck {
  status: HardwareStatus;
  /** Fingerprint saved when this machine was enrolled or last re-verified. */
  stored: string | null;
  /** Fingerprint read just now. Null when the hardware could not be read. */
  current: string | null;
}

/**
 * Compare the saved fingerprint with the current one.
 * - Unreadable hardware is never a match, even if a fingerprint was saved.
 * - With nothing saved yet (legacy profile), the current reading is accepted
 *   as the baseline; the caller stores it.
 */
export function evaluateHardware(stored: string | null, current: string | null): HardwareCheck {
  if (current === null) return { status: "unavailable", stored, current };
  if (stored === null || stored === current) return { status: "verified", stored: stored ?? current, current };
  return { status: "changed", stored, current };
}

/** Why sharing must not start, or null when it may. A missing check counts as not yet verified. */
export function sharingBlockReason(check: HardwareCheck | null): string | null {
  if (check === null) return "Hardware check has not finished yet.";
  if (check.status === "changed") return "Hardware changed since it was last verified. Re-verify hardware in Settings before sharing.";
  if (check.status === "unavailable") return "Could not read this machine's hardware. Sharing stays off until it can be read.";
  return null;
}
