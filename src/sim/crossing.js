// Permanent deeds and temporary encounters in the Keeper's journey. Only
// the former cross a page load. A broken fight resumes from its approach.
import { clamp, damp, smoothstep, V, wrap } from '../core/math.js';
import { readJson, writeJson } from '../core/storage.js';
import { headland, groundStart } from './headland.js';
import { createHart, leaveHart, leadHart, freshHero, tickHero, groundMagic, wound, rawDistance, counter } from './hart.js';
import { createHollow } from './hollow.js';
import { valleys } from './valleys.js';
import { createRun, parting, followMare } from './herd.js';
import { findGrove, blessings } from './groves.js';
import { createBell } from './bell.js';
import { createWyrm } from './wyrm.js';
import { redMountain } from '../world/provinces.js';

const dist = (b, p) => Math.hypot(p[0] - b.x, p[2] - b.z);
const air = b => b.form === 'bird' && !b.landing;
const REEF = [0, -14, 0]; // The Gorgonian Gate, the submerged twin of the arch.
const sounding = b => b.form === 'dolphin' && !b.surfacing
  && (b.depth >= 120 || (b.depth >= 12 && dist(b, REEF) <= 62));
const REACH = 18;
const STILL = 0.7;
const ESCAPE = 42;
const VIGIL = 4.6;

export function createCrossing({ seed, persist, land, wonders, stones, emit, defence, stars = () => 0 }) {
  const key = `fernweh:${seed}:crossing`;
  const saved = persist ? readJson(key, {}) : {};
  const arch = wonders.list.find(w => w.id === 'home-arch');
  const { yaw } = wonders.departure;
  const gate = [arch.pos[0], Math.max(0, arch.pos[1]) + 56, arch.pos[2]];
  const surface = (px, pz) => Math.max(0, land.surfaceAt(px, pz));
  const path = headland(seed, land, wonders, stones);
  const oath = ['mercy', 'thorn'].includes(saved?.oath) ? saved.oath : null;
  const done = { hart: !!oath, stone: false, gate: false, herd: false, home: false, deep: false };
  done.stone = done.hart && saved.stone === true;
  done.gate = done.stone && saved.gate === true;
  const freed = new Set(done.gate && Array.isArray(saved.refuges)
    ? saved.refuges.filter(id => typeof id === 'string' && /^(?:home-(?:isles|spire)|c-?\d+,-?\d+)$/.test(id)) : []);
  const awakened = new Set(done.gate && Array.isArray(saved.groves)
    ? saved.groves.filter(id => typeof id === 'string' && /^(?:home-tree|c-?\d+,-?\d+)$/.test(id)) : []);
  const voices = wonders.list.filter(w => w.id === 'home-isles' || w.id === 'home-spire');
  const places = valleys(seed, land, path, voices.find(w => w.kind === 'isles'), voices.find(w => w.kind === 'spire'));
  const { meadow, eyrie, road } = places;
  done.herd = done.gate && (saved.herd === true || freed.has(meadow.voice.id));
  const glades = new Map();
  function glade(tree) {
    if (!glades.has(tree.id)) {
      glades.set(tree.id, findGrove(land, tree, [meadow.pos, eyrie.pos, ...road.points.map(([x, z]) => [x, 0, z])]));
    }
    return glades.get(tree.id);
  }
  const homeTree = wonders.list.find(w => w.id === 'home-tree' && w.kind === 'tree');
  const at = (x, z) => land.footingAt?.(x, z) ?? land.heightAt(x, z);
  const unbound = () => voices.every(w => freed.has(w.id));
  done.home = done.gate && unbound() && saved.home === true;
  done.deep = done.home && saved.deep === true;
  done.fire = done.home && awakened.size > 0 && saved.fire === true;
  const mountain = redMountain(seed);
  const trackFire = done.home && awakened.size > 0 && !done.fire && saved.track === 'mountain';
  const hero = freshHero();
  if (oath === 'mercy') hero.health = hero.max = 4;
  const c = {
    done, hero, oath, path, defence, predator: null, form: 'human', hart: null, choice: false, pursuit: null, firstWing: 0,
    grace: oath === 'mercy' ? leaveHart(path, at, true, done.stone) : null,
    time: 0, fight: null, veil: 0, dark: 0, light: 0, bearing: yaw, watch: 0, listen: 0,
    mark: null, distance: 0, reply: null, canSound: false, cue: '', moment: null,
    run: null, tired: 0, beacon: 0, saved: true, retry: null, near: false, escape: null,
    valleys: places, herd: null, parting: null, bell: null, perch: null, echo: freed.has(eyrie.voice.id),
    refuges: [], sentry: null, routeTime: 0, freed, breach: 0, routes: [],
    stars: 0, awakened, starfall: awakened.size > 0, grove: null, footing: at, offshore: 0,
    mountain, trackFire, camp: trackFire && saved.camp === true, wyrm: null, loading: false, current: 0, ember: 0,
    pinned: done.gate && voices.some(v => v.id === saved.track && !freed.has(v.id)) ? saved.track : null,
  };
  blessings(c, stars());
  let boon = null, wasCaught = false;
  let enemy = null, called = false, spinning = false, charging = 0, wait = 0;
  let scan = 0, introduced = false, heard = 0, hunting = null, march = 0, still = 0;
  let rival = null, nearby = null, route = '', lastForm = '', quarry = null, running = null, ringing = null;
  let wyrm = null, rig = null;
  const stone = path.stone;
  const position = s => [s.x, surface(s.x, s.z), s.z];
  const ready = () => done.gate && unbound() && !done.home;

  function tell(title, line, duration = 5) {
    c.moment = { title, line, until: c.time + duration };
  }

  function save() {
    if (persist) c.saved = writeJson(key, { ...done, oath: c.oath, refuges: [...freed],
      track: c.trackFire ? 'mountain' : c.pinned, camp: c.camp, groves: [...awakened] });
  }

  function complete(deed, b) {
    done[deed] = true;
    save();
    c.beacon = 7;
    wait = 5;
    emit('deed', { deed, pos: [...b.pos] });
    hero.health = hero.max;
    if (deed === 'hart') {
      c.choice = false;
      c.grace = leaveHart(path, at, c.oath === 'mercy', false, c.hart);
      c.hart = hunting = null;
      tell('Horse  ·  Sunbreak', c.oath === 'mercy' ? 'A heart spared. Its pulse beats alongside yours.' : 'You take the crown. Its thorns burn in your hands.', 6.4);
      emit('shift', { pos: b.pos });
    }
    if (deed === 'stone') {
      openWind();
      tell('Bird  ·  First flight', 'The wind remembers the shape of your wings.', 6.3);
    }
    if (deed === 'gate') {
      tell('Spell  ·  Mirrorwind', 'Two voices cry out. One from the herd, one from the mountain bell.', 6.4);
    }
    if (deed === 'herd') {
      hero.spell = 0;
      tell('Spell  ·  Windstep', 'The mare gives you her stride. The hunter flees to the islands.', 6.4);
    }
    if (deed === 'deep') tell('The note in salt', 'A small voice lifts you. Call as you leave the sea to catch its wind.');
    if (deed === 'fire') {
      hero.spell = hero.wind = 0;
      tell('Spell  ·  Emberwind', 'The dragon flies free. Windstep now carries you above the clouds.', 7.5);
    }
    if (deed === 'home') {
      wonders.whale.reunion = c.run = { pos: [...b.pos], yaw: b.yaw, speed: clamp(b.speed, 40, 90), time: 0 };
      tell('The Crossing', 'A calf answers. Then the whole sky does.', 4.5);
    }
  }

  // The first beat of the new wings has a destination. A line of thermals
  // bridges the coast and the arch. The last ring leaves space to aim.
  function openWind() {
    const { x, z } = stone;
    const from = position(stone);
    if (Math.hypot(x - gate[0], z - gate[2]) > 650) {
      wonders.layRings('tide', [x + (gate[0] - x) * 0.16, Math.max(105, from[1] + 52), z + (gate[2] - z) * 0.16], gate, 5);
    }
  }
  if (done.stone) openWind();
  if (done.gate && !done.home) wonders.roost(-300, 275, -1330);

  // Scan on the same slow beat as the standing stones. Only keep nearby
  // bodies in the render list, even after a very long expedition.
  function findRefuges(b) {
    c.refuges.length = 0;
    nearby = null;
    let best = 2400, near = 1250, tree = null;
    for (const w of wonders.list) {
      if (w.kind === 'tree') {
        const d = dist(b, w.pos);
        if (d < near) { tree = w; near = d; }
        continue;
      }
      if (w.kind !== 'isles' && w.kind !== 'spire') continue;
      const d = V.dist(b.pos, w.pos);
      if (d < 7200 && freed.has(w.id)) c.refuges.push(w);
      if (d < best) { best = d; nearby = w; }
    }
    if (!c.hart?.active) c.grove = tree ? glade(tree) : null;
    if (c.grove && awakened.has(c.grove.tree.id) && !c.fight && !c.bell?.active && !c.herd?.active
      && hero.health && hero.health < hero.max && V.dist(b.pos, c.grove.pos) < 34) {
      hero.health = hero.max;
      emit('unseal', { pos: c.grove.pos });
      tell(c.grove.tree.name, 'You rest in the shelter of the roots.');
    }
  }

  function visit(b, press) {
    if (!nearby || c.run) return;
    const free = freed.has(nearby.id);
    // The two captive voices cannot be freed like an ordinary wild refuge.
    if (!free && (nearby === eyrie.voice || nearby === meadow.voice && !done.herd)) return;
    if (!free) c.sentry = nearby;
    if (V.dist(b.pos, nearby.pos) > 560) return;
    if (!press) c.cue = free ? 'wind' : 'wild';
    else if (free) {
      wait = 7;
      emit('wind', { pos: b.pos });
    } else {
      c.sentry = null;
      begin(b, true, nearby);
    }
  }

  const harrier = { kind: 'voice', pos: meadow.voice.pos, name: meadow.voice.name, voice: meadow.voice };
  const destination = v => v === eyrie.voice ? eyrie : done.herd ? harrier : meadow;
  function pin(id, b) {
    if (id === 'mountain' && done.home && c.starfall && !done.fire && !c.wyrm?.active) {
      c.trackFire = !c.trackFire;
      c.routeTime = 0;
      c.beacon = 6;
      setMark(b);
      save();
      return;
    }
    if (c.routes.length < 2 || !c.routes.some(p => p.voice.id === id)) return;
    c.pinned = c.pinned === id ? null : id;
    quarry = null;
    c.beacon = 6;
    setMark(b);
    save();
  }
  function landing(b) {
    // A nearby tree offers a detour without overwriting a bearing the
    // traveller pinned. Story landings take priority inside their own circle.
    const grove = c.grove;
    if (grove && !awakened.has(grove.tree.id) && !c.run && !c.herd && !c.bell && b.form !== 'dolphin'
        && (!c.mark || dist(b, c.mark.pos) > 500) && dist(b, grove.pos) < 385) c.mark = grove;
    const goal = c.mark;
    c.distance = goal ? dist(b, goal.pos) : 0;
    if (!goal?.spot || !air(b)) return;
    const delta = b.y - goal.pos[1];
    const ready = goal === mountain
      ? c.distance < 410 && delta >= -90 && delta <= 620
      : c.distance <= 315 && delta >= -96 && delta <= 385;
    if (ready) c.perch = goal.spot;
  }

  function setMark(b) {
    const w = wonders.whale;
    c.perch = null;
    c.routes.length = 0;
    c.near = !done.stone && Math.hypot(stone.x - b.x, stone.z - b.z) < REACH;
    if (!done.hart) {
      const [x, z] = path.den;
      c.mark = { kind: 'hart', pos: c.hart?.pos || [x, surface(x, z), z], name: 'The Crowned Hart' };
    } else if (!done.stone) c.mark = { kind: 'stone', pos: position(stone), name: 'The standing stone' };
    else if (!done.gate) c.mark = { kind: 'gate', pos: gate, name: arch.name };
    else if (ready()) c.mark = { kind: 'singer', pos: w.pos, name: w.name };
    else if (!done.home) {
      // Whichever voice you approach first is the one you hear. A margin
      // prevents the compass flickering on the watershed between them.
      if (quarry && freed.has(quarry.id)) quarry = null;
      for (const v of voices) {
        if (freed.has(v.id)) continue;
        c.routes.push(destination(v));
        if (c.pinned) {
          if (v.id === c.pinned) quarry = v;
        } else if (!quarry || V.dist(destination(v).pos, b.pos) + 180 < V.dist(destination(quarry).pos, b.pos)) quarry = v;
      }
      c.mark = destination(quarry);
    } else if (b.form === 'dolphin' && !done.deep) c.mark = { kind: 'deep', pos: REEF, name: 'The Gorgonian Gate' };
    else if (c.starfall && !done.fire && b.form !== 'dolphin' && !c.run && (c.trackFire || dist(b, mountain.pos) < 3400)) c.mark = mountain;
    else c.mark = !c.run && !c.starfall && homeTree && air(b) ? glade(homeTree) : null;
    landing(b);
  }

  function begin(b, elder, place = null) {
    rival = place;
    c.bearing = b.yaw;
    enemy = createHollow({ body: b, elder, surface, emit, haunt: place?.kind,
      capacity: hero.max, health: hero.health, oath: c.oath, echo: c.echo });
    c.fight = enemy.state;
    c.fight.ward = c.veil;
    c.veil = 0;
    c.moment = null;
    emit('hollow', { pos: c.fight.pos, elder });
  }

  function endEncounter() {
    c.predator = null;
    c.veil = 0;
    wyrm = c.wyrm = null;
    rival = hunting = c.hart = c.pursuit = null;
    running = c.herd = null;
    ringing = c.bell = null;
    c.choice = false;
    enemy = c.fight = c.reply = c.escape = c.moment = null;
    wait = 7;
    charging = c.listen = c.watch = still = c.offshore = 0;
  }

  function taken(b, what) {
    c.retry = { what, grove: c.grove, pos: [...b.pos], yaw: b.yaw, place: rival };
    endEncounter();
    emit('taken', { pos: [...b.pos] });
  }

  // All contacts in a single stampede are one blow. A timed escape
  // works against wildlife too. A fresh roll does not carry across forms.
  function survive(b, spin, attacker) {
    if (!hero.health || c.retry) return false;
    if (hero.safe || c.run) return true;
    const dodge = air(b) ? spin || c.veil > 0 : b.form === 'human' && hero.roll < .38;
    if (dodge) {
      counter(hero, b, emit);
      defence?.parry(attacker);
      c.veil = 0;
      hero.safe = 1.36;
    } else wound(hero, b, emit);
    return hero.health > 0;
  }

  function freeVoice(place) {
    wonders.discover(place);
    freed.add(place.id);
    if (voices.includes(place)) c.pinned = null;
    save();
    scan = 0;
    hero.health = hero.max;
    hero.spell = 0;
    if (ready()) wonders.roost(-300, 275, -1330, 40);
    tell(place.name, ready() ? 'Both voices rise. The Old Singer answers from the bay.'
      : 'A singer settles here. Call on your return to ride its wind.');
    emit('refuge', { pos: place.pos, place: place.name });
    wait = 7;
  }

  function fight(dt, b, press, rolled, spell) {
    const h = c.fight;
    if (!h.hearts) {
      // The victory is already banked. Let the feathers scatter for the
      // full beat if the player stays on the wing.
      if (air(b)) enemy.advance(dt, b, false, false, false);
      if (!air(b) || h.result === 'won') enemy = c.fight = null;
      return;
    }
    if (!air(b)) {
      // The other shapes can break pursuit, but the heart heals in the meantime.
      tell('Below its reach', 'Return on the wing when you are ready.');
      wait = 5;
      enemy = c.fight = rival = null;
      return;
    }
    if (spell && done.gate && !hero.spell && enemy.ward()) {
      hero.spell = hero.spellDelay = 9;
      emit('ward', { pos: b.pos });
    }
    enemy.advance(dt, b, press, rolled, called);
    hero.health = c.fight.feathers;
    if (h.result === 'taken') taken(b, rival ? 'wild' : h.elder ? 'singer' : 'gate');
    else if (!h.hearts) {
      h.feathers = h.capacity;
      if (rival) {
        freeVoice(rival);
        rival = null;
        emit('wind', { pos: [...b.pos] });
      } else {
        if (!h.elder) wonders.roost(-300, 275, -1330, 40);
        complete(h.elder ? 'home' : 'gate', b);
      }
    }
  }

  // Let the voice build in the stone. At the first opening of the eye there is
  // time to let go. When it blinks, ride out of its reach in any direction.
  function listen(dt, b) {
    if (c.escape) {
      const f = c.escape;
      f.time += dt;
      f.remaining = Math.max(0, ESCAPE - dist(b, f.from));
      f.progress = 1 - f.remaining / ESCAPE;
      if (!f.remaining) {
        c.escape = null;
        complete('stone', b);
      }
      return;
    }
    if (c.watch > 0) {
      // The eye opens even if Call is still held. Give the rider time
      // to read the cue. Leaving the circle breaks the link without a death.
      if (!c.near) {
        c.watch = charging = c.listen = 0;
        return;
      }
      const quiet = !b.singing && Math.abs(b.speed) < STILL && !b.airborne;
      if (quiet || c.watch < 1.65) c.watch += dt;
      else c.tired = .4;
      if (c.watch >= VIGIL) {
        c.watch = charging = c.listen = 0;
        c.escape = { time: 0, from: [...b.pos], remaining: ESCAPE, progress: 0 };
        emit('flee', { pos: b.pos });
      }
      return;
    }
    const singing = c.near && b.singing && Math.abs(b.speed) < STILL;
    charging = clamp(charging + dt * (singing ? 1 : -1.6), 0, 2);
    c.listen = charging / 2;
    if (c.listen >= 1) {
      c.watch = dt;
      c.bearing = b.yaw;
      emit('watch', { pos: b.pos });
    }
  }

  // The deep note is a call and response. Sound below the swell, then wait for
  // the pale pupil and answer before it reaches you. Surfacing breaks the link.
  function sound(dt, b, press) {
    if (!c.reply) {
      if (c.canSound && press) {
        c.reply = { time: 0, open: false, pos: [...b.pos], yaw: b.yaw };
        emit('listen', { pos: b.pos });
      }
      return;
    }
    if (b.form !== 'dolphin' || b.surfacing || b.depth < 3) {
      c.reply = null;
      return;
    }
    const r = c.reply;
    r.time += dt;
    if (!r.open && r.time >= 2.4) {
      r.open = true;
      emit('answer', { pos: r.pos });
    }
    // Approach out of the blue. Stop short of rock in very shallow water.
    const reach = 2 + 35 * (1 - smoothstep(0, 4.35, r.time));
    const dx = Math.sin(b.yaw), dz = -Math.cos(b.yaw);
    let range = 1;
    while (range < reach && land.heightAt(b.x + dx * range, b.z + dz * range) < b.y - 1) range += 1.5;
    r.pos = [b.x + dx * range, clamp(b.y + Math.sin(b.pitch) * range * 0.65, land.heightAt(b.x + dx * range, b.z + dz * range) + 1, -1.5), b.z + dz * range];
    r.yaw = b.yaw;
    if (r.open && press) {
      c.reply = null;
      complete('deep', b);
    } else if (r.time >= 4.35) taken(b, 'deep');
  }

  function ride(dt, b, cmd, press) {
    if (!running) {
      running = createRun({ road, ground: at, hero, emit });
      c.herd = running.state;
      tell('The Turning Herd', 'A mare runs here every night. She never reaches the others.', 4.2);
    }
    const h = c.herd;
    if (h.active && c.form === 'horse') groundMagic(dt, c, b, { ...cmd, sing: false }, emit, null);
    running.advance(dt, b, c.form === 'horse' && press);
    if (h.active) c.moment = null;
    if (h.lost) taken(b, 'herd');
    if (h.won) {
      c.parting = parting(h, meadow.voice.pos);
      running = c.herd = null;
      complete('herd', b);
    }
  }

  function summit(dt, b, cmd, press) {
    if (!ringing) {
      ringing = createBell({ site: eyrie, ground: at, hero, emit });
      c.bell = ringing.state;
      tell('The Bell of Morrow', 'Between the tolls, you can hear the child inside.');
    }
    const h = c.bell;
    ringing.advance(dt, b, press);
    if (!h.active) return;
    c.moment = null;
    groundMagic(dt, c, b, cmd, emit, h);
    if (!h.hearts) {
      c.echo = true;
      freeVoice(eyrie.voice);
      tell('Blessing  ·  Echo', 'Your first perfect roll after a wound restores a heart in each sky battle.', 9.7);
      emit('unseal', { pos: h.pos });
    }
    if (!hero.health) taken(b, 'bell');
  }

  function restoreGrove() {
    const { tree, pos } = c.grove;
    const first = !c.starfall;
    awakened.add(tree.id);
    wonders.discover(tree);
    c.starfall = true;
    hero.health = hero.max;
    hero.spell = 0;
    save();
    emit('restore', { place: tree.name, pos });
    if (first) tell('Spell  ·  Starfall', done.home
      ? 'Hold a strike until it turns white. A red star burns on the horizon. Look in your journal.'
      : 'Hold a heavy strike until it turns white. A star falls where you aim.', 8.6);
    else tell(tree.name, 'The roots remember you. Return here to mend your wounds.');
  }

  function hunt(dt, b, cmd, press, variant) {
    if (!hunting) {
      const den = variant ? [c.grove.pos[0], c.grove.pos[2]] : path.den;
      hunting = createHart({ den, ground: at, emit, hero, variant });
      c.hart = hunting.state;
      if (variant) tell('The Ashen Hart', 'A star has taken root in its skull.', 4);
    }
    const h = c.hart;
    hunting.advance(dt, b, press);
    if (h.active) c.moment = null;
    if (h.hearts) {
      groundMagic(dt, c, b, cmd, emit, h.active ? h : null);
      if (!h.hearts && variant) restoreGrove();
    } else choose(dt, h, b, cmd, press);
    if (!hero.health) taken(b, variant ? 'grove' : 'hart');
  }

  function choose(dt, h, b, cmd, press) {
    // Make a deliberate choice. Finish an attack string or release a held
    // charge before either button can commit the player to an oath.
    still = cmd.sing || cmd.spell ? 0 : still + dt;
    if (h.time >= 1.6 && !c.choice && still >= .36) {
      c.choice = true;
      emit('singer', { pos: h.pos });
    } else if (c.choice && (press || cmd.spell)) {
      c.oath = cmd.spell ? 'thorn' : 'mercy';
      if (c.oath === 'mercy') hero.max++;
      complete('hart', b);
    }
  }

  // Reaching the lip is the checkpoint. Flying off is always allowed.
  // The next approach faces a whole star, even after a mid-fight reload.
  function highCountry(dt, b, cmd) {
    const near = dist(b, mountain.pos);
    if (c.camp && near > 1700) {
      c.camp = false;
      save();
    }
    const onRock = b.form === 'human' && !b.landing && near < 84 && Math.abs(b.y - mountain.pos[1]) < 25;
    if (!done.fire && onRock && !c.camp) {
      c.camp = c.trackFire = true;
      save();
    }
    if (near > 1200 || (c.wyrm?.active && !onRock)) wyrm = c.wyrm = null;
    if (!rig || near > 1200 || c.fight || (!onRock && !done.fire && near < 84 && b.form === 'human')) return false;
    if (!wyrm) {
      wyrm = createWyrm({ site: mountain, ground: at, rig, hero, emit, free: done.fire });
      c.wyrm = wyrm.state;
    }
    if (done.fire && c.wyrm.time > 14) return false;
    wyrm.advance(dt, b);
    if (!onRock || done.fire) return false;
    groundMagic(dt, c, b, cmd, emit, c.wyrm);
    if (!hero.health) taken(b, 'mountain');
    else if (!c.wyrm.hearts) {
      c.camp = c.trackFire = false;
      complete('fire', b);
    }
    return true;
  }

  function field(dt, b, cmd, press) {
    if (!done.stone && b.swimming && at(b.x, b.z) < -2.5) {
      c.offshore += dt;
      if (c.offshore > 7) return taken(b, 'shore');
    } else c.offshore = 0;
    if (!done.hart) return hunt(dt, b, cmd, press, false);
    // Rewards are saved on the winning hit. The remaining animation can
    // be left at any point without having to clear the encounter again.
    if (c.bell?.phase === 'fall') {
      ringing.advance(dt, b, false);
      if (c.bell.time > 2.7) ringing = c.bell = null;
      return;
    }
    if (c.hart?.phase === 'fall') {
      hunting.advance(dt, b, false);
      if (c.hart.time > 1.6) hunting = c.hart = null;
      return;
    }
    const grove = c.grove;
    if (grove && !awakened.has(grove.tree.id) && dist(b, grove.pos) < 122 && !c.herd?.active && !c.bell?.active) {
      return hunt(dt, b, cmd, press, true);
    }
    hunting = c.hart = null;
    // A small island can put the edges of the two arenas together. Let
    // a Keeper on foot reach the Bell without abandoning an active rescue.
    const atBell = done.gate && !c.echo && c.form === 'human' && dist(b, eyrie.pos) < 106;
    if (done.gate && !done.herd && (c.herd?.active || (!atBell && dist(b, meadow.pos) < 95))) {
      ride(dt, b, cmd, press);
      return;
    }
    running = c.herd = null;
    if (atBell) {
      summit(dt, b, cmd, press);
      return;
    }
    ringing = c.bell = null;
    groundMagic(dt, c, b, cmd, emit, null);
    if (!done.stone) descent(dt, b);
  }

  function descent(dt, b) {
    if (c.form === 'horse' || c.watch || c.escape) listen(dt, b);
    else c.listen = charging = 0;
    if (c.watch || c.escape || c.retry || done.stone || c.distance < 33) {
      c.pursuit = null;
      return;
    }
    // The eye follows the descent. The patches it brands stop tracking the
    // rider well before the stars fall. Run, dodge or spend the new spell.
    const travelled = rawDistance(b, [path.den[0], 0, path.den[1]]);
    if (travelled < 35) return;
    march += dt;
    if (!c.pursuit && march > 1.9) {
      const reach = Math.max(0, b.speed * 0.31);
      const x = b.x + Math.sin(b.heading) * reach, z = b.z - Math.cos(b.heading) * reach;
      c.pursuit = { age: 0, pos: [x, at(x, z), z], radius: 8, hit: false };
      emit('cry', { pos: c.pursuit.pos });
    }
    const star = c.pursuit;
    if (!star) return;
    star.age += dt;
    if (star.age >= 1.42 && !star.hit) {
      star.hit = true;
      const d = rawDistance(b, star.pos);
      if (d < star.radius && hero.roll < 0.38) counter(hero, b, emit);
      else if (d < star.radius) wound(hero, b, emit);
      emit('starfall', { pos: star.pos });
      if (!hero.health) taken(b, 'stone');
    }
    if (star.age >= 2.15 || (hero.burst && hero.burst.age < 0.1)) {
      c.pursuit = null;
      march = 0;
    }
  }

  function explore(dt, b, press) {
    if (press) c.beacon = 6;
    if (done.home && !done.deep) sound(dt, b, press);
    if (!air(b)) return;
    if (c.breach && press) {
      c.breach = 0;
      emit('wind', { pos: b.pos });
      return;
    }
    if (wait > 0) return;
    if (!done.gate) {
      const through = dist(b, gate) < 76 && Math.abs(b.y - gate[1]) < 79;
      if (through || (press && V.dist(b.pos, gate) < 390)) begin(b, false);
    } else if (ready() && V.dist(b.pos, wonders.whale.pos) < 394) begin(b, true);
    else if (done.home || nearby && voices.includes(nearby)) visit(b, press);
  }

  function procession(dt) {
    c.run.time += dt;
    c.light = smoothstep(0, 3, c.run.time) * smoothstep(52, 27, c.run.time);
    if (c.run.time >= 52) {
      wonders.whale.reunion = c.run = null;
      tell('Beyond the bay', c.starfall ? 'A red star is burning on the horizon. Look in your journal.' : 'Something pale walks among the roots of the great trees.', 6);
    }
  }

  function timers(dt, b, caught) {
    c.time += dt;
    if (!air(b) || caught) c.ember = c.current = 0;
    c.ember = Math.max(0, c.ember - dt);
    c.tired = 0;
    // A fast entry can carry the dolphin past the arch in a second. Let the
    // player turn to look at the reef and still answer the sound they heard.
    const submerged = b.form === 'dolphin' && !b.surfacing && b.depth >= 3;
    heard = sounding(b) ? 9 : submerged ? Math.max(0, heard - dt) : 0;
    c.canSound = heard > 0;
    wait = Math.max(0, wait - dt);
    c.beacon = Math.max(0, c.beacon - dt);
    if (c.moment && c.time >= c.moment.until) c.moment = null;
    c.cue = '';
    c.sentry = null;
    // Once you know the sea note, a fresh call after breaching turns the
    // leap into a sustained gust. Holding Sound during the dive can't spend it.
    if (caught || !air(b) || c.fight) c.breach = 0;
    else if (lastForm === 'dolphin' && done.deep) c.breach = 6;
    else c.breach = Math.max(0, c.breach - dt);
    c.firstWing = lastForm === 'human' && air(b) ? 6 : Math.max(0, c.firstWing - dt);
    lastForm = b.form;
    if (c.run) procession(dt);
    if (c.parting && (!followMare(c.parting, dt, at, emit) || caught || c.fight)) c.parting = null;
  }

  function scanWorld(dt, b) {
    scan -= dt;
    if (scan > 0 || !done.gate) return;
    scan = .35;
    findRefuges(b);
    if (c.fight || c.hart?.active || c.bell?.active || c.herd?.active || c.wyrm?.active) return;
    boon = blessings(c, stars()) || boon;
    if (boon && !c.moment && !c.run) {
      tell(...boon);
      emit('unseal', { pos: b.pos });
      boon = null;
    }
  }

  function clearAbsent(b) {
    if (b.form !== 'human' && c.hart?.variant) hunting = c.hart = null;
    if (c.form !== 'horse' && c.herd?.active || b.form !== 'human') running = c.herd = null;
    if (c.form !== 'human') ringing = c.bell = null;
  }

  function watchPredators(b) {
    if (!defence) return;
    c.predator = b.form === 'human' && !b.landing && !c.choice ? defence.focus(b, hero, c.predator) : null;
    // A sidestep can make the animal miss completely. Honour the same
    // window as the red cue even if its jaws never touch the traveller.
    if (c.predator?.window && hero.roll < .38 && !hero.safe && !hero.hurt && !hero.counter) {
      survive(b, false, c.predator.id);
    }
  }

  function update(dt, b, cmd) {
    const { sing, spin, caught, quiet, spell } = cmd;
    tickHero(hero, dt);
    const press = sing && !called, rolled = spin && !spinning;
    called = sing;
    spinning = spin;
    timers(dt, b, caught);
    if (caught) {
      // The fade outlives recover(). Never arm a second retry while the
      // player is waking up from an attack by the local wildlife.
      if (!wasCaught) {
        wasCaught = true;
        if (!c.retry && !done.home) c.retry = { what: 'wildlife' };
        endEncounter();
      }
      c.dark = damp(c.dark, 0, 1, dt);
      return;
    }
    wasCaught = false;
    c.veil = air(b) ? Math.max(0, c.veil - dt) : 0;
    if (air(b) && !c.fight && !c.run && done.gate && spell && !hero.spell) {
      c.veil = c.oath === 'mercy' ? 2.35 : 1.35;
      hero.spell = hero.spellDelay = 9;
      emit('ward', { pos: b.pos });
    }
    clearAbsent(b);
    watchPredators(b);
    if (c.grace) leadHart(c.grace, dt, c, b, emit);
    scanWorld(dt, b);
    setMark(b);
    const old = c.dark;
    const summitFight = done.home && c.starfall && highCountry(dt, b, cmd);
    if (c.fight) fight(dt, b, press, rolled, spell);
    else if (b.form === 'human' && !b.landing) {
      if (!summitFight) field(dt, b, cmd, press);
    }
    else if (c.reply || quiet) explore(dt, b, press);
    if (!introduced && c.time > 1.1 && !done.hart && !c.hart?.active) {
      introduced = true;
      tell('The last Keeper', 'A hart wears the crown that took your shapes.', 5.2);
      emit('singer', { pos: wonders.whale.pos });
    }
    const darkness = dread();
    c.dark = damp(old, darkness, darkness ? 1.1 : 0.83, dt);
    if (c.fight) c.bearing += wrap(b.yaw - c.bearing) * (1 - Math.exp(-dt * 0.56));
    if (c.wyrm?.active) c.bearing = b.yaw;
    setMark(b);
    const next = c.mark?.kind;
    c.routeTime = route === next ? c.routeTime + dt : 0;
    route = next;
  }

  function dread() {
    if (c.wyrm?.active) return c.wyrm.tell ? .97 : .61;
    return c.bell?.active ? 0.72 + c.bell.red * 0.24
      : c.herd?.active ? 0.55 + (c.herd.warning ? 0.28 : 0) : c.fight ? (c.fight.elder ? 1 : 0.73) : c.watch || c.escape ? 1 : c.reply ? 0.66
      : c.hart?.active && c.hart.hearts ? 0.52 : c.pursuit ? 0.36 : 0;
  }

  // Recover close enough to try the same passage again. Land and sea deeds are
  // paid for only once. No hour jump that would hide the next cue in darkness.
  function recover() {
    const r = c.retry;
    c.retry = null;
    Object.assign(hero, freshHero(), { health: hero.max, max: hero.max });
    march = 0;
    if (!done.stone) return groundStart(path, done);
    if (!r) return null;
    if (r.what === 'wildlife') return checkpoint();
    if (r.what === 'herd') return meadow.spot;
    if (r.what === 'bell') return eyrie.spot;
    if (r.what === 'mountain') return mountain.spot;
    if (r.what === 'grove') return r.grove.spot;
    const reef = r.what === 'deep' && Math.hypot(r.pos[0], r.pos[2]) < 320;
    const p = r.what === 'gate' ? gate : r.what === 'singer' ? wonders.whale.pos
      : r.place ? r.place.pos : reef ? REEF : r.pos;
    const back = r.what === 'gate' ? 484 : r.what === 'singer' ? 725 : 346;
    // The arch only has one unobstructed flight line. Elsewhere keep the
    // player's last heading and put the place they lost in front of them.
    const heading = r.what === 'gate' ? yaw : r.yaw;
    const px = p[0] - Math.sin(heading) * back, pz = p[2] + Math.cos(heading) * back;
    return { x: px, y: Math.max(p[1] + 6, surface(px, pz) + 65), z: pz, yaw: heading, speed: 43, pitch: 0 };
  }

  function checkpoint() {
    if (!done.stone) return groundStart(path, done);
    if (!done.gate) {
      const { x, z } = stone;
      return { x, z, form: 'horse', heading: Math.atan2(gate[0] - x, z - gate[2]) };
    }
    if (c.camp) return mountain.spot;
    if (done.home) return wonders.departure;
    const next = ready() ? wonders.whale : freed.has(meadow.voice.id) || c.pinned === eyrie.voice.id ? eyrie : destination(meadow.voice);
    return { ...wonders.departure, yaw: Math.atan2(next.pos[0] - wonders.departure.x, wonders.departure.z - next.pos[2]) };
  }

  return {
    state: c, update, recover, tell, checkpoint, pin, survive,
    armMountain(body) { rig = body; },
    get busy() { return !!(c.fight || c.wyrm?.active || c.hart?.active || c.bell?.active || c.herd?.active || c.watch || c.escape || c.reply || c.listen || c.pursuit); },
  };
}
