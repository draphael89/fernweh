// The chart is inked as the journal opens. Each contour ends at the edge of the survey.
const SYMBOL = {
  hart: 'M-2 0 Q-12 -2 -12 -12 M-8 -4 L-6 -12 M2 0 Q12 -2 12 -12 M8 -4 L6 -12 M-4 -1 L4 -1 L2 8 L0 11 L-2 8 Z',
  herd: 'M-7 10 L-3 1 L-11 3 L-12 0 L-5 -8 L-6 -13 L0 -9 Q10 -9 10 10 M4 -7 Q9 -10 13 4 M-6 -4 L-5 -4',
  bell: 'M-10 5 Q-7 3 -7 -3 Q-6 -11 0 -10 Q7 -10 7 -3 Q7 3 10 5 Z M-2 9 L2 9 M0 -13 L0 -10',
  arch: 'M-12 7 L-10 -2 Q-4 -15 5 -10 Q11 -6 12 7 L7 7 Q6 -5 0 -5 Q-5 -5 -6 7 Z',
  stone: 'M-5 8 L-4 -10 L2 -13 L6 8 Z M-9 9 L10 9',
  figure: 'M1 1 Q2 -3 -2 -3 Q-8 -2 -5 4 Q0 11 7 4 Q13 -7 3 -11 M7 4 L13 9',
  tree: 'M0 10 L0 -6 M0 3 Q-12 3 -11 -4 Q-15 -9 -6 -10 Q0 -19 6 -11 Q18 -10 11 -4 Q12 1 1 3',
  isles: 'M-12 -2 Q0 -8 12 -3 L3 7 L-3 2 Z M-10 5 L-8 9',
  spire: 'M-5 8 L-2 -9 L2 -13 L5 8 Z M-9 9 L9 9',
  mountain: 'M-12 8 L-3 -5 L1 -3 L4 -6 L12 8 Z M-2 -8 Q-6 -11 -1 -14 M3 -10 L5 -13',
  whale: 'M-13 0 Q-5 -7 3 -2 Q7 1 11 -6 L11 0 L15 2 L8 4 Q-5 13 -13 0 Z',
  deep: 'M-13 -4 Q-9 -9 -4 -4 Q0 1 4 -4 Q9 -9 13 -4 M-13 4 Q-9 -1 -4 4 Q0 9 4 4 Q9 -1 13 4',
};

export function drawChart(chart, data) {
  const g = chart.getContext('2d'), s = chart.width, mid = s / 2;
  const [x, , z] = data.pos;
  const target = data.crossing?.mark;
  const distance = target ? Math.hypot(target.pos[0] - x, target.pos[2] - z) : 0;
  const distant = Math.max(0, ...data.marks.map((m) => Math.hypot(m.x - x, m.z - z)).filter((d) => d < 4800));
  const other = data.crossing?.routes?.find(p => p !== target);
  const alternate = other ? Math.hypot(other.pos[0] - x, other.pos[2] - z) : 0;
  const reach = Math.max(1650, distant * 1.18, Math.min(Math.max(distance, alternate) * 1.5, 6800)), scale = (mid - 17) / reach;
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
  const shoals = new Path2D(), deep = new Path2D();
  data.survey.eachTriangle(x, z, reach, (triangle) => {
    polygon(surveyed, triangle);
    for (const level of [-120, -28, 0, 80, 220]) {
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
      const line = level === 0 ? coast : level > 0 ? hills : level === -120 ? deep : shoals;
      line.moveTo(...at(crossing[0])); line.lineTo(...at(crossing[1]));
    }
  });
  const sea = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
  sea.addColorStop(0, '#234859'); sea.addColorStop(1, '#172f3e');
  g.fillStyle = sea; g.fill(surveyed);
  g.strokeStyle = '#6692a577'; g.lineWidth = 1.5; g.stroke(shoals);
  g.strokeStyle = '#75afcc88'; g.stroke(deep);
  g.fillStyle = '#505c4f'; g.fill(land);
  g.strokeStyle = '#78765d'; g.lineWidth = 1.2; g.stroke(hills);
  g.strokeStyle = '#ccc2a0'; g.lineWidth = 2; g.stroke(coast);
  g.save();
  g.translate(mid, mid);
  g.lineWidth = 1;
  g.strokeStyle = '#aed4e225';
  for (const r of [mid / 3, mid * 2 / 3]) {
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
  }
  for (let i = 0; i < 120; i++) {
    const major = i % 10 === 0;
    g.strokeStyle = major ? '#ffe6bcad' : '#ffe6bc56';
    g.lineWidth = major ? 1.8 : 1;
    g.beginPath(); g.moveTo(0, mid - 11); g.lineTo(0, mid - (major ? 25 : 17)); g.stroke();
    if (major) {
      g.strokeStyle = '#bfe3ef19';
      g.beginPath(); g.moveTo(0, 21); g.lineTo(0, mid - 32); g.stroke();
    }
    g.rotate(Math.PI / 60);
  }
  g.restore();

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
  const marks = [...data.marks].sort((a, b) => Math.hypot(a.x-x, a.z-z) - Math.hypot(b.x-x, b.z-z));
  for (const [p, d] of [[other, alternate], [target, distance]]) {
    if (!p || d * scale <= 32) continue;
    const k = Math.min(1, reach * 0.83 / d);
    const kind = { gate: 'arch', singer: 'whale', voice: 'isles', grove: 'tree' }[p.kind] || p.kind;
    const m = { x: x + k * (p.pos[0] - x), z: z + k * (p.pos[2] - z), name: p.name, kind, goal: p === target, alternative: p === other };
    const end = at([m.x, m.z]);
    g.strokeStyle = m.goal ? '#c4efff' : '#f3d5a5ad';
    g.lineWidth = 2.4;
    g.setLineDash([1, 9]);
    if (m.goal) { g.beginPath(); g.moveTo(mid, mid); g.lineTo(...end); g.stroke(); }
    g.setLineDash([]);
    g.beginPath(); g.arc(...end, 17, 0, Math.PI * 2); g.stroke();
    marks.unshift(m);
  }
  for (const m of marks) {
    if (!m.goal && !m.alternative && [target, other].some(p => p && Math.hypot(m.x - p.pos[0], m.z - p.pos[2]) * scale < 26)) continue;
    const [px, py] = at([m.x, m.z]);
    if (Math.hypot(px - mid, py - mid) > mid - 30) continue;
    g.save(); g.translate(px, py); g.lineWidth = 3;
    if (m.refuge) {
      g.strokeStyle = '#96eada';
      g.beginPath(); g.arc(0, 0, 17, 0, 2 * Math.PI); g.stroke();
    }
    const glyph = new Path2D(SYMBOL[m.kind] || SYMBOL.stone);
    g.strokeStyle = '#192a2f'; g.lineWidth = 6; g.stroke(glyph);
    g.strokeStyle = m.goal ? '#c4efff' : '#f3d5a5'; g.lineWidth = 2.3; g.stroke(glyph); g.restore();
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
  g.textAlign = 'center'; g.font = '22px Georgia, serif'; g.fillStyle = '#f0dfc1'; g.fillText('N', mid, 49);
  const bar = (reach > 3200 ? 1000 : 500) * scale, y = s - 44;
  g.beginPath(); g.moveTo(mid-bar/2,y-5); g.lineTo(mid-bar/2,y); g.lineTo(mid+bar/2,y); g.lineTo(mid+bar/2,y-5); g.stroke();
  g.font = '17px Georgia, serif'; g.fillText(reach > 3200 ? '1 km' : '500 m', mid, y-8);
  g.restore();
}
