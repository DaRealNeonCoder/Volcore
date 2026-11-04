// Ed25519 job signing. The desktop app only runs jobs signed by a key it
// was built to trust, so a compromised network path or a fake server
// cannot push work onto a provider's machine.

import crypto from 'node:crypto';

// Must match SIGNING_CONTEXT in desktop/src-tauri/sandbox-core/src/signing.rs
export const SIGNING_CONTEXT = Buffer.from('volcore-job-v1\n', 'utf8');

// DER prefixes for wrapping raw 32-byte Ed25519 keys.
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function privateKeyFromSeed(seedB64) {
  const seed = Buffer.from(seedB64 ?? '', 'base64');
  if (seed.length !== 32) throw new Error('job signing key must be a base64 32-byte Ed25519 seed');
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: 'der', type: 'pkcs8' });
}

export function publicKeyB64(privateKey) {
  const der = crypto.createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  return der.subarray(SPKI_PREFIX.length).toString('base64');
}

export function publicKeyFromB64(pubB64) {
  const raw = Buffer.from(pubB64, 'base64');
  if (raw.length !== 32) throw new Error('public key must be 32 bytes');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' });
}

export function generateSeed() {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const der = privateKey.export({ format: 'der', type: 'pkcs8' });
  return der.subarray(PKCS8_PREFIX.length).toString('base64');
}

/** Sign a manifest object. Returns the envelope sent to the provider. */
export function signManifest(manifest, privateKey) {
  const payload = Buffer.from(JSON.stringify(manifest), 'utf8');
  const signature = crypto.sign(null, Buffer.concat([SIGNING_CONTEXT, payload]), privateKey);
  return { payload: payload.toString('base64'), signature: signature.toString('base64') };
}

export function verifyEnvelope(envelope, publicKey) {
  const payload = Buffer.from(envelope.payload, 'base64');
  const ok = crypto.verify(null, Buffer.concat([SIGNING_CONTEXT, payload]), publicKey, Buffer.from(envelope.signature, 'base64'));
  return ok ? JSON.parse(payload.toString('utf8')) : null;
}
