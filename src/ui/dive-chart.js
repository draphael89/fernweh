// A north-up bathymetric sheet. Sampled elevation, soundings, trail and bearings
// share a world-space projection, including when the terrain grid snaps under the player.
const INK = '#eee7d1';
const SERIF = '"Iowan Old Style", Palatino, Georgia, serif';
const LEVELS = [0, -10, -20, -50, -100, -200, -400, -600, -800, -1200, -1600, -2400];
const LAND = [134, 132, 105];
const SEA = [
  [0, 76, 133, 130],
  [35, 43, 103, 111],
  [110, 29, 76, 94],
  [250, 23, 57, 79],
  [600, 18, 39, 62],
  [1500, 13, 28, 49],
];

function relief(g, { size, step, elevations }, width) {
  const raster = document.createElement('canvas');
  raster.width = raster.height = size;
  const ctx = raster.getContext('2d'),
    im = ctx.createImageData(size, size);
  for (let i = 0; i < elevations.length; i++) {
    const h = elevations[i],
      d = -h;
    const east = elevations[i % size < size - 1 ? i + 1 : i];
    const south = elevations[i < size * (size - 1) ? i + size : i];
    const shade = Math.max(-0.23, Math.min(0.21, ((east + south - 2 * h) / step) * 0.17));
    let k = 1;
    while (k < SEA.length - 1 && d > SEA[k][0]) k++;
    const a = SEA[k - 1],
      b = SEA[k];
    const t = Math.max(0, Math.min(1, (d - a[0]) / (b[0] - a[0])));
    for (let c = 0; c < 3; c++) {
      const pigment = h >= 0 ? LAND[c] : a[c + 1] + (b[c + 1] - a[c + 1]) * t;
      im.data[i * 4 + c] = pigment * (1 + shade);
    }
    im.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  // Image samples lie at pixel centres; align them with the contour vertices.
  const px = width / (size - 1);
  g.drawImage(raster, -px / 2, -px / 2, width + px, width + px);
}

function contours(g, { size, elevations }, width) {
  const px = width / (size - 1);
  for (const level of LEVELS) {
    g.beginPath();
    for (let j = 0; j < size - 1; j++)
      for (let i = 0; i < size - 1; i++) {
        const k = i + j * size;
        const a = elevations[k],
          b = elevations[k + 1],
          c = elevations[k + size + 1],
          d = elevations[k + size];
        if (Math.min(a, b, c, d) > level || Math.max(a, b, c, d) <= level) continue;
        const crossings = [];
        if ((a > level) !== (b > level)) crossings.push([i + (level - a) / (b - a), j]);
        if ((b > level) !== (c > level)) crossings.push([i + 1, j + (level - b) / (c - b)]);
        if ((c > level) !== (d > level)) crossings.push([i + (level - d) / (c - d), j + 1]);
        if ((d > level) !== (a > level)) crossings.push([i, j + (level - a) / (d - a)]);
        // In a saddle, keep the pair of crossings around the isolated corner.
        if (crossings.length === 4 && ((a + b + c + d) / 4 > level) !== (a > level))
          crossings.push(crossings.shift());
        for (let n = 0; n < crossings.length; n += 2) {
          g.moveTo(crossings[n][0] * px, crossings[n][1] * px);
          g.lineTo(crossings[n + 1][0] * px, crossings[n + 1][1] * px);
        }
      }
    g.lineWidth = level === 0 ? 3 : 1.55;
    g.strokeStyle = level === 0 ? '#d0c7a6' : 'rgba(170,215,210,0.47)';
    g.stroke();
  }
}

export function drawDiveChart(canvas, data, tints) {
  const g = canvas.getContext('2d'),
    width = canvas.width,
    mid = width / 2;
  const sheet = data.seabed,
    span = sheet.step * (sheet.size - 1),
    scale = width / span;
  const xAt = (x) => (x - sheet.left) * scale;
  const zAt = (z) => (z - sheet.top) * scale;
  const [cx, cz] = [xAt(data.pos[0]), zAt(data.pos[2])];
  g.clearRect(0, 0, width, width);
  g.save();
  g.beginPath();
  g.arc(mid, mid, mid - 2, 0, 2 * Math.PI);
  g.clip();
  relief(g, sheet, width);
  contours(g, sheet, width);

  // Flight tracks can cross the same coast hundreds of metres above a dive.
  let prior = null;
  g.beginPath();
  for (const [x, z, form] of data.track) {
    if (form !== 'dolphin') {
      prior = null;
      continue;
    }
    const px = xAt(x),
      pz = zAt(z);
    if (!prior || Math.hypot(prior[0] - x, prior[1] - z) > 240) g.moveTo(px, pz);
    else g.lineTo(px, pz);
    prior = [x, z];
  }
  if (prior && Math.hypot(prior[0] - data.pos[0], prior[1] - data.pos[2]) < 240) g.lineTo(cx, cz);
  g.strokeStyle = '#f2e2af';
  g.lineWidth = 2.5;
  g.setLineDash([5, 5]);
  g.stroke();
  g.setLineDash([]);

  const saved = data.diveMarks;
  const echo = data.lastEcho;
  const marks = saved.map((m) => ({ ...m, label: m.name }));
  if (echo && !saved.some((m) => m.id === echo.id && Math.hypot(m.x - echo.x, m.z - echo.z) < 24)) {
    marks.push({ ...echo, echo: true, label: echo.kind === 'oarfish' ? 'Moving echo' : 'Echo' });
  }
  const visible = marks
    .map((m) => ({ ...m, px: xAt(m.x), pz: zAt(m.z) }))
    .filter((m) => Math.hypot(m.px - mid, m.pz - mid) < mid - 16)
    .sort((a, b) => Math.hypot(a.px - cx, a.pz - cz) - Math.hypot(b.px - cx, b.pz - cz));
  const occupied = [
    [cx - 15, cz - 15, cx + 15, cz + 15],
    [mid - 24, 4, mid + 24, 53],
    [mid - 78, width - 64, mid + 78, width],
  ];
  for (const m of visible) occupied.push([m.px - 8, m.pz - 8, m.px + 8, m.pz + 8]);

  function fits(x, y, w, h) {
    if (Math.hypot(Math.abs(x - mid) + w / 2, Math.abs(y - mid) + h / 2) > mid - 5) return false;
    return !occupied.some(([l, t, r, b]) => x + w / 2 > l && x - w / 2 < r && y + h / 2 > t && y - h / 2 < b);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  function lettering(text, x, y, fill, stroke = 4) {
    g.strokeStyle = 'rgba(10,31,43,.92)';
    g.lineWidth = stroke;
    g.strokeText(text, x, y);
    g.fillStyle = fill;
    g.fillText(text, x, y);
  }
  for (const m of visible) {
    const colour = m.echo ? '#c3ede9' : tints[m.kind] || INK;
    g.beginPath();
    g.arc(m.px, m.pz, m.echo ? 10 : 6, 0, Math.PI * 2);
    g.fillStyle = colour;
    g.strokeStyle = m.echo ? colour : '#163845';
    g.lineWidth = 3;
    if (m.echo) g.setLineDash([5, 3]);
    else g.fill();
    g.stroke();
    g.setLineDash([]);
    g.font = 'italic 26px ' + SERIF;
    const labelWidth = g.measureText(m.label).width + 8;
    const spots = [
      [m.px, m.pz - 23],
      [m.px, m.pz + 23],
      [m.px + labelWidth / 2 + 14, m.pz],
      [m.px - labelWidth / 2 - 14, m.pz],
    ];
    const spot = spots.find(([x, y]) => fits(x, y, labelWidth, 28));
    if (spot) {
      const [x, y] = spot;
      lettering(m.label, x, y, INK);
      occupied.push([x - labelWidth / 2, y - 14, x + labelWidth / 2, y + 14]);
    }
  }

  // A few spot depths let the reader distinguish a deep bowl from a rising bank.
  g.font = 'italic 27px ' + SERIF;
  for (const [u, v] of [
    [0.29, 0.29],
    [0.71, 0.32],
    [0.31, 0.68],
    [0.68, 0.7],
  ]) {
    const col = Math.round(u * (sheet.size - 1)),
      row = Math.round(v * (sheet.size - 1));
    const depth = -Math.round(sheet.elevations[row * sheet.size + col]);
    if (depth > 0 && fits(col * sheet.step * scale, row * sheet.step * scale, 82, 27))
      lettering(depth + ' m', col * sheet.step * scale, row * sheet.step * scale, '#c7d8d1', 3);
  }
  g.save();
  g.translate(cx, cz);
  g.rotate(data.yaw);
  g.beginPath();
  g.moveTo(0, -15);
  g.lineTo(10, 10);
  g.lineTo(0, 4);
  g.lineTo(-10, 10);
  g.closePath();
  g.lineWidth = 3;
  g.strokeStyle = '#163643';
  g.stroke();
  g.fillStyle = '#fff0cd';
  g.fill();
  g.restore();
  g.font = '24px ' + SERIF;
  lettering('N', mid, 30, INK);
  const bar = 200 * scale,
    y = width - 47;
  g.strokeStyle = INK;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(mid - bar / 2, y - 6);
  g.lineTo(mid - bar / 2, y);
  g.lineTo(mid + bar / 2, y);
  g.lineTo(mid + bar / 2, y - 6);
  g.stroke();
  g.font = '25px ' + SERIF;
  lettering('200 m', mid, y + 15, INK, 3);
  g.restore();

  const floor = Math.round(data.clearance - data.pos[1]);
  const places = visible.map((m) => m.label);
  return [
    `Seabed chart, north up. Radius ${span / 2} metres.`,
    floor > 0 ? `Seafloor near you at ${floor} metres.` : 'Coastline near you.',
    places.length ? places.join(', ') + '.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

// A section on the swimmer's current horizontal bearing, on the same grid as the chart.
export function drawDiveProfile(canvas, { seabed, pos, yaw, clearance }) {
  const { elevations, left, top, size, step } = seabed;
  const range = 400;
  const profile = [];
  for (let distance = 0; distance <= range; distance += step) {
    const x = (pos[0] + Math.sin(yaw) * distance - left) / step;
    const z = (pos[2] - Math.cos(yaw) * distance - top) / step;
    const col = Math.floor(x),
      row = Math.floor(z),
      i = row * size + col;
    const u = x - col,
      v = z - row;
    const north = elevations[i] * (1 - u) + elevations[i + 1] * u;
    const south = elevations[i + size] * (1 - u) + elevations[i + size + 1] * u;
    profile.push(Math.max(0, -(north * (1 - v) + south * v)));
  }
  const here = Math.max(0, -pos[1]);
  profile[0] = here + clearance; // The collision probe resolves narrow features directly below the swimmer.
  const deepest = Math.max(...profile);
  const bottom = Math.max(25, Math.ceil(Math.max(deepest, here) / 25) * 25);
  const g = canvas.getContext('2d'),
    width = canvas.width,
    height = canvas.height;
  const x0 = 24,
    x1 = width - 15,
    y0 = 15,
    y1 = height - 44;
  const yAt = (depth) => y0 + (depth / bottom) * (y1 - y0);
  const xAt = (i) => x0 + (i / (profile.length - 1)) * (x1 - x0);
  g.clearRect(0, 0, width, height);
  g.save();
  const water = g.createLinearGradient(0, y0, 0, y1);
  water.addColorStop(0, '#337276');
  water.addColorStop(1, '#173748');
  g.fillStyle = water;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.beginPath();
  g.moveTo(x0, yAt(profile[0]));
  for (let i = 1; i < profile.length; i++) g.lineTo(xAt(i), yAt(profile[i]));
  g.strokeStyle = '#d2c9a6';
  g.lineWidth = 2.4;
  g.stroke();
  g.lineTo(x1, y1);
  g.lineTo(x0, y1);
  g.closePath();
  g.fillStyle = '#6c776c';
  g.fill();
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y0);
  g.strokeStyle = '#a8d3d0';
  g.lineWidth = 1.5;
  g.stroke();
  g.beginPath();
  g.arc(x0, yAt(here), 6, 0, Math.PI * 2);
  g.strokeStyle = '#183844';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#fff0cd';
  g.fill();
  g.fillStyle = INK;
  g.font = '27px ' + SERIF;
  g.textAlign = 'left';
  g.fillText('You', x0, y1 + 29);
  g.textAlign = 'right';
  g.fillText('400 m ahead', x1, y1 + 29);
  const trough = profile.indexOf(deepest);
  if (deepest - Math.max(profile[0], profile.at(-1)) > Math.max(12, bottom * 0.08)) {
    const x = xAt(trough), y = yAt(deepest);
    g.textAlign = x < width / 2 ? 'left' : 'right';
    g.strokeStyle = '#183843';
    g.lineWidth = 4;
    const label = Math.round(deepest) + ' m';
    g.strokeText(label, x, y - 9);
    g.fillText(label, x, y - 9);
  }
  g.restore();
  const deep = Math.round(profile[profile.length - 1]);
  const caption = `${Math.round(clearance)} m beneath you · ${deep ? `seafloor ${deep} m deep ahead` : 'land ahead'}`;
  return { caption, description: `Seafloor profile for the next 400 metres. ${caption}.` };
}
