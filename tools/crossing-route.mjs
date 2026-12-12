// Read-only observations and normal player input. This function also runs in
// the page, so it closes over nothing from Node. One decision every 50 ms.
export function pilot(oath, goal = 'home') {
  const F = window.__fernweh, D = F.debug, c = D.crossing;
  const keys = new Set(), seen = new Set(), passes = new Set();
  const key = (code, held) => {
    if (keys.has(code) === held) return;
    window.dispatchEvent(new KeyboardEvent(held ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
    if (held) keys.add(code);
    else keys.delete(code);
  };
  const release = () => { for (const code of keys) key(code, false); };
  const tap = code => { key(code, true); key(code, false); };
  const turn = (b, p) => {
    const angle = Math.atan2(p[0] - b.x, b.z - p[2]) - b.yaw;
    return Math.atan2(Math.sin(angle), Math.cos(angle));
  };
  function steer(b, p, alt) {
    const e = turn(b, p);
    if (b.form === 'bird') {
      const bank = e - 0.345 * b.roll;
      key('KeyD', bank > 0.045);
      key('KeyA', bank < -0.045);
      const pitch = Math.max(-0.46, Math.min(0.46, (alt - b.y) / 150));
      key('KeyW', b.pitch < pitch - 0.075);
      key('KeyS', b.pitch > pitch + 0.075);
      key('Space', alt > b.y + 22 || b.speed < 38);
    } else {
      if (Math.abs(e) > 0.007) D.input.look(Math.max(-65, Math.min(65, e / 0.0024)), 0);
      key('KeyW', Math.abs(e) < 1.3);
    }
  }

  let rolls = 0;
  function hart(b, a, g) {
    if (a?.variant && !a.active && a.distance < 27) {
      release();
      tap('KeyR');
      return;
    }
    if (!a?.active) {
      key('KeyW', true);
      key('ShiftLeft', true);
      return;
    }
    release();
    if (c.choice) {
      seen.add('choice');
      if (a.time > 2.45) tap(oath === 'mercy' ? 'KeyR' : 'KeyG');
      return;
    }
    if (a.window && g.roll > 0.76 && !b.airborne) tap(a.tell === 'shock' ? 'Space' : 'KeyQ');
    if (a.tell === 'stars') {
      seen.add('rain');
      if (a.timing > .67 && a.hearts <= 9 && !g.spell) tap('KeyG');
    }
    if (g.counter) seen.add('counter');
    if (!a.guarded && a.hearts && g.roll > 0.25 && !g.cooldown && !g.charge && !g.hurt && !a.tell && Math.abs(turn(b, a.pos)) < 1) tap('KeyR');
    if (a.distance > 17 && !a.tell) key('KeyW', true);
  }
  function ride(b, m) {
    if (c.form === 'human') {
      release();
      tap('KeyF');
    } else if (c.escape) {
      seen.add('escape');
      release();
      key('KeyW', true);
      key('ShiftLeft', true);
    } else if (c.watch) {
      seen.add('silence');
      release();
    } else if (c.near) {
      release();
      key(b.speed > 1.5 ? 'KeyS' : 'KeyR', true);
    } else {
      steer(b, m.pos);
      key('ShiftLeft', c.distance > 92 && keys.has('KeyW'));
      key('KeyS', b.speed > 22 && c.distance < 60);
      if (c.pursuit?.age > 0.86 && !seen.has('sunbreak')) {
        tap('KeyG');
        seen.add('sunbreak');
      }
    }
  }
  function bell(a, g) {
    if (c.form !== 'human') {
      release();
      tap('Digit3');
    } else if (a && !a.active) {
      release();
      tap('KeyR');
      seen.add('bell');
    } else if (a) {
      if (a.window && g.roll > 0.79 && !D.traveller.body().airborne) tap(a.tell === 'shock' ? 'Space' : rolls++ % 2 ? 'KeyQ' : 'KeyE');
      else if (a.phase === 'open' && !g.cooldown && !g.charge && !g.hurt && g.roll > 0.26) {
        tap(!g.spell && a.hearts <= 9 ? 'KeyG' : 'KeyR');
      } else if (a.tell === 'draw' && !g.cooldown && !g.hurt) {
        key('KeyR', g.charge >= 0 && g.charge < 0.7);
        if (g.charge > 0.54) seen.add('charge');
      } else key('KeyR', false);
      key('KeyW', a.distance > 15.4 && !a.tell);
    }
  }
  function herd(h) {
    if (c.form !== 'horse') {
      release();
      tap('KeyF');
    } else if (h && !h.active) {
      release();
      tap('KeyR');
      seen.add('herd');
    } else if (h) {
      key('ShiftLeft', true);
      key('KeyW', true);
      const a = h.warning;
      if (a && !a.hit) {
        const left = a.time - a.age;
        if (a.kind === 'star' && h.distance < 22 && left < 0.92) tap('KeyG');
        if (a.kind === 'breakers' && left < 0.46 && left > 0.35) tap('Space');
      }
      if (a?.broken) seen.add('protect');
    }
  }

  function fight(h, g) {
    release();
    seen.add(h.haunt || (h.elder ? 'sun' : 'gate'));
    if (h.phase === 'open' && h.ready && h.aimed && h.time > 0.67) tap('KeyR');
    if (h.phase === 'echo' && h.time > 0.93) {
      seen.add('answer');
      tap('KeyR');
    }
    const id = (h.haunt || (h.elder ? 'elder' : 'young')) + h.cycle + (h.follow ? '-second' : '');
    if (h.phase === 'rush' && h.time > h.impact - 0.34 && !passes.has(id)) {
      tap(c.done.gate && !g.spell ? 'KeyG' : rolls++ % 2 ? 'KeyE' : 'KeyQ');
      passes.add(id);
    }
    if (h.ward) seen.add('mirrorwind');
  }
  function fly(b, m, d, g) {
    if (oath === 'thorn' && d.gate && !c.echo && m.kind !== 'bell') {
      const aim = c.valleys.eyrie.pos;
      steer(b, aim, aim[1] + 125);
      if (b.speed < 70) key('Space', true);
      return;
    }
    if (c.perch) {
      release();
      tap('KeyF');
      return;
    }
    const alt = m.pos[1] + (m.spot ? 125 : m.kind === 'voice' ? 120 : m.kind === 'gate' ? 15 : 10);
    steer(b, m.pos, alt);
    if (c.cue === 'wild' || (m.kind === 'gate' && c.distance < 262)) tap('KeyR');
    if (c.distance > 1450 && d.herd && !g.wind) tap('KeyZ');
    if (c.distance > 990 && b.speed < 72) key('Space', true);
    if (g.wind) seen.add('windstep');
  }
  function decide() {
    const b = D.traveller.body(), m = c.mark, d = c.done, g = c.hero;
    seen.add(c.form);
    if (!d.hart) hart(b, c.hart, g);
    else if (!d.stone) ride(b, m);
    else if (b.landing || c.form === 'landing') release();
    else if (c.hart?.variant && b.form === 'human') hart(b, c.hart, g);
    else if (m?.kind === 'bell' && b.form === 'human' && c.distance < 95) bell(c.bell, g);
    else if (m?.kind === 'herd' && b.form === 'human' && (c.herd || c.distance < 95)) herd(c.herd);
    else if (b.form === 'human') {
      release();
      steer(b, m.pos);
      key('KeyW', false);
      if (Math.abs(turn(b, m.pos)) < 0.07 && (!c.moment || c.moment.until - c.time < 4.65)) tap('Digit1');
    } else if (c.fight) fight(c.fight, g);
    else if (!d.home || (goal === 'grove' && m)) fly(b, m, d, g);
    else release();
  }
  return (batch = 200) => {
    for (let i = 0; i < batch; i++) {
      const finished = goal === 'home' ? c.done.home : goal === 'grove' ? c.starfall : !c.fight;
      if (D.traveller.caught || finished) { release(); break; }
      if (c.time >= 2.1) decide();
      F.tick(6);
    }
    return {
      time: c.time, done: c.done, seen: [...seen], lost: c.retry?.what, form: c.form, oath: c.oath,
      target: c.mark?.kind, distance: Math.round(c.distance), phase: (c.hart || c.bell || c.fight)?.phase,
      freed: [...c.freed], health: c.hero.health,
    };
  };
}

// Like pilot(), runs inside the page. No time travel, teleport or combat
// state edits. Wait a fraction of a second to react to each gold cue.
export function expedition(phase = 'climb') {
  const D = window.__fernweh.debug, c = D.crossing;
  const held = new Set();
  const key = (code, down) => {
    if (held.has(code) === down) return;
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
    if (down) held.add(code);
    else held.delete(code);
  };
  if (phase === 'climb') return () => {
    if (c.perch || c.retry) {
      for (const k of held) key(k, false);
      return true;
    }
    const b = D.traveller.body(), p = c.mountain.pos;
    const a = Math.atan2(p[0] - b.x, b.z - p[2]) - b.yaw;
    const bank = Math.atan2(Math.sin(a), Math.cos(a)) - .345 * b.roll;
    key('KeyD', bank > .045);
    key('KeyA', bank < -.045);
    key('Space', true);
    return false;
  };
  const seen = new Set();
  let react = null, left = false;
  return () => {
    if (c.retry || c.done.fire) return seen.size === 3 && c.done.fire;
    const a = c.wyrm, h = c.hero;
    if (!a) return false;
    const charge = a.phase === 'open' || a.phase === 'bound';
    key('KeyR', charge && !h.hurt && !h.cooldown && h.charge >= 0 && h.charge < .94);
    if (a.window) {
      react ??= c.time + .14;
      if (c.time >= react) {
        seen.add(a.tell);
        const button = a.tell === 'shock' ? 'Space' : (left = !left) ? 'KeyQ' : 'KeyE';
        key(button, true);
        key(button, false);
        react = Infinity;
      }
    } else react = null;
    return false;
  };
}
