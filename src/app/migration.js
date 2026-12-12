// The world's response to The Crossing. Keep the sim independent of sound,
// particles, the camera and the page.
import { clamp, smoothstep, V } from '../core/math.js';
import { createCrossing } from '../sim/crossing.js';

const DEEDS = {
  gate: ['The Hollow', 'It came through the arch wearing wings like mine. Something went on singing in the pieces.'],
  stone: ['The note in stone', 'While I stood still, the eye could only listen. I ran the moment it blinked.'],
  deep: ['The note in salt', 'A calf called back from the wrong side of the surface. I carried her voice into the air.'],
  home: ['The Crossing', 'First one shadow crossed the sun, then a second under her fin. The rest of the sky followed.'],
};

export function createMigration({ seed, persist, land, wonders, mystery, traveller, flight, audio, juice, living, effects, recordTale }) {
  function emit(name, { pos, elder, deed, power, place }) {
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
        audio.event('parry', { perfect: true });
        juice.event('nearmiss', { strength: 0.64 });
        break;
      case 'evade':
        juice.event('nearmiss', { strength: 0.5 });
        break;
      case 'cut':
      case 'break':
        audio.event('clash', { strength: name === 'break' ? 1 : 0.58 });
        juice.event('nearmiss', { strength: 0.68 });
        if (name === 'break') {
          if (!elder) audio.event('victory');
          living.life.quake(at.x, at.z, elder ? 340 : 130);
        }
        break;
      case 'wound':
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
        if (deed === 'stone' || deed === 'home') audio.event('crossing', { part: deed });
        if (b.form !== 'dolphin') effects.answer('slipstream', { ...at, y: b.y, yaw: b.yaw, speed: b.speed, form: b.form });
        break;
      }
    }
  }
  return createCrossing({ seed, persist, land, wonders, stones: mystery.sites.stones, emit });
}

// Light drains before the attack. The same eye that finds movement over the
// plains looks through the wings of the elder. The aurora stays after it dies.
export function crossingSky(c, sky, omen) {
  if (!c || (c.dark < 0.002 && c.light < 0.002)) return sky;
  const dim = c.dark, glow = c.light;
  const open = c.watch ? smoothstep(0.18, 1.72, c.watch) : c.fight?.elder ? 0.96 : 0;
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
