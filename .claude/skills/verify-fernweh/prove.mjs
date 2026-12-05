// prove-all: every recipe in features/, run as written against the real game and judged claim by claim,
// in one report with its pictures. Reached through `fernweh.mjs prove-all`; this file is not run by itself.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, relative, basename, dirname } from 'node:path';

const H2 = ['Sub-features', 'How to get to it (user POV)', 'Driving it with fernweh.mjs', 'Gotchas'];
// A step proves something only if its commands hold a check that can fail, or a picture with words for an eye.
const CHECK = /(?:^|\s)(?:expect|until)\s|fernweh\.mjs judge\s|(?:^|\s)shot\s+\S+\s+["']/;   // a `shot` counts only with words for an eye

// ---- the map: features/README.md and one file per feature
function readFeature(file) {
  const text = readFileSync(file, 'utf8'), name = basename(file, '.md'), problems = [];
  const bad = (m) => problems.push(`${name}.md: ${m}`);
  const heads = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  if (heads.join('|') !== H2.join('|')) bad(`needs exactly these sections, in this order: ${H2.join(' / ')}`);
  const part = (h) => {
    const from = text.indexOf(`\n## ${h}\n`);
    if (from < 0) return '';
    const rest = text.slice(from + h.length + 5), to = rest.search(/^## /m);
    return to < 0 ? rest : rest.slice(0, to);
  };
  const title = /^# (.+)$/m.exec(text)?.[1] ?? name;
  const summary = text.slice(text.indexOf('\n', text.indexOf('# ')), text.indexOf('\n## ')).trim().replace(/\s+/g, ' ');
  const subs = [...part(H2[0]).matchAll(/^- `([a-z][a-z0-9-]*)` (.+)$/gm)].map((m) => ({ id: m[1], claim: m[2] }));
  if (!subs.length) bad('lists no sub-feature (a line like: - `wing-beat` beats the wings)');
  const ways = [...part(H2[1]).matchAll(/^- (.+)$/gm)].map((m) => m[1]);

  // The driving section: bullets, each with the prose of a step and the commands indented under it.
  const bullets = [];
  let open = false;
  for (const line of part(H2[2]).split('\n')) {
    if (line.startsWith('- ')) { bullets.push([line]); open = true; }
    else if (open && (line.startsWith('  ') || !line.trim())) bullets.at(-1).push(line);
    else if (line.trim()) { open = false; if (line.includes('```')) bad('a command block stands outside any step: indent it under the bullet it belongs to'); }
  }
  const setup = [], steps = [];
  for (const lines of bullets) {
    const body = lines.join('\n');
    const blocks = [...body.matchAll(/^ *```bash\n([\s\S]*?)\n *```/gm)].map((m) => m[1].split('\n').map((l) => l.trim()).join('\n'));
    const prose = body.replace(/^ *```[\s\S]*?\n *```/gm, '').replace(/^- /, '').replace(/\s+/g, ' ').trim();
    const head = /^- \*\*(.+?)\*\*(?: \(([^)]*)\))?[.:]?\s*/.exec(lines[0]);
    if (!head) {
      if (steps.length) bad(`a bullet with no bold label follows the steps: "${prose.slice(0, 60)}"`);
      setup.push({ prose, blocks });
      continue;
    }
    const label = head[1].replace(/[.:]$/, ''), ids = [...(head[2] || '').matchAll(/`([a-z][a-z0-9-]*)`/g)].map((m) => m[1]);
    const kind = /^not driven/i.test(label) ? 'undriven' : ids.length ? 'claim' : 'plain';
    const said = prose.replace(/^\*\*.+?\*\*(?: \([^)]*\))?[.:]?\s*/, '');
    if (kind === 'undriven' && (!ids.length || blocks.length)) bad(`"${label}" must name the sub-features it leaves out, in brackets, and carry no commands`);
    if (kind === 'claim' && !blocks.length) bad(`step "${label}" claims ${ids.join(', ')} and has no command`);
    if (kind === 'claim' && blocks.length && !CHECK.test(blocks.join('\n'))) bad(`step "${label}" has nothing that can fail: add an \`expect\`, an \`until\`, a \`judge\`, or a \`shot\` that says what an eye must find`);
    for (const id of ids) if (!subs.some((s) => s.id === id)) bad(`step "${label}" names \`${id}\`, which is not under Sub-features`);
    steps.push({ label, ids, kind, prose: said, blocks });
  }
  for (const s of subs) {
    const proved = steps.some((t) => t.kind === 'claim' && t.ids.includes(s.id)), left = steps.some((t) => t.kind === 'undriven' && t.ids.includes(s.id));
    if (!proved && !left) bad(`\`${s.id}\` is under Sub-features, and no step proves it or declares it not driven`);
    if (proved && left) bad(`\`${s.id}\` is both proved by a step and declared not driven: split it in two`);
  }
  return { name, file, title, summary, subs, ways, setup, steps, problems };
}

export function readMap(dir) {
  const problems = [], readme = join(dir, 'README.md');
  const index = existsSync(readme) ? readFileSync(readme, 'utf8') : (problems.push('features/README.md is missing'), '');
  const listed = [...index.matchAll(/\]\((?:\.\/)?([a-z0-9-]+)\.md\)/g)].map((m) => m[1]);
  const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => f.slice(0, -3));
  for (const f of files) if (!listed.includes(f)) problems.push(`README.md does not list ${f}.md`);
  for (const l of listed) if (!files.includes(l)) problems.push(`README.md lists ${l}.md, which does not exist`);
  const features = [...new Set(listed)].filter((l) => files.includes(l)).concat(files.filter((f) => !listed.includes(f))).map((n) => readFeature(join(dir, `${n}.md`)));
  const owner = new Map();
  for (const f of features) {
    problems.push(...f.problems);
    for (const s of f.subs) {
      if (owner.has(s.id)) problems.push(`\`${s.id}\` is a sub-feature of both ${owner.get(s.id)}.md and ${f.name}.md`);
      owner.set(s.id, f.name);
    }
  }
  const after = index.split(/^## Not mapped yet\s*$/m)[1] ?? '';
  const notMapped = [...after.split(/^## /m)[0].matchAll(/^- (.+)$/gm)].map((m) => m[1]);
  return { features, notMapped, problems };
}

// ---- one pass
const RANK = { 'FAIL': 0, 'not reached': 1, 'by eye': 2, 'pass': 3, 'not driven': 4 };
const tail = (text, n = 12) => text.trimEnd().split('\n').slice(-n).join('\n');
const isCheck = (e) => /^(expect|until|judge)\b/.test(e.step || '');

export async function proveAll({ ROOT, OUT, helper, argv }) {
  const verbose = argv.includes('--verbose'), checkOnly = argv.includes('--check');
  const wanted = argv.filter((a) => !a.startsWith('--')).map((a) => basename(a, '.md'));
  const map = readMap(join(dirname(helper), 'features'));
  if (map.problems.length) {
    console.error(`The map does not hold together, so nothing was run:\n${map.problems.map((p) => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  for (const w of wanted) if (!map.features.some((f) => f.name === w)) { console.error(`No feature called "${w}". The map has: ${map.features.map((f) => f.name).join(', ')}`); process.exit(1); }
  const features = map.features.filter((f) => !wanted.length || wanted.includes(f.name));
  if (checkOnly) {
    for (const f of map.features) {
      const left = f.steps.filter((s) => s.kind === 'undriven').flatMap((s) => s.ids);
      console.log(`${f.name.padEnd(12)} ${String(f.subs.length).padStart(2)} sub-features: ${f.subs.length - left.length} with a step that can fail, ${left.length} declared not driven`);
    }
    return console.log(`the map holds together: ${map.features.reduce((n, f) => n + f.subs.length, 0)} sub-features, each proved by a step or declared not driven`);
  }

  const now = new Date(), two = (n) => String(n).padStart(2, '0');
  const stem = `prove-${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
  let pass = stem;
  for (let i = 2; existsSync(join(OUT, pass)); i++) pass = `${stem}-${i}`;
  const passDir = join(OUT, pass);
  mkdirSync(passDir, { recursive: true });
  const env = { ...process.env, FERNWEH_VERIFY_OUT: OUT, FERNWEH_VERIFY_PASS: pass };
  const git = (...a) => { try { return execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
  const report = {
    pass, folder: passDir, started: now.toISOString(), finished: null, seconds: 0, cut: null,
    checkout: { root: ROOT, head: git('rev-parse', '--short', 'HEAD') || 'unknown', dirty: git('status', '--porcelain').split('\n').filter(Boolean).length },
    gpu: null, only: wanted, features: features.map((f) => ({ name: f.name, title: f.title, summary: f.summary, ways: f.ways, status: 'not reached', seconds: 0, setup: [], steps: [], doctor: [], subs: [] })),
    notMapped: map.notMapped, eye: [], totals: {},
  };
  console.log(`prove-all  pass ${pass}  checkout ${report.checkout.head}${report.checkout.dirty ? ` + ${report.checkout.dirty} uncommitted` : ''}  ${features.length} feature${features.length === 1 ? '' : 's'}`);

  // One command block, in a shell, from the checkout's root. Its own group, so a block that hangs can be ended whole.
  let current = null;
  const sh = (cmd, minutes = 15) => new Promise((done) => {
    const t0 = Date.now();
    let out = '';
    const child = spawn('bash', ['-c', cmd], { cwd: ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    current = child;
    const hear = (d) => { out += d; if (verbose) process.stdout.write(d); };
    child.stdout.on('data', hear);
    child.stderr.on('data', hear);
    const timer = setTimeout(() => { out += `\n(cut off after ${minutes} minutes)`; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, minutes * 60000);
    const end = (code) => { clearTimeout(timer); current = null; done({ code, out, seconds: Math.round((Date.now() - t0) / 100) / 10 }); };
    child.on('error', (e) => { out += e.message; end(127); });
    child.on('close', (code) => end(code ?? 1));
  });
  const quoted = JSON.stringify(helper);
  // What the runs of this pass wrote to their logs since the last look.
  const read = new Map();
  const fresh = () => {
    const got = [];
    for (const run of readdirSync(passDir)) {
      const log = join(passDir, run, 'steps.jsonl');
      if (!existsSync(log)) continue;
      const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean);
      for (const l of lines.slice(read.get(run) || 0)) got.push({ run, ...JSON.parse(l) });
      read.set(run, lines.length);
    }
    return got.sort((a, b) => a.at.localeCompare(b.at));
  };
  const stillUp = () => readdirSync(passDir).filter((run) => {
    const f = join(passDir, run, 'instance.json');
    return existsSync(f) && !JSON.parse(readFileSync(f, 'utf8')).stopped;
  });
  const picture = (file) => relative(passDir, join(ROOT, file));

  const sum = () => {
    report.eye = [];
    for (const [i, f] of features.entries()) {
      const out = report.features[i];
      out.subs = f.subs.map((s) => {
        // Not driven is what the map says, however far the pass got. A step with no status yet was cut off in hand.
        const left = f.steps.find((t) => t.kind === 'undriven' && t.ids.includes(s.id));
        if (left) return { ...s, status: 'not driven', why: left.prose, steps: [] };
        const mine = out.steps.filter((t) => t.ids.includes(s.id));
        const planned = f.steps.filter((t) => t.kind === 'claim' && t.ids.includes(s.id)).map((t) => t.label);
        const failed = mine.find((t) => t.status === 'FAIL'), missed = mine.length < planned.length || mine.some((t) => t.status === 'not reached' || !t.status);
        const checks = mine.reduce((n, t) => n + t.checks.length, 0), eyes = mine.reduce((n, t) => n + t.shots.filter((p) => p.eye).length, 0);
        const status = failed ? 'FAIL' : missed ? 'not reached' : checks ? 'pass' : 'by eye';
        return { ...s, status, steps: planned, checks, eyes, why: failed ? failed.failure : missed ? (mine.find((t) => t.why)?.why ?? out.blocked ?? 'the pass ended before this step') : '' };
      });
      for (const t of out.steps) for (const p of t.shots) if (p.eye) report.eye.push({ feature: f.name, step: t.label, ids: t.ids, file: p.file, eye: p.eye });
      out.status = out.subs.map((s) => s.status).sort((a, b) => RANK[a] - RANK[b])[0];
    }
    const all = report.features.flatMap((f) => f.subs);
    report.totals = Object.fromEntries(Object.keys(RANK).map((k) => [k, all.filter((s) => s.status === k).length]));
    report.totals.all = all.length;
    report.seconds = Math.round((Date.now() - now.getTime()) / 1000);
  };
  const write = () => {
    sum();
    writeFileSync(join(passDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    writeFileSync(join(passDir, 'report.html'), page(report));
  };
  const stopAll = (how) => { for (const run of stillUp()) how(run); };
  // Cut off (a timeout, Ctrl-C): end the block in hand, stop every run this pass started, and say so in the report.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => {
    try { if (current) process.kill(-current.pid, 'SIGKILL'); } catch { /* gone */ }
    stopAll((run) => { try { execFileSync(process.execPath, [helper, 'stop', run], { env, stdio: 'ignore' }); } catch { /* reported by `list` */ } });
    report.cut = sig;
    report.finished = new Date().toISOString();
    for (const f of report.features) for (const t of f.steps) if (!t.status) { t.status = 'not reached'; t.why = `the pass was cut off by ${sig} during this step`; }
    write();
    console.error(`\ncut off by ${sig}: every run of this pass was stopped. What was done is in ${relative(ROOT, join(passDir, 'report.html'))}`);
    process.exit(130);
  });

  write();   // from the start and after every step, so a pass killed outright leaves a report of what it had judged
  for (const [i, f] of features.entries()) {
    const out = report.features[i], t0 = Date.now();
    console.log(`\n${f.name}  ${f.title}`);
    // A run is health-checked as soon as it is launched; one that is not worth driving ends the feature.
    const settle = async (entries) => {
      for (const e of entries.filter((x) => x.step === 'launch' && x.ok)) {
        const d = await sh(`node ${quoted} doctor ${e.run}`, 3);
        const rows = fresh().filter((x) => x.step === 'doctor').at(-1)?.rows ?? [];
        out.doctor.push({ run: e.run, ok: d.code === 0, rows });
        report.gpu ??= rows.find((r) => r[1] === 'gpu')?.[2] ?? null;
        if (d.code) out.blocked = `doctor found run ${e.run} not worth driving: ${rows.filter((r) => r[0] === 'FAIL').map((r) => `${r[1]} ${r[2]}`).join('; ') || tail(d.out, 3)}`;
      }
    };
    for (const s of f.setup) for (const cmd of s.blocks) {
      if (out.blocked) break;
      const r = await sh(cmd), entries = fresh();
      out.setup.push({ cmd, code: r.code, seconds: r.seconds, out: tail(r.out) });
      if (r.code) out.blocked = `the precondition could not be set up: ${entries.find((e) => e.ok === false)?.error ?? tail(r.out, 3)}`;
      await settle(entries);
    }
    for (const s of f.steps) {
      const row = { label: s.label, ids: s.ids, kind: s.kind, prose: s.prose, commands: s.blocks, status: '', seconds: 0, checks: [], seen: [], shots: [], failure: '', why: '', out: '' };
      out.steps.push(row);
      if (s.kind === 'undriven') { row.status = 'not driven'; continue; }
      if (out.blocked) { row.status = 'not reached'; row.why = out.blocked; console.log(`  not reached  ${s.label}`); continue; }
      let code = 0;
      const entries = [];
      for (const cmd of s.blocks) {
        const r = await sh(cmd);
        row.seconds += r.seconds;
        row.out += r.out;
        entries.push(...fresh());
        if ((code = r.code)) break;
      }
      await settle(entries);
      row.out = tail(row.out, 30);
      row.checks = entries.filter(isCheck).map((e) => ({ step: e.step, ok: e.ok, said: e.ok ? e.result : e.error }));
      row.seen = entries.filter((e) => !['launch', 'doctor', '(page)'].includes(e.step)).map((e) => ({ run: e.run, step: e.step, ok: e.ok, said: e.ok ? e.result : e.error, state: e.state }));
      // Pictures: every shot, and any PNG the game itself saved.
      row.shots = entries.filter((e) => e.ok && (/^shot /.test(e.step) || (/^downloaded\b/.test(e.step) && e.result.png))).map((e) => ({ file: picture(e.result.file), eye: e.result.eye || '' }));
      const wrong = entries.find((e) => e.ok === false && e.step !== '(page)');
      if (code) {
        row.status = 'FAIL';
        row.failure = wrong ? `${wrong.step}: ${wrong.error}` : tail(row.out, 4);
        out.blocked = `it follows "${s.label}", which failed`;
      } else if (s.kind === 'claim' && !row.checks.length && !row.shots.some((p) => p.eye)) {
        row.status = 'FAIL';
        row.failure = 'the commands ran, and none of them checked anything';
      } else row.status = s.kind === 'plain' ? 'ran' : row.checks.length ? 'pass' : 'by eye';
      const eyes = row.shots.filter((p) => p.eye).length;
      console.log(`  ${row.status.padEnd(11)}  ${s.label}${s.ids.length ? `  (${s.ids.join(', ')})` : ''}  ${row.checks.length} check${row.checks.length === 1 ? '' : 's'}${eyes ? `, ${eyes} by eye` : ''}, ${Math.round(row.seconds)} s${row.failure ? `\n               ${row.failure.split('\n').join('\n               ')}` : ''}`);
      write();
    }
    // Whatever the recipe left up is stopped here, so a failed feature strands nothing.
    for (const run of stillUp()) await sh(`node ${quoted} stop ${run}`, 2);
    fresh();
    out.seconds = Math.round((Date.now() - t0) / 1000);
    for (const s of f.steps.filter((t) => t.kind === 'undriven')) console.log(`  not driven   ${s.ids.join(', ')}`);
    write();
  }
  report.finished = new Date().toISOString();
  write();

  const t = report.totals, bad = t.FAIL + t['not reached'];
  console.log(`\n${t.all} sub-features: ${t.pass} pass, ${t.FAIL} FAIL, ${t['not reached']} not reached, ${t['by eye']} by eye only, ${t['not driven']} not driven   (${Math.floor(report.seconds / 60)} min ${report.seconds % 60} s)`);
  for (const f of report.features) for (const s of f.subs.filter((x) => x.status === 'FAIL' || x.status === 'not reached')) console.log(`  ${s.status.padEnd(11)}  ${s.id}  ${String(s.why).split('\n')[0]}`);
  if (report.eye.length) console.log(`${report.eye.length} picture${report.eye.length === 1 ? ' carries' : 's carry'} a claim only an eye can judge. Look at each:\n${report.eye.map((p) => `  ${relative(ROOT, join(passDir, p.file))}\n      ${p.eye}`).join('\n')}`);
  if (report.notMapped.length) console.log(`not in the map, so not proved either way: ${report.notMapped.length} thing${report.notMapped.length === 1 ? '' : 's'} (listed in the report)`);
  console.log(`report: ${relative(ROOT, join(passDir, 'report.html'))}`);
  if (bad) process.exitCode = 1;
}

// ---- the report: one page, the pictures beside it
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const brief = (v, n = 260) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? '' : s.length > n ? `${s.slice(0, n)}…` : s; };
const pill = (status) => `<span class="pill ${status.replace(/\s+/g, '-').toLowerCase()}">${esc(status)}</span>`;
const prose = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

function page(r) {
  const t = r.totals, bad = t.FAIL + t['not reached'];
  const verdict = r.cut ? `Cut off by ${r.cut} before it finished.` : !r.finished ? 'Still running.'
    : bad ? `${t.FAIL} failed${t['not reached'] ? ` and ${t['not reached']} could not be reached` : ''}.` : `Every check passed.`;
  const count = (k, label) => `<div class="count ${k.replace(/\s+/g, '-').toLowerCase()}"><b>${t[k] ?? 0}</b><span>${label}</span></div>`;
  const shot = (p) => `<figure><a href="${esc(p.file)}"><img loading="lazy" src="${esc(p.file)}" alt="${esc(p.eye || p.file)}"></a><figcaption>${p.eye ? `<b>For an eye:</b> ${prose(p.eye)}` : esc(basename(p.file))}</figcaption></figure>`;
  const feature = (f) => `
<section id="${esc(f.name)}">
  <h2>${esc(f.title)} ${pill(f.status)}</h2>
  <p class="lede">${prose(f.summary)}</p>
  <table>
    <thead><tr><th>Sub-feature</th><th>What it claims</th><th>Result</th><th>Proved by</th></tr></thead>
    <tbody>${f.subs.map((s) => `
      <tr class="${s.status.replace(/\s+/g, '-').toLowerCase()}"><td><code>${esc(s.id)}</code></td><td>${prose(s.claim)}</td><td>${pill(s.status)}</td>
      <td>${s.status === 'not driven' ? prose(s.why) : `${esc((s.steps || []).join(' · '))}${s.checks ? ` <small>${s.checks} check${s.checks === 1 ? '' : 's'}${s.eyes ? `, ${s.eyes} by eye` : ''}</small>` : s.eyes ? ` <small>${s.eyes} by eye</small>` : ''}${s.why ? `<div class="why">${esc(s.why)}</div>` : ''}`}</td></tr>`).join('')}
    </tbody>
  </table>
  ${f.doctor.map((d) => `<p class="doctor">${pill(d.ok ? 'pass' : 'FAIL')} doctor on <code>${esc(d.run)}</code>: ${d.rows.filter((x) => x[0] !== 'info').map((x) => `${esc(x[1])} ${x[0] === 'ok' ? '✓' : '✗'}`).join(' · ')}</p>`).join('')}
  ${f.setup.filter((s) => s.code).map((s) => `<pre class="bad">${esc(s.cmd)}\n\n${esc(s.out)}</pre>`).join('')}
  ${f.steps.filter((s) => s.kind !== 'undriven').map((s) => `
  <details class="step ${s.status.replace(/\s+/g, '-').toLowerCase()}"${s.status === 'FAIL' ? ' open' : ''}>
    <summary>${pill(s.status)} <b>${esc(s.label)}</b> ${s.ids.map((id) => `<code>${esc(id)}</code>`).join(' ')} <small>${s.status === 'not reached' ? esc(s.why) : `${Math.round(s.seconds)} s`}</small></summary>
    <p>${prose(s.prose)}</p>
    ${s.failure ? `<pre class="bad">${esc(s.failure)}</pre>` : ''}
    ${s.seen.length ? `<ol class="seen">${s.seen.map((e) => `<li class="${e.ok ? '' : 'bad'}${/^(expect|until|judge)\b/.test(e.step) ? ' check' : ''}"><code>${esc(e.step)}</code>${e.said === undefined ? '' : ` <span>${esc(brief(e.said))}</span>`}</li>`).join('')}</ol>` : ''}
    ${s.commands.map((c) => `<pre>${esc(c)}</pre>`).join('')}
    ${s.status === 'FAIL' && s.out ? `<pre class="bad">${esc(s.out)}</pre>` : ''}
  </details>
  ${s.shots.length ? `<div class="shots">${s.shots.map(shot).join('')}</div>` : ''}`).join('')}
</section>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fernweh, proved: ${esc(r.pass)}</title>
<style>
:root { --bg: #fbfaf7; --ink: #1c2330; --soft: #5b6574; --line: #e2ded5; --card: #fff; --pass: #1f7a3d; --fail: #c62828; --eye: #96640a; --off: #6b7280; --wait: #6d4bc2; }
@media (prefers-color-scheme: dark) { :root { --bg: #11151c; --ink: #e8e4da; --soft: #9aa3b2; --line: #2a313d; --card: #171c25; --pass: #5fce85; --fail: #ff7b72; --eye: #e3b341; --off: #8b94a3; --wait: #b39cf0; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1120px; margin: 0 auto; padding: 36px 24px 80px; }
h1 { font: 600 30px/1.2 ui-serif, Georgia, serif; margin: 0 0 4px; }
h2 { font: 600 22px/1.3 ui-serif, Georgia, serif; margin: 44px 0 6px; display: flex; align-items: center; gap: 10px; }
h3 { font-size: 15px; margin: 28px 0 8px; }
.meta, .lede, small { color: var(--soft); }
.lede { margin: 0 0 12px; max-width: 78ch; }
code, pre { font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
code { background: color-mix(in srgb, var(--ink) 7%, transparent); padding: 1px 5px; border-radius: 4px; }
pre { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; }
pre.bad { border-color: var(--fail); }
.verdict { font-size: 18px; margin: 18px 0 14px; font-weight: 600; color: ${bad || r.cut ? 'var(--fail)' : 'var(--pass)'}; }
.counts { display: flex; flex-wrap: wrap; gap: 10px; margin: 0 0 8px; }
.count { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 10px 16px; min-width: 120px; border-top: 3px solid var(--off); }
.count b { display: block; font-size: 26px; line-height: 1.1; }
.count span { color: var(--soft); font-size: 13px; }
.count.pass { border-top-color: var(--pass); } .count.fail { border-top-color: var(--fail); } .count.by-eye { border-top-color: var(--eye); } .count.not-reached { border-top-color: var(--wait); }
.pill { display: inline-block; font: 600 11.5px/1 ui-sans-serif, system-ui, sans-serif; letter-spacing: .03em; padding: 4px 8px; border-radius: 999px; border: 1px solid currentColor; white-space: nowrap; color: var(--off); }
.pill.pass, .pill.ran { color: var(--pass); } .pill.fail { color: var(--fail); background: color-mix(in srgb, var(--fail) 12%, transparent); } .pill.by-eye { color: var(--eye); } .pill.not-reached { color: var(--wait); }
table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; margin: 8px 0 14px; }
th, td { text-align: left; vertical-align: top; padding: 8px 12px; border-bottom: 1px solid var(--line); }
th { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--soft); }
tr:last-child td { border-bottom: 0; }
tr.fail td { background: color-mix(in srgb, var(--fail) 7%, transparent); }
.why { color: var(--fail); font-size: 13px; margin-top: 4px; white-space: pre-wrap; }
tr.not-reached .why { color: var(--wait); }
.doctor { margin: 4px 0; font-size: 13px; color: var(--soft); }
details.step { border: 1px solid var(--line); border-radius: 8px; background: var(--card); margin: 8px 0; padding: 0 14px; }
details.step.fail { border-color: var(--fail); }
details.step > summary { cursor: pointer; padding: 10px 0; }
details.step[open] { padding-bottom: 10px; }
ol.seen { margin: 6px 0 10px; padding-left: 22px; }
ol.seen li { margin: 2px 0; color: var(--soft); overflow-wrap: anywhere; }
ol.seen li.check { color: var(--ink); } ol.seen li.check::marker { color: var(--pass); }
ol.seen li.bad, ol.seen li.bad::marker { color: var(--fail); }
.shots { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin: 8px 0 16px; }
figure { margin: 0; background: var(--card); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
figure img { display: block; width: 100%; height: auto; }
figcaption { padding: 8px 10px; font-size: 13px; color: var(--soft); }
figcaption b { color: var(--eye); }
ul.plain { padding-left: 20px; margin: 6px 0; }
nav a { color: inherit; margin-right: 14px; }
</style></head><body><main>
<h1>Fernweh, proved</h1>
<p class="meta">Pass <code>${esc(r.pass)}</code> · checkout <code>${esc(r.checkout.head)}</code>${r.checkout.dirty ? ` with ${r.checkout.dirty} uncommitted file${r.checkout.dirty === 1 ? '' : 's'}` : ''} · started ${esc(r.started.replace('T', ' ').slice(0, 16))} UTC · ${Math.floor(r.seconds / 60)} min ${r.seconds % 60} s${r.gpu ? ` · ${esc(r.gpu)}` : ''}${r.only.length ? ` · only ${esc(r.only.join(', '))}` : ''}</p>
<p class="verdict">${esc(verdict)}${t['by eye'] || r.eye.length ? ` ${r.eye.length} picture${r.eye.length === 1 ? ' needs' : 's need'} an eye.` : ''}</p>
<div class="counts">${count('pass', 'passed their checks')}${count('FAIL', 'failed')}${count('not reached', 'not reached')}${count('by eye', 'judged by eye only')}${count('not driven', 'not driven')}</div>
<p class="meta">Each row is one sub-feature of the map. A pass means a real click or key was followed by a check that could have failed. Not driven means the helper cannot do what a player would; the reason is beside it.</p>
<nav>${r.features.map((f) => `<a href="#${esc(f.name)}">${esc(f.title)}</a>`).join('')}</nav>
${r.eye.length ? `<h2>For an eye</h2><p class="lede">No check can judge these. Each picture carries the claim it must bear out.</p><div class="shots">${r.eye.map((p) => `<figure><a href="${esc(p.file)}"><img loading="lazy" src="${esc(p.file)}" alt="${esc(p.eye)}"></a><figcaption><b>${esc(p.step)}:</b> ${prose(p.eye)}</figcaption></figure>`).join('')}</div>` : ''}
${r.features.map(feature).join('\n')}
${r.notMapped.length ? `<h2>Not in the map</h2><p class="lede">Nothing here was proved either way. These parts of the game have no recipe yet.</p><ul class="plain">${r.notMapped.map((n) => `<li>${prose(n)}</li>`).join('')}</ul>` : ''}
</main></body></html>
`;
}
