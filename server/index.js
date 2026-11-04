import path from 'node:path';
import { createVolcoreServer } from './app.js';
import { privateKeyFromSeed, publicKeyB64, generateSeed } from './lib/signing.js';
import { ProviderStore } from './lib/store.js';

const env = process.env;
const production = env.NODE_ENV === 'production';

function required(name) {
  const value = env[name];
  if (!value && production) {
    console.error(`${name} must be set in production. See server/.env.example.`);
    process.exit(1);
  }
  return value;
}

let seed = required('VOLCORE_JOB_SIGNING_KEY');
if (!seed) {
  seed = generateSeed();
  console.warn('VOLCORE_JOB_SIGNING_KEY not set: using a throwaway dev key. Desktop builds will not trust it.');
}
const signingKey = privateKeyFromSeed(seed);

const internalApiKey = required('VOLCORE_INTERNAL_API_KEY');
const adminApiKey = required('VOLCORE_ADMIN_API_KEY');
for (const [name, value] of [['VOLCORE_INTERNAL_API_KEY', internalApiKey], ['VOLCORE_ADMIN_API_KEY', adminApiKey]]) {
  if (value && value.length < 32) {
    console.error(`${name} must be at least 32 characters.`);
    process.exit(1);
  }
}

const dataDir = env.VOLCORE_DATA_DIR || path.resolve('data');
const { server } = createVolcoreServer({
  signingKey,
  internalApiKey,
  adminApiKey,
  allowedOrigins: (env.VOLCORE_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  store: new ProviderStore(path.join(dataDir, 'providers.json')),
  trustProxy: env.VOLCORE_TRUST_PROXY || false,
});

const PORT = Number(env.PORT) || 3001;
server.listen(PORT, () => {
  console.log(`Volcore server on :${PORT}`);
  console.log(`Job signing public key: ${publicKeyB64(signingKey)}`);
  if (production && !env.VOLCORE_TRUST_PROXY) {
    console.warn('Serve this behind a TLS-terminating proxy and set VOLCORE_TRUST_PROXY.');
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
