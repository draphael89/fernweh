// What the player is shown of a fight.
//
//   top left   their health, the body they are in, and its three moves with what each is waiting on
//   top        the fight the director has sent (what, how many are left), and the foe last struck
//              or about to strike: its health and what it is doing (ABOUT TO STRIKE, OPEN, REELING)
//   right      the run of hits
//   the world  over each foe near by a small bar, and a mark when it is about to strike; at the
//              edge of the picture an arrow toward one that is about to strike from out of sight;
//              a number where each blow lands, and a word for what was special about it
//
// Everything here is written only when it changes; the marks over the world are moved once a frame.
import { clamp, V } from '../../core/math.js';
import { ATTACKS, FLOW } from './tune.js';

const CSS = `
#unbound-hud .ub-combat-moves { display: flex; gap: 6px; margin-top: 6px; }
#unbound-hud .ub-combat-move { position: relative; padding: 3px 8px 3px 6px; border: 1px solid rgba(255, 244, 224, 0.32); background: rgba(8, 12, 20, 0.46); font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; white-space: nowrap; overflow: hidden; }
#unbound-hud .ub-combat-move kbd { font: inherit; opacity: 0.7; margin-right: 6px; }
#unbound-hud .ub-combat-move > i { position: absolute; inset: 0; transform-origin: 0 50%; background: rgba(8, 12, 20, 0.72); transform: scaleX(0); }
#unbound-hud .ub-combat-move > span { position: relative; }
#unbound-hud .ub-combat-move[data-on="1"] { border-color: #ffd98a; color: #ffd98a; box-shadow: 0 0 12px rgba(255, 200, 110, 0.45); }
#unbound-hud .ub-combat-meter { width: min(280px, 34vw); height: 3px; margin-top: 5px; background: rgba(8, 12, 20, 0.42); }
#unbound-hud .ub-combat-meter > i { display: block; height: 100%; transform-origin: 0 50%; background: #8fd3ff; }
#unbound-hud .ub-combat-banner { text-align: center; text-transform: uppercase; letter-spacing: 0.24em; font-size: 11px; padding: 2px 0 6px; }
#unbound-hud .ub-combat-banner b { font-weight: 400; color: #ffb08a; }
#unbound-hud .ub-combat-banner[data-state="omen"] { animation: ub-combat-pulse 0.8s ease-in-out infinite; }
#unbound-hud .ub-combat-pips { letter-spacing: 0.3em; margin-left: 10px; color: #f0b24a; }
#unbound-hud .ub-combat-tag { display: inline-block; margin-left: 10px; padding: 0 6px; font-size: 10px; letter-spacing: 0.2em; }
#unbound-hud .ub-combat-tag[data-tag="strike"] { background: #c0392b; color: #fff; animation: ub-combat-pulse 0.35s ease-in-out infinite; }
#unbound-hud .ub-combat-tag[data-tag="open"] { background: #f0b24a; color: #1a1208; text-shadow: none; }
#unbound-hud .ub-combat-tag[data-tag="reel"], #unbound-hud .ub-combat-tag[data-tag="flee"], #unbound-hud .ub-combat-tag[data-tag="ward"] { border: 1px solid rgba(255, 244, 224, 0.6); }
#unbound-hud .ub-combat-chain { text-align: right; font-size: clamp(22px, 3vw, 38px); letter-spacing: 0.06em; line-height: 1; color: #ffd98a; transition: opacity 300ms ease; }
#unbound-hud .ub-combat-chain small { display: block; font-size: 10px; letter-spacing: 0.24em; text-transform: uppercase; color: #f6efe2; margin-top: 4px; }
#unbound-hud .ub-combat-marks { position: absolute; inset: 0; overflow: hidden; }
#unbound-hud .ub-combat-mark { position: absolute; left: 0; top: 0; width: 46px; margin-left: -23px; will-change: transform; }
#unbound-hud .ub-combat-mark > u { display: block; height: 4px; background: rgba(8, 12, 20, 0.55); border: 1px solid rgba(255, 244, 224, 0.4); }
#unbound-hud .ub-combat-mark > u > i { display: block; height: 100%; transform-origin: 0 50%; background: #c0392b; }
#unbound-hud .ub-combat-mark > em { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); font-style: normal; font-size: 20px; font-weight: 700; line-height: 1; color: #ff5a3c; text-shadow: 0 0 10px rgba(255, 60, 30, 0.9), 0 1px 3px #000; }
#unbound-hud .ub-combat-mark[data-tag="strike"] > em { animation: ub-combat-pulse 0.3s ease-in-out infinite; }
#unbound-hud .ub-combat-mark[data-tag="open"] > em { color: #ffd98a; font-size: 11px; letter-spacing: 0.16em; text-shadow: 0 1px 3px #000; }
#unbound-hud .ub-combat-mark[data-tag="open"] > u > i { background: #f0b24a; }
#unbound-hud .ub-combat-arrow { position: absolute; left: 0; top: 0; width: 0; height: 0; margin: -11px 0 0 -9px; border-left: 9px solid transparent; border-right: 9px solid transparent; border-bottom: 22px solid #ff5a3c; filter: drop-shadow(0 1px 2px #190b08) drop-shadow(0 0 6px #ff5a3c); will-change: transform; }
#unbound-hud .ub-combat-arrow[data-soft="1"] { border-bottom-color: rgba(255, 244, 224, 0.75); filter: none; animation: none; transform-origin: 50% 50%; }
#unbound-hud .ub-combat-num { position: absolute; left: 0; top: 0; font-size: 15px; font-weight: 700; letter-spacing: 0.04em; color: #ffe2a0; white-space: nowrap; will-change: transform, opacity; text-shadow: 0 1px 4px #000; }
#unbound-hud .ub-combat-num[data-kind="heavy"] { font-size: 24px; color: #fff3cf; }
#unbound-hud .ub-combat-num[data-kind="taken"] { color: #ff7a5c; }
#unbound-hud .ub-combat-num[data-kind="word"] { font-size: 12px; letter-spacing: 0.3em; color: #8fd3ff; }
@keyframes ub-combat-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
`;

const FORMS = { bird: 'On the wing', horse: 'On hooves', wizard: 'On foot', dolphin: 'In the sea' };
const TAGS = { strike: 'About to strike', open: 'Open', reel: 'Reeling', flee: 'Fleeing', ward: 'Warded' };
const MARKS = 10, NUMS = 14;

/** @param {any} S the shared services @param {{ kit: any, foes: any, rivals: any, director: any }} parts */
export function createCombatHud(S, { kit, foes, rivals, director }) {
  const { hud, player, bus, time, combat, keys, game } = S;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const el = (cls, into, tag = 'div') => { const e = document.createElement(tag); e.className = cls; into.appendChild(e); return e; };
  const write = (e, text) => { if (e.textContent !== text) e.textContent = text; };
  const mark = (e, key, v) => { if (e.dataset[key] !== v) e.dataset[key] = v; };

  // ---- the player's own corner
  const mine = hud.panel('health', 'top-left');
  const health = hud.bar(mine, { label: 'Wizard' });
  const meter = el('ub-combat-meter', mine), meterFill = el('', meter, 'i');
  const moves = el('ub-combat-moves', mine);
  const keyOf = Object.fromEntries(keys.card().map((k) => [k.verb, k.keys]));
  const move = Object.fromEntries(['attack', 'heavy', 'special'].map((verb) => {
    const box = el('ub-combat-move', moves);
    box.dataset.verb = verb;
    const fill = el('', box, 'i'), words = el('', box, 'span');
    const key = document.createElement('kbd');
    key.textContent = (keyOf[verb] ?? '').replace('Left button', 'LMB').replace('Mouse', 'LMB');
    words.appendChild(key);
    const name = document.createTextNode('');
    words.appendChild(name);
    return [verb, { box, fill, name, was: -1 }];
  }));

  // ---- the fight, and the foe
  const top = hud.panel('foe', 'top');
  const banner = el('ub-combat-banner', top);
  const foeBar = hud.bar(top, { label: '', foe: true });
  foeBar.el.hidden = true;
  const foeLabel = /** @type {HTMLElement} */ (foeBar.el.querySelector('.ub-label'));
  const foeName = el('', foeLabel, 'span'), foeTag = el('ub-combat-tag', foeLabel, 'span'), foePips = el('ub-combat-pips', foeLabel, 'span');
  const chain = el('ub-combat-chain', hud.panel('combat-chain', 'right'));
  const fall = hud.panel('fallen', 'centre');

  // ---- over the world
  const marks = el('ub-combat-marks', hud.root);
  const pool = Array.from({ length: MARKS }, () => {
    const m = el('ub-combat-mark', marks);
    const bar = el('', m, 'u'), fill = el('', bar, 'i'), sign = el('', m, 'em');
    m.hidden = true;
    return { m, fill, sign };
  });
  const arrows = Array.from({ length: 4 }, () => { const a = el('ub-combat-arrow', marks); a.hidden = true; return a; });
  const nums = Array.from({ length: NUMS }, () => { const n = el('ub-combat-num', marks); n.hidden = true; return { n, at: [0, 0, 0], born: -9, life: 0.9, dx: 0 }; });
  let nextNum = 0;
  function number(at, text, kind = '', life = 0.9) {
    const o = nums[nextNum++ % NUMS];
    Object.assign(o, { at: [...at], born: time.now, life, dx: ((nextNum * 37) % 40) - 20 });
    o.n.textContent = text;
    o.n.dataset.kind = kind;
  }

  let watched = /** @type {any} */ (null), watchedAt = -99;
  bus.on('hit', (told) => {
    const { target, hit, dealt } = told, me = player.combatant;
    if (target === me) {
      if (told.parried) number(told.at, 'PARRY', 'word', 1.1);
      else if (dealt >= 0.5) number(told.at, `-${Math.round(dealt)}`, 'taken');
      return;
    }
    if (hit.by !== me) return;
    // A boss with its own health bar still gets damage numbers and hit feedback.
    watched = target.ownBar ? null : target;
    watchedAt = time.now;
    if (dealt >= 0.5) number(told.at, `${Math.round(dealt)}`, hit.heavy || dealt >= 55 ? 'heavy' : '');
    if (told.air && hit.kind !== 'thrown' && hit.kind !== 'fall') number(V.add(told.at, [0, 1.2, 0]), 'JUGGLE', 'word');
    else if ((target.open ?? 1) > 1) number(V.add(told.at, [0, 1.2, 0]), 'PUNISH', 'word');
  });
  bus.on('attack', (rec) => { if (rec.shifted) number(V.add(player.middle(), [0, 1.6, 0]), 'SHIFT STRIKE', 'word', 1.2); });
  bus.on('combat:broken', ({ c, rival }) => { const who = rival ? rival.c : combat.of(c); if (who) number(V.add(combat.middle(who), [0, 1.6, 0]), 'BROKEN', 'word', 1.1); });
  bus.on('combat:slipped', () => number(V.add(player.middle(), [0, 1.4, 0]), 'SLIPPED', 'word', 1.1));
  bus.on('combat:move', ({ actor, move: name, phase }) => {
    if (!actor.player) return;
    if (phase === 'turns') number(V.add(player.middle(), [0, 1.6, 0]), 'TURNED BACK', 'word', 1.1);
    else if (phase === 'holds') number(V.add(player.middle(), [0, 1.6, 0]), 'HELD', 'word', 1);
    else if (phase === 'armed') number(V.add(player.middle(), [0, 1.6, 0]), name.toUpperCase(), 'word', 1);
  });

  // What every foe is doing, in the HUD's few words.
  function everyone() {
    const out = [];
    for (const f of foes.list()) {
      const cc = combat.of(f.c);
      if (!cc?.alive) continue;
      const striking = f.phase === 'windup' || f.phase === 'leap' || f.phase === 'rush' || f.phase === 'stoop';
      out.push({ c: cc, tag: combat.staggered(cc) || combat.flight(f.c) ? 'reel' : striking ? 'strike' : f.phase === 'recover' ? 'open' : f.phase === 'flee' ? 'flee' : '', sp: f.sp });
    }
    for (const r of rivals.list) {
      if (!r.c.alive) continue;
      out.push({ c: r.c, tag: combat.staggered(r.c) ? 'reel' : r.kit.state.ward.on ? 'ward' : r.mode === 'tell' || r.mode === 'cast' ? 'strike' : r.mode === 'rest' ? 'open' : '', sp: 'rival' });
    }
    return out;
  }

  const moveNames = () => {
    const A = ATTACKS, st = kit.state, form = player.form;
    if (form === 'bird') {
      const b = player.body(), diving = b.pitch < A.bird.bomb.pitch && b.speed > A.bird.bomb.speed;
      return [A.bird.name, st.bomb ? `${A.bird.bomb.name}!` : diving ? A.bird.bomb.name : A.bird.gale.name, A.bird.volley.name, !!st.bomb];
    }
    if (form === 'horse') return [A.horse.name, A.horse.charge.name, A.horse.kick.name, !!st.rush];
    if (form === 'wizard') {
      const up = !!player.legs && !player.legs.man.state.onGround;
      return [st.charge ? A.wizard.orb.name : `${A.wizard.name} · hold: orb`, st.slam ? `${A.wizard.slam.name}!` : up ? A.wizard.slam.name : A.wizard.nova.name, `${A.wizard.ward.name} (hold)`, st.slam];
    }
    return ['', '', '', false];
  };

  return {
    // Once a tick: the words and the bars.
    after() {
      const form = player.form;
      health.set(player.hp / player.maxHp, `${FORMS[form] ?? ''}  ${Math.ceil(player.hp)}`);
      const [a, h, s, heavyOn] = moveNames(), cool = kit.cooling(), st = kit.state;
      const rows = /** @type {[string, string, number, number, boolean][]} */ ([
        ['attack', /** @type {string} */ (a), cool.attack, ATTACKS[form]?.cool ?? 1, !!st.charge],
        ['heavy', /** @type {string} */ (h), cool.heavy, form === 'bird' ? ATTACKS.bird.gale.cool : form === 'horse' ? ATTACKS.horse.charge.cool : ATTACKS.wizard.nova.cool, !!heavyOn],
        ['special', /** @type {string} */ (s), cool.special, form === 'bird' ? ATTACKS.bird.volley.cool : form === 'horse' ? ATTACKS.horse.kick.cool : 1, st.ward.on],
      ]);
      moves.hidden = form === 'dolphin';
      for (const [verb, name, left, of, on] of rows) {
        const m = move[verb], k = Math.round(clamp(left / of) * 40) / 40;
        if (m.name.nodeValue !== name) m.name.nodeValue = name;
        if (k !== m.was) { m.was = k; m.fill.style.transform = `scaleX(${k})`; }
        mark(m.box, 'on', on ? '1' : '0');
      }
      // The thin line under the health: the ward's strength, or an orb gathering.
      const W = ATTACKS.wizard.ward, O = ATTACKS.wizard.orb;
      const share = st.charge ? clamp(st.charge.t / (O.full - O.hold)) : form === 'wizard' ? st.ward.energy / W.most : 0;
      meter.hidden = form !== 'wizard';
      meterFill.style.transform = `scaleX(${Math.round(share * 50) / 50})`;
      meterFill.style.background = st.charge ? '#ffd98a' : st.ward.energy < W.least ? '#c0392b' : '#8fd3ff';

      const n = kit.chain;
      chain.style.opacity = n >= 2 ? '1' : '0';
      if (n >= 2) {
        const text = `×${n}`, bonus = `+${Math.round(Math.min(FLOW.chain.most, FLOW.chain.per * n) * 100)}% harder`;
        if (chain.dataset.n !== text) { chain.dataset.n = text; chain.innerHTML = `${text}<small>${bonus}</small>`; }
      }

      // The fight the director sent.
      const d = director.shown;
      banner.hidden = !d;
      if (d) {
        mark(banner, 'state', d.state);
        const text = d.state === 'omen' ? `${d.say}` : `Fight ${d.round} · ${d.left} of ${d.total} left`;
        if (banner.dataset.text !== text) { banner.dataset.text = text; banner.innerHTML = d.state === 'omen' ? `<b>${text}</b>` : text; }
      }
      // The foe: the one about to strike before the one last struck.
      const all = everyone();
      let show = all.find((f) => f.tag === 'strike');
      if (!show && watched && time.now - watchedAt < 5 && (watched.alive || time.now - watchedAt < 0.8)) show = all.find((f) => f.c === watched) ?? { c: watched, tag: '', sp: '' };
      foeBar.el.hidden = !show;
      mark(hud.root, 'warning', show?.tag === 'strike' ? '1' : '0');
      if (show) {
        foeBar.set(show.c.hp / show.c.maxHp);
        write(foeName, `${show.c.name}`);
        foeTag.hidden = !show.tag;
        mark(foeTag, 'tag', show.tag);
        write(foeTag, TAGS[show.tag] ?? '');
        const pack = show.sp === 'wolf' ? all.filter((f) => f.sp === 'wolf').length : 0;
        write(foePips, pack > 1 ? '●'.repeat(pack) : '');
      }
      const down = player.fallen !== null;
      if (down !== !!fall.firstChild) fall.innerHTML = down ? '<div class="ub-fallen">You fall</div>' : '';
    },

    // Once a frame: what is pinned to the world.
    view(picture) {
      const cam = picture.camera, w = game.canvas.clientWidth || 1280, h = game.canvas.clientHeight || 720;
      if (!cam?.forward || !hud.shown) return;
      const right = V.norm(V.cross(cam.forward, cam.up)), up = V.cross(right, cam.forward), t = Math.tan(cam.fov / 2), aspect = w / h;
      const project = (p) => {
        const d = V.sub(p, cam.pos), ahead = V.dot(d, cam.forward), k = Math.max(Math.abs(ahead), 0.5);
        return { x: (V.dot(d, right) / k / (t * aspect) + 1) / 2, y: (1 - V.dot(d, up) / k / t) / 2, ahead, far: V.len(d) };
      };
      const all = everyone();
      let i = 0, j = 0;
      for (const f of all) {
        const p = project([f.c.x, f.c.y + f.c.height + 0.7, f.c.z]);
        const seen = p.ahead > 0.5 && p.x > 0.02 && p.x < 0.98 && p.y > 0.03 && p.y < 0.97;
        if (seen && p.far < 170 && i < MARKS) {
          const m = pool[i++];
          m.m.hidden = false;
          m.m.style.transform = `translate(${Math.round(p.x * w)}px, ${Math.round(p.y * h)}px) scale(${clamp(26 / p.far, 0.6, 1.25).toFixed(2)})`;
          m.fill.style.transform = `scaleX(${clamp(f.c.hp / f.c.maxHp).toFixed(2)})`;
          mark(m.m, 'tag', f.tag);
          write(m.sign, f.tag === 'strike' ? '!' : f.tag === 'open' ? 'OPEN' : '');
        } else if (!seen && j < arrows.length && (f.tag === 'strike' || p.far < 60)) {
          // Out of sight: an arrow at the edge of the picture, toward it.
          const a = arrows[j++];
          let dx = (p.x - 0.5) * (p.ahead < 0 ? -1 : 1), dy = (p.y - 0.5) * (p.ahead < 0 ? -1 : 1);
          if (p.ahead < 0 && Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) dy = 0.5;
          // Bring urgent arrows inside the health bars and the row of spells.
          const inset = f.tag === 'strike' ? 0.32 : 0.44;
          const s = inset / Math.max(Math.abs(dx), Math.abs(dy), 1e-3);
          a.hidden = false;
          mark(a, 'soft', f.tag === 'strike' ? '0' : '1');
          a.style.transform = `translate(${Math.round((0.5 + dx * s) * w)}px, ${Math.round((0.5 + dy * s) * h)}px) rotate(${Math.atan2(dx, -dy).toFixed(2)}rad)`;
        }
      }
      for (; i < MARKS; i++) pool[i].m.hidden = true;
      for (; j < arrows.length; j++) arrows[j].hidden = true;
      for (const o of nums) {
        const age = time.now - o.born;
        if (age > o.life) { o.n.hidden = true; continue; }
        const p = project(o.at), k = age / o.life;
        o.n.hidden = p.ahead < 0.5;
        o.n.style.opacity = `${clamp(2.2 - 2.2 * k).toFixed(2)}`;
        o.n.style.transform = `translate(${Math.round(p.x * w + o.dx)}px, ${Math.round(p.y * h - 34 * k - 10)}px) translate(-50%, -50%) scale(${(1 + 0.5 * Math.max(0, 1 - k * 6)).toFixed(2)})`;
      }
    },
    /** What the check reads of it. */
    get shown() {
      return {
        marks: pool.filter((m) => !m.m.hidden).length, arrows: arrows.filter((a) => !a.hidden).length,
        numbers: nums.filter((o) => !o.n.hidden).length, foe: foeBar.el.hidden ? null : { name: foeName.textContent, tag: foeTag.hidden ? '' : foeTag.dataset.tag },
        banner: banner.hidden ? '' : banner.textContent, chain: chain.style.opacity === '1' ? chain.dataset.n : '', moves: ['attack', 'heavy', 'special'].map((v) => move[v].name.nodeValue),
      };
    },
    dispose() { style.remove(); marks.remove(); },
  };
}
