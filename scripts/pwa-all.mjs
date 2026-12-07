// PWA test on this computer: `npm run pwa`
// Builds the app (the service worker and manifest only exist in the production build), then runs
// the production preview on http://localhost:4173 together with the mock API. localhost counts as
// a secure origin, so the browser offers "Install app" and the offline shell works.
// If a mock API is already running on :4000 (e.g. from `npm start`), it's reused, not started twice.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

const portInUse = (port) => new Promise((resolve) => {
  const s = net.connect({ port, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});

const build = spawnSync(npm, ['run', 'build'], { stdio: 'inherit', shell: isWin });
if (build.status !== 0) process.exit(build.status ?? 1);

const procs = [];
if (await portInUse(4000)) console.log('\n  Mock API already running on :4000 — using it.');
else procs.push(spawn(process.execPath, ['mock-api/server.js'], { stdio: 'inherit' }));
procs.push(spawn(npm, ['run', 'preview'], { stdio: 'inherit', shell: isWin }));

setTimeout(() => {
  console.log('\n  PWA preview: http://localhost:4173  → open it in Edge / Chrome, then "Install app" in the address bar.\n');
}, 1500);

const stop = () => { for (const p of procs) p.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) stop(); });
