import { writeFileSync } from 'node:fs';

const origin = process.env.DR_PUBLIC_API_ORIGIN;
if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin ?? '')) {
  throw new Error('Configure DR_PUBLIC_API_ORIGIN as the exact HTTPS Render origin.');
}
writeFileSync(new URL('../public/continuity.json', import.meta.url),
  JSON.stringify({ contingencyOrigin: origin, publicMirror: process.env.DR_PUBLIC_MIRROR === 'true' }) + '\n');
