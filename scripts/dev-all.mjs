// Starts the mock API and the Vite dev server together: `npm start`.
import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';
const procs = [
  spawn(process.execPath, ['mock-api/server.js'], { stdio: 'inherit' }),
  spawn(npm, ['run', 'dev'], { stdio: 'inherit', shell: isWin }),
];

const stop = () => { for (const p of procs) p.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) stop(); });
