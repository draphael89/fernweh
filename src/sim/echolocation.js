// A sounding remains where the click was made. Sound returns from the first
// landmark in range, or from the floor when the dolphin is over open sand.
const REACH = 240, SPEED = 105;
const bearings = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const voices = { reefArch: 'A hollow arch', ventField: 'A cluster of chimneys', choirPillars: 'Tall pillars', fossilReef: 'A vault of ribs', oarfish: 'A long, moving echo', blueHole: 'A deep open shaft' };

export function createEcholocation() {
  let pulse = null, held = false;
  return {
    get pulse() { return pulse; },
    update(dt, call, body, sites, right, emit) {
      if (body.form !== 'dolphin') {
        pulse = null;
        held = false;
        return;
      }
      if (call && !held && (!pulse || pulse.returned && pulse.age > 1)) {
        let target = null, range = REACH;
        for (const site of sites) {
          const distance = Math.hypot(site.x - body.x, site.y - body.y, site.z - body.z);
          if (distance < range) {
            range = distance;
            target = site;
          }
        }
        if (!target && body.agl <= REACH) {
          range = body.agl;
          target = { x: body.x, y: body.y - body.agl, z: body.z, kind: 'floor' };
        }
        pulse = { origin: [...body.pos], age: 0, target, range, returned: false };
        emit('click', {});
      }
      held = call;
      if (!pulse) return;
      pulse.age += dt;
      if (!pulse.returned && pulse.target && pulse.age >= Math.max(.13, 2 * pulse.range / SPEED)) {
        const { target } = pulse;
        const dx = target.x - body.x, dz = target.z - body.z, dy = target.y - body.y;
        const flat = Math.hypot(dx,dz);
        const direction = bearings[(Math.round(Math.atan2(dx,-dz) * 4 / Math.PI) + 8) % 8];
        const level = Math.abs(dy) < 6 ? 'level with you' : `${Math.round(Math.abs(dy))} m ${dy < 0 ? 'below' : 'above'}`;
        const text = target.kind === 'floor' ? `Seafloor echo · ${level}` :
          `${voices[target.kind]} · ${flat < 8 ? 'close by' : Math.round(flat) + ' m ' + direction} · ${level}`;
        emit('echo', { text, pan: (dx * right[0] + dz * right[2]) / Math.max(1,flat), range: pulse.range });
        pulse.returned = true;
      }
      if (pulse.age > 2 * REACH / SPEED) pulse = null;
    },
  };
}
