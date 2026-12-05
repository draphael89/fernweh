// The thin layer of words over the world: title, compass, discoveries, journal, photographs.
import { SHAPES, STARS, NEED, BEGINS, WHOLE } from '../world/constellations.js';

// The places the calls add, which have no banner of their own (src/world/calls.js).
const NEWFOUND = { breath: 'Where the air rises', spout: 'A spout', wisp: 'A wandering light', choir: 'A singing ring' };
const KIND = { arch: 'Stone arch', tree: 'World tree', isles: 'Floating isles', spire: 'Beacon tower', whale: 'Sky singer', stone: 'Standing stone', heart: 'The first stone', reefArch: 'Reef arch', ventField: 'Vent field', choirPillars: 'Basalt pillars' };
const TINT = { arch: '#ffd9a0', tree: '#d6f29a', isles: '#a8e8ff', spire: '#ffbf6e', whale: '#9fb8ff', stone: '#8ff0cf', heart: '#ffd27a', reefArch: '#ffae92', ventField: '#97eedb', choirPillars: '#ceb3ff' };

const DESKTOP_TITLE_HINT = 'Mouse or W A S D to steer · Space to beat your wings · Shift to dive · F to set down and run';
const TOUCH_TITLE_HINT = 'Left thumb glides · Beat climbs · Fold dives · Set down runs';
const DESKTOP_CLUE = 'F to set down and run · H for all the ways · J for your journal';
const TOUCH_CLUE = 'Left thumb steers · Drag right · ⋯ for journal & ways';

const DESKTOP_KEYS_DL = `
    <dt>Mouse, W A S D, arrows</dt><dd>Steer. Push toward S to sink, W to climb.</dd>
    <dt>Space or left button</dt><dd>Beat your wings. Keep beating to sprint, while your breath lasts.</dd>
    <dt>Shift or right button</dt><dd>Fold and dive. Pull up to turn speed back into height.</dd>
    <dt>Q &middot; E</dt><dd>Roll aside.</dd>
    <dt>F</dt><dd>Set down as a horse. Hold W to run on with your speed, Shift to gallop in, S to halt. Press F again to take wing.</dd>
    <dt>Into the sea</dt><dd>Dive into open water or press F above it to become a dolphin. Walking a horse into deep water also changes your shape.</dd>
    <dt>As a dolphin</dt><dd>Steer with A and D. S takes you deeper, W or Space brings you up. Hold Shift to swim fast. R sends a click through the water. Listen for a returning echo to locate a formation or the seafloor. Press F to rise and take wing, or follow a beach onto land.</dd>
    <dt>On hooves</dt><dd>W runs where you look (mouse; without it A and D turn), and the run never stops gathering: the faster you go, the faster you gain. Shift spurs it on, and held alone keeps the pace you have. S pulls up. Space leaps, C creeps. At a run you go through what gives and are stopped by what does not.</dd>
    <dt>E &middot; R (hold)</dt><dd>On hooves: read what is written &middot; call.</dd>
    <dt>T (hold)</dt><dd>Hurry the sun.</dd>
    <dt>V</dt><dd>Change the view.</dd>
    <dt>P</dt><dd>Hold the moment and photograph it.</dd>
    <dt>J</dt><dd>Journal and chart.</dd>
    <dt>I &middot; M &middot; N</dt><dd>Invert pitch &middot; silence &middot; hide the compass.</dd>
    <dt>&minus; &middot; =</dt><dd>Lighter or sharper picture.</dd>
    <dt>Gamepad</dt><dd>Left stick steers, right trigger beats, left trigger dives. B changes shape; on hooves the right stick looks, A leaps, X reads, the right trigger spurs it on.</dd>
`;
const DESKTOP_KEYS_FOOT = 'The land is alive and does not wait for you. Animals see, hear and smell: creep, and come from downwind. What hunts you on foot cannot follow you into the air. Fly through the golden rings for a gust. Leave the controls alone on the wing and the wind will carry you. H to close.';

const TOUCH_KEYS_DL = `
    <dt>Left thumb</dt><dd>Touch anywhere on the lower left to summon the compass ring. Push up to climb or run forward; pull back to sink or rein in.</dd>
    <dt>Beat &middot; Fold</dt><dd>Hold Beat to flap and sprint while the breath ring lasts. Hold Fold to tuck your wings and dive.</dd>
    <dt>Flick &middot; &lsaquo; &rsaquo;</dt><dd>Flick left or right across the open sky to roll aside, or tap the subtle chevrons.</dd>
    <dt>Set down &middot; Take wing</dt><dd>Tap Set down to glide onto hooves (hold Gallop in to keep your speed). Tap Take wing to rise again.</dd>
    <dt>Into the sea</dt><dd>Fold into open water, or tap Set down above it, to become a dolphin. Below, the left thumb steers, Beat rises, Fold swims fast and Set down takes you up to the surface.</dd>
    <dt>On hooves</dt><dd>Drag the right side of the screen to look around. Hold Spur to gather speed (or held alone, keep your pace). Tap or hold Leap to spring; toggle Creep to move quietly; hold Call while still.</dd>
    <dt>Standing stones</dt><dd>When near a stone, tap the golden chip to read what is cut there, or hold to call to the first stone.</dd>
    <dt>Top bar</dt><dd>Hold the sun glyph at top left to hurry the hours. Open &ctdot; at top right for Journal, Photograph, View, Sound, Invert pitch, and Picture quality.</dd>
    <dt>Photographs</dt><dd>Drag with one finger to orbit, pinch with two fingers to move closer or wider, and double-tap to hide the bar.</dd>
`;
const TOUCH_KEYS_FOOT = 'The land is alive and does not wait for you. Animals see, hear and smell: toggle Creep, and come from downwind. What hunts you on foot cannot follow you into the air. Fly through the golden rings for a gust. Leave the controls alone on the wing and the wind will carry you.';

const MARKUP = `
<div id="loading"><p></p></div>
<section id="title" hidden>
  <div class="words">
    <h1>Fernweh</h1>
    <p class="def"><i>noun.</i> An ache for places you have never been.</p>
    <div class="actions">
      <button type="button" id="begin">Take wing</button>
      <button type="button" id="sea">Enter the sea</button>
      <button type="button" id="hunt">Hunt</button>
    </div>
    <p class="small">${DESKTOP_TITLE_HINT}</p>
  </div>
</section>
<div id="hud" hidden>
  <canvas id="compass" width="560" height="54"></canvas>
  <div id="gauge"><span id="height"></span><span id="pace"></span></div>
  <div id="clue">${DESKTOP_CLUE}</div>
</div>
<div id="region"><span></span></div>
<div id="found"><small></small><strong></strong><em></em></div>
<div id="star"></div>
<div id="chime"></div>
<div id="toast"></div>
<div id="warn"></div>
<div id="wake"></div>
<div id="witness"><small></small><strong></strong><em></em></div>
<div id="prompt"></div>
<div id="breath"><i></i></div>
<div id="duel"><span><small>You</small><i><b></b></i></span><span><small>The other wizard</small><i><b></b></i></span></div>
<div id="rival"><i></i></div>
<div id="sheet-backdrop" hidden></div>
<div id="keys" class="sheet" hidden>
  <div class="sheet-head">
    <h2>Flight, land and sea</h2>
    <button type="button" class="sheet-close" aria-label="Close">&times;</button>
  </div>
  <dl>${DESKTOP_KEYS_DL}</dl>
  <p class="keys-foot">${DESKTOP_KEYS_FOOT}</p>
</div>
<div id="journal" class="sheet" hidden>
  <div class="sheet-head">
    <h2>Journal</h2>
    <button type="button" class="sheet-close" aria-label="Close">&times;</button>
  </div>
  <p class="tally"></p>
  <div class="spread">
    <canvas id="chart" width="720" height="720"></canvas>
    <div class="side">
      <section class="stars" hidden>
        <h3>The gathered stars</h3>
        <canvas id="figures" width="720" height="250"></canvas>
        <p class="places"></p>
      </section>
      <ol></ol>
    </div>
  </div>
  <div class="spread lower">
    <section class="tales" hidden><h3>Witnessed</h3><ol></ol></section>
    <section class="signs" hidden><h3>Signs</h3><ol></ol></section>
  </div>
  <p class="lands"></p>
  <p class="small">J to close</p>
</div>
<div id="photo" hidden>Drag to look around &middot; scroll to move &middot; [ ] to turn the sun &middot; Enter to save &middot; P to fly on</div>
`;

export function createUi() {
  const root = document.getElementById('ui');
  root.innerHTML = MARKUP;
  const $ = (s) => root.querySelector(s);

  // Cached DOM references (zero hot-path querySelector churn)
  const loading = $('#loading');
  const loadingP = loading.querySelector('p');
  const title = $('#title');
  const beginBtn = $('#begin');
  const seaBtn = $('#sea');
  const huntBtn = $('#hunt');
  const titleSmall = $('#title .small');
  const hud = $('#hud');
  const compass = $('#compass');
  const compassCtx = compass.getContext('2d');
  const heightEl = $('#height');
  const paceEl = $('#pace');
  const clueEl = $('#clue');
  const regionEl = $('#region');
  const regionSpan = regionEl.querySelector('span');
  const foundEl = $('#found');
  const foundSmall = foundEl.querySelector('small');
  const foundStrong = foundEl.querySelector('strong');
  const foundEm = foundEl.querySelector('em');
  const starEl = $('#star');
  const chimeEl = $('#chime');
  const toastEl = $('#toast');
  const warnEl = $('#warn');
  const wakeEl = $('#wake');
  const witnessEl = $('#witness');
  const witnessSmall = witnessEl.querySelector('small');
  const witnessStrong = witnessEl.querySelector('strong');
  const witnessEm = witnessEl.querySelector('em');
  const promptEl = $('#prompt');
  const breathEl = $('#breath');
  const breathBar = breathEl.firstElementChild;
  const duelEl = $('#duel');
  const duelBars = [...duelEl.querySelectorAll('b')];
  const rivalEl = $('#rival');
  const sheetBackdrop = $('#sheet-backdrop');
  const keysEl = $('#keys');
  const keysDl = keysEl.querySelector('dl');
  const keysFoot = keysEl.querySelector('.keys-foot');
  const journalEl = $('#journal');
  const journalSmall = journalEl.querySelector('.small');
  const chart = $('#chart');
  const figuresCanvas = $('#figures');
  const photoEl = $('#photo');
  const banners = [foundEl, regionEl, chimeEl, witnessEl, wakeEl, starEl];

  const timers = {};
  const flash = (el, ms, key = el.id) => {
    clearTimeout(timers[key]);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    timers[key] = setTimeout(() => el.classList.remove('show'), ms);
  };

  let shownHeight = '', shownPace = '';
  let sky = null;       // the stars gathered so far, as the calls last told it
  let touchMode = false;
  let compassVisible = true;
  let compassCssW = 560, compassCssH = 54, compassDpr = 1;
  let lastCompassYaw = NaN, lastCompassSig = '';
  let lastBreathShow = false, lastBreathBlown = false, lastBreathPct = -1;
  let closeSheetFn = null;
  const safeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

  function readSafeInsets() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    safeInsets.top = parseFloat(cs.paddingTop) || 0;
    safeInsets.right = parseFloat(cs.paddingRight) || 0;
    safeInsets.bottom = parseFloat(cs.paddingBottom) || 0;
    safeInsets.left = parseFloat(cs.paddingLeft) || 0;
    probe.remove();
  }

  function sizeCompass() {
    const rect = compass.getBoundingClientRect();
    let cssW = Math.round(rect.width);
    let cssH = Math.round(rect.height);
    if (cssW < 40) {
      if (touchMode) {
        const margin = innerWidth >= 520 ? 224 : 136;
        cssW = Math.max(180, Math.min(560, Math.round(innerWidth - margin - safeInsets.left - safeInsets.right)));
      } else {
        cssW = Math.max(200, Math.min(560, Math.round(innerWidth * 0.8)));
      }
    }
    if (cssH < 20) cssH = touchMode ? 50 : 54;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.round(cssW * dpr));
    const bh = Math.max(1, Math.round(cssH * dpr));
    if (compass.width !== bw || compass.height !== bh || compassCssW !== cssW || compassCssH !== cssH || compassDpr !== dpr) {
      compass.width = bw;
      compass.height = bh;
      compassCssW = cssW;
      compassCssH = cssH;
      compassDpr = dpr;
      lastCompassYaw = NaN;
      lastCompassSig = '';
    }
  }

  function resize() {
    readSafeInsets();
    sizeCompass();
  }
  resize();

  const onCloseClick = (e) => {
    e.stopPropagation();
    closeSheetFn?.();
  };
  sheetBackdrop.addEventListener('click', onCloseClick);
  for (const btn of root.querySelectorAll('.sheet-close')) btn.addEventListener('click', onCloseClick);

  // The three figures: set stars bright and joined, the one gathering part lit with as many
  // beads under it as finds it still takes, the rest only hinted.
  function drawFigures(sets) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const cssW = Math.max(280, Math.round(figuresCanvas.getBoundingClientRect().width || 520));
    const cssH = Math.round(cssW * (250 / 720));
    const bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr);
    if (figuresCanvas.width !== bw || figuresCanvas.height !== bh) {
      figuresCanvas.width = bw;
      figuresCanvas.height = bh;
    }
    const g = figuresCanvas.getContext('2d');
    g.setTransform(bw / 720, 0, 0, bh / 250, 0, 0);
    g.clearRect(0, 0, 720, 250);
    const active = sets.findIndex((x) => x.filled < STARS);
    const labelPx = Math.max(21, Math.round(12 / (cssW / 720)));
    SHAPES.forEach((shape, f) => {
      const { filled = 0, have = 0, need = NEED[f] } = sets[f] || {};
      const gathering = f === active;
      const cx = 120 + f * 240, cy = 104;
      const at = ([x, y]) => [cx + x * 82, cy - y * 82];
      g.lineWidth = 1.5;
      g.strokeStyle = filled >= STARS ? 'rgba(214,226,255,0.85)' : 'rgba(214,226,255,0.45)';
      for (const [a, b] of shape.lines) {
        if (a >= filled || b >= filled) continue;
        g.beginPath();
        g.moveTo(...at(shape.stars[a]));
        g.lineTo(...at(shape.stars[b]));
        g.stroke();
      }
      shape.stars.forEach((p, i) => {
        const [x, y] = at(p);
        g.beginPath();
        g.arc(x, y, i < filled ? 4.5 : 2, 0, Math.PI * 2);
        g.fillStyle = i < filled ? '#f2f5ff' : 'rgba(214,226,255,0.26)';
        g.shadowColor = '#cfdcff';
        g.shadowBlur = i < filled ? 12 : 0;
        g.fill();
        g.shadowBlur = 0;
        if (!gathering || i !== filled) return;
        // The star that is gathering: a ring drawn round it as far as it has come.
        g.strokeStyle = 'rgba(214,226,255,0.22)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, 9, 0, Math.PI * 2);
        g.stroke();
        if (have > 0) {
          const part = have / need;
          g.strokeStyle = '#f2f5ff';
          g.shadowColor = '#cfdcff';
          g.shadowBlur = 8;
          g.beginPath();
          g.arc(x, y, 9, -Math.PI / 2, -Math.PI / 2 + part * Math.PI * 2);
          g.stroke();
          g.fillStyle = `rgba(242,245,255,${0.3 + 0.6 * part})`;
          g.beginPath();
          g.arc(x, y, 2 + 2 * part, 0, Math.PI * 2);
          g.fill();
          g.shadowBlur = 0;
        }
        g.strokeStyle = 'rgba(214,226,255,0.45)';
        g.lineWidth = 1.5;
      });
      if (gathering && need > 1) {
        for (let k = 0; k < need; k++) {
          g.beginPath();
          g.arc(cx + (k - (need - 1) / 2) * 13, 204, k < have ? 3.4 : 2.2, 0, Math.PI * 2);
          g.fillStyle = k < have ? '#f2f5ff' : 'rgba(214,226,255,0.3)';
          g.fill();
        }
      }
      g.fillStyle = filled || have ? 'rgba(246,239,226,0.85)' : 'rgba(246,239,226,0.4)';
      g.font = `italic ${labelPx}px "Iowan Old Style", Palatino, serif`;
      g.textAlign = 'center';
      g.fillText(filled >= STARS ? shape.name : `${shape.name} · ${filled} of ${STARS}`, cx, 232);
    });
  }

  const lower = (name) => name.replace(/^The/, 'the');

  // What the find just made did for the stars, in words.
  function starLine(found) {
    const f = WHOLE.findIndex((whole) => found <= whole);
    if (found < 1 || f < 0) return '';
    const into = found - BEGINS[f], part = into % NEED[f];
    if (!part) return `A star is set in ${lower(SHAPES[f].name)} · ${into / NEED[f]} of ${STARS}`;
    return `A star is gathering in ${lower(SHAPES[f].name)} · ${part} of ${NEED[f]}`;
  }

  // A first visit, said quietly. Wonders, stones and figures already speak for themselves.
  function visited({ kind, name, line, stars }) {
    sky = stars || sky;
    const star = stars ? starLine(stars.found) : '';
    if (NEWFOUND[kind]) {
      foundSmall.textContent = NEWFOUND[kind];
      foundStrong.textContent = name;
      foundEm.textContent = line;
      flash(foundEl, 5200);
    }
    if (!star) return;
    starEl.textContent = star;
    flash(starEl, 5200);
  }

  // A few quiet lines to one side.
  function note(small, strong, text) {
    witnessSmall.textContent = small;
    witnessStrong.textContent = strong;
    witnessEm.textContent = text;
    flash(witnessEl, 9000);
  }

  const nearLabels = [];
  function drawCompass(yaw, marks) {
    if (!compassVisible || hud.hidden) return;
    sizeCompass();
    let sig = `${marks.length}`;
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      sig += `|${m.kind[0]}${m.found ? 1 : 0}${Math.round(m.bearing * 50)}:${Math.round(m.distance * 0.01)}`;
    }
    if (Math.abs(yaw - lastCompassYaw) < 0.0012 && sig === lastCompassSig) return;
    lastCompassYaw = yaw;
    lastCompassSig = sig;

    const g = compassCtx;
    const w = compassCssW, h = compassCssH;
    g.setTransform(compassDpr, 0, 0, compassDpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const span = Math.PI * 0.9;
    const x = (bearing) => {
      const d = Math.atan2(Math.sin(bearing - yaw), Math.cos(bearing - yaw));
      return Math.abs(d) > span / 2 ? null : w / 2 + (d / span) * w;
    };
    const fade = (px) => 1 - Math.pow(Math.abs(px / w - 0.5) * 2, 3);
    g.textAlign = 'center';
    const cardinalSize = w < 300 ? 15 : 17;
    const tickY = h < 52 ? 12 : 13;
    const diamondY = h < 52 ? 31 : 34;
    const distY = h < 52 ? 47 : 50;

    g.font = `${cardinalSize}px "Iowan Old Style", Palatino, serif`;
    for (let deg = 0; deg < 360; deg += 15) {
      const px = x((deg * Math.PI) / 180);
      if (px === null) continue;
      g.globalAlpha = fade(px) * 0.82;
      g.fillStyle = '#f6efe2';
      if (deg % 90 === 0) {
        g.fillText('NESW'[deg / 90], px, tickY + 9);
      } else {
        g.fillRect(px - 0.5, tickY, 1, deg % 45 === 0 ? 10 : 5);
      }
    }

    nearLabels.length = 0;
    const labelReach = Math.min(38, w * 0.14);
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      const px = x(m.bearing);
      if (px === null) continue;
      const a = fade(px) * (m.found ? 0.5 : 1);
      g.globalAlpha = a;
      g.fillStyle = TINT[m.kind];
      g.save();
      g.translate(px, diamondY);
      g.rotate(Math.PI / 4);
      const s = m.found ? 3 : 5.2;
      g.fillRect(-s / 2, -s / 2, s, s);
      g.restore();
      if (!m.found && Math.abs(px - w / 2) < labelReach) {
        nearLabels.push({ px, off: Math.abs(px - w / 2), text: `${(m.distance / 1000).toFixed(1)} km`, color: TINT[m.kind], alpha: a });
      }
    }

    // Draw nearby distance labels without overlap, prioritizing the mark closest to dead-ahead.
    if (nearLabels.length) {
      nearLabels.sort((a, b) => a.off - b.off);
      g.font = 'italic 12px "Iowan Old Style", Palatino, serif';
      const placed = [];
      for (const lbl of nearLabels) {
        if (placed.some((x0) => Math.abs(x0 - lbl.px) < 54)) continue;
        placed.push(lbl.px);
        g.globalAlpha = lbl.alpha;
        g.fillStyle = lbl.color;
        g.fillText(lbl.text, lbl.px, distY);
      }
    }
    g.globalAlpha = 1;
  }

  function drawChart(data) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const cssS = Math.max(240, Math.round(chart.getBoundingClientRect().width || 360));
    const bs = Math.round(cssS * dpr);
    if (chart.width !== bs || chart.height !== bs) {
      chart.width = bs;
      chart.height = bs;
    }
    const g = chart.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = cssS, mid = s / 2;
    const reach = data.reach;
    g.clearRect(0, 0, s, s);
    g.strokeStyle = 'rgba(246,239,226,0.14)';
    g.lineWidth = 1;
    for (const r of [0.33, 0.66, 0.97]) {
      g.beginPath();
      g.arc(mid, mid, mid * r, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = 'rgba(246,239,226,0.55)';
    g.font = '14px "Iowan Old Style", Palatino, serif';
    g.textAlign = 'center';
    g.fillText('N', mid, 19);
    const at = (x, z) => [mid + ((x - data.pos[0]) / reach) * mid, mid + ((z - data.pos[2]) / reach) * mid];
    g.fillStyle = 'rgba(246,239,226,0.32)';
    for (const [x, z] of data.track) {
      const [px, py] = at(x, z);
      g.fillRect(px - 1, py - 1, 2, 2);
    }
    g.font = 'italic 12px "Iowan Old Style", Palatino, serif';
    for (const m of data.marks) {
      const [px, py] = at(m.x, m.z);
      if (Math.hypot(px - mid, py - mid) > mid - 10) continue;
      g.fillStyle = TINT[m.kind];
      g.beginPath();
      g.arc(px, py, m.found ? 4.5 : 3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(246,239,226,0.88)';
      g.fillText(m.found ? m.name : '?', px, py - 9);
    }
    g.save();
    g.translate(mid, mid);
    g.rotate(data.yaw);
    g.fillStyle = '#fff6e6';
    g.beginPath();
    g.moveTo(0, -9);
    g.lineTo(6, 6);
    g.lineTo(0, 2.5);
    g.lineTo(-6, 6);
    g.closePath();
    g.fill();
    g.restore();
  }

  return {
    root,
    resize,
    setTouchMode(on) {
      touchMode = !!on;
      titleSmall.textContent = touchMode ? TOUCH_TITLE_HINT : DESKTOP_TITLE_HINT;
      clueEl.textContent = touchMode ? TOUCH_CLUE : DESKTOP_CLUE;
      keysDl.innerHTML = touchMode ? TOUCH_KEYS_DL : DESKTOP_KEYS_DL;
      keysFoot.textContent = touchMode ? TOUCH_KEYS_FOOT : DESKTOP_KEYS_FOOT;
      journalSmall.textContent = touchMode ? 'Tap outside or × to close' : 'J to close';
      sizeCompass();
    },
    huntLoading(on) {
      huntBtn.classList.toggle('loading', !!on);
      huntBtn.disabled = !!on;
      huntBtn.textContent = on ? 'Gathering the hunt…' : 'Hunt';
    },
    onCloseSheet(fn) { closeSheetFn = fn; },
    // What the places and their signs did (src/world/calls.js).
    call(name, data = {}) {
      if (name === 'visit') visited(data);
      else if (name === 'stars') sky = data.stars;
      else if (name === 'constellation') {
        sky = data.stars || sky;
        note('In the night sky', data.figure, 'All seven of its stars are set. It is whole.');
      } else if (name === 'beast') {
        if (data.stage === 'coming') note('Out of the sky', `${data.figure} is coming down`, data.index === 2 ? 'Go with it. Its wake will carry you.' : 'Fly where it flies. Its wake will carry you.');
        else note('Going back', data.figure, 'It returns to its stars.');
      }
    },
    loading(text) { loadingP.textContent = text; },
    ready() { loading.classList.add('gone'); setTimeout(() => loading.remove(), 1400); },
    failed(message) { loadingP.textContent = message; },
    title(show) {
      if (show) {
        title.hidden = false;
        title.classList.remove('gone');
      } else {
        title.classList.add('gone');
        setTimeout(() => { title.hidden = true; }, 1600);
      }
    },
    onBegin(fn) { beginBtn.addEventListener('click', fn); },
    onSea(fn) { seaBtn.addEventListener('click', fn); },
    onHunt(fn) { huntBtn.addEventListener('click', fn); },
    hud(show) {
      hud.hidden = !show;
      if (show) {
        lastCompassYaw = NaN;
        sizeCompass();
      }
    },
    compass(show) {
      compassVisible = !!show;
      compass.style.visibility = show ? '' : 'hidden';
      if (show) lastCompassYaw = NaN;
    },
    clue(ms = 16000) { flash(clueEl, ms); },
    frame({ yaw, marks, height, speed, quiet, walking = false, depth = null, pace = null }) {
      drawCompass(yaw, marks);
      const h = depth === null ? `${Math.round(height)} m` : `${Math.round(depth)} m deep`;
      const p = walking ? `${pace || 'on foot'}  ${Math.round(speed * 3.6)} km/h` : `${Math.round(speed * 3.6)} km/h`;
      if (h !== shownHeight) heightEl.textContent = shownHeight = h;
      if (p !== shownPace) paceEl.textContent = shownPace = p;
      hud.classList.toggle('quiet', quiet);
    },
    region(name) {
      regionSpan.textContent = name;
      flash(regionEl, 5200);
    },
    discover({ kind, name, line }) {
      foundSmall.textContent = `${KIND[kind]} found`;
      foundStrong.textContent = name;
      foundEm.textContent = line;
      flash(foundEl, 8000);
    },
    gate(count) {
      chimeEl.textContent = count > 1 ? `Wind ring × ${count}` : 'Wind ring';
      flash(chimeEl, 2200);
    },
    toast(text) {
      toastEl.textContent = text;
      flash(toastEl, 2400);
    },
    // The wind left in the horse's chest, shown only while some is spent.
    breath(v, blown = false) {
      const show = v !== null;
      if (show !== lastBreathShow) {
        lastBreathShow = show;
        breathEl.classList.toggle('show', show);
      }
      if (blown !== lastBreathBlown) {
        lastBreathBlown = blown;
        breathEl.classList.toggle('blown', blown);
      }
      if (show) {
        const pct = Math.round(v * 100);
        if (pct !== lastBreathPct) {
          lastBreathPct = pct;
          breathBar.style.width = `${pct}%`;
        }
      }
    },
    // What is left of two wizards, yours first, each 0..1, while they fight. Null takes it away.
    duel(pair) {
      duelEl.classList.toggle('show', !!pair);
      if (pair) duelBars.forEach((b, i) => { b.style.width = `${Math.round(pair[i] * 100)}%`; });
    },
    // Where the other wizard is: on it while it is in view, on the edge of the screen toward it
    // while it is not. `at` is in camera space, x and y already over tan(fov / 2). Null takes it away.
    duelMark(at) {
      rivalEl.classList.toggle('show', !!at);
      if (!at) return;
      const vw = Math.max(innerWidth, 1), vh = Math.max(innerHeight, 1);
      const padL = safeInsets.left + 18, padR = safeInsets.right + 18;
      const padT = safeInsets.top + 18, padB = safeInsets.bottom + 18;
      const maxX = Math.max(0.5, 1 - Math.max(padL, padR) / (vw * 0.5));
      const maxY = Math.max(0.5, 1 - Math.max(padT, padB) / (vh * 0.5));
      let x = at.x / (vw / vh), y = at.y, off = at.z <= 0;
      if (!off) { x /= at.z; y /= at.z; off = Math.abs(x) > maxX || Math.abs(y) > maxY; }
      if (off) {
        // Straight behind there is no bearing to give, so it sits at the foot of the screen.
        if (Math.hypot(x, y) < 1e-6) y = -1;
        const k = 1 / Math.max(Math.abs(x) / maxX, Math.abs(y) / maxY);
        x *= k;
        y *= k;
      }
      const px = Math.min(vw - padR, Math.max(padL, ((x + 1) / 2) * vw));
      const py = Math.min(vh - padB, Math.max(padT, ((1 - y) / 2) * vh));
      rivalEl.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      // Close and in view, the bird itself is the mark.
      rivalEl.style.opacity = off ? 0.9 : Math.min(0.85, Math.max(0.15, (at.far - 25) / 40));
      rivalEl.classList.toggle('off', off);
      rivalEl.classList.toggle('stoop', !!at.stoop);
    },
    // A line that stays as long as there is something to do. Null takes it away.
    prompt(text) {
      const next = text || '';
      if (next === promptEl.dataset.text) return;
      promptEl.dataset.text = next;
      if (next) promptEl.textContent = next;
      promptEl.classList.toggle('show', !!next);
    },
    witness({ title: t, text }, label = 'You witnessed') {
      witnessSmall.textContent = label;
      witnessStrong.textContent = t;
      witnessEm.textContent = text;
      flash(witnessEl, 9000);
    },
    warn(text) {
      warnEl.textContent = text;
      flash(warnEl, 3400);
    },
    wake(text) {
      wakeEl.textContent = text;
      flash(wakeEl, 6500);
    },
    help(show) {
      keysEl.hidden = !show;
      sheetBackdrop.hidden = keysEl.hidden && journalEl.hidden;
      if (show) {
        keysEl.scrollTop = 0;
        for (const el of banners) el.classList.remove('show');
      }
    },
    journal(data) {
      journalEl.hidden = !data;
      sheetBackdrop.hidden = keysEl.hidden && journalEl.hidden;
      if (!data) return;
      journalEl.scrollTop = 0;
      for (const el of banners) el.classList.remove('show');
      const gathered = data.stars || sky;
      journalEl.querySelector('.stars').hidden = !gathered?.found;
      if (gathered?.found) {
        drawFigures(gathered.sets);
        const names = (gathered.visited || []).filter((v) => NEWFOUND[v.kind]).map((v) => v.name);
        // The latest dozen by name; a long game would otherwise fill the page.
        const more = names.length - 12;
        journalEl.querySelector('.places').textContent = names.length ? `Also found: ${more > 0 ? `${more} more, and ` : ''}${names.slice(-12).join(' · ')}` : '';
      }
      const entry = (t, text, tint) => {
        const li = document.createElement('li');
        const strong = document.createElement('strong'), em = document.createElement('em');
        strong.textContent = t;
        if (tint) strong.style.color = tint;
        em.textContent = text;
        li.append(strong, em);
        return li;
      };
      for (const [name, items, tint] of [['.tales', data.stories || [], null], ['.signs', data.signs || [], '#b9d6cf']]) {
        const box = journalEl.querySelector(name);
        box.hidden = !items.length;
        box.querySelector('ol').replaceChildren(...items.map((i) => entry(i.title, i.text, tint)));
      }
      const found = data.entries;
      journalEl.querySelector('.tally').textContent = found.length
        ? `${found.length} wonder${found.length === 1 ? '' : 's'} found · ${(data.flown / 1000).toFixed(1)} km on the wing`
        : `No wonder written yet. Follow the birds, the falling light, the leaves going up. ${(data.flown / 1000).toFixed(1)} km on the wing.`;
      if (data.swum > 0) {
        journalEl.querySelector('.tally').textContent += ` · ${(data.swum / 1000).toFixed(1)} km swum · deepest dive ${Math.round(data.deepest)} m`;
      }
      const list = journalEl.querySelector('.side > ol');
      list.replaceChildren(...found.map((f) => {
        const li = document.createElement('li');
        const strong = document.createElement('strong'), small = document.createElement('small'), em = document.createElement('em');
        strong.textContent = f.name;
        strong.style.color = TINT[f.kind];
        small.textContent = Number.isFinite(f.depth) ? `${KIND[f.kind]} · ${f.depth} m deep` : KIND[f.kind];
        em.textContent = f.line;
        li.append(strong, small, em);
        return li;
      }));
      journalEl.querySelector('.lands').textContent = data.lands.length ? `Lands crossed: ${data.lands.join(' · ')}` : '';
      drawChart(data);
    },
    photo(show) { photoEl.hidden = !show; },
    hideAll(hidden) { root.classList.toggle('bare', hidden); },
  };
}
