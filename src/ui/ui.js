// The thin layer of words over the world: title, compass, discoveries, journal, photographs.
import { drawChart } from './chart.js';
import { drawDiveChart, drawDiveProfile } from './dive-chart.js';
import { SHAPES, STARS, NEED, BEGINS, WHOLE } from '../world/constellations.js';

// The places the calls add, which have no banner of their own (src/world/calls.js).
const NEWFOUND = { breath: 'Where the air rises', spout: 'A spout', wisp: 'A wandering light', choir: 'A singing ring' };
const KIND = {
  arch: 'Stone arch', tree: 'World tree', isles: 'Floating isles', spire: 'Beacon tower', whale: 'Sky singer',
  stone: 'Standing stone', heart: 'The first stone', figure: 'Hill carving', sleeper: 'The Sleeper',
  reefArch: 'Reef arch', ventField: 'Vent field', choirPillars: 'Basalt pillars',
  fossilReef: 'Fossil vault', oarfish: 'Oarfish', blueHole: 'Blue hole', deepEye: 'The Deep Eye',
};
const TINT = {
  arch: '#ffd9a0', tree: '#d6f29a', isles: '#a8e8ff', spire: '#ffbf6e', whale: '#9fb8ff',
  stone: '#8ff0cf', heart: '#ffd27a', figure: '#f3d5a5', sleeper: '#9adcb8',
  reefArch: '#ffae92', ventField: '#97eedb', choirPillars: '#ceb3ff',
  fossilReef: '#dbba94', oarfish: '#efaaa0', blueHole: '#83cedd', deepEye: '#68e2d8',
};
const ACT_TITLES = { 1: 'Act I · Wonder', 2: 'Act II · Awakening', 3: 'Act III · Convergence' };

const MARKUP = `
<div id="loading" role="status" aria-live="polite"><p></p></div>
<section id="title" aria-label="Fernweh title screen" hidden>
  <div class="words">
    <h1>Fernweh</h1>
    <p class="def"><i>noun.</i> An ache for places you have never been.</p>
    <div class="title-explore" role="group" aria-label="Explore">
      <button type="button" id="begin">Take wing</button>
      <button type="button" id="sea">Enter the sea</button>
      <button type="button" id="continue" hidden>Continue</button>
    </div>
    <div class="title-modes" role="group" aria-label="Action modes">
      <span class="title-modes-label">Action modes</span>
      <button type="button" id="hunt">Hunt</button>
      <button type="button" id="duel-btn">Air Duel</button>
    </div>
    <p class="small">Mouse or W A S D to steer &middot; Space to beat your wings &middot; Shift to dive &middot; F to set down and run<br>D-pad or left stick to choose &middot; A or Start to begin &middot; H for controls &amp; settings</p>
  </div>
</section>
<div id="hud" hidden>
  <canvas id="compass" width="560" height="54" aria-hidden="true"></canvas>
  <div id="reticle" aria-hidden="true"><span class="ring"></span><span class="center"></span><span class="pip"></span></div>
  <div id="gauge" aria-live="off"><span id="height"></span><span id="pace"></span></div>
  <div id="clue">F to set down and run &middot; H for all the ways &middot; J for your journal</div>
</div>
<div id="notices">
  <div id="toast" role="status" aria-live="polite" aria-atomic="true"></div>
  <div id="region" role="status" aria-live="polite" aria-atomic="true"><span></span></div>
</div>
<div id="captions">
  <div id="found" role="status" aria-live="polite" aria-atomic="true"><small></small><strong></strong><em></em></div>
  <div id="prompt" role="status" aria-live="polite"></div>
</div>
<div id="star" role="status" aria-live="polite" aria-atomic="true"></div>
<div id="chime" role="status" aria-live="polite" aria-atomic="true"></div>
<div id="warn" role="alert" aria-live="assertive" aria-atomic="true"></div>
<div id="wake" role="status" aria-live="polite" aria-atomic="true"></div>
<div id="witness" role="status" aria-live="polite" aria-atomic="true"><small></small><strong></strong><em></em></div>
<div id="breath" role="progressbar" aria-label="Stamina" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><i></i></div>
<div id="audio-caption" role="status" aria-live="polite" aria-atomic="true"></div>
<div id="duel" role="region" aria-label="Air duel"><span><small>You</small><i><b></b></i></span><span><small>The other wizard</small><i><b></b></i></span></div>
<div id="rival" aria-hidden="true"><i></i></div>
<div id="keys" class="sheet" role="dialog" aria-modal="true" aria-labelledby="keys-title" tabindex="-1" hidden>
  <div class="sheet-head">
    <h2 id="keys-title">Flight, land, sea &amp; settings</h2>
    <button type="button" id="keys-close" class="sheet-close" aria-label="Close help and settings">&times;</button>
  </div>
  <div class="keys-spread">
    <div class="keys-controls">
      <h3 class="help-group">Flight</h3>
      <dl>
        <dt>Mouse &middot; W A S D &middot; arrows</dt><dd>Steer (S sinks, W climbs). Dive for speed and pull up into height.</dd>
        <dt>Space &middot; left button</dt><dd>Beat your wings; keep beating to sprint while breath lasts.</dd>
        <dt>Shift &middot; right button</dt><dd>Fold and dive. Swoop low over ground predators to scatter them.</dd>
        <dt>Q &middot; E</dt><dd>Roll aside, or time a <strong>Perfect Deflect</strong> at impact in an Air Duel.</dd>
        <dt>Alt + drag &middot; middle</dt><dd>Free-look around the sky while holding your heading.</dd>
        <dt>F</dt><dd>Set down as a horse. Hold Shift to keep your speed, W to canter in, S to halt.</dd>
      </dl>

      <h3 class="help-group">Mounted rider &amp; horse</h3>
      <dl>
        <dt>W &middot; A D &middot; mouse</dt><dd>Ride forward at your pace and steer where you look.</dd>
        <dt>Shift</dt><dd>Fire-spur to unleash unbounded speed; held alone, keeps your pace.</dd>
        <dt>S &middot; C</dt><dd>Rein back smoothly to a halt (reverse when slow) &middot; C creeps quietly.</dd>
        <dt>Space</dt><dd>Leap while moving; when slow or facing a threat, deliver a <strong>rear-kick</strong>.</dd>
        <dt>R (tap) &middot; R (hold)</dt><dd>Tap for <strong>herd call</strong> (Spires, World Trees) &middot; hold for <strong>deep song</strong> (calms herds, Stones, Sky Whale).</dd>
        <dt>E &middot; F</dt><dd>Read standing stones &middot; F takes wing (instant at a gallop or leap, brief windup from standstill).</dd>
      </dl>

      <h3 class="help-group">Dolphin &amp; living sea</h3>
      <dl>
        <dt>Enter the sea</dt><dd>Dive into open water, press F above it, or wade a horse into deep water.</dd>
        <dt>W / Space &middot; S &middot; Shift</dt><dd>Rise &middot; dive &middot; sprint. Sprint steeply up to <strong>breach</strong>; press F mid-breach to fly.</dd>
        <dt>Q &middot; E &middot; C (hold)</dt><dd>Hydrodynamic barrel roll &middot; hold C to free-look while coasting.</dd>
        <dt>R &middot; F</dt><dd>Send an <strong>echolocation</strong> pulse &middot; F rises to take wing (seek open leads under polar ice).</dd>
      </dl>
    </div>

    <div class="keys-side">
      <section class="settings-panel" aria-label="Settings">
        <h3>Settings</h3>
        <div class="settings-grid">
          <label class="setting-item"><span>Direct steer</span><input type="checkbox" data-setting="directSteer"></label>
          <label class="setting-item"><span>Flight reticle</span><input type="checkbox" data-setting="reticle"></label>
          <label class="setting-item"><span>Invert pitch</span><input type="checkbox" data-setting="invert"></label>
          <label class="setting-item"><span>Reduced motion</span><input type="checkbox" data-setting="reducedMotion"></label>
          <label class="setting-item"><span>Audio captions</span><input type="checkbox" data-setting="captions"></label>
          <label class="setting-slider">
            <span class="setting-slider-row"><span>Mouse sensitivity</span><output id="sens-out">1.00&times;</output></span>
            <input type="range" min="0.4" max="2.0" step="0.05" value="1.0" data-setting="sensitivity">
          </label>
        </div>
      </section>

      <h3 class="help-group">Hunt &amp; Air Duel</h3>
      <dl>
        <dt>G</dt><dd>Strike, lunge, or talon-swing.</dd>
        <dt>Z &middot; X</dt><dd>Cycle or shed worn skins (Hare, Deer, Wolf, Bear, Aurochs, Eagle).</dd>
        <dt>Y &middot; Q / E</dt><dd>Look-back toward rival &middot; timed Q/E roll for Perfect Deflect.</dd>
      </dl>

      <h3 class="help-group">World, view &amp; gamepad</h3>
      <dl>
        <dt>V &middot; P &middot; J &middot; T</dt><dd>Cycle view &middot; Photo mode &middot; Journal &amp; chart &middot; Hurry the sun (hold).</dd>
        <dt>I &middot; M &middot; N &middot; &minus; / =</dt><dd>Invert pitch &middot; silence &middot; toggle compass &middot; lighter or sharper picture.</dd>
        <dt>Gamepad</dt><dd>Left stick steers, B transforms, RT beats/sprints, LT dives, LB/RB roll, View/Back calls, right stick looks.</dd>
      </dl>
    </div>
  </div>
  <p class="keys-foot">The land is alive and does not wait for you. Animals see, hear and smell: creep, and come from downwind. Leave the controls alone on the wing and the wind will carry you. H or Esc to close.</p>
  <div class="keys-scroll-cue" aria-hidden="true">Scroll for more &darr;</div>
</div>
<div id="journal" class="sheet" role="dialog" aria-modal="true" aria-labelledby="journal-title" tabindex="-1" hidden>
  <h2 id="journal-title">Journal</h2>
  <p class="tally"></p>
  <section class="pilgrimage" hidden>
    <div class="pilgrimage-head">
      <h3>Pilgrimage</h3>
      <span class="pilgrimage-act"></span>
    </div>
    <div class="pilgrimage-grid"></div>
  </section>
  <section class="hunt-summary" hidden>
    <div class="hunt-summary-head">
      <h3>Hunt &amp; Duel</h3>
      <span class="hunt-record"></span>
    </div>
    <div class="hunt-chips"></div>
  </section>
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
  <p class="small">J to close</p>
</div>
<div id="photo" hidden>Drag to look around &middot; scroll to move &middot; [ ] to turn the sun &middot; Enter to save &middot; P to fly on</div>
`;

const TRANSIENT_IDS = ['#found', '#region', '#chime', '#witness', '#wake', '#star', '#toast', '#warn', '#audio-caption'];

// Colorblind-safe distinct compass shapes per landmark kind, drawn centred at (0, 0).
function drawCompassShape(g, kind, s, found) {
  const r = found ? s * 0.68 : s;
  g.beginPath();
  switch (kind) {
    case 'arch':
    case 'reefArch':
      // Inverted-U arch
      g.arc(0, -r * 0.15, r * 0.85, Math.PI, 0, false);
      g.lineTo(r * 0.85, r * 0.85);
      g.lineTo(r * 0.35, r * 0.85);
      g.lineTo(r * 0.35, -r * 0.05);
      g.arc(0, -r * 0.05, r * 0.35, 0, Math.PI, true);
      g.lineTo(-r * 0.35, r * 0.85);
      g.lineTo(-r * 0.85, r * 0.85);
      g.closePath();
      break;
    case 'tree':
      // Upward canopy triangle
      g.moveTo(0, -r * 1.15);
      g.lineTo(r * 0.95, r * 0.8);
      g.lineTo(-r * 0.95, r * 0.8);
      g.closePath();
      break;
    case 'isles':
      // Wide floating kite
      g.moveTo(0, -r * 0.65);
      g.lineTo(r * 1.25, -r * 0.05);
      g.lineTo(0, r * 0.95);
      g.lineTo(-r * 1.25, -r * 0.05);
      g.closePath();
      break;
    case 'spire':
      // Tall narrow obelisk
      g.moveTo(0, -r * 1.3);
      g.lineTo(r * 0.55, r * 0.95);
      g.lineTo(-r * 0.55, r * 0.95);
      g.closePath();
      break;
    case 'whale':
      // Swept crescent / fin
      g.moveTo(-r * 1.15, 0);
      g.quadraticCurveTo(0, -r * 1.1, r * 1.15, -r * 0.1);
      g.quadraticCurveTo(0, r * 0.55, -r * 1.15, 0);
      g.closePath();
      break;
    case 'heart':
      // 4-point star
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const rad = i % 2 === 0 ? r * 1.25 : r * 0.42;
        const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      break;
    case 'stone':
      // Upright monolith rectangle
      g.rect(-r * 0.5, -r * 1.05, r, r * 2.0);
      break;
    case 'figure':
      // Circle ring / glyph
      g.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      break;
    case 'sleeper':
      // Heavy crown silhouette
      g.moveTo(-r * 1.05, r * 0.8);
      g.lineTo(-r * 0.75, -r * 0.9);
      g.lineTo(0, -r * 0.35);
      g.lineTo(r * 0.75, -r * 0.9);
      g.lineTo(r * 1.05, r * 0.8);
      g.closePath();
      break;
    case 'ventField':
      // Upward chevron plume
      g.moveTo(-r * 0.95, r * 0.55);
      g.lineTo(0, -r * 0.95);
      g.lineTo(r * 0.95, r * 0.55);
      g.lineTo(r * 0.45, r * 0.85);
      g.lineTo(0, -r * 0.1);
      g.lineTo(-r * 0.45, r * 0.85);
      g.closePath();
      break;
    case 'choirPillars':
      // Three vertical bars
      g.rect(-r * 0.95, -r * 0.5, r * 0.44, r * 1.35);
      g.rect(-r * 0.22, -r * 1.05, r * 0.44, r * 1.9);
      g.rect(r * 0.51, -r * 0.75, r * 0.44, r * 1.6);
      break;
    case 'fossilReef':
      // Crossed ribs / plus
      g.rect(-r * 0.95, -r * 0.28, r * 1.9, r * 0.56);
      g.rect(-r * 0.28, -r * 0.95, r * 0.56, r * 1.9);
      break;
    case 'oarfish':
      // S-wave ribbon
      g.moveTo(-r * 1.1, r * 0.45);
      g.quadraticCurveTo(-r * 0.4, -r * 0.95, 0, 0);
      g.quadraticCurveTo(r * 0.4, r * 0.95, r * 1.1, -r * 0.45);
      g.lineTo(r * 0.95, -r * 0.75);
      g.quadraticCurveTo(r * 0.35, r * 0.35, 0, -r * 0.35);
      g.quadraticCurveTo(-r * 0.45, -r * 1.25, -r * 1.2, r * 0.15);
      g.closePath();
      break;
    case 'blueHole':
      // Concentric circle
      g.arc(0, 0, r * 0.95, 0, Math.PI * 2);
      g.moveTo(r * 0.42, 0);
      g.arc(0, 0, r * 0.42, 0, Math.PI * 2, true);
      break;
    case 'deepEye':
      // Almond eye
      g.moveTo(-r * 1.25, 0);
      g.quadraticCurveTo(0, -r * 0.95, r * 1.25, 0);
      g.quadraticCurveTo(0, r * 0.95, -r * 1.25, 0);
      g.closePath();
      break;
    default:
      // Diamond fallback
      g.moveTo(0, -r);
      g.lineTo(r, 0);
      g.lineTo(0, r);
      g.lineTo(-r, 0);
      g.closePath();
      break;
  }
  g.strokeStyle = 'rgba(10, 16, 24, 0.72)';
  g.lineWidth = 1.6;
  g.stroke();
  g.fill();
}

export function createUi() {
  const root = document.getElementById('ui');
  root.innerHTML = MARKUP;
  const $ = (s) => root.querySelector(s);
  const loading = $('#loading'), title = $('#title'), hud = $('#hud'), compass = $('#compass'), chart = $('#chart');
  const keysEl = $('#keys'), journalEl = $('#journal'), closeBtn = $('#keys-close');
  const reticleEl = $('#reticle'), reticlePip = $('#reticle .pip');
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
  let helpOpen = false, journalOpen = false;
  let priorFocus = null;
  let compassDpr = 1;
  let continueBound = false;
  const closeListeners = new Set();

  function capturePriorFocus() {
    if (priorFocus !== null) return;
    const active = document.activeElement;
    if (active && !keysEl.contains(active) && !journalEl.contains(active)) {
      priorFocus = active;
    }
  }

  function restorePriorFocus() {
    if (helpOpen || journalOpen) return;
    const target = priorFocus;
    priorFocus = null;
    if (target && target !== document.body && target.isConnected && !target.closest('[hidden]') && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    } else if (document.activeElement && (keysEl.contains(document.activeElement) || journalEl.contains(document.activeElement))) {
      document.activeElement.blur();
    }
  }

  function updateKeysOverflow() {
    if (!helpOpen) {
      keysEl.classList.remove('has-more');
      return;
    }
    const more = keysEl.scrollHeight > keysEl.clientHeight + 3 && keysEl.scrollTop < keysEl.scrollHeight - keysEl.clientHeight - 4;
    keysEl.classList.toggle('has-more', more);
  }
  keysEl.addEventListener('scroll', updateKeysOverflow, { passive: true });
  if (typeof window !== 'undefined') window.addEventListener('resize', updateKeysOverflow, { passive: true });

  // Interactive Settings state (synced with Help controls & fired via onSettings(patch))
  const settings = {
    directSteer: false,
    reticle: false,
    sensitivity: 1.0,
    invert: false,
    reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    captions: false,
  };
  const settingsListeners = new Set();

  function applySettingsDom() {
    for (const input of root.querySelectorAll('[data-setting]')) {
      const key = input.dataset.setting;
      if (input.type === 'checkbox') input.checked = Boolean(settings[key]);
      else input.value = String(settings[key]);
    }
    const sensOut = $('#sens-out');
    if (sensOut) sensOut.textContent = `${Number(settings.sensitivity).toFixed(2)}×`;
    root.classList.toggle('reduced-motion', Boolean(settings.reducedMotion));
  }
  applySettingsDom();

  const settingsPanel = $('.settings-panel');
  settingsPanel.addEventListener('change', (e) => {
    const el = e.target;
    const key = el?.dataset?.setting;
    if (!key) return;
    const value = el.type === 'checkbox' ? el.checked : Number(el.value);
    settings[key] = value;
    applySettingsDom();
    const patch = { [key]: value };
    for (const fn of settingsListeners) fn(patch);
  });
  settingsPanel.addEventListener('input', (e) => {
    const el = e.target;
    if (el?.dataset?.setting !== 'sensitivity') return;
    const value = Number(el.value);
    settings.sensitivity = value;
    const sensOut = $('#sens-out');
    if (sensOut) sensOut.textContent = `${value.toFixed(2)}×`;
    const patch = { sensitivity: value };
    for (const fn of settingsListeners) fn(patch);
  });
  closeBtn.addEventListener('click', () => {
    if (closeListeners.size) {
      for (const fn of closeListeners) fn('help');
      return;
    }
    // Invoke the same Esc close handler as keyboard Esc/H so main.js unpauses sim & audio.
    if (typeof window !== 'undefined' && typeof KeyboardEvent === 'function') {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape', key: 'Escape', bubbles: true }));
    }
    if (helpOpen) {
      helpOpen = false;
      keysEl.hidden = true;
      syncSheets();
      restorePriorFocus();
    }
  });
  keysEl.addEventListener('keydown', (e) => {
    if (e.code === 'Tab') {
      // Keep Tab inside Help & Settings instead of leaking to window (where Tab toggles Journal).
      e.stopPropagation();
      const focusables = [...keysEl.querySelectorAll('button:not([disabled]):not([hidden]), input:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || document.activeElement === keysEl || !keysEl.contains(document.activeElement)) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
      return;
    }
    if (['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) {
      if (e.target.closest('.settings-panel') || e.target === closeBtn || e.code.startsWith('Arrow')) {
        e.stopPropagation();
      }
    }
  });

  function clearTransients() {
    for (const id of TRANSIENT_IDS) {
      const el = $(id);
      if (!el) continue;
      clearTimeout(timers[el.id]);
      el.classList.remove('show');
    }
  }

  function syncSheets() {
    const open = helpOpen || journalOpen;
    root.classList.toggle('sheet-open', open);
    if (open) clearTransients();
  }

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
    if (helpOpen || journalOpen) return;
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
    if (helpOpen || journalOpen) return;
    $('#witness small').textContent = small;
    $('#witness strong').textContent = strong;
    $('#witness em').textContent = text;
    flash($('#witness'), 9000);
  }

  function drawCompass(yaw, marks, { underwater = false, windYaw = null } = {}) {
    const g = compass.getContext('2d');
    const w = 560, h = 54;
    const dpr = Math.min(typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1, 2.5);
    if (dpr !== compassDpr) {
      compassDpr = dpr;
      compass.width = Math.round(w * dpr);
      compass.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const span = Math.PI * 0.9;
    const x = (bearing) => {
      const d = Math.atan2(Math.sin(bearing - yaw), Math.cos(bearing - yaw));
      return Math.abs(d) > span / 2 ? null : w / 2 + (d / span) * w;
    };
    const fade = (px) => 1 - Math.pow(Math.abs(px / w - 0.5) * 2, 3);
    g.textAlign = 'center';
    g.shadowColor = 'rgba(0,0,0,0.55)';
    g.shadowBlur = 5;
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

    // Subtle wind-direction feather tick along the upper ribbon in open air.
    if (!underwater && Number.isFinite(windYaw)) {
      const wx = x(windYaw);
      if (wx !== null) {
        g.save();
        g.globalAlpha = fade(wx) * 0.72;
        g.strokeStyle = '#cfe8f8';
        g.lineWidth = 1.25;
        g.beginPath();
        g.moveTo(wx, 10);
        g.lineTo(wx, 2);
        g.moveTo(wx - 3.5, 5.5);
        g.lineTo(wx, 2);
        g.lineTo(wx + 3.5, 5.5);
        g.moveTo(wx - 2.2, 8.5);
        g.lineTo(wx, 6);
        g.lineTo(wx + 2.2, 8.5);
        g.stroke();
        g.restore();
      }
    }

    const fmtDist = (d) => (underwater ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`);
    const visibleMarks = (marks || []).filter((m) => !m.hidden);

    // Two places on nearly one bearing would have their distances written one over the other.
    // The nearest keeps its distance, and one that would touch a distance already kept goes without.
    const isPinged = (m) => Boolean(m.pinged || m.sonar || (m.pingStrength > 0));
    const small = 'italic 12px "Iowan Old Style", Palatino, serif';
    const kept = [], crowded = new Set();
    g.font = small;
    for (const m of [...visibleMarks].sort((a, b) => a.distance - b.distance)) {
      const px = x(m.bearing);
      const showDist = !m.found || isPinged(m);
      if (px === null || !showDist || Math.abs(px - w / 2) >= 34) continue;
      const half = g.measureText(fmtDist(m.distance)).width / 2 + 3;
      if (kept.some((o) => Math.abs(o.px - px) < o.half + half)) crowded.add(m);
      else kept.push({ px, half });
    }
    for (const m of visibleMarks) {
      const px = x(m.bearing);
      if (px === null) continue;
      const isPing = isPinged(m);
      const pingAlpha = Number.isFinite(m.pingStrength) ? Math.max(0.28, m.pingStrength) : 1;
      g.globalAlpha = fade(px) * (isPing ? pingAlpha : (m.found ? 0.55 : 1));
      g.fillStyle = TINT[m.kind] || '#f6efe2';
      g.save();
      g.translate(px, 34);
      if (isPing) {
        g.save();
        g.strokeStyle = '#c3ede9';
        g.lineWidth = 1.25;
        g.beginPath();
        g.arc(0, 0, 7.6, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
      drawCompassShape(g, m.kind, 4.6, m.found && !isPing);
      g.restore();
      const showDist = !m.found || isPing;
      if (showDist && Math.abs(px - w / 2) < 34 && !crowded.has(m)) {
        g.font = small;
        g.fillStyle = isPing ? '#d6f7f3' : (TINT[m.kind] || '#f6efe2');
        g.fillText(fmtDist(m.distance), px, 51);
      }
    }
    g.globalAlpha = 1;
  }

  function renderPilgrimage(el, progress) {
    const box = el.querySelector('.pilgrimage');
    box.hidden = !progress;
    if (!progress) return;
    const act = progress.converged ? 'The Convergence · Free Sky' : (ACT_TITLES[progress.act] || `Act ${progress.act || 1}`);
    box.querySelector('.pilgrimage-act').textContent = act;
    const stonesTotal = progress.stonesTotal || 9;
    const figuresTotal = progress.figuresTotal || 4;
    const items = [
      { label: `Stones ${progress.stonesRead ?? 0} / ${stonesTotal}`, done: (progress.stonesRead ?? 0) >= stonesTotal },
      { label: `Figures ${progress.figuresFound ?? 0} / ${figuresTotal}`, done: (progress.figuresFound ?? 0) >= figuresTotal },
      { label: `Beacons ${progress.litBeacons ?? 0} lit`, done: (progress.litBeacons ?? 0) >= 3 },
      { label: progress.sleeperAwoke ? 'Sleeper awakened' : 'Sleeper asleep', done: Boolean(progress.sleeperAwoke) },
      { label: progress.whaleDuetDone ? 'Whale duet sung' : 'Whale duet unheard', done: Boolean(progress.whaleDuetDone) },
      { label: progress.deepEyeCalmed ? 'Deep Eye calmed' : 'Deep Eye waiting', done: Boolean(progress.deepEyeCalmed) },
      { label: progress.converged ? 'Convergence whole' : 'Convergence unwoven', done: Boolean(progress.converged) },
    ];
    box.querySelector('.pilgrimage-grid').replaceChildren(...items.map(({ label, done }) => {
      const span = document.createElement('span');
      span.className = `milestone${done ? ' done' : ''}`;
      span.textContent = label;
      return span;
    }));
  }

  function renderHuntSummary(el, summary) {
    const box = el.querySelector('.hunt-summary');
    box.hidden = !summary;
    if (!summary) return;
    const wins = summary.wins ?? summary.duels?.wins ?? summary.duel?.wins ?? 0;
    const losses = summary.losses ?? summary.duels?.losses ?? summary.duel?.losses ?? 0;
    const hasDuel = Boolean(wins || losses || summary.duels || summary.duel);
    const rec = box.querySelector('.hunt-record');
    rec.textContent = hasDuel ? `Air duels: ${wins} won · ${losses} lost` : (summary.wearing ? `Wearing ${summary.wearing}` : '');
    const rawSkins = Array.isArray(summary.skins) ? summary.skins : [];
    const chips = rawSkins
      .filter((s) => !(typeof s === 'object' && s.status === 'locked' && !s.wearing))
      .map((s) => {
        const sp = typeof s === 'string' ? s : (s.sp || s.kind || s.name || 'skin');
        const st = typeof s === 'object' ? (s.state || s.status || '') : '';
        const state = typeof s === 'object' ? (s.set || st === 'set' ? 'set' : s.raw || st === 'raw' ? 'raw' : (st === 'locked' ? '' : st)) : '';
        const wearing = (typeof s === 'object' && s.wearing) || summary.wearing === sp;
        const span = document.createElement('span');
        span.className = `milestone${wearing ? ' worn' : state === 'set' ? ' done' : ''}`;
        const name = sp.charAt(0).toUpperCase() + sp.slice(1);
        span.textContent = state ? `${name} (${state})` : name;
        return span;
      });
    if (!chips.length) {
      const empty = document.createElement('span');
      empty.className = 'milestone';
      empty.textContent = 'No skins worn yet';
      chips.push(empty);
    }
    box.querySelector('.hunt-chips').replaceChildren(...chips);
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

  // Fallback for Continue if main.js hasn't bound onContinue separately
  $('#continue').addEventListener('click', () => {
    if (!continueBound) $('#begin').click();
  });

  function updateBreath(v, blown = false) {
    const el = $('#breath');
    el.classList.toggle('show', v !== null && v !== undefined);
    el.classList.toggle('blown', Boolean(blown));
    if (v !== null && v !== undefined) {
      const pct = Math.max(0, Math.min(100, Math.round(v * 100)));
      el.firstElementChild.style.width = `${pct}%`;
      el.setAttribute('aria-valuenow', String(pct));
    }
  }

  return {
    // What the places and their signs did (src/world/calls.js).
    call(name, data = {}) {
      if (name === 'stars') { sky = data.stars; return; }
      if (data.stars) sky = data.stars;
      if (helpOpen || journalOpen) return;
      if (name === 'visit') visited(data);
      else if (name === 'constellation') {
        note('In the night sky', data.figure, 'All seven of its stars are set. It is whole.');
      } else if (name === 'beast') {
        if (data.stage === 'coming') note('Out of the sky', `${data.figure} is coming down`, data.index === 2 ? 'Go with it. Its wake will carry you.' : 'Fly where it flies. Its wake will carry you.');
        else note('Going back', data.figure, 'It returns to its stars.');
      }
    },
    loading(text) { loading.querySelector('p').textContent = text; },
    ready() { loading.classList.add('gone'); setTimeout(() => loading.remove(), 1400); },
    failed(message) { loading.querySelector('p').textContent = message; },
    setHasSave(hasSave) {
      $('#continue').hidden = !hasSave;
    },
    title(show, opts) {
      if (opts && typeof opts === 'object' && 'hasSave' in opts) {
        $('#continue').hidden = !opts.hasSave;
      }
      if (show) {
        title.hidden = false;
        title.classList.remove('gone');
      } else {
        title.classList.add('gone');
        setTimeout(() => { title.hidden = true; }, 1600);
      }
    },
    navigateTitle(action) {
      const choices = [...title.querySelectorAll('button:not([hidden])')];
      if (!choices.length) return;
      const active = Math.max(0, choices.indexOf(document.activeElement));
      if (action === 'accept') choices[active].click();
      else {
        const step = action === 'next' ? 1 : -1;
        choices[(active + step + choices.length) % choices.length].focus({ preventScroll: true, focusVisible: true });
      }
    },
    onBegin(fn) { $('#begin').addEventListener('click', fn); },
    onSea(fn) { $('#sea').addEventListener('click', fn); },
    onContinue(fn) { continueBound = true; $('#continue').addEventListener('click', fn); },
    onHunt(fn) { $('#hunt').addEventListener('click', fn); },
    onDuel(fn) { $('#duel-btn').addEventListener('click', fn); },
    onSettings(fn) { settingsListeners.add(fn); return () => settingsListeners.delete(fn); },
    onClose(fn) { closeListeners.add(fn); return () => closeListeners.delete(fn); },
    setSettings(partial) {
      if (!partial || typeof partial !== 'object') return;
      for (const [k, v] of Object.entries(partial)) {
        if (k in settings && v !== undefined) settings[k] = v;
      }
      applySettingsDom();
    },
    getSettings() { return { ...settings }; },
    hud(show) { hud.hidden = !show; },
    compass(show) { compass.style.visibility = show ? '' : 'hidden'; },
    clue(ms = 16000) {
      if (helpOpen || journalOpen) return;
      flash($('#clue'), ms);
    },
    frame({
      yaw, marks, height, speed, quiet,
      walking = false, depth = null, pace = null,
      agl = null, windYaw = null, reticle = null, stick = null,
      beast = null, stamina = undefined, blown = false,
    }) {
      const underwater = depth !== null;
      drawCompass(yaw, marks, { underwater, windYaw });
      const h = underwater
        ? (depth < 0
          ? (Math.round(-depth) > 0 ? `${Math.round(-depth)} m air` : 'breaching')
          : `${Math.max(0, Math.round(depth))} m deep`)
        : (!walking && Number.isFinite(agl) ? `${Math.round(height)} m · ${Math.round(agl)} m AGL` : `${Math.round(height)} m`);
      const kmh = `${Math.round(speed * 3.6)} km/h`;
      let p;
      if (beast) {
        const label = pace && String(pace).toLowerCase().includes(String(beast).toLowerCase())
          ? pace
          : (pace && pace !== 'on foot' ? `${beast} · ${pace}` : beast);
        p = `${label}  ${kmh}`;
      } else if (walking) {
        p = `${pace || 'on foot'}  ${kmh}`;
      } else {
        p = kmh;
      }
      if (h !== shownHeight) $('#height').textContent = shownHeight = h;
      if (p !== shownPace) $('#pace').textContent = shownPace = p;
      hud.classList.toggle('quiet', Boolean(quiet));
      root.classList.toggle('underwater', underwater);

      // Optional gossamer flight stick reticle (flying only)
      const showReticle = !walking && !underwater && (reticle !== null ? Boolean(reticle) : Boolean(settings.reticle));
      reticleEl.classList.toggle('show', showReticle);
      if (showReticle) {
        const sx = Math.max(-1, Math.min(1, stick?.[0] ?? 0));
        const sy = Math.max(-1, Math.min(1, stick?.[1] ?? 0));
        reticleEl.classList.toggle('active', Math.hypot(sx, sy) > 0.08);
        reticlePip.style.transform = `translate(${(sx * 40).toFixed(1)}px, ${(sy * 40).toFixed(1)}px)`;
      }

      if (stamina !== undefined) updateBreath(stamina, blown);
    },
    region(name) {
      if (helpOpen || journalOpen) return;
      $('#region span').textContent = name;
      flash($('#region'), 5200);
    },
    discover({ kind, name, line }) {
      if (helpOpen || journalOpen) return;
      $('#found small').textContent = `${KIND[kind] || 'Wonder'} found`;
      $('#found strong').textContent = name;
      $('#found em').textContent = line;
      flash($('#found'), 8000);
    },
    gate(count) {
      if (helpOpen || journalOpen) return;
      $('#chime').textContent = count > 1 ? `Wind ring × ${count}` : 'Wind ring';
      flash($('#chime'), 2200);
    },
    toast(text) {
      if (helpOpen || journalOpen) return;
      $('#toast').textContent = text;
      flash($('#toast'), 2400);
    },
    caption(text, ms = 3200) {
      if (!settings.captions || !text || helpOpen || journalOpen) return;
      $('#audio-caption').textContent = text;
      flash($('#audio-caption'), ms);
    },
    // Bird breath, horse wind, or worn-beast stamina (shown while spent).
    breath(v, blown = false) {
      updateBreath(v, blown);
    },
    // What is left of two wizards, yours first, each 0..1, while they fight. Null takes it away.
    duel(pair) {
      const el = $('#duel');
      const active = Boolean(pair);
      el.classList.toggle('show', active);
      root.classList.toggle('dueling', active);
      if (pair) el.querySelectorAll('b').forEach((b, i) => { b.style.width = `${Math.round(pair[i] * 100)}%`; });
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
      const el = $('#prompt');
      if ((text || '') === el.dataset.text) return;
      el.dataset.text = text || '';
      if (text) el.textContent = text;
      el.classList.toggle('show', !!text);
    },
    witness({ title: heading, text }, label = 'You witnessed') {
      if (helpOpen || journalOpen) return;
      $('#witness small').textContent = label;
      $('#witness strong').textContent = heading;
      $('#witness em').textContent = text;
      flash($('#witness'), 9000);
    },
    warn(text) {
      if (helpOpen || journalOpen) return;
      $('#warn').textContent = text;
      flash($('#warn'), 3400);
    },
    wake(text) {
      if (helpOpen || journalOpen) return;
      $('#wake').textContent = text;
      flash($('#wake'), 6500);
    },
    help(show) {
      const next = Boolean(show);
      const was = helpOpen;
      if (next && !was) capturePriorFocus();
      helpOpen = next;
      keysEl.hidden = !helpOpen;
      syncSheets();
      if (helpOpen && !was) {
        keysEl.scrollTop = 0;
        updateKeysOverflow();
        keysEl.focus({ preventScroll: true });
      } else if (!helpOpen && was) {
        updateKeysOverflow();
        restorePriorFocus();
      }
    },
    journal(data) {
      const el = journalEl;
      const next = Boolean(data);
      const was = journalOpen;
      if (next && !was) capturePriorFocus();
      journalOpen = next;
      el.hidden = !journalOpen;
      journalPage = data;
      syncSheets();
      if (!data) {
        if (was) restorePriorFocus();
        return;
      }
      renderPilgrimage(el, data.progress || null);
      renderHuntSummary(el, data.huntSummary || null);
      const gathered = data.stars || sky;
      el.querySelector('.stars').hidden = !gathered?.found;
      if (gathered?.found) {
        drawFigures(gathered.sets);
        const names = (gathered.visited || []).filter((v) => NEWFOUND[v.kind]).map((v) => v.name);
        // The latest dozen by name; a long game would otherwise fill the page.
        const more = names.length - 12;
        el.querySelector('.places').textContent = names.length ? `Also found: ${more > 0 ? `${more} more, and ` : ''}${names.slice(-12).join(' · ')}` : '';
      }
      const entry = (heading, text, tint) => {
        const li = document.createElement('li');
        const strong = document.createElement('strong'), em = document.createElement('em');
        strong.textContent = heading;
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
      if (data.walked > 0) distances.push(data.walked < 100 ? `${Math.round(data.walked)} m ridden` : `${(data.walked / 1000).toFixed(1)} km ridden`);
      if (data.swum > 0) distances.push(data.swum < 100 ? `${Math.round(data.swum)} m swum` : `${(data.swum / 1000).toFixed(1)} km swum`, `deepest dive ${Math.round(data.deepest)} m`);
      el.querySelector('.tally').textContent = [summary, ...distances].join(' · ');
      const list = el.querySelector('.side > ol');
      list.replaceChildren(...found.map((f) => {
        const li = document.createElement('li');
        const strong = document.createElement('strong'), small = document.createElement('small'), em = document.createElement('em');
        strong.textContent = f.name;
        strong.style.color = TINT[f.kind] || '#f6efe2';
        const kindLabel = KIND[f.kind] || f.kind;
        small.textContent = Number.isFinite(f.depth) ? `${kindLabel} · ${f.depth} m deep` : kindLabel;
        em.textContent = f.line;
        li.append(strong, small, em);
        return li;
      }));
      el.querySelector('.lands').textContent = data.lands.length ? `Lands crossed: ${data.lands.join(' · ')}` : '';
      showChart();
      if (data.seabed) selector.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      else el.focus({ preventScroll: true });
      el.querySelector('.small').textContent = data.seabed ? '← → to change chart · J to close' : 'J to close';
    },
    photo(show) { $('#photo').hidden = !show; },
    hideAll(hidden) { root.classList.toggle('bare', hidden); },
  };
}
