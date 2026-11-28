#!/usr/bin/env node
// Smoke-test local dev on any OS: start `npm run dev:all`, wait until the API
// (:8000/health) and the web app (:3000) both answer, then stop everything.
// CI runs this on Linux, Windows and macOS; it also works as a local check.
import { spawn, spawnSync } from 'node:child_process';

const API_URL = 'http://127.0.0.1:8000/health';
const WEB_URL = 'http://localhost:3000/';
const TIMEOUT_MS = 180_000;
const POLL_MS = 2_000;
const isWindows = process.platform === 'win32';

/** HTTP status of `url`, or null when nothing answers. Redirects are not followed. */
async function statusOf(url) {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5_000) });
    return response.status;
  } catch {
    return null;
  }
}

// Another dev server already on these ports would make the check pass falsely.
const [apiBefore, webBefore] = await Promise.all([statusOf(API_URL), statusOf(WEB_URL)]);
if (apiBefore !== null || webBefore !== null) {
  console.error('Ports 8000/3000 are already in use — stop the running dev server first.');
  process.exit(1);
}

// detached (POSIX) makes the child a process-group leader so we can stop the whole
// tree; Windows has no process groups, so taskkill /T does that instead.
const child = isWindows
  ? spawn('npm run dev:all', { shell: true })
  : spawn('npm', ['run', 'dev:all'], { detached: true });

const recentOutput = [];
const remember = (chunk) => {
  recentOutput.push(...chunk.toString().split(/\r?\n/).filter(Boolean));
  recentOutput.splice(0, Math.max(0, recentOutput.length - 40));
};
child.stdout.on('data', remember);
child.stderr.on('data', remember);

let exited = false;
child.on('exit', () => (exited = true));

function stop() {
  if (exited) return;
  if (isWindows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
}

const deadline = Date.now() + TIMEOUT_MS;
let api = null;
let web = null;
while (Date.now() < deadline && !exited) {
  [api, web] = await Promise.all([statusOf(API_URL), statusOf(WEB_URL)]);
  if (api === 200 && web !== null && web < 500) break;
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
}

stop();

if (api === 200 && web !== null && web < 500) {
  console.log(`dev servers up: api ${api}, web ${web}`);
  process.exit(0);
}

console.error(
  exited
    ? 'dev:all exited before both servers came up.'
    : `Timed out after ${TIMEOUT_MS / 1000}s (api: ${api ?? 'no answer'}, web: ${web ?? 'no answer'}).`,
);
console.error('Last output from dev:all:\n' + recentOutput.join('\n'));
process.exit(1);
