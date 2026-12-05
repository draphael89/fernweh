// The chart is inked as the journal opens. Each contour ends at the edge of the survey.
const SYMBOL = {
  arch: 'M-12 7 L-10 -2 Q-4 -15 5 -10 Q11 -6 12 7 L7 7 Q6 -5 0 -5 Q-5 -5 -6 7 Z',
  stone: 'M-5 8 L-4 -10 L2 -13 L6 8 Z M-9 9 L10 9',
  heart: 'M-5 8 L-3 -9 L0 -14 L3 -9 L5 8 Z M0 -14 L0 -18 M-8 -6 L-12 -8 M8 -6 L12 -8 M-9 9 L9 9',
  figure: 'M1 1 Q2 -3 -2 -3 Q-8 -2 -5 4 Q0 11 7 4 Q13 -7 3 -11 M7 4 L13 9',
  tree: 'M0 10 L0 -6 M0 3 Q-12 3 -11 -4 Q-15 -9 -6 -10 Q0 -19 6 -11 Q18 -10 11 -4 Q12 1 1 3',
  isles: 'M-12 -2 Q0 -8 12 -3 L3 7 L-3 2 Z M-10 5 L-8 9',
  spire: 'M-5 8 L-2 -9 L2 -13 L5 8 Z M-9 9 L9 9',
  whale: 'M-13 0 Q-5 -7 3 -2 Q7 1 11 -6 L11 0 L15 2 L8 4 Q-5 13 -13 0 Z',
  sleeper: 'M-11 9 L-8 -4 L-3 -12 L0 -8 L3 -12 L8 -4 L11 9 M-4 -1 Q0 -4 4 -1 Q0 2 -4 -1 Z',
  reefArch: 'M-11 8 Q-10 -7 0 -10 Q10 -7 11 8 M-6 8 Q-5 -2 0 -3 Q5 -2 6 8 M-13 -4 L-9 -1 M13 -4 L9 -1 M0 -10 L0 -14',
  ventField: 'M-9 9 L-7 -2 L-3 -2 L-1 9 M2 9 L4 -5 L8 -5 L10 9 M-5 -5 Q-8 -9 -4 -13 M6 -8 Q9 -11 5 -15',
  choirPillars: 'M-9 9 L-9 -4 L-5 -4 L-5 9 M-2 9 L-2 -11 L2 -11 L2 9 M5 9 L5 -7 L9 -7 L9 9',
  fossilReef: 'M-11 8 Q-9 -7 0 -10 Q9 -7 11 8 M-6 5 Q-4 -4 0 -5 Q4 -4 6 5 M0 -10 L0 8',
  oarfish: 'M-13 4 Q-8 -6 -3 2 Q2 9 7 -2 Q10 -8 13 -5 M-11 1 L-14 -4 M-9 -1 L-11 -6',
  blueHole: 'M-11 0 A11 11 0 1 0 11 0 A11 11 0 1 0 -11 0 M-5 0 A5 5 0 1 0 5 0 A5 5 0 1 0 -5 0',
  deepEye: 'M-13 0 Q0 -9 13 0 Q0 9 -13 0 Z M0 -4 L0 4',
};

const GLYPH_TINT = {
  arch: '#ffd9a0', tree: '#d6f29a', isles: '#a8e8ff', spire: '#ffbf6e', whale: '#9fb8ff',
  stone: '#8ff0cf', heart: '#ffd27a', figure: '#f3d5a5', sleeper: '#9adcb8',
  reefArch: '#ffae92', ventField: '#97eedb', choirPillars: '#ceb3ff', fossilReef: '#dbba94',
  oarfish: '#efaaa0', blueHole: '#83cedd', deepEye: '#68e2d8',
};

export function drawChart(chart, data) {
  const g = chart.getContext('2d'), s = chart.width, mid = s / 2;
  const [x, , z] = data.pos;
  const distant = Math.max(0, ...data.marks.map((m) => Math.hypot(m.x - x, m.z - z)).filter((d) => d < 4800));
  const reach = Math.max(1650, distant * 1.18), scale = (mid - 17) / reach;
  const at = (p) => [mid + (p[0] - x) * scale, mid + (p[1] - z) * scale];
  const polygon = (path, poly) => {
    if (poly.length < 3) return;
    path.moveTo(...at(poly[0]));
    for (const p of poly.slice(1)) path.lineTo(...at(p));
    path.closePath();
  };
  g.clearRect(0, 0, s, s);
  g.save();
  g.beginPath(); g.arc(mid, mid, mid - 4, 0, Math.PI * 2); g.clip();
  const surveyed = new Path2D(), land = new Path2D(), coast = new Path2D(), hills = new Path2D();
  data.survey.eachTriangle(x, z, reach, (triangle) => {
    polygon(surveyed, triangle);
    for (const level of [0, 80, 220]) {
      const outline = [], crossing = [];
      for (let i = 0; i < 3; i++) {
        const a = triangle[i], b = triangle[(i + 1) % 3];
        if (a[2] >= level) outline.push(a);
        if ((a[2] >= level) === (b[2] >= level)) continue;
        const t = (level - a[2]) / (b[2] - a[2]);
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        outline.push(p); crossing.push(p);
      }
      if (level === 0) polygon(land, outline);
      if (crossing.length !== 2) continue;
      const line = level === 0 ? coast : hills;
      line.moveTo(...at(crossing[0])); line.lineTo(...at(crossing[1]));
    }
  });
  g.fillStyle = '#283e46'; g.fill(surveyed);
  g.fillStyle = '#555948'; g.fill(land);
  g.strokeStyle = '#78765d'; g.lineWidth = 1.2; g.stroke(hills);
  g.strokeStyle = '#ccc2a0'; g.lineWidth = 2; g.stroke(coast);

  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = '#e8c391'; g.lineWidth = 2; g.setLineDash([4, 8]);
  g.beginPath();
  let last;
  for (const p of [...data.track, [x, z]]) {
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1350) g.moveTo(...at(p));
    else g.lineTo(...at(p));
    last = p;
  }
  g.stroke(); g.setLineDash([]);
  const placed = [[mid - 18, mid - 18, mid + 18, mid + 18]];
  g.font = 'italic 21px "Iowan Old Style", Palatino, serif';
  for (const m of [...data.marks].sort((a, b) => Math.hypot(a.x-x, a.z-z) - Math.hypot(b.x-x, b.z-z))) {
    const [px, py] = at([m.x, m.z]);
    if (Math.hypot(px - mid, py - mid) > mid - 30) continue;
    g.save(); g.translate(px, py); g.lineWidth = 3;
    const glyph = new Path2D(SYMBOL[m.kind] || SYMBOL.stone);
    g.strokeStyle = '#192a2f'; g.lineWidth = 6; g.stroke(glyph);
    g.strokeStyle = GLYPH_TINT[m.kind] || '#f3d5a5'; g.lineWidth = 2.3; g.stroke(glyph); g.restore();
    const w = g.measureText(m.name).width + 8;
    for (const dy of [-22, 31]) {
      const box = [px - w/2, py + dy - 18, px + w/2, py + dy + 3];
      if (Math.hypot(Math.abs(px-mid)+w/2, py+dy-mid) > mid-12 ||
          placed.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
      placed.push(box);
      g.textAlign = 'center'; g.strokeStyle = '#263237'; g.lineWidth = 4; g.strokeText(m.name, px, py+dy);
      g.fillStyle = '#f1dfbf'; g.fillText(m.name, px, py+dy); break;
    }
  }
  g.save(); g.translate(mid, mid); g.rotate(data.yaw);
  g.fillStyle = '#fff2d4'; g.strokeStyle = '#1b2b31'; g.lineWidth = 3;
  const wing = new Path2D('M0 -14 L9 10 L0 5 L-9 10 Z'); g.fill(wing); g.stroke(wing); g.restore();
  g.strokeStyle = 'rgba(234,221,193,0.5)'; g.lineWidth = 1.5;
  g.beginPath(); g.arc(mid, mid, mid-12, 0, Math.PI*2); g.stroke();
  g.textAlign = 'center'; g.font = '22px Georgia, serif'; g.fillStyle = '#f0dfc1'; g.fillText('N', mid, 40);
  const bar = (reach > 3200 ? 1000 : 500) * scale, y = s - 44;
  g.beginPath(); g.moveTo(mid-bar/2,y-5); g.lineTo(mid-bar/2,y); g.lineTo(mid+bar/2,y); g.lineTo(mid+bar/2,y-5); g.stroke();
  g.font = '17px Georgia, serif'; g.fillText(reach > 3200 ? '1 km' : '500 m', mid, y-8);
  g.restore();
}
