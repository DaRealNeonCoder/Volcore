// One-time codes that link a host machine to a website account. The desktop app
// asks the server for a code, shows it, and the owner enters it on the website.
// Codes use an alphabet without look-alike characters (no 0/O, 1/I/L), so they can
// be read aloud or copied by hand.

import crypto from 'node:crypto';

export const LINK_CODE_LENGTH = 10;
export const LINK_CODE_TTL_MS = 10 * 60_000;
export const LINK_CODE_COOLDOWN_MS = 5_000;

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A fresh code, shown as XXXXX-XXXXX. Uniform over the alphabet (crypto.randomInt). */
export function newLinkCode() {
  let raw = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i += 1) {
    raw += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/** What the website receives: case, spaces and hyphens are ignored. */
export function normalizeLinkCode(input) {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
