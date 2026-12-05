// Drives Playwright's headless shell over the DevTools protocol, with the real GPU.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

export function findBrowser() {
  if (process.env.CHROME_HEADLESS) return process.env.CHROME_HEADLESS;
  for (const base of [join(homedir(), 'Library', 'Caches', 'ms-playwright'), join(homedir(), '.cache', 'ms-playwright')]) {
    const dirs = existsSync(base) ? readdirSync(base).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse() : [];
    for (const d of dirs) {
      for (const sub of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell-linux64']) {
        const p = join(base, d, sub, 'chrome-headless-shell');
        if (existsSync(p)) return p;
      }
    }
  }
  throw new Error('No headless Chromium found. Install one with `npx playwright install chromium-headless-shell`, or set CHROME_HEADLESS.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function withPage({
  width = 1600,
  height = 900,
  deviceScaleFactor = 1,
  mobile = false,
  hasTouch = false,
  maxTouchPoints = 5,
  cpuThrottling = 1,
  userAgent = null,
  preciseMemory = false,
} = {}, run) {
  const profile = mkdtempSync(join(tmpdir(), 'fernweh-'));
  const gpu = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const extra = preciseMemory ? ['--enable-precise-memory-info'] : [];
  const browser = spawn(findBrowser(), [
    '--headless', ...gpu, '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', ...extra,
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });
  const logs = [];
  let ws;
  try {
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) {
      try { port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not yet */ }
      if (!port) await sleep(100);
    }
    if (!port) throw new Error('headless browser did not start');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let nextId = 1;
    const pending = new Map();
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? p.j(new Error(msg.error.message)) : p.r(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        logs.push('exception: ' + (msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text));
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        logs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
      } else if (msg.method === 'Log.entryAdded') {
        const e = msg.params.entry;
        const at = e.stackTrace?.callFrames?.[0];
        const where = at ? ` @ ${at.functionName || '?'} ${at.url.split('/').slice(3).join('/')}:${at.lineNumber + 1}` : e.url ? ` @ ${e.url.split('/').slice(3).join('/')}:${(e.lineNumber ?? -1) + 1}` : '';
        if (e.level === 'error' || e.level === 'warning') logs.push(`${e.level}: ${e.text}${where}`);
      }
    };
    const send = (method, params = {}) => new Promise((r, j) => {
      const id = nextId++;
      pending.set(id, { r, j });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expr) => {
      const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
      return res.result.value;
    };
    const waitFor = async (expr, what, ms = 90000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        const v = await evaluate(expr).catch(() => false);
        if (v) return v;
        if (logs.some((l) => l.startsWith('exception') || l.startsWith('error: Boot failed'))) break;
        await sleep(150);
      }
      throw new Error(`did not reach: ${what}\n${logs.slice(-30).join('\n')}`);
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    const metrics = { width, height, deviceScaleFactor, mobile };
    if (mobile) {
      metrics.screenWidth = width;
      metrics.screenHeight = height;
      metrics.screenOrientation = width > height
        ? { type: 'landscapePrimary', angle: 90 }
        : { type: 'portraitPrimary', angle: 0 };
    }
    await send('Emulation.setDeviceMetricsOverride', metrics);
    if (hasTouch) {
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints });
    }
    if (cpuThrottling > 1) {
      await send('Emulation.setCPUThrottlingRate', { rate: cpuThrottling });
    }
    if (userAgent) {
      await send('Emulation.setUserAgentOverride', { userAgent });
    }
    const result = await run({ send, evaluate, waitFor, logs, sleep });
    send('Browser.close').catch(() => {});
    await sleep(150);
    return result;
  } finally {
    if (ws) { ws.onmessage = null; ws.close(); }
    browser.kill('SIGKILL');
    await sleep(100);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}
