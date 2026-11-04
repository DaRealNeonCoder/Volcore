// Generates the server secrets. Run once per environment:
//   npm run keygen
// Put the private values in the server's secret store; give the public key
// to the desktop build as VOLCORE_JOB_PUBKEY.
import crypto from 'node:crypto';
import { generateSeed, privateKeyFromSeed, publicKeyB64 } from '../lib/signing.js';

const seed = generateSeed();
console.log('# server (secret)');
console.log(`VOLCORE_JOB_SIGNING_KEY=${seed}`);
console.log(`VOLCORE_INTERNAL_API_KEY=${crypto.randomBytes(32).toString('base64url')}`);
console.log(`VOLCORE_ADMIN_API_KEY=${crypto.randomBytes(32).toString('base64url')}`);
console.log('');
console.log('# desktop build (public)');
console.log(`VOLCORE_JOB_PUBKEY=${publicKeyB64(privateKeyFromSeed(seed))}`);
