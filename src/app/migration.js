// The world's response to The Crossing. Keep the sim independent of sound,
// particles, the camera and the page.
import { clamp, smoothstep, V } from '../core/math.js';
import { createCrossing } from '../sim/crossing.js';
import { createDefence } from '../sim/defence.js';
import { createKeeper } from './keeper.js';

const DEEDS = {
  hart: ['The Crowned Hart', 'There were hoofbeats inside the antlers. When the wood cracked, the sound came from under my feet.'],
  gate: ['The Hollow', 'It came through the arch wearing wings like mine. Something went on singing in the pieces.'],
  stone: ['The note in stone', 'While I stood still, the eye could only listen. I ran the moment it blinked.'],
  herd: ['The Turning Herd', 'I kept pace with the last mare. As we crossed the spiral I heard a hundred hoofbeats in her stride.'],
  deep: ['The note in salt', 'A calf called back from the wrong side of the surface. I carried her voice into the air.'],
  home: ['The Crossing', 'First one shadow crossed the sun, then a second under her fin. The rest of the sky followed.'],
  fire: ['The Red Mountain', 'The red star went out. The mountain took a breath. Then it lifted its wings.'],
};

export function createMigration(game) {
  const { seed, persist, land, wonders, mystery, traveller, flight, audio, juice, living, effects, recordTale, calm } = game;
  let pause = 0;
  function rumble(ms, low, high) {
    if (!calm) game.input.rumble(ms, low, high);
  }
  function impact(seconds, strength) {
    if (!calm) pause = Math.max(pause, seconds);
    rumble(Math.round(seconds * 1300), strength, .52);
    juice.event('thud', { strength });
  }

  function sparks(p, n, speed, colour) {
    // The particle pool integrates each position in place. Never share
    // coordinates with a creature, a spell's impact or a sibling spark.
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996, v = speed * (0.32 + 0.68 * (i % 11) / 10);
      effects.emit([...p], [Math.cos(a) * v, v * Math.sin(i * 17) + 1.45, Math.sin(a) * v],
        colour, 0.034 + i % 4 * 0.016, 0.24 + (i % 7) * 0.076);
    }
  }
  function trail(start, end, power) {
    const dir = V.norm(V.sub(end, start));
    const tint = power > 1 ? [0.33, 0.87, 1] : [1, 0.65, 0.26];
    const n = power > 1 ? 23 : 11;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.2) / n, a = i * 2.39996;
      const vel = V.mad([Math.sin(a) * 1.7, Math.cos(a) * 1.5 + 1, Math.cos(a) * 1.45], dir, 5 + 3 * t);
      effects.emit(V.lerp(start, end, t), vel, tint, 0.023 + 0.035 * t, 0.18 + 0.23 * t);
    }
  }
  function groundEffect(name, { pos, power, end }, b) {
    const at = { x: Math.round(pos[0]), z: Math.round(pos[2]) };
    switch (name) {
      case 'hooflight': sparks(pos, 9, 2.6, [0.3, 0.89, 1]); break;
      case 'comet':
        sparks(pos, 82, 10, [0.75, 0.89, 1]);
        audio.event('thunder', { distance: 187 });
        living.life.quake(at.x, at.z, 120);
        break;
      case 'roll': audio.event('roll'); break;
      case 'gust':
        sparks(pos, 56, 9.4, [0.21, 0.75, 1]);
        audio.event('gate', { index: 5 });
        juice.event('nearmiss', { strength: 0.59 });
        break;
      case 'shift':
        audio.event('transform', { to: 'human', speed: b.speed });
        sparks(pos, 70, 4.5, [1, 0.8, 0.43]);
        break;
      case 'bellow':
        audio.event('roar', { distance: 22, size: 1 });
        audio.event('crossing', { part: 'hollow' });
        living.life.quake(b.x, b.z, 105);
        break;
      case 'snarl': audio.event('growl', { distance: 8, size: 1 }); break;
      case 'belfry':
      case 'unseal':
      case 'inhale':
      case 'toll':
        audio.event('crossing', { part: name });
        if (name === 'toll') {
          juice.event('thud', { strength: 0.56 });
          living.life.quake(b.x, b.z, 146);
        }
        if (name === 'unseal') sparks(pos, 33, 4.3, [0.44, 0.86, 1]);
        break;
      case 'lunge': audio.event('groundSlash', { heavy: true }); break;
      case 'furnace':
        rumble(355, .46, .22);
        audio.event('roar', { distance: 12, size: 1 });
        audio.event('thunder', { distance: 115 });
        living.life.quake(at.x, at.z, 280);
        break;
      case 'gather': audio.event('cinderbolt', { charge: true }); break;
      case 'lash':
        audio.event('groundSlash', { heavy: power > 1 });
        trail(pos, end, power);
        break;
      case 'repel':
        audio.event('clash', { strength: power > 1 ? .78 : .43 });
        impact(power > 1 ? .071 : .035, power > 1 ? .52 : .27);
        sparks(pos, power > 1 ? 42 : 19, 6, power > 1 ? [.3, .84, 1] : [1, .6, .21]);
        break;
      case 'shell':
        rumble(31, .01, .4);
        audio.event('parry', { perfect: false });
        break;
      case 'rend':
      case 'fell': {
        const final = name === 'fell';
        audio.event('clash', { strength: final || power > 1 ? 1 : 0.61 });
        impact(final ? 0.125 : power > 1 ? 0.068 : 0.035, final ? 0.77 : power > 1 ? 0.52 : 0.24);
        sparks([pos[0], pos[1] + 2.2, pos[2]], final ? 146 : power > 1 ? 59 : 26, final ? 13 : 7, [1, 0.54, 0.19]);
        if (final) {
          audio.event('thunder', { distance: 175 });
          living.life.quake(at.x, at.z, 310);
        }
        break;
      }
      case 'hurt':
        keeper.wound();
        impact(0.076, 0.86);
        audio.event('thud', { strength: 0.97 });
        sparks(pos, 26, 5, [1, 0.1, 0.08]);
        break;
      case 'quake':
      case 'starfall':
        audio.event('thud', { strength: 0.93 });
        juice.event('thud', { strength: 0.4 });
        sparks(pos, 65, 9, [1, 0.22, 0.12]);
        break;
      case 'sunbreak':
      case 'ward':
        audio.event('skybolt', { empowered: true });
        audio.event('crossing', { part: 'calf' });
        sparks(pos, 90, 12, [1, 0.91, 0.57]);
        if (name === 'sunbreak') living.life.fright(b.x, b.z, 110);
        else living.life.quake(b.x, b.z, 110);
        break;
    }
  }

  function emit(name, event) {
    const { pos, elder, deed, power, place } = event;
    const b = traveller.body();
    const at = { x: Math.round(pos[0]), z: Math.round(pos[2]) };
    switch (name) {
      case 'singer':
        audio.event('whale', { distance: V.dist(pos, b.pos) });
        audio.event('crossing', { part: 'singer' });
        break;
      case 'hollow':
        audio.event('arrival');
        audio.event('crossing', { part: 'hollow' });
        living.life.quake(b.x, b.z, 190);
        break;
      case 'cry':
        audio.event('cinderbolt', { charge: true });
        break;
      case 'dive':
        audio.event('cinderbolt', { charge: false });
        break;
      case 'strike':
        audio.event('skybolt', { empowered: power > 1 });
        break;
      case 'reflect':
        if (!calm) pause = Math.max(pause, 0.058);
        rumble(65, .16, .85);
        sparks(pos, 34, 8.6, [0.3, 0.84, 1]);
        audio.event('parry', { perfect: true });
        juice.event('nearmiss', { strength: 0.64 });
        break;
      case 'evade':
        juice.event('nearmiss', { strength: 0.5 });
        break;
      case 'cut':
      case 'break':
        if (!calm) pause = name === 'break' ? 0.115 : 0.055;
        if (name === 'break') rumble(162, .89, .51);
        else rumble(53, .33, .43);
        audio.event('clash', { strength: name === 'break' ? 1 : 0.58 });
        juice.event('nearmiss', { strength: 0.68 });
        sparks(pos, name === 'break' ? 112 : 48, 21, [1, 0.68, 0.23]);
        if (name === 'break') {
          if (!elder) audio.event('victory');
          living.life.quake(at.x, at.z, elder ? 340 : 130);
        }
        break;
      case 'wound':
        rumble(112, .8, .61);
        audio.event('thud', { strength: 0.77 });
        juice.event('thud', { strength: 0.75 });
        flight.state.speed = Math.max(24, flight.state.speed * 0.76);
        break;
      case 'watch':
        living.life.quake(at.x, at.z, 200);
        audio.event('gaze');
        break;
      case 'listen': audio.event('abyssalEye', { action: 'watch' }); break;
      case 'answer': audio.event('crossing', { part: 'calf' }); break;
      case 'flee':
        audio.event('thud', { strength: 0.72 });
        living.life.quake(at.x, at.z, 420);
        break;
      case 'taken': traveller.seize('hollow'); break;
      case 'restore':
        recordTale({ title: place, text: 'I took the star out of its crown. For the first time in years, the tree cast a single shadow.', ...at, saw: true });
        sparks(pos, 135, 6, [0.33, 0.91, 0.84]);
        audio.event('victory');
        break;
      case 'refuge':
        recordTale({ title: place, text: 'Where the Hollow hung, a singer has come to rest. I know a little of its wind now.', ...at, saw: true });
        audio.event('crossing', { part: 'singer' });
        break;
      case 'wind':
        flight.surge();
        effects.answer('slipstream', { ...at, y: b.y, yaw: b.yaw, speed: b.speed, form: b.form });
        audio.event('gate', { index: 4 });
        break;
      case 'deed': {
        const [title, text] = DEEDS[deed];
        recordTale({ title, text, ...at, saw: true });
        if (deed === 'home') audio.event('whale', { distance: 124 });
        if (deed === 'deep') audio.event('abyssalEye', { action: 'break' });
        if (deed === 'hart' || deed === 'herd' || deed === 'fire') audio.event('victory');
        if (deed === 'stone' || deed === 'home') audio.event('crossing', { part: deed });
        if (b.form !== 'dolphin') effects.answer('slipstream', { ...at, y: b.y, yaw: b.yaw, speed: b.speed, form: b.form });
        break;
      }
      default: groundEffect(name, event, b);
    }
  }
  const defence = createDefence(living.life, (x, z) => land.heightAt(x, z), emit, game.onDriven);
  const crossing = createCrossing({ seed, persist, land, wonders, stones: mystery.sites.stones, emit, defence, stars: () => game.calls.stars().found });
  const keeper = createKeeper(game, crossing, emit);
  // The large rig, its clips and fire shaders stay off the opening path.
  const c = crossing.state;
  let ready = false, retry = 0;
  function prepareMountain() {
    if (ready || c.loading || !c.done.home || !c.starfall || c.time < retry) return;
    if (!c.trackFire && V.dist(traveller.body().pos, c.mountain.pos) > 8200) return;
    c.loading = true;
    game.bringDragon().then(rig => {
      crossing.armMountain(rig);
      ready = true;
    }).catch(error => {
      retry = c.time + 15;
      console.warn('The dragon could not be loaded', error);
      crossing.tell('The Red Mountain', 'The dragon is out of reach. Trying again shortly.');
    }).finally(() => { c.loading = false; });
  }
  return Object.assign(crossing, keeper, {
    after() {
      keeper.after();
      prepareMountain();
    },
    frozen(dt) {
      if (pause <= 0) return false;
      pause -= dt;
      return true;
    },
  });
}

// Light drains before the attack. The same eye that finds movement over the
// plains looks through the wings of the elder. The aurora stays after it dies.
export function crossingSky(c, sky, omen) {
  if (!c || (c.dark < 0.002 && c.light < 0.002)) return sky;
  const dim = c.dark, glow = c.light;
  const open = c.watch ? smoothstep(0.18, 1.72, c.watch) : c.wyrm?.active ? .84 : c.fight?.elder ? 0.96 : 0;
  const a = c.bearing - (c.watch ? 0 : 0.43), tilt = c.watch ? 0.32 : 0.25;
  const cos = Math.cos(tilt);
  if (dim > 0.001) {
    omen.sky = [Math.sin(a) * cos, Math.sin(tilt), -Math.cos(a) * cos, open * dim];
    omen.void = dim;
    omen.dread = clamp(0.36 * dim + c.tired * 0.6 + (c.fight?.sting || 0) * 0.28);
    omen.calm = dim;
  }
  omen.meteor = Math.max(omen.meteor, glow);
  return {
    ...sky,
    sunE: sky.sunE * (1 - dim * 0.86),
    coverage: sky.coverage * (1 - dim * 0.69 - glow * 0.36),
    night: Math.max(sky.night, dim * 0.87, glow * 0.48),
    mist: sky.mist * (1 + dim * 0.65),
    exposure: sky.exposure * (1 + 0.26 * dim * (1 - sky.night)),
    aurora: Math.max(sky.aurora, glow),
    nightAmbient: sky.nightAmbient.map((n, i) => n + dim * [0.05, 0.068, 0.18][i]),
  };
}
