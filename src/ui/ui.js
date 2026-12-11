// The thin layer of words over the world: title, compass, discoveries, journal, photographs.
import { drawChart } from './chart.js';
import { drawDiveChart, drawDiveProfile } from './dive-chart.js';
import { SHAPES, STARS, NEED, BEGINS, WHOLE } from '../world/constellations.js';

// The places the calls add, which have no banner of their own (src/world/calls.js).
const NEWFOUND = { breath: 'Where the air rises', spout: 'A spout', wisp: 'A wandering light', choir: 'A singing ring' };
const KIND = { arch: 'Stone arch', tree: 'World tree', isles: 'Floating isles', spire: 'Beacon tower', whale: 'Sky singer', stone: 'Standing stone', heart: 'The first stone', reefArch: 'Reef arch', ventField: 'Vent field', choirPillars: 'Basalt pillars', fossilReef: 'Fossil vault', abyssalEye: 'Abyssal beast', glassGarden: 'Glass sponge garden', oarfish: 'Oarfish', blueHole: 'Blue hole' };
const TINT = { arch: '#ffd9a0', tree: '#d6f29a', isles: '#a8e8ff', spire: '#ffbf6e', whale: '#9fb8ff', stone: '#8ff0cf', heart: '#ffd27a', reefArch: '#ffae92', ventField: '#97eedb', choirPillars: '#ceb3ff', fossilReef: '#dbba94', abyssalEye: '#b7b389', glassGarden: '#b4e3dd', oarfish: '#efaaa0', blueHole: '#83cedd', friend: '#ff9ec2' };

const MARKUP = `
<section id="title" hidden>
  <div class="words">
    <h1>Fernweh</h1>
    <p class="def"><i>noun.</i> An ache for places you have never been.</p>
    <p class="ways"><button type="button" id="begin">Take wing</button><button type="button" id="unbound" title="The same world with a god's powers in it, and things that fight back">Unbound</button></p>
  </div>
</section>
<div id="hud" hidden>
  <canvas id="compass" width="560" height="54"></canvas>
  <div id="gauge"><span id="height"></span><span id="pace"></span></div>
  <div id="clue"><span class="keys">F to set down and run &middot; H for all the ways &middot; J for your journal</span><span class="fingers">Land to set down and run &middot; the three bars for your journal and all the ways</span></div>
</div>
<div id="notices">
  <div id="toast"></div>
  <div id="region"><span></span></div>
</div>
<div id="captions">
  <div id="found"><small></small><strong></strong><em></em></div>
  <div id="prompt"></div>
</div>
<div id="star"></div>
<div id="chime"></div>
<div id="warn"></div>
<div id="wake"></div>
<div id="witness"><small></small><strong></strong><em></em></div>
<div id="breath"><i></i></div>
<div id="duel"><span><small>You</small><i><b></b></i></span><span><small>The other wizard</small><i><b></b></i></span></div>
<div id="rival"><i></i></div>
<div id="keys" class="sheet" hidden>
  <button type="button" class="close fingers" data-key="Escape" aria-label="Close"></button>
  <h2>Flight, land and sea</h2>
  <dl class="fingers">
    <dt>Left thumb</dt><dd>Steer. It lands anywhere on its side of the picture. Push up to climb, down to sink.</dd>
    <dt>Beat (hold)</dt><dd>Beat your wings. Keep beating to sprint, while your breath lasts.</dd>
    <dt>Dive (hold)</dt><dd>Fold and dive. Pull up to turn speed back into height.</dd>
    <dt>A quick stroke</dt><dd>With the right thumb, to one side: roll aside.</dd>
    <dt>Land</dt><dd>Set down as a horse. Keep the stick forward to run on with your speed, back to halt. Fly takes wing again.</dd>
    <dt>On hooves</dt><dd>Push the stick up to run and to the side to turn, and the run never stops gathering: the faster you go, the faster you gain. Drag the right thumb anywhere to look about, even while it holds something. Spur drives it on, and held alone keeps the pace you have. Stick back pulls up. Leap leaps, Creep creeps. At a run you go through what gives and are stopped by what does not.</dd>
    <dt>Read &middot; Call (hold)</dt><dd>On hooves: read what is written &middot; call.</dd>
    <dt>The three bars</dt><dd>Journal and chart, the view, a photograph, sound, the compass, pitch the other way up.</dd>
  </dl>
  <dl class="keys">
    <dt>Mouse, W A S D, arrows</dt><dd>Steer. Push toward S to sink, W to climb.</dd>
    <dt>Space or left button</dt><dd>Beat your wings. Keep beating to sprint, while your breath lasts.</dd>
    <dt>Shift or right button</dt><dd>Fold and dive. Pull sharply up out of a fast dive for an aerodynamic slingshot surge.</dd>
    <dt>Q &middot; E</dt><dd>Roll aside. In a Wizard Duel, rolling just before a blow or bolt triggers a golden Riposte.</dd>
    <dt>F</dt><dd>Set down as a horse. Hold Shift to keep your speed (as much of it as hooves can take), W to come in at a canter, S to halt. Press F again to take wing.</dd>
    <dt>Into the sea</dt><dd>Dive into open water or press F above it to become a dolphin. Walking a horse into deep water also changes your shape.</dd>
    <dt>Swim</dt><dd>A and D turn, S dives, W or Space rises. Hold Shift to swim fast and release to glide. Q and E roll, as do the controller bumpers. Press F to rise and take wing, or follow a beach onto land.</dd>
    <dt>Look and listen</dt><dd>Hold C and move the mouse or steering keys to look around while coasting. On a controller, press and hold the right stick while tilting it. Release to look ahead. Point the dolphin’s nose and press R or the controller’s View/Back button to sound for formations, the seafloor or something moving in the dark. A nearby pod may whistle back and swim alongside.</dd>
    <dt>On hooves</dt><dd>W runs where you look (mouse; without it A and D turn), and the run never stops gathering: the faster you go, the faster you gain. Shift spurs it on, and held alone keeps the pace you have. S pulls up. Space leaps (landing on a downhill slope surges forward!), C creeps. At a run you go through what gives and are stopped by what does not.</dd>
    <dt>E &middot; R</dt><dd>On hooves: read what is written &middot; call out across the land to hear distant wonders and stone choirs answer in harmony.</dd>
    <dt>Hunt &amp; Wizard Duel</dt><dd>G (or left-click on foot) strikes with talons, beasts, or an Arcane Wind-Slash (hold G on a kill to eat and grow stronger). R casts Skybolt in the air, Starfire Nova / Ground Duel challenge on foot, or your worn beast’s special. C raises a Gale Ward in flight to deflect enemy Cinderbolts right back! Z cycles skins, X goes plain, Y looks back.</dd>
    <dt>T (hold)</dt><dd>Hurry the sun.</dd>
    <dt>V</dt><dd>Change the view.</dd>
    <dt>P</dt><dd>Hold the moment and photograph it.</dd>
    <dt>J</dt><dd>Journal and chart.</dd>
    <dt>L</dt><dd>Invite a companion: copies a link that brings a friend into this world beside you.</dd>
    <dt>I &middot; M &middot; N</dt><dd>Invert pitch &middot; silence &middot; hide the compass.</dd>
    <dt>&minus; &middot; =</dt><dd>Lighter or sharper picture.</dd>
    <dt>Gamepad</dt><dd>Left stick steers and B changes shape. In the air, the right trigger beats and the left trigger dives. In water, either trigger sprints, A rises and B surfaces. On hooves the right stick looks, A leaps, X reads and the right trigger spurs it on.</dd>
  </dl>
  <p>The land is alive and does not wait for you. Animals see, hear and smell: creep, and come from downwind. What hunts you on foot cannot follow you into the air. Fly through the golden rings for a gust. Leave the controls alone on the wing and the wind will carry you.<span class="keys"> H to close.</span></p>
</div>
<div id="journal" class="sheet" hidden>
  <button type="button" class="close fingers" data-key="Escape" aria-label="Close"></button>
  <h2>Journal</h2>
  <p class="tally"></p>
  <div class="spread">
    <div class="chart-page">
      <canvas id="chart" width="720" height="720" role="img" aria-label="World chart"></canvas>
      <div class="chart-selector" role="group" aria-label="Chart scale" hidden>
        <button type="button" data-chart="seabed" aria-pressed="true">Seabed</button>
        <button type="button" data-chart="world" aria-pressed="false">World</button>
      </div>
    </div>
    <div class="side">
      <section class="soundings" hidden>
        <h3>Seafloor ahead</h3>
        <canvas id="profile" width="760" height="196" role="img"></canvas>
        <p></p>
      </section>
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
  <p class="small keys">J to close</p>
</div>
<div id="menu" class="sheet" hidden>
  <button type="button" class="close" data-key="Escape" aria-label="Close"></button>
  <nav>
    <button type="button" data-key="KeyJ">Journal</button>
    <button type="button" data-key="KeyH">All the ways</button>
    <button type="button" data-key="KeyV">Change the view</button>
    <button type="button" data-key="KeyP">Photograph</button>
    <button type="button" data-key="KeyM">Sound</button>
    <button type="button" data-key="KeyN">Compass</button>
    <button type="button" data-key="KeyI">Pitch the other way up</button>
    <button type="button" data-key="Screen" id="screen">Fill the screen</button>
  </nav>
</div>
<div id="photo" hidden><span class="keys">Drag to look around &middot; scroll to move &middot; [ ] to turn the sun &middot; Enter to save &middot; P to fly on</span><span class="fingers">Drag to look around &middot; pinch to move <button type="button" data-key="BracketLeft">Earlier</button><button type="button" data-key="BracketRight">Later</button><button type="button" data-key="Enter">Save</button><button type="button" data-key="KeyP">Fly on</button></span></div>
`;

export function createUi() {
  const root = document.getElementById('ui');
  let loading = root.querySelector('#loading');
  if (!loading) {
    root.innerHTML = '<div id="loading" role="status" aria-live="polite" data-stage="0" style="--progress: 0.08"><p class="loading-status"></p></div>';
    loading = root.querySelector('#loading');
  }
  root.insertAdjacentHTML('beforeend', MARKUP);
  const $ = (s) => root.querySelector(s);
  const title = $('#title'), hud = $('#hud'), compass = $('#compass'), chart = $('#chart');
  const heightEl = $('#height'), paceEl = $('#pace'), breathEl = $('#breath'), promptEl = $('#prompt');
  const compassCtx = compass.getContext('2d');
  compass.style.filter = 'drop-shadow(0 1px 3px rgba(0,0,0,0.65))';
  let lastCompassKey = '';
  let loadingStage = 0;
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

  // The three figures: set stars bright and joined, the one gathering part lit with as many
  // beads under it as finds it still takes, the rest only hinted.
  function drawFigures(sets) {
    const canvas = $('#figures'), g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    const active = sets.findIndex((x) => x.filled < STARS);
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
        g.shadowBlur = i < filled ? 14 : 0;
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
      g.font = 'italic 21px "Iowan Old Style", Palatino, serif';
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
      $('#found small').textContent = NEWFOUND[kind];
      $('#found strong').textContent = name;
      $('#found em').textContent = line;
      flash($('#found'), 5200);
    }
    if (!star) return;
    $('#star').textContent = star;
    flash($('#star'), 5200);
  }

  // A few quiet lines to one side.
  function note(small, strong, text) {
    $('#witness small').textContent = small;
    $('#witness strong').textContent = strong;
    $('#witness em').textContent = text;
    flash($('#witness'), 9000);
  }

  function drawCompass(yaw, marks) {
    let key = String(Math.round(yaw * 500));
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      key += `|${m.kind}:${m.found ? 1 : 0}:${Math.round(m.bearing * 200)}:${Math.round(m.distance / 50)}`;
    }
    if (key === lastCompassKey) return;
    lastCompassKey = key;
    const g = compassCtx;
    const w = compass.width, h = compass.height;
    g.clearRect(0, 0, w, h);
    const span = Math.PI * 0.9;
    const x = (bearing) => {
      const d = Math.atan2(Math.sin(bearing - yaw), Math.cos(bearing - yaw));
      return Math.abs(d) > span / 2 ? null : w / 2 + (d / span) * w;
    };
    const fade = (px) => 1 - Math.pow(Math.abs(px / w - 0.5) * 2, 3);
    g.textAlign = 'center';
    for (let deg = 0; deg < 360; deg += 15) {
      const px = x((deg * Math.PI) / 180);
      if (px === null) continue;
      g.globalAlpha = fade(px) * 0.8;
      g.fillStyle = '#f6efe2';
      if (deg % 90 === 0) {
        g.font = '17px "Iowan Old Style", Palatino, serif';
        g.fillText('NESW'[deg / 90], px, 22);
      } else g.fillRect(px - 0.5, 13, 1, deg % 45 === 0 ? 10 : 5);
    }
    // Two places on nearly one bearing would have their distances written one over the other.
    // The nearest keeps its distance, and one that would touch a distance already kept goes without.
    const small = 'italic 12px "Iowan Old Style", Palatino, serif';
    const kept = [], crowded = new Set();
    g.font = small;
    for (const m of [...marks].sort((a, b) => a.distance - b.distance)) {
      const px = x(m.bearing);
      if (px === null || m.found || Math.abs(px - w / 2) >= 34) continue;
      const half = g.measureText(`${(m.distance / 1000).toFixed(1)} km`).width / 2 + 3;
      if (kept.some((o) => Math.abs(o.px - px) < o.half + half)) crowded.add(m);
      else kept.push({ px, half });
    }
    for (const m of marks) {
      const px = x(m.bearing);
      if (px === null) continue;
      g.globalAlpha = fade(px) * (m.found ? 0.5 : 1);
      g.fillStyle = TINT[m.kind];
      g.save();
      g.translate(px, 34);
      g.rotate(Math.PI / 4);
      const s = m.found ? 3 : 5.2;
      g.fillRect(-s / 2, -s / 2, s, s);
      g.restore();
      if (!m.found && Math.abs(px - w / 2) < 34 && !crowded.has(m)) {
        g.font = small;
        g.fillText(`${(m.distance / 1000).toFixed(1)} km`, px, 51);
      }
    }
    g.globalAlpha = 1;
  }

  let journalPage = null, chartLayer = 'seabed';
  const selector = $('.chart-selector');
  function showChart() {
    if (!journalPage) return;
    const local = journalPage.seabed && chartLayer === 'seabed';
    selector.hidden = !journalPage.seabed;
    for (const button of selector.children) {
      button.setAttribute('aria-pressed', String(button.dataset.chart === (local ? 'seabed' : 'world')));
    }
    const soundings = $('.soundings');
    soundings.hidden = !local;
    if (local) {
      const profile = $('#profile');
      const detail = drawDiveProfile(profile, journalPage);
      profile.setAttribute('aria-label', detail.description);
      soundings.querySelector('p').textContent = detail.caption;
      chart.setAttribute('aria-label', drawDiveChart(chart, journalPage, TINT));
    } else {
      chart.setAttribute('aria-label', 'World chart, north up: surveyed coastline, your route, and discovered landmarks.');
      drawChart(chart, journalPage);
    }
  }
  for (const button of selector.children) {
    button.addEventListener('click', () => { chartLayer = button.dataset.chart; showChart(); });
  }

  selector.addEventListener('keydown', (event) => {
    if (['Enter', 'Space'].includes(event.code)) {
      event.stopPropagation(); // Native button activation must stay out of flight controls.
    } else if (['ArrowLeft', 'ArrowRight'].includes(event.code)) {
      event.preventDefault();
      event.stopPropagation();
      const other = selector.querySelector('[aria-pressed="false"]');
      other.click();
      other.focus({ preventScroll: true });
    }
  });

  return {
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
    loading(text, progress) {
      const p = loading.querySelector('p');
      if (p) p.textContent = text;
      loadingStage += 1;
      loading.dataset.stage = String(loadingStage);
      if (typeof progress === 'number') {
        loading.style.setProperty('--progress', String(Math.max(0.08, Math.min(1, progress))));
      }
    },
    ready() {
      loading.dataset.stage = '5';
      loading.style.setProperty('--progress', '1');
      loading.classList.add('gone');
      setTimeout(() => loading.remove(), 1500);
    },
    failed(message) {
      loading.classList.add('failed');
      const p = loading.querySelector('p');
      if (p) p.textContent = message;
    },
    // The picture was taken away (main.js). again: asked for it back. soon: it comes back by itself.
    lost(again, soon) {
      root.className = '';
      root.innerHTML = `<div id="lost"><p>The picture was lost.</p>${soon ? '<p class="small">Finding the way back</p>' : ''}<button>Pick up where you were</button></div>`;
      root.querySelector('button').addEventListener('click', again);
    },
    title(show) {
      if (show) {
        title.hidden = false;
        title.classList.remove('gone');
      } else {
        title.classList.add('gone');
        setTimeout(() => { title.hidden = true; }, 1600);
      }
    },
    navigateTitle(action) {
      const choices = [...title.querySelectorAll('button')];
      if (!choices.length) return;
      const active = Math.max(0, choices.indexOf(document.activeElement));
      if (action === 'accept') choices[active].click();
      else {
        const step = action === 'next' ? 1 : -1;
        choices[(active + step + choices.length) % choices.length].focus({ preventScroll: true, focusVisible: true });
      }
    },
    onBegin(fn) { $('#begin').addEventListener('click', fn); },
    // The second way in (docs/unbound.md), and whether it is offered at all.
    onUnbound(fn) { $('#unbound').addEventListener('click', fn); },
    offerUnbound(show) { $('#unbound').hidden = !show; },
    // A mode can supply its own keyboard guide without changing touch controls.
    keyGuide(titleText, clue, rows) {
      $('#clue .keys').textContent = clue;
      $('#keys h2').textContent = titleText;
      $('#keys dl.keys').replaceChildren(...rows.flatMap(([key, action]) => {
        const term = document.createElement('dt'), text = document.createElement('dd');
        term.textContent = key;
        text.textContent = action;
        return [term, text];
      }));
    },
    // The words that stand in for keys (the menu, a sheet's close, the photograph's bar) say which key.
    onWord(fn) { root.addEventListener('click', (e) => { const key = e.target.closest('[data-key]')?.dataset.key; if (key) fn(key); }); },
    menu(show) {
      $('#menu').hidden = !show;
      $('#screen').hidden = !document.fullscreenEnabled;
      $('#screen').textContent = document.fullscreenElement ? 'Leave the full screen' : 'Fill the screen';
    },
    hud(show) { hud.hidden = !show; },
    compass(show) { compass.style.visibility = show ? '' : 'hidden'; },
    clue(ms = 16000) { flash($('#clue'), ms); },
    frame({ yaw, marks, height, speed, quiet, walking = false, depth = null, pace = null }) {
      drawCompass(yaw, marks);
      const h = depth === null ? `${Math.round(height)} m` : `${Math.round(depth)} m deep`;
      const p = walking ? `${pace || 'on foot'}  ${Math.round(speed * 3.6)} km/h` : `${Math.round(speed * 3.6)} km/h`;
      if (h !== shownHeight) heightEl.textContent = shownHeight = h;
      if (p !== shownPace) paceEl.textContent = shownPace = p;
      hud.classList.toggle('quiet', quiet);
      root.classList.toggle('underwater', depth !== null);
    },
    region(name) {
      $('#region span').textContent = name;
      flash($('#region'), 5200);
    },
    discover({ kind, name, line }) {
      $('#found small').textContent = `${KIND[kind]} found`;
      $('#found strong').textContent = name;
      $('#found em').textContent = line;
      flash($('#found'), 8000);
    },
    gate(count) {
      $('#chime').textContent = count > 1 ? `Wind ring × ${count}` : 'Wind ring';
      flash($('#chime'), 2200);
    },
    toast(text) {
      $('#toast').textContent = text;
      flash($('#toast'), 2400);
    },
    // The wind left in the horse's chest, shown only while some is spent.
    breath(v, blown = false) {
      breathEl.classList.toggle('show', v !== null);
      breathEl.classList.toggle('blown', blown);
      if (v !== null) breathEl.firstElementChild.style.width = `${Math.round(v * 100)}%`;
    },
    // What is left of two wizards, yours first, each 0..1, while they fight. Null takes it away.
    duel(pair, labels = null) {
      const el = $('#duel');
      el.classList.toggle('show', !!pair);
      if (pair) {
        el.querySelectorAll('b').forEach((b, i) => { b.style.width = `${Math.round(pair[i] * 100)}%`; });
        if (labels) {
          const names = el.querySelectorAll('small');
          if (names[0] && labels.youName) names[0].textContent = labels.youName;
          if (names[1] && labels.rivalName) names[1].textContent = labels.rivalName;
        }
      }
    },
    // Where the other wizard is: on it while it is in view, on the edge of the screen toward it
    // while it is not. `at` is in camera space, x and y already over tan(fov / 2). Null takes it away.
    duelMark(at) {
      const el = $('#rival');
      el.classList.toggle('show', !!at);
      if (!at) return;
      let x = at.x / (innerWidth / innerHeight), y = at.y, off = at.z <= 0;
      if (!off) { x /= at.z; y /= at.z; off = Math.abs(x) > 0.94 || Math.abs(y) > 0.9; }
      if (off) {
        // Straight behind there is no bearing to give, so it sits at the foot of the screen.
        if (Math.hypot(x, y) < 1e-6) y = -1;
        const k = 1 / Math.max(Math.abs(x) / 0.94, Math.abs(y) / 0.9);
        x *= k;
        y *= k;
      }
      el.style.transform = `translate(${((x + 1) / 2) * innerWidth}px, ${((1 - y) / 2) * innerHeight}px)`;
      // Close and in view, the bird itself is the mark.
      el.style.opacity = off ? 0.9 : Math.min(0.85, Math.max(0.15, (at.far - 25) / 40));
      el.classList.toggle('off', off);
      el.classList.toggle('stoop', !!at.stoop);
    },
    // A line that stays as long as there is something to do. Null takes it away.
    prompt(text) {
      if ((text || '') === promptEl.dataset.text) return;
      promptEl.dataset.text = text || '';
      if (text) promptEl.textContent = text;
      promptEl.classList.toggle('show', !!text);
    },
    witness({ title, text }, label = 'You witnessed') {
      $('#witness small').textContent = label;
      $('#witness strong').textContent = title;
      $('#witness em').textContent = text;
      flash($('#witness'), 9000);
    },
    warn(text) {
      $('#warn').textContent = text;
      flash($('#warn'), 3400);
    },
    wake(text) {
      $('#wake').textContent = text;
      flash($('#wake'), 6500);
    },
    help(show) {
      $('#keys').hidden = !show;
      if (show) for (const id of ['#found', '#region', '#chime', '#witness', '#wake', '#star']) $(id).classList.remove('show');
    },
    journal(data) {
      const el = $('#journal');
      el.hidden = !data;
      journalPage = data;
      if (!data) return;
      for (const id of ['#found', '#region', '#chime', '#witness', '#wake', '#star']) $(id).classList.remove('show');
      const gathered = data.stars || sky;
      el.querySelector('.stars').hidden = !gathered?.found;
      if (gathered?.found) {
        drawFigures(gathered.sets);
        const names = (gathered.visited || []).filter((v) => NEWFOUND[v.kind]).map((v) => v.name);
        // The latest dozen by name; a long game would otherwise fill the page.
        const more = names.length - 12;
        el.querySelector('.places').textContent = names.length ? `Also found: ${more > 0 ? `${more} more, and ` : ''}${names.slice(-12).join(' · ')}` : '';
      }
      const entry = (title, text, tint) => {
        const li = document.createElement('li');
        const strong = document.createElement('strong'), em = document.createElement('em');
        strong.textContent = title;
        if (tint) strong.style.color = tint;
        em.textContent = text;
        li.append(strong, em);
        return li;
      };
      for (const [name, items, tint] of [['.tales', data.stories || [], null], ['.signs', data.signs || [], '#b9d6cf']]) {
        const box = el.querySelector(name);
        box.hidden = !items.length;
        box.querySelector('ol').replaceChildren(...items.map((i) => entry(i.title, i.text, tint)));
      }
      const found = data.entries;
      const summary = found.length ? `${found.length} wonder${found.length === 1 ? '' : 's'} found`
        : data.seabed ? 'Point and press R while swimming to sound ahead' : 'No wonder written yet. Follow the birds, the falling light, the leaves going up.';
      const distances = [];
      if (!data.seabed || data.flown >= 50) distances.push(`${(data.flown / 1000).toFixed(1)} km on the wing`);
      if (data.swum > 0) distances.push(data.swum < 100 ? `${Math.round(data.swum)} m swum` : `${(data.swum / 1000).toFixed(1)} km swum`, `deepest dive ${Math.round(data.deepest)} m`);
      el.querySelector('.tally').textContent = [summary, ...distances].join(' · ');
      const list = el.querySelector('.side > ol');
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
      el.querySelector('.lands').textContent = data.lands.length ? `Lands crossed: ${data.lands.join(' · ')}` : '';
      showChart();
      if (data.seabed) selector.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      el.querySelector('.small').textContent = data.seabed ? '← → to change chart · J to close' : 'J to close';
    },
    photo(show) { $('#photo').hidden = !show; },
    hideAll(hidden) { root.classList.toggle('bare', hidden); },
  };
}
