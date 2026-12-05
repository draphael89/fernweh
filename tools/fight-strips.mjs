// Strips of a fight, for the eye: the same scripted moments drawn as play draws them (two ticks to a
// frame), laid out as contact sheets. A change to the fight camera, to how a hit lands or to how the
// other wizard looks is judged against these, before and after.
//   node tools/fight-strips.mjs [--out DIR] [--only headon,landed,stoop,taken] [--spread] [--root checkout]
// Four scenes, each from a page of its own:
//   headon  both fly straight at each other at top speed: the hardest hit there is
//   landed  the bot in your seat against an idle rival: a hit you land
//   stoop   the rival's bot against an idle you, from its tell to the hit that follows
//   taken   that same hit, tick by tick: a hit you take
// Each scene writes NAME.jpg (the whole frame), NAME-close.jpg (a crop about the one struck) and
// NAME.json (per frame: the tick, both healths, and where each wizard is on the screen).
// --spread prints the damage of every hit across four scripted fights instead.
// --clip YOU,RIVAL films one whole fight between those two seats (say bot,bot or idle,bot) as
// fight-YOU-RIVAL.mp4, a frame every second tick, sixty to the second. It needs ffmpeg. With --page
// each frame is the whole page, so the health bars and the rival's mark are in the film; without, it
// is the world alone. --max TICKS ends it early.
// Nothing here is a judge: it passes nothing and fails nothing.
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', 'out/fight-strips');
const only = arg('--only', 'headon,landed,stoop,taken').split(',');
const GAME = 'index.html?seed=42&paused=1&quality=1&compass=0&mode=fly&hunt=a&duel=1';
const W = 1280, H = 720;
// Where every scene starts: the place tools/duel-check.mjs pins its fights to, for the reason given
// there. A strip made after the game's start has moved still shows the same fight.
const START = { x: 2169.5678925397833, y: 62, z: 2738.9680027786235, yaw: -2.9075431984873896 };
// Ticks before and after the hit at which a frame is kept. Even, since play draws every second tick.
const AROUND = [-12, -8, -4, -2, 0, 2, 4, 8, 12, 18, 26, 40];

// In the page. One tick is 1/120 s.
function kit() {
  const F = window.__fernweh, D = F.hunt.duel, land = F.debug.land, camera = F.debug.camera;
  F.debug.living.life.mercy = 1e9;      // nothing but the other wizard ends a fight
  const canvas = document.querySelector('canvas');
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const blow = (e) => (e.type === 'hit' || e.type === 'glanced') && e.damage > 0;

  // Where a point in the world is on the screen: 0 to 1 across and down, and whether it is in view.
  const onScreen = (p) => {
    const c = camera.sample(1), d = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
    const z = dot(d, c.forward), t = Math.tan(c.fov / 2);
    const x = dot(d, c.right) / (z * t * canvas.width / canvas.height), y = dot(d, c.up) / (z * t);
    return { x: Number((x / 2 + 0.5).toFixed(3)), y: Number((0.5 - y / 2).toFixed(3)), seen: z > 0 && Math.abs(x) < 1 && Math.abs(y) < 1 };
  };

  const scenes = {
    headon() {
      D.reset();
      F.tick(1);
      D.drive(0, 'ram');
      D.drive(1, 'ram');
      const p = D.wizards[0], y = land.surfaceAt(p.pos[0], p.pos[2]) + 300;
      D.place(0, { pos: [p.pos[0], y, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 185 });
      D.place(1, { pos: [p.pos[0] + Math.sin(p.yaw) * 300, y, p.pos[2] - Math.cos(p.yaw) * 300], yaw: p.yaw + Math.PI, pitch: 0, speed: 185 });
    },
    fight(you = 'idle', rival = 'bot') {
      F.tick(1);
      D.drive(0, you);
      D.drive(1, rival);
      const p = D.wizards[0];
      D.place(0, { pos: [p.pos[0], land.surfaceAt(p.pos[0], p.pos[2]) + 300, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
      D.reset();
    },
  };
  scenes.stoop = scenes.taken = scenes.fight;
  scenes.landed = () => scenes.fight('bot', 'idle');

  window.S = {
    // Sets a scene up and ticks, without drawing, until the first blow on `on` (or on anyone). Says on
    // which tick it fell and on which the rival's tell before it began.
    find(name, on, max = 21600) {
      scenes[name]();
      const from = D.events.length;
      for (let i = 1; i <= max; i++) {
        F.tick(1);
        const log = D.events.slice(from), hit = log.find((e) => blow(e) && (on === null || e.on === on));
        if (hit) {
          const tell = log.filter((e) => e.type === 'tell' && e.by === 1 && e.tick <= hit.tick).pop();
          return { ticks: i, hit, tell: tell ? i - (hit.tick - tell.tick) : null };
        }
      }
      return null;
    },

    // Sets the same scene up on a fresh page, ticks to 60 ticks before the first frame wanted, then
    // draws every second tick as play does and keeps a frame at each tick in `at`.
    shoot(name, at) {
      scenes[name]();
      const lead = at[0] >= 60 ? at[0] - 60 : at[0] % 2;
      F.tick(lead);
      let now = lead;
      const frames = [], notes = [];
      for (const t of at) {
        while (now < t) { F.step(2); now += 2; }
        frames.push(F.capture(0));
        const [a, b] = D.wizards;
        notes.push({ tick: t, hp: [Number(a.hp.toFixed(1)), Number(b.hp.toFixed(1))], you: onScreen(a.pos), rival: b.shown ? onScreen(b.pos) : null, phase: b.phase ?? null });
      }
      window.shot = frames;
      return notes;
    },

    // Lays the kept frames out, `cols` to a row, each `w` by `h`. With `about`, each tile is a crop of
    // that size about that point of its frame instead of the whole frame made small.
    async sheet(labels, cols, w, h, about = null) {
      const sheet = document.createElement('canvas');
      sheet.width = cols * w;
      sheet.height = Math.ceil(window.shot.length / cols) * h;
      const g = sheet.getContext('2d');
      g.font = '600 15px ui-monospace, Menlo, monospace';
      g.textBaseline = 'top';
      for (let i = 0; i < window.shot.length; i++) {
        const im = new Image();
        im.src = window.shot[i];
        await im.decode();
        const x = (i % cols) * w, y = Math.floor(i / cols) * h;
        if (about) {
          const cx = Math.min(im.width - w / 2, Math.max(w / 2, about[i].x * im.width)), cy = Math.min(im.height - h / 2, Math.max(h / 2, about[i].y * im.height));
          g.drawImage(im, cx - w / 2, cy - h / 2, w, h, x, y, w, h);
        } else g.drawImage(im, x, y, w, h);
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.fillRect(x, y, g.measureText(labels[i]).width + 12, 22);
        g.fillStyle = '#fff';
        g.fillText(labels[i], x + 6, y + 4);
      }
      return sheet.toDataURL('image/jpeg', 0.9);
    },

    // One fight, filmed: set up, then two ticks and a drawing at a time until it is over.
    start(you, rival) { scenes.fight(you, rival); return true; },
    frame(whole) {
      F.step(2);
      const over = ['won', 'lost', 'draw'].includes(D.state);
      return { over, state: D.state, url: whole ? null : (F.capture(0), canvas.toDataURL('image/jpeg', 0.9)) };
    },

    // Every blow in one fight from a fresh start, for the spread of damage.
    blows(you, rival, max) {
      scenes.fight(you, rival);
      const from = D.events.length;
      for (let i = 0; i < max && !['won', 'lost', 'draw'].includes(D.state); i++) F.tick(1);
      return D.events.slice(from).filter(blow).map((e) => ({ type: e.type, by: e.by, on: e.on, damage: e.damage, closing: e.closing }));
    },
  };
  return true;
}

const rootAt = process.argv.indexOf('--root');
const server = await startServer({ quiet: true, root: rootAt > 0 ? process.argv[rootAt + 1] : undefined });
const save = (name, url) => writeFileSync(join(out, name), Buffer.from(url.split(',')[1], 'base64'));
try {
  await withPage({ width: W, height: H }, async ({ send, evaluate, waitFor }) => {
    const boot = async () => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${server.url}${GAME}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      await evaluate(`(__fernweh.debug.flight.place(${JSON.stringify(START)}), true)`);
      await evaluate('__fernweh.setTime(15), true');
      await evaluate(`(${kit.toString()})()`);
    };

    if (process.argv.includes('--spread')) {
      const all = [];
      for (const [you, rival, max] of [['idle', 'bot', 21600], ['bot', 'idle', 21600], ['bot', 'bot', 36000], ['dodge', 'bot', 21600]]) {
        await boot();
        const blows = await evaluate(`S.blows('${you}', '${rival}', ${max})`);
        all.push(...blows);
        console.log(`${you} against ${rival}: ${blows.map((b) => `${b.type === 'glanced' ? 'g' : ''}${b.damage.toFixed(1)}@${b.closing.toFixed(0)}`).join('  ') || 'no blows'}`);
      }
      const clean = all.filter((b) => b.type === 'hit').map((b) => b.damage).sort((a, b) => a - b);
      const q = (f) => clean[Math.min(clean.length - 1, Math.floor(f * clean.length))];
      console.log(`${all.length} blows, ${clean.length} of them clean hits (each is damage@closing speed, g for a glance)`);
      if (clean.length) console.log(`clean hits: least ${clean[0].toFixed(1)}, median ${q(0.5).toFixed(1)}, upper quarter from ${q(0.75).toFixed(1)}, most ${clean.at(-1).toFixed(1)}`);
      return;
    }

    mkdirSync(out, { recursive: true });
    const clip = arg('--clip', null);
    if (clip) {
      const [you, rival] = clip.split(','), whole = process.argv.includes('--page'), max = Number(arg('--max', 36000));
      const dir = join(out, `fight-${you}-${rival}-frames`), film = join(out, `fight-${you}-${rival}.mp4`);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      await boot();
      await evaluate(`S.start('${you}', '${rival}')`);
      // It runs on for a second and a half after the end, so the end is seen.
      let n = 0, after = 0, state = 'fighting';
      while (n * 2 < max && after < 90) {
        const f = await evaluate(`S.frame(${whole})`);
        const data = whole ? (await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 })).data : f.url.split(',')[1];
        writeFileSync(join(dir, `f${String(n++).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
        if (f.over) { after++; state = f.state; }
      }
      const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', join(dir, 'f%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', film]);
      console.log(made.status === 0 ? `${you} against ${rival}: ${state} after ${n * 2} ticks, ${n} frames, ${film}` : `ffmpeg failed: ${made.stderr}`);
      return;
    }
    for (const name of only) {
      const struck = name === 'landed' ? 1 : name === 'headon' ? null : 0;
      await boot();
      const found = await evaluate(`S.find('${name}', ${struck})`);
      if (!found) { console.log(`${name}: no blow fell`); continue; }
      const even = (t) => t - (t % 2);
      let at, labels;
      // Frames are two ticks apart from the first one kept, so every tick kept is an even count
      // from it: the tick of the blow is then a frame of its own, and "+0" is that tick.
      if (name === 'stoop' && found.tell !== null) {
        const from = found.tell, to = found.ticks + 4, n = 12;
        at = Array.from({ length: n }, (_, i) => from + even(Math.round(((to - from) * i) / (n - 1))));
        labels = at.map((t) => `tell +${((t - from) / 120).toFixed(2)} s`);
      } else {
        const hit = found.ticks;
        at = AROUND.map((d) => hit + d).filter((t) => t >= 0);
        labels = at.map((t) => `${t - hit >= 0 ? '+' : ''}${t - hit} ticks`);
      }
      await boot();
      const notes = await evaluate(`S.shoot('${name}', ${JSON.stringify(at)})`);
      const who = struck === 1 ? 'rival' : 'you';
      const about = notes.map((n) => n[who] ?? n.you);
      save(`${name}.jpg`, await evaluate(`S.sheet(${JSON.stringify(labels)}, 4, ${W / 2}, ${H / 2})`));
      save(`${name}-close.jpg`, await evaluate(`S.sheet(${JSON.stringify(labels)}, 4, ${W / 2}, ${H / 2}, ${JSON.stringify(about)})`));
      writeFileSync(join(out, `${name}.json`), JSON.stringify({ scene: name, hit: found.hit, hitAfterTicks: found.ticks, tellAfterTicks: found.tell, frames: notes.map((n, i) => ({ label: labels[i], ...n })) }, null, 1));
      const seen = notes.filter((n) => n.rival?.seen).length;
      console.log(`${name}: a ${found.hit.type} of ${found.hit.damage.toFixed(1)} on ${found.hit.on ? 'the rival' : 'you'} closing at ${found.hit.closing.toFixed(0)} m/s after ${found.ticks} ticks; the rival in view in ${seen} of ${notes.length} frames`);
    }
    console.log(`written to ${out}`);
  });
} finally {
  await server.close();
}
