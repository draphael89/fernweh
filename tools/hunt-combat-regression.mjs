// Player combat against the Follower and creatures at different heights, plus Skybolt cooldown.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function huntCombat() {
  const f = window.__fernweh;
  const { flight, renderer, traveller } = f.debug;
  const { rules, w } = f.hunt;
  const { life, land } = w;
  const results = {};
  const press = (code) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    f.tick(1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
  };

  f.walk({ x: 3560, z: 1450, heading: 0 });
  w.become('person');
  rules.plain = 'person';
  f.tick(30);
  const me = w.body();
  const spawn = (sp, forward, up) => {
    const c = life.spawn(sp, me.x, me.z - forward);
    c.y = c.py = c.alt = me.y + up;
    return c;
  };
  const high = spawn('raven', 3, 120), low = spawn('raven', 3, 1.8);
  const behind = spawn('raven', -5, 1), tall = spawn('aurochs', 6.3, -2.2);
  life.rebuild();
  press('KeyG');
  results.slashMissesHighRaven = high.alive;
  results.slashHitsLowRaven = !low.alive;
  results.slashRespectsFacing = behind.alive;
  results.slashReachesTallBody = tall.alive && tall.health < 1;
  for (const c of [high, low, behind, tall]) life.remove(c);
  f.tick(90);

  // Record the altitude of a flier in the creature's route, then step the actual pursuit rules.
  const x = 3560, z = 1450, floor = Math.max(land.heightAt(x, z), -0.4);
  const highY = floor + 220;
  function follow(lag = 25) {
    rules.trail.length = 0;
    rules.trail.push({ p: [x, highY, z], t: w.time - 64, still: false });
    rules.follow = { lag, at: null, skin: 'eagle', told: 0 };
    f.tick(1);
  }
  w.beast = null;
  traveller.reset();
  flight.place({ x, y: highY, z: z + 10, yaw: 0, pitch: 0, speed: 80 });
  follow();
  const at = [...rules.follow.at];
  let wolf;
  const render = renderer.render;
  renderer.render = function (frame) {
    wolf = frame.creatures?.find((c) => c.sp === 'wolf' && c.shadowless);
    return render.call(this, frame);
  };
  try { f.capture(1); } finally { renderer.render = render; }
  results.followerBodyAndTargetAgree = !!wolf && Math.abs(wolf.x - at[0]) < 0.01 &&
    Math.abs(wolf.z - at[2]) < 0.01 && Math.abs(wolf.y - floor) < 0.01 &&
    at[1] >= wolf.y && at[1] <= wolf.y + wolf.size;
  press('KeyR');
  f.tick(15);
  results.skyboltMissesAboveFollower = !!rules.follow;

  function diveAt(y) {
    flight.place({ x, y, z: z + 2, yaw: 0, pitch: 0, speed: 92 });
    follow();
    press('KeyG');
    const killed = !rules.follow;
    f.tick(130);
    return killed;
  }
  results.talonsMissAboveFollower = !diveAt(highY);
  results.talonsHitGroundFollower = diveAt(floor + 3);
  flight.place({ x, y: highY, z, yaw: 0, pitch: 0, speed: 85 });
  follow(0.5);
  // A ripe trail only catches its owner when the wolf actually reaches them.
  results.airbornePlayerEscapesContact = !!rules.follow && traveller.form !== 'human';
  rules.follow = null;
  f.tick(90);
  f.walk({ x, z, heading: 0 });
  w.become('wolf');
  rules.wearing = 'wolf';
  rules.grace = 0;
  follow(0.5);
  results.groundFollowerCatchesSkin = rules.wearing === null && !rules.follow;
  f.tick(90);

  f.walk({ x, z: z + 2, heading: 0 });
  w.become('person');
  follow();
  press('KeyG');
  results.slashHitsGroundFollower = !rules.follow && rules.eaten.follower > 0;
  f.tick(130);
  w.become('wolf');
  rules.wearing = 'wolf';
  follow();
  press('KeyG');
  results.wolfMeleeHitsGroundFollower = !rules.follow;

  w.beast = null;
  traveller.reset();
  flight.place({ x, y: floor + 4, z: z + 11, yaw: 0, pitch: 0, speed: 45 });
  follow();
  press('KeyR');
  f.tick(16);
  results.skyboltHitsGroundFollower = !rules.follow;
  return results;
}

function duelRiposte() {
  const f = window.__fernweh, duel = f.hunt.duel, audio = f.debug.audio;
  f.tick(1);
  // Hold both flyers on a clear approach until the rival actually casts a Cinderbolt.
  const pole = [3500, f.debug.land.surfaceAt(3500, 1500) + 250, 1500];
  const place = (id, dz) => duel.place(id, {
    pos: [pole[0], pole[1], pole[2] + dz], yaw: 0, speed: 43,
  });
  const shots = [];
  let fired = false, clash = false;
  const event = audio.event;
  audio.event = function (name, data) {
    if (name === 'cinderbolt' && !data.charge) fired = true;
    if (name === 'clash') clash = true;
    if (name === 'skybolt') shots.push(data.empowered);
    return event.call(this, name, data);
  };
  const key = (code) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    f.tick(1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
  };
  try {
    for (let i = 0; i < 1200 && !fired; i++) {
      place(0, 0); place(1, -105);
      f.tick(1);
    }
    key('KeyR');
    place(0, -94);
    key('KeyC');
    key('KeyR'); // Inside the first cast's cooldown, just after a successful deflection.
    const blocked = shots.length === 1;
    place(0, 200);
    f.tick(315);
    key('KeyR');
    f.tick(315);
    key('KeyR');
    return {
      wardDeflectsRealBolt: fired && clash,
      cooldownBlocksSecondBolt: blocked,
      nextCastSpendsRiposteOnce: shots.length === 3 && shots[0] === false && shots[1] === true && shots[2] === false,
    };
  } finally { audio.event = event; }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 640, height: 360 }, async ({ send, waitFor, evaluate, logs }) => {
    const checks = {};
    for (const [query, exercise] of [['hunt=a', huntCombat], ['hunt=a&duel=1', duelRiposte]]) {
      await send('Page.navigate', { url: server.url + 'index.html?seed=42&paused=1&mode=fly&quality=1&' + query });
      await waitFor('window.__fernweh?.ready', 'game', 240000);
      Object.assign(checks, await evaluate(`(${exercise})()`));
    }
    console.table(checks);
    assert.deepEqual(logs.filter((s) => /^(exception|error):/.test(s)), []);
    assert.deepEqual(Object.keys(checks).filter((name) => !checks[name]), []);
  });
} finally {
  await server.close();
}
