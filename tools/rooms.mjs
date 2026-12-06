// Runs the meeting place (server/) on this machine for a check, and takes it down again.
//   const rooms = await startRooms(); ... await rooms.close();
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..', 'server');

const freePort = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export async function startRooms({ port = 0, quiet = true } = {}) {
  const wrangler = join(SERVER, 'node_modules', '.bin', 'wrangler');
  if (!existsSync(wrangler)) throw new Error('The meeting place is not installed. Run `npm install` in server/ first.');
  const at = port || await freePort();
  const inspector = await freePort();
  // Its own process group, so the runtime it starts goes down with it.
  const child = spawn(wrangler, ['dev', '--ip', '127.0.0.1', '--port', String(at), '--inspector-port', String(inspector), '--show-interactive-dev-session=false'], {
    cwd: SERVER, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' },
  });
  let log = '';
  const take = (d) => { log += d; if (!quiet) process.stderr.write(d); };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  const close = () => new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, 1500).unref();
  });
  const t0 = Date.now();
  for (;;) {
    if (child.exitCode !== null) throw new Error(`The meeting place stopped:\n${log.slice(-1500)}`);
    const up = await fetch(`http://127.0.0.1:${at}/`).then((r) => r.status === 404, () => false);
    if (up) break;
    if (Date.now() - t0 > 60000) { await close(); throw new Error(`The meeting place did not start:\n${log.slice(-1500)}`); }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { url: `ws://127.0.0.1:${at}`, close, log: () => log };
}
