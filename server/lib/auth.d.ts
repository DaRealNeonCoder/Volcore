export function hashToken(token: string): string;
export function fixedWindowLimit(options: { windowMs: number; max: number }): (key: string) => number;
