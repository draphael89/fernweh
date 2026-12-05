// Poetic, cartographic touch controls, utility drawer, contextual chips, and touch photo mode.
// Completely hidden and inert on desktop unless activated by coarse-only pointer, touch input, or ?touch=1.
import { clamp } from '../core/math.js';

const RING_PRIMARY_C = 2 * Math.PI * 29;   // r = 29 on 64x64 button
const RING_AUX_C = 2 * Math.PI * 19;       // r = 19 on 44x44 button
const CAMERA_LABELS = { chase: 'Following', eyes: 'Eyes', wide: 'Afar' };

const MARKUP = `
<div id="t-top" hidden>
  <button type="button" id="t-sun" class="t-icon-btn" aria-label="Hold to hurry the sun" title="Hurry the sun">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4.2"/>
      <path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9"/>
    </svg>
  </button>
  <div id="t-top-right">
    <button type="button" id="t-journal-btn" class="t-icon-btn" aria-label="Journal" title="Journal">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4.5h9.5a3 3 0 0 1 3 3v12a2.5 2.5 0 0 0-2.5-2.5H5z"/>
        <path d="M17.5 17H7.5a2.5 2.5 0 0 0-2.5 2.5V4.5"/>
        <path d="M8.5 8.5h5.5M8.5 12h4"/>
      </svg>
    </button>
    <button type="button" id="t-menu-btn" class="t-icon-btn" aria-label="Menu" title="Ways and settings" aria-expanded="false">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="6.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>
        <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>
        <circle cx="17.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>
      </svg>
    </button>
  </div>
</div>

<div id="t-drawer-backdrop" hidden></div>
<nav id="t-drawer" aria-label="Travel tools" hidden>
  <button type="button" data-act="journal"><span>Journal</span><small>Chart &amp; wonders</small></button>
  <button type="button" data-act="photo"><span>Photograph</span><small>Hold the moment</small></button>
  <button type="button" data-act="view"><span>View</span><small id="td-view">Following</small></button>
  <button type="button" data-act="compass"><span>Compass</span><small id="td-compass">Shown</small></button>
  <button type="button" data-act="mute"><span>Sound</span><small id="td-sound">On</small></button>
  <button type="button" data-act="invert"><span>Invert pitch</span><small id="td-invert">Off</small></button>
  <div class="t-drawer-row">
    <span>Picture</span>
    <div class="t-stepper">
      <button type="button" data-act="qdown" aria-label="Lighter picture">&minus;</button>
      <small id="td-quality">100%</small>
      <button type="button" data-act="qup" aria-label="Sharper picture">+</button>
    </div>
  </div>
  <button type="button" data-act="help"><span>Ways</span><small>Touch guide</small></button>
</nav>

<div id="touch" hidden>
  <div id="t-stick-zone" aria-hidden="true">
    <div id="t-stick-hint">
      <svg viewBox="0 0 56 56">
        <circle cx="28" cy="28" r="21" stroke-dasharray="2 4"/>
        <path d="M28 5v6M28 45v6M5 28h6M45 28h6"/>
        <path d="M28 22l3.5 6-3.5 6-3.5-6z" fill="currentColor" opacity="0.45" stroke="none"/>
      </svg>
    </div>
    <div id="t-stick-ring" hidden>
      <svg viewBox="0 0 112 112" class="t-ring-marks">
        <circle cx="56" cy="56" r="54"/>
        <path d="M56 2v7M56 103v7M2 56h7M103 56h7"/>
      </svg>
      <div id="t-stick-bead"></div>
    </div>
  </div>
  <div id="t-look-zone" aria-hidden="true"></div>

  <div id="t-chip-bar" hidden>
    <button type="button" id="t-chip-read" class="t-chip" hidden><span>Read stone</span></button>
    <button type="button" id="t-chip-call" class="t-chip" hidden><i class="t-chip-fill"></i><span>Call to the first stone</span></button>
    <button type="button" id="t-chip-eat" class="t-chip" hidden><i class="t-chip-fill"></i><span>Hold to eat</span></button>
  </div>

  <div id="t-actions">
    <button type="button" id="t-primary" class="t-btn t-primary" aria-label="Beat wings">
      <svg class="t-ring" viewBox="0 0 64 64" aria-hidden="true">
        <circle class="t-ring-bg" cx="32" cy="32" r="29"/>
        <circle class="t-ring-fg" cx="32" cy="32" r="29"/>
      </svg>
      <span class="t-label">Beat</span>
    </button>
    <button type="button" id="t-secondary" class="t-btn t-secondary" aria-label="Fold and dive">
      <span class="t-label">Fold</span>
    </button>
    <button type="button" id="t-tertiary" class="t-btn t-tertiary" aria-label="Set down">
      <span class="t-label">Set down</span>
    </button>
    <button type="button" id="t-aux-a" class="t-btn t-aux" aria-label="Roll right">
      <span class="t-label">&rsaquo;</span>
    </button>
    <button type="button" id="t-aux-b" class="t-btn t-aux" aria-label="Roll left">
      <svg class="t-ring" viewBox="0 0 44 44" aria-hidden="true">
        <circle class="t-ring-bg" cx="22" cy="22" r="19"/>
        <circle class="t-ring-fg" cx="22" cy="22" r="19"/>
      </svg>
      <span class="t-label">&lsaquo;</span>
    </button>
    <button type="button" id="t-strike" class="t-btn t-strike" aria-label="Strike" hidden>
      <span class="t-label">Strike</span>
    </button>
    <button type="button" id="t-back" class="t-btn t-back" aria-label="Look back" hidden>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6z"/>
        <circle cx="12" cy="12" r="2.6"/>
      </svg>
    </button>
    <div id="t-hunt-skins" hidden>
      <button type="button" id="t-skin" class="t-pill" aria-label="Cycle skin"><span class="t-label">Horse</span></button>
      <button type="button" id="t-plain" class="t-pill" aria-label="Go plain"><span class="t-label">Plain</span></button>
    </div>
  </div>
</div>

<div id="t-photo-bar" hidden>
  <button type="button" id="t-sun-minus" class="t-photo-btn" aria-label="Turn sun earlier">&#9788;&minus;</button>
  <button type="button" id="t-sun-plus" class="t-photo-btn" aria-label="Turn sun later">&#9788;+</button>
  <button type="button" id="t-shutter" class="t-shutter" aria-label="Save photograph"><i></i></button>
  <button type="button" id="t-photo-exit" class="t-photo-pill">Fly on</button>
</div>
`;

export function createTouch({ root, canvas, input, actions }) {
  const params = new URLSearchParams(location.search);
  const paramTouch = params.get('touch');
  const forced = paramTouch === '1';
  const disabled = paramTouch === '0';

  const layer = document.createElement('div');
  layer.id = 'touch-layer';
  layer.innerHTML = MARKUP;
  root.appendChild(layer);

  const $ = (s) => layer.querySelector(s);
  const topBar = $('#t-top');
  const sunBtn = $('#t-sun');
  const journalBtn = $('#t-journal-btn');
  const menuBtn = $('#t-menu-btn');
  const drawerBackdrop = $('#t-drawer-backdrop');
  const drawer = $('#t-drawer');
  const touchEl = $('#touch');
  const stickZone = $('#t-stick-zone');
  const stickHint = $('#t-stick-hint');
  const stickRing = $('#t-stick-ring');
  const stickBead = $('#t-stick-bead');
  const lookZone = $('#t-look-zone');

  const chipBar = $('#t-chip-bar');
  const chipRead = $('#t-chip-read');
  const chipCall = $('#t-chip-call');
  const chipCallFill = chipCall.querySelector('.t-chip-fill');
  const chipCallSpan = chipCall.querySelector('span');
  const chipEat = $('#t-chip-eat');
  const chipEatFill = chipEat.querySelector('.t-chip-fill');
  const chipEatSpan = chipEat.querySelector('span');

  const primaryBtn = $('#t-primary');
  const primaryLabel = primaryBtn.querySelector('.t-label');
  const primaryRing = primaryBtn.querySelector('.t-ring');
  const primaryRingFg = primaryBtn.querySelector('.t-ring-fg');
  const secondaryBtn = $('#t-secondary');
  const secondaryLabel = secondaryBtn.querySelector('.t-label');
  const tertiaryBtn = $('#t-tertiary');
  const tertiaryLabel = tertiaryBtn.querySelector('.t-label');
  const auxABtn = $('#t-aux-a');
  const auxALabel = auxABtn.querySelector('.t-label');
  const auxBBtn = $('#t-aux-b');
  const auxBLabel = auxBBtn.querySelector('.t-label');
  const auxBRing = auxBBtn.querySelector('.t-ring');
  const auxBRingFg = auxBBtn.querySelector('.t-ring-fg');

  const strikeBtn = $('#t-strike');
  const backBtn = $('#t-back');
  const huntSkins = $('#t-hunt-skins');
  const skinBtn = $('#t-skin');
  const skinLabel = skinBtn.querySelector('.t-label');
  const plainBtn = $('#t-plain');

  const photoBar = $('#t-photo-bar');
  const sunMinusBtn = $('#t-sun-minus');
  const sunPlusBtn = $('#t-sun-plus');
  const shutterBtn = $('#t-shutter');
  const photoExitBtn = $('#t-photo-exit');

  const tdView = $('#td-view');
  const tdCompass = $('#td-compass');
  const tdSound = $('#td-sound');
  const tdInvert = $('#td-invert');
  const tdQuality = $('#td-quality');

  primaryRingFg.style.strokeDasharray = `${RING_PRIMARY_C}`;
  primaryRingFg.style.strokeDashoffset = '0';
  auxBRingFg.style.strokeDasharray = `${RING_AUX_C}`;
  auxBRingFg.style.strokeDashoffset = `${RING_AUX_C}`;

  let active = false;
  let mode = 'title';
  let sheetOpen = false;
  let drawerOpen = false;
  let lastTouchAt = -Infinity;
  let creepOn = false;
  let curState = {
    kind: 'bird',    // 'bird' | 'swoop' | 'landing' | 'horse'
    lowLand: false,
    hunted: false,
    canJink: false,
    wearing: null,
    hunt: null,
    stone: null,
  };

  const activeReleases = [];
  const acceptsPointer = (e) => e.pointerType === 'touch' || e.pointerType === 'pen' || (forced && e.pointerType === 'mouse');

  function haptic(ms = 12) {
    if (!active) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try { navigator.vibrate?.(ms); } catch { /* not supported */ }
  }

  function updateVisibility() {
    const showControls = active && mode === 'fly' && !sheetOpen;
    touchEl.hidden = !showControls;
    topBar.hidden = !showControls;
    photoBar.hidden = !(active && mode === 'photo');
    if (!showControls) setDrawer(false);
    if (mode !== 'photo') photoBar.classList.remove('bar-hidden');
  }

  function setDrawer(open) {
    drawerOpen = !!open && active && mode === 'fly' && !sheetOpen;
    drawer.hidden = !drawerOpen;
    drawerBackdrop.hidden = !drawerOpen;
    menuBtn.setAttribute('aria-expanded', drawerOpen ? 'true' : 'false');
    if (drawerOpen) {
      releaseAllControls();
      refreshDrawerLabels();
    }
  }

  function refreshDrawerLabels() {
    const s = actions.getDrawerState?.();
    if (!s) return;
    tdView.textContent = CAMERA_LABELS[s.cameraMode] || s.cameraMode;
    tdCompass.textContent = s.compass ? 'Shown' : 'Hidden';
    tdSound.textContent = s.muted ? 'Muted' : 'On';
    tdInvert.textContent = s.invert ? 'On' : 'Off';
    tdQuality.textContent = `${s.qualityPct}%`;
  }

  function setCreep(on) {
    const next = !!on && curState.kind === 'horse';
    if (next === creepOn) return;
    creepOn = next;
    input.setTouchAction('crouch', creepOn);
    auxABtn.classList.toggle('toggled', creepOn && curState.kind === 'horse');
  }

  function releaseAllControls() {
    for (const fn of activeReleases) fn();
    if (creepOn) {
      creepOn = false;
      auxABtn.classList.remove('toggled');
    }
    input.releaseAllTouch();
  }

  function setActive(next) {
    if (disabled) next = false;
    if (forced) next = true;
    if (next === active) return;
    active = next;
    root.classList.toggle('touch-mode', active);
    if (!active) {
      setDrawer(false);
      releaseAllControls();
    }
    updateVisibility();
    actions.onModeChange?.(active);
  }

  // ---- Floating Compass Stick (Left Thumb Zone) ----
  let stickPid = null;
  let stickOriginX = 0;
  let stickOriginY = 0;
  let stickRadius = 56;

  function computeStickRadius() {
    stickRadius = clamp(Math.min(innerWidth, innerHeight) * 0.14, 48, 68);
  }
  computeStickRadius();

  function clearStick() {
    if (stickPid === null) return;
    stickPid = null;
    stickRing.hidden = true;
    stickHint.classList.remove('active');
    stickBead.style.transform = 'translate(-50%, -50%)';
    input.setTouchStick(0, 0);
  }
  activeReleases.push(clearStick);

  function updateStick(clientX, clientY) {
    const dx = clientX - stickOriginX;
    const dy = clientY - stickOriginY;
    const dist = Math.hypot(dx, dy);
    const vis = Math.min(dist, stickRadius);
    const vx = dist > 0.001 ? (dx / dist) * vis : 0;
    const vy = dist > 0.001 ? (dy / dist) * vis : 0;
    stickBead.style.transform = `translate(calc(-50% + ${vx.toFixed(1)}px), calc(-50% + ${vy.toFixed(1)}px))`;

    const raw = Math.min(1, dist / stickRadius);
    const dead = 0.1;
    if (raw <= dead) {
      input.setTouchStick(0, 0);
      return;
    }
    const m = (raw - dead) / (1 - dead);
    const curved = 0.55 * m + 0.45 * m * m * m;
    const nx = dx / dist;
    const ny = -dy / dist; // up on screen = +1
    input.setTouchStick(nx * curved, ny * curved);
  }

  stickZone.addEventListener('pointerdown', (e) => {
    if (!active || !acceptsPointer(e) || stickPid !== null || mode !== 'fly' || sheetOpen) return;
    e.preventDefault();
    actions.onUserGesture?.();
    computeStickRadius();
    stickPid = e.pointerId;
    try { stickZone.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    const pad = stickRadius + 10;
    const rect = stickZone.getBoundingClientRect();
    const minX = Math.max(pad, rect.left + pad);
    const maxX = Math.max(minX, rect.right - pad * 0.6);
    const minY = Math.max(pad + 56, rect.top + pad);
    const maxY = Math.max(minY, innerHeight - pad - 8);
    stickOriginX = clamp(e.clientX, minX, maxX);
    stickOriginY = clamp(e.clientY, minY, maxY);
    stickRing.style.left = `${stickOriginX}px`;
    stickRing.style.top = `${stickOriginY}px`;
    stickRing.hidden = false;
    stickHint.classList.add('active');
    updateStick(e.clientX, e.clientY);
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPid) return;
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  });
  const endStick = (e) => { if (e.pointerId === stickPid) clearStick(); };
  stickZone.addEventListener('pointerup', endStick);
  stickZone.addEventListener('pointercancel', endStick);
  stickZone.addEventListener('lostpointercapture', endStick);

  // ---- Right / Upper Open Canvas: Horse Look Drag + Bird/Hunt Roll Flick ----
  let lookTrack = null;

  function clearLook() {
    lookTrack = null;
  }
  activeReleases.push(clearLook);

  function flashChevron(btn) {
    btn.classList.add('flash');
    setTimeout(() => btn.classList.remove('flash'), 240);
  }

  lookZone.addEventListener('pointerdown', (e) => {
    if (!active || !acceptsPointer(e) || lookTrack !== null || mode !== 'fly' || sheetOpen) return;
    e.preventDefault();
    actions.onUserGesture?.();
    lookTrack = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      startT: performance.now(),
      flicked: false,
    };
    try { lookZone.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
  });
  lookZone.addEventListener('pointermove', (e) => {
    if (!lookTrack || e.pointerId !== lookTrack.id) return;
    e.preventDefault();
    const dx = e.clientX - lookTrack.lastX;
    const dy = e.clientY - lookTrack.lastY;
    lookTrack.lastX = e.clientX;
    lookTrack.lastY = e.clientY;

    if (curState.kind === 'horse') {
      const minDim = Math.max(Math.min(innerWidth, innerHeight), 240);
      const equivDx = (dx / minDim) * (2.6 / 0.0024);
      const equivDy = (dy / minDim) * (1.8 / 0.002);
      input.addTouchLook(equivDx, equivDy);
    }

    if (!lookTrack.flicked && (curState.kind === 'bird' || curState.canJink)) {
      const dtMs = performance.now() - lookTrack.startT;
      const tdx = e.clientX - lookTrack.startX;
      const tdy = e.clientY - lookTrack.startY;
      if (dtMs < 280 && Math.abs(tdx) > 36 && Math.abs(tdx) > 2 * Math.abs(tdy)) {
        lookTrack.flicked = true;
        const left = tdx < 0;
        input.pulseTouchAction(left ? 'rollLeft' : 'rollRight');
        flashChevron(left ? auxBBtn : auxABtn);
        haptic(10);
      }
    }
  });
  const endLook = (e) => { if (lookTrack && e.pointerId === lookTrack.id) lookTrack = null; };
  lookZone.addEventListener('pointerup', endLook);
  lookZone.addEventListener('pointercancel', endLook);
  lookZone.addEventListener('lostpointercapture', endLook);

  // ---- Generic Multi-Touch Hold / Tap Button Helper ----
  function bindButton(el, { onDown, onUp }) {
    let pid = null;
    let token = null;
    const release = () => {
      if (pid === null) return;
      pid = null;
      el.classList.remove('pressed');
      onUp?.(token);
      token = null;
    };
    activeReleases.push(release);
    el.addEventListener('pointerdown', (e) => {
      if (!active || !acceptsPointer(e) || pid !== null) return;
      e.preventDefault();
      e.stopPropagation();
      actions.onUserGesture?.();
      pid = e.pointerId;
      el.classList.add('pressed');
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
      token = onDown?.(e);
    });
    const end = (e) => { if (e.pointerId === pid) release(); };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    return release;
  }

  // Primary button: Bird=Beat(flap), Horse=Spur(run), Swoop=Pull out(transform tap), Landing=Gallop in(run)
  const releasePrimary = bindButton(primaryBtn, {
    onDown() {
      if (curState.kind === 'swoop') {
        input.pulseTouchAction('transform');
        haptic(10);
        return null;
      }
      if (curState.kind === 'horse') {
        setCreep(false);
        input.setTouchAction('run', true);
        return 'run';
      }
      if (curState.kind === 'landing') {
        input.setTouchAction('run', true);
        return 'run';
      }
      input.setTouchAction('flap', true);
      return 'flap';
    },
    onUp(act) {
      if (act) input.setTouchAction(act, false);
    },
  });

  // Secondary button: Bird=Fold(dive), Horse=Leap(jump+flap lift), Landing=Halt(down)
  const releaseSecondary = bindButton(secondaryBtn, {
    onDown() {
      if (curState.kind === 'horse') {
        setCreep(false);
        input.setTouchAction('flap', true);
        haptic(10);
        return 'flap';
      }
      if (curState.kind === 'landing') {
        input.setTouchAction('down', true);
        return 'down';
      }
      input.setTouchAction('dive', true);
      return 'dive';
    },
    onUp(act) {
      if (act) input.setTouchAction(act, false);
    },
  });

  // Tertiary button: Bird=Set down(transform), Horse=Take wing(transform) / Hunt wearing=Throw off(shed)
  bindButton(tertiaryBtn, {
    onDown() {
      if (curState.kind === 'horse') setCreep(false);
      if (curState.wearing) input.pulseTouchAction('shed');
      else input.pulseTouchAction('transform');
      haptic(14);
      return null;
    },
  });

  // Aux A: Bird/Jink = Roll right; Horse = Creep toggle
  bindButton(auxABtn, {
    onDown() {
      if (curState.kind === 'horse' && !curState.canJink) {
        setCreep(!creepOn);
        haptic(8);
        return null;
      }
      input.pulseTouchAction('rollRight');
      haptic(8);
      return null;
    },
  });

  // Aux B: Bird/Jink = Roll left; Horse = Call (hold sing)
  const releaseAuxB = bindButton(auxBBtn, {
    onDown() {
      if (curState.kind === 'horse' && !curState.canJink) {
        input.setTouchAction('sing', true);
        return 'sing';
      }
      input.pulseTouchAction('rollLeft');
      haptic(8);
      return null;
    },
    onUp(act) {
      if (act) input.setTouchAction(act, false);
    },
  });

  // Hunt buttons
  bindButton(strikeBtn, {
    onDown() {
      input.pulseTouchAction('bite');
      haptic(16);
      return null;
    },
  });
  bindButton(backBtn, {
    onDown() { input.setTouchAction('back', true); return 'back'; },
    onUp(act) { if (act) input.setTouchAction(act, false); },
  });
  bindButton(skinBtn, {
    onDown() { input.pulseTouchAction('wear'); haptic(10); return null; },
  });
  bindButton(plainBtn, {
    onDown() { input.pulseTouchAction('plain'); haptic(10); return null; },
  });

  // Contextual Interact Chips
  bindButton(chipRead, {
    onDown() { input.pulseTouchAction('rollRight'); haptic(10); return null; },
  });
  bindButton(chipCall, {
    onDown() { input.setTouchAction('sing', true); return 'sing'; },
    onUp(act) { if (act) input.setTouchAction(act, false); },
  });
  bindButton(chipEat, {
    onDown() { input.setTouchAction('mouth', true); return 'mouth'; },
    onUp(act) { if (act) input.setTouchAction(act, false); },
  });

  // Top-Left Sun Hurry button
  bindButton(sunBtn, {
    onDown() { input.setTouchAction('hurry', true); return 'hurry'; },
    onUp(act) { if (act) input.setTouchAction(act, false); },
  });

  // Top-Right buttons & Utility Drawer
  journalBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    actions.onUserGesture?.();
    setDrawer(false);
    actions.openJournal?.();
  });
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    actions.onUserGesture?.();
    setDrawer(!drawerOpen);
  });
  drawerBackdrop.addEventListener('click', () => setDrawer(false));
  drawer.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    e.stopPropagation();
    actions.onUserGesture?.();
    const act = btn.dataset.act;
    if (act === 'journal') { setDrawer(false); actions.openJournal?.(); }
    else if (act === 'photo') { setDrawer(false); actions.togglePhoto?.(true); }
    else if (act === 'help') { setDrawer(false); actions.openHelp?.(); }
    else if (act === 'view') { actions.cycleCamera?.(); refreshDrawerLabels(); }
    else if (act === 'compass') { actions.toggleCompass?.(); refreshDrawerLabels(); }
    else if (act === 'mute') { actions.toggleMute?.(); refreshDrawerLabels(); }
    else if (act === 'invert') { actions.toggleInvert?.(); refreshDrawerLabels(); }
    else if (act === 'qdown') { actions.stepQuality?.(-1); refreshDrawerLabels(); }
    else if (act === 'qup') { actions.stepQuality?.(1); refreshDrawerLabels(); }
  });

  // ---- Photo Mode Toolbar & Multi-Touch Canvas Gestures ----
  function bindSunStep(el, delta) {
    let repeat = 0;
    bindButton(el, {
      onDown() {
        actions.stepSun?.(delta);
        repeat = setInterval(() => actions.stepSun?.(delta), 220);
        return 'sun';
      },
      onUp() {
        clearInterval(repeat);
        repeat = 0;
      },
    });
  }
  bindSunStep(sunMinusBtn, -0.25);
  bindSunStep(sunPlusBtn, 0.25);
  shutterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    actions.onUserGesture?.();
    haptic(15);
    actions.shutter?.();
  });
  photoExitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    actions.togglePhoto?.(false);
  });

  // Tracked multi-touch photo orbit + pinch zoom + double-tap bar hide (with lift guard)
  const photoPointers = new Map(); // pointerId -> { x, y, startX, startY, startT }
  let pinch = null;                // { startPinch, startDist }
  let pinchLiftLock = false;       // prevents camera snap when lifting 1 finger from a 2-finger pinch
  let lastTap = { t: 0, x: 0, y: 0 };

  function clearPhotoPointers() {
    photoPointers.clear();
    pinch = null;
    pinchLiftLock = false;
  }
  activeReleases.push(clearPhotoPointers);

  function twoFingerDist() {
    const pts = [...photoPointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'photo') return;
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen' && e.pointerType !== 'mouse') return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    photoPointers.set(e.pointerId, {
      x: e.clientX, y: e.clientY,
      startX: e.clientX, startY: e.clientY,
      startT: performance.now(),
      moved: false,
    });
    if (photoPointers.size === 2) {
      const d = twoFingerDist();
      pinch = { startPinch: Math.max(d, 10), startDist: actions.getPhotoDistance?.() ?? 14 };
      pinchLiftLock = true;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'photo') return;
    const p = photoPointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.startX, p.y - p.startY) > 10) p.moved = true;

    if (photoPointers.size >= 2 && pinch) {
      const d = twoFingerDist();
      if (d > 4) {
        const nextDist = clamp(pinch.startDist * (pinch.startPinch / d), 2.5, 220);
        actions.setPhotoDistance?.(nextDist);
      }
      return;
    }
    if (photoPointers.size === 1 && !pinchLiftLock) {
      actions.orbitBy?.(dx * 0.005, -dy * 0.004);
    }
  });

  const endPhotoPointer = (e) => {
    const p = photoPointers.get(e.pointerId);
    if (!p) return;
    const wasTap = !p.moved && !pinchLiftLock && photoPointers.size === 1 && (performance.now() - p.startT) < 260;
    photoPointers.delete(e.pointerId);
    if (photoPointers.size < 2) pinch = null;
    if (photoPointers.size === 0) {
      pinchLiftLock = false;
      if (wasTap && active && mode === 'photo') {
        const now = performance.now();
        if (now - lastTap.t < 340 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40) {
          photoBar.classList.toggle('bar-hidden');
          lastTap.t = 0;
        } else {
          lastTap = { t: now, x: p.x, y: p.y };
        }
      }
    } else if (photoPointers.size === 1) {
      // Re-anchor surviving pointer and keep pinchLiftLock until all fingers lift so camera never snaps.
      const rem = photoPointers.values().next().value;
      rem.startX = rem.x;
      rem.startY = rem.y;
    }
  };
  canvas.addEventListener('pointerup', endPhotoPointer);
  canvas.addEventListener('pointercancel', endPhotoPointer);
  canvas.addEventListener('lostpointercapture', endPhotoPointer);

  // ---- Auto-detection & seamless desktop handover ----
  const coarseOnly = () => matchMedia('(pointer: coarse) and (not (any-pointer: fine))').matches;
  if (!disabled && (forced || coarseOnly())) setActive(true);

  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      lastTouchAt = performance.now();
      if (!disabled && !active) setActive(true);
    } else if (e.pointerType === 'mouse' && !forced && active && performance.now() - lastTouchAt > 750) {
      setActive(false);
    }
  }, { capture: true, passive: true });

  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !forced && active && performance.now() - lastTouchAt > 750) {
      if (Math.hypot(e.movementX || 0, e.movementY || 0) > 12) setActive(false);
    }
  }, { capture: true, passive: true });

  addEventListener('keydown', (e) => {
    if (forced || !active) return;
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
    setActive(false);
  }, { capture: true, passive: true });

  // Global stuck-input recovery
  const onHide = () => {
    releaseAllControls();
    clearPhotoPointers();
  };
  addEventListener('blur', onHide);
  addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) onHide();
  });

  // ---- Dirty-checked per-frame UI sync (runs only when active) ----
  let lastKind = '';
  let lastLow = false;
  let lastHunted = false;
  let lastWearing = null;
  let lastCanJink = false;
  let lastBreathOff = -1;
  let lastBreathShow = false;
  let lastBreathBlown = false;
  let lastCallOff = -1;
  let lastCallShow = false;
  let lastQuiet = false;
  let lastChipSig = '';
  let lastHuntSig = '';

  function sync(s) {
    if (!active) return;
    const quiet = !!s.quiet;
    if (quiet !== lastQuiet) {
      lastQuiet = quiet;
      touchEl.classList.toggle('quiet', quiet);
      topBar.classList.toggle('quiet', quiet);
    }

    const kind = s.form === 'human' ? 'horse' : s.form === 'landing' ? 'landing' : s.swoop ? 'swoop' : 'bird';
    const hunt = s.hunt || null;
    const canJink = !!(hunt?.canJink);
    const wearing = hunt?.wearing || null;
    const lowLand = kind === 'bird' && !!s.lowLand;
    const hunted = !!s.hunted;

    if (kind !== lastKind) {
      // Prevent stuck actions across form boundaries (e.g. Beat on bird -> Spur on horse)
      if (!(lastKind === 'landing' && kind === 'horse')) releasePrimary();
      releaseSecondary();
      releaseAuxB();
      if (kind !== 'horse') setCreep(false);
      lastKind = kind;
    }

    curState = { kind, lowLand, hunted, canJink, wearing, hunt, stone: s.stone || null };

    // Primary / Secondary / Tertiary labels & visibility
    if (kind === 'bird') {
      if (primaryLabel.textContent !== 'Beat') {
        primaryLabel.textContent = 'Beat';
        primaryBtn.setAttribute('aria-label', 'Beat wings');
      }
      primaryBtn.classList.remove('highlight');
      secondaryBtn.hidden = false;
      if (secondaryLabel.textContent !== 'Fold') {
        secondaryLabel.textContent = 'Fold';
        secondaryBtn.setAttribute('aria-label', 'Fold and dive');
      }
      tertiaryBtn.hidden = false;
      const tLabel = wearing ? 'Throw off' : 'Set down';
      if (tertiaryLabel.textContent !== tLabel) {
        tertiaryLabel.textContent = tLabel;
        tertiaryBtn.setAttribute('aria-label', tLabel);
      }
    } else if (kind === 'swoop') {
      if (primaryLabel.textContent !== 'Pull out') {
        primaryLabel.textContent = 'Pull out';
        primaryBtn.setAttribute('aria-label', 'Pull out of swoop');
      }
      primaryBtn.classList.add('highlight');
      secondaryBtn.hidden = true;
      tertiaryBtn.hidden = true;
    } else if (kind === 'landing') {
      if (primaryLabel.textContent !== 'Gallop in') {
        primaryLabel.textContent = 'Gallop in';
        primaryBtn.setAttribute('aria-label', 'Hold to gallop on touchdown');
      }
      primaryBtn.classList.add('highlight');
      secondaryBtn.hidden = false;
      if (secondaryLabel.textContent !== 'Halt') {
        secondaryLabel.textContent = 'Halt';
        secondaryBtn.setAttribute('aria-label', 'Hold to halt on touchdown');
      }
      tertiaryBtn.hidden = true;
    } else {
      // Horse / Foot
      if (primaryLabel.textContent !== 'Spur') {
        primaryLabel.textContent = 'Spur';
        primaryBtn.setAttribute('aria-label', 'Hold to spur or keep pace');
      }
      primaryBtn.classList.remove('highlight');
      secondaryBtn.hidden = false;
      if (secondaryLabel.textContent !== 'Leap') {
        secondaryLabel.textContent = 'Leap';
        secondaryBtn.setAttribute('aria-label', 'Leap');
      }
      tertiaryBtn.hidden = false;
      const tLabel = wearing ? 'Throw off' : 'Take wing';
      if (tertiaryLabel.textContent !== tLabel) {
        tertiaryLabel.textContent = tLabel;
        tertiaryBtn.setAttribute('aria-label', tLabel);
      }
    }

    if (lowLand !== lastLow) {
      lastLow = lowLand;
      tertiaryBtn.classList.toggle('glow', lowLand);
    }
    if (hunted !== lastHunted) {
      lastHunted = hunted;
      tertiaryBtn.classList.toggle('pulse', hunted && kind === 'horse' && !wearing);
    }
    if (wearing !== lastWearing) {
      lastWearing = wearing;
      tertiaryBtn.classList.toggle('coral', !!wearing);
    }

    // Aux A & B (Roll chevrons on Bird/Jink; Creep + Call on Horse; hidden during Swoop/Landing)
    const showAux = kind === 'bird' || kind === 'horse';
    auxABtn.hidden = !showAux;
    auxBBtn.hidden = !showAux;
    if (showAux) {
      const chevrons = kind === 'bird' || canJink;
      if (chevrons !== lastCanJink || auxALabel.textContent === '') {
        lastCanJink = chevrons;
      }
      const wantA = chevrons ? '›' : 'Creep';
      const wantB = chevrons ? '‹' : 'Call';
      if (auxALabel.textContent !== wantA) {
        auxALabel.textContent = wantA;
        auxABtn.classList.toggle('t-chevron', chevrons);
        auxABtn.setAttribute('aria-label', chevrons ? 'Roll right' : 'Toggle creep');
        auxABtn.classList.toggle('toggled', !chevrons && creepOn);
      }
      if (auxBLabel.textContent !== wantB) {
        auxBLabel.textContent = wantB;
        auxBBtn.classList.toggle('t-chevron', chevrons);
        auxBBtn.setAttribute('aria-label', chevrons ? 'Roll left' : 'Hold to call');
      }
    }

    // Radial Breath ring on Primary (Bird only)
    const showBreath = kind === 'bird' && s.breath !== null && s.breath !== undefined;
    if (showBreath !== lastBreathShow) {
      lastBreathShow = showBreath;
      primaryRing.classList.toggle('show', showBreath);
    }
    const blown = showBreath && !!s.winded;
    if (blown !== lastBreathBlown) {
      lastBreathBlown = blown;
      primaryBtn.classList.toggle('blown', blown);
    }
    if (showBreath) {
      const off = Math.round(RING_PRIMARY_C * (1 - clamp(s.breath, 0, 1)) * 2) / 2;
      if (off !== lastBreathOff) {
        lastBreathOff = off;
        primaryRingFg.style.strokeDashoffset = `${off}`;
      }
    }

    // Radial Call ring on Aux B (Horse only)
    const callProg = kind === 'horse' && !canJink ? (s.stone?.callProgress || 0) : 0;
    const showCallRing = callProg > 0.01;
    if (showCallRing !== lastCallShow) {
      lastCallShow = showCallRing;
      auxBRing.classList.toggle('show', showCallRing);
    }
    if (showCallRing) {
      const off = Math.round(RING_AUX_C * (1 - clamp(callProg, 0, 1)) * 2) / 2;
      if (off !== lastCallOff) {
        lastCallOff = off;
        auxBRingFg.style.strokeDashoffset = `${off}`;
      }
    }

    // Contextual Interact Chips (Read stone / Call to first stone / Hold to eat)
    const st = s.stone;
    const showEat = !!(hunt?.canEat);
    const showRead = !showEat && !!(st?.nearStone && !(st.isFirst && st.watching));
    const showCallChip = !showEat && !!(st?.isFirst);
    const eatPct = showEat ? Math.round((hunt.mealProgress || 0) * 100) : 0;
    const callPct = showCallChip ? Math.round((st.callProgress || 0) * 100) : 0;
    const callText = st?.watching ? 'Call to the first stone' : 'Call';
    const chipSig = `${showEat ? 1 : 0}:${eatPct}:${showRead ? 1 : 0}:${showCallChip ? 1 : 0}:${callPct}:${callText}`;
    if (chipSig !== lastChipSig) {
      lastChipSig = chipSig;
      chipBar.hidden = !(showEat || showRead || showCallChip);
      chipRead.hidden = !showRead;
      chipCall.hidden = !showCallChip;
      chipEat.hidden = !showEat;
      if (showCallChip) {
        chipCallSpan.textContent = callText;
        chipCallFill.style.width = `${callPct}%`;
      }
      if (showEat) {
        chipEatSpan.textContent = hunt.mealSpecies ? `Hold to eat ${hunt.mealSpecies}` : 'Hold to eat';
        chipEatFill.style.width = `${eatPct}%`;
      }
    }

    // Hunt / Duel overlays
    const huntSig = hunt
      ? `${hunt.canStrike ? 1 : 0}:${hunt.hasSkins ? 1 : 0}:${hunt.canPlain ? 1 : 0}:${hunt.skinLabel}:${hunt.back ? 1 : 0}`
      : 'off';
    if (huntSig !== lastHuntSig) {
      lastHuntSig = huntSig;
      if (!hunt) {
        strikeBtn.hidden = true;
        backBtn.hidden = true;
        huntSkins.hidden = true;
      } else {
        strikeBtn.hidden = !hunt.canStrike;
        backBtn.hidden = false;
        backBtn.classList.toggle('toggled', !!hunt.back);
        huntSkins.hidden = !(hunt.hasSkins || hunt.canPlain);
        skinBtn.hidden = !hunt.hasSkins;
        plainBtn.hidden = !hunt.canPlain;
        skinLabel.textContent = hunt.skinLabel ? hunt.skinLabel.charAt(0).toUpperCase() + hunt.skinLabel.slice(1) : 'Skin';
      }
    }
  }

  return {
    get active() { return active; },
    get forced() { return forced; },
    get drawerOpen() { return drawerOpen; },
    setMode(nextMode) {
      mode = nextMode;
      if (mode !== 'fly') releaseAllControls();
      if (mode !== 'photo') clearPhotoPointers();
      updateVisibility();
    },
    setSheet(open) {
      sheetOpen = !!open;
      if (sheetOpen) releaseAllControls();
      updateVisibility();
    },
    closeDrawer: () => setDrawer(false),
    openDrawer: () => setDrawer(true),
    releaseAll: releaseAllControls,
    resize: computeStickRadius,
    haptic,
    sync,
  };
}
