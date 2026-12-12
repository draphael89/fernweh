// The day: where the sun and moon stand, and everything about the air that follows from it.
import { clamp, lerp, smoothstep, damp, V, TAU } from '../core/math.js';
import { biomeWeights } from './biomes.js';

const LAT = 0.74;

function bodyDirection(hourAngle, dec) {
  const east = -Math.cos(dec) * Math.sin(hourAngle);
  const up = Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(hourAngle);
  const north = Math.cos(LAT) * Math.sin(dec) - Math.sin(LAT) * Math.cos(dec) * Math.cos(hourAngle);
  return V.norm([east, up, -north]);
}

function curve(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (x <= points[i][0]) {
      const [a, va] = points[i - 1], [b, vb] = points[i];
      return lerp(va, vb, (x - a) / (b - a));
    }
  }
  return points[points.length - 1][1];
}

export function createClock(startHours = 17.9, { clearStart = false } = {}) {
  const c = {
    hours: startHours,
    elapsed: 0,
    wind: [3100, -1700],
    local: { frost: 0, karst: 0, lagoon: 0, desert: 0, steppe: 0, blossom: 0 },
  };

  c.advance = (dt, { hurry = false, climate = null } = {}) => {
    c.elapsed += dt;
    const el = bodyDirection(((c.hours - 12) / 24) * TAU, 0.24)[1];
    // Linger through the golden hours, hurry through the dead of night. A whole journey
    // should fit between the late afternoon it wakes in and dusk.
    let rate = 1 / 210;
    rate *= lerp(0.42, 1, smoothstep(0.08, 0.34, Math.abs(el - 0.06)));
    if (el < -0.2) rate *= 3.2;
    if (hurry) rate = 1.25;
    c.hours = (c.hours + dt * rate + 24) % 24;
    c.wind[0] += dt * 11;
    c.wind[1] += dt * 5.5;
    if (climate) {
      const w = biomeWeights(climate.temp, climate.moist);
      for (const k in c.local) c.local[k] = damp(c.local[k], w[k], 0.35, dt);
    }
  };

  c.state = () => {
    const hourAngle = ((c.hours - 12) / 24) * TAU;
    const sun = bodyDirection(hourAngle, 0.24);
    const moon = bodyDirection(hourAngle + Math.PI * 0.86, 0.1);
    const el = sun[1];
    const night = smoothstep(0.015, -0.17, el);
    const twilight = Math.exp(-Math.pow((el + 0.07) / 0.07, 2));
    const low = Math.exp(-Math.pow((el - 0.06) / 0.17, 2));
    const dawn = Math.exp(-Math.pow((c.hours - 6.4) / 1.9, 2));
    const L = c.local;
    const moonUp = smoothstep(-0.02, 0.22, moon[1]) * smoothstep(0.03, -0.1, el);
    const mist = 0.000028 + dawn * 0.00062 + low * 0.00007 + night * 0.000055
      + L.karst * 0.0002 + L.frost * 0.00004 - L.desert * 0.000025;
    const weather = 0.5 + 0.33 * Math.sin(c.elapsed / 97 + 1.3) + 0.17 * Math.sin(c.elapsed / 41);
    // The first break in the clouds frames the far shore. As the wind comes
    // in the same weather map builds taller clouds across the route.
    const front = clearStart ? smoothstep(8, 104, c.elapsed) : 1;
    const coverage = clamp(0.18 + 0.26 * front + (weather - 0.5) * 0.17 + L.karst * 0.07 + L.frost * 0.05 - L.desert * 0.17);
    // Star sphere turns about the celestial pole.
    const axis = [0, Math.sin(LAT), -Math.cos(LAT)];
    const a = -(c.hours / 24) * TAU;
    const cs = Math.cos(a), sn = Math.sin(a), t = 1 - cs;
    const [x, y, z] = axis;
    const starRot = [
      t * x * x + cs, t * x * y + sn * z, t * x * z - sn * y,
      t * x * y - sn * z, t * y * y + cs, t * y * z + sn * x,
      t * x * z + sn * y, t * y * z - sn * x, t * z * z + cs,
    ];
    return {
      hours: c.hours,
      sun, moon, night, low,
      key: el > -0.04 ? sun : moon,
      sunE: 20,
      moonLight: [0.36 * moonUp, 0.54 * moonUp, 0.96 * moonUp],
      nightAmbient: [0.10 * night + 0.05 * twilight, 0.17 * night + 0.05 * twilight, 0.34 * night + 0.09 * twilight],
      mie: 1.15 + low * 1.35 + dawn * 0.5 + L.desert * 0.5,
      mist: Math.max(mist, 0),
      airScale: 2.35 + low * 0.35,
      coverage,
      aurora: night * clamp(0.42 + L.frost * 0.75),
      exposure: curve([[-1, 2.4], [-0.2, 2.4], [-0.1, 3.9], [-0.03, 3.1], [0.03, 1.7], [0.13, 1.06], [0.3, 0.66], [1, 0.47]], el),
      wind: [...c.wind],
      starRot,
    };
  };
  return c;
}
