// The thin layer of words over the world: title, compass, discoveries, journal, photographs.
const KIND = { arch: 'Stone arch', tree: 'World tree', isles: 'Floating isles', spire: 'Beacon tower', whale: 'Sky singer', stone: 'Standing stone', heart: 'The first stone' };
const TINT = { arch: '#ffd9a0', tree: '#d6f29a', isles: '#a8e8ff', spire: '#ffbf6e', whale: '#9fb8ff', stone: '#8ff0cf', heart: '#ffd27a' };

const MARKUP = `
<div id="loading"><p></p></div>
<section id="title" hidden>
  <div class="words">
    <h1>Fernweh</h1>
    <p class="def"><i>noun.</i> An ache for places you have never been.</p>
    <button type="button" id="begin">Take wing</button>
    <p class="touch-only touch-intro">Drag up on the left to climb, sideways to turn. Hold Beat for speed.</p>
    <p class="small">Mouse or W A S D to steer &middot; Space to beat your wings &middot; Shift to dive &middot; F to set down and run</p>
  </div>
</section>
<div id="hud" hidden>
  <canvas id="compass" width="560" height="54"></canvas>
  <div id="touch" class="touch-only">
    <div class="tools"><button data-sheet="help">Ways</button><button data-sheet="journal">Journal</button></div>
    <div class="rein" aria-hidden="true"><i></i></div>
    <div class="verbs">
      <button data-action="rollRight" hidden>Read</button><button data-action="sing" hidden>Call</button>
      <button data-action="transform">Set down</button>
      <button data-action="dive">Dive</button><button data-action="flap">Beat</button>
    </div>
  </div>
  <div id="gauge"><span id="height"></span><span id="pace"></span></div>
  <div id="clue">F to set down and run &middot; H for all the ways &middot; J for your journal</div>
</div>
<div id="region"><span></span></div>
<div id="found"><small></small><strong></strong><em></em></div>
<div id="chime"></div>
<div id="toast"></div>
<div id="warn"></div>
<div id="wake"></div>
<div id="witness"><small></small><strong></strong><em></em></div>
<div id="prompt"></div>
<div id="breath"><i></i></div>
<div id="keys" class="sheet" hidden>
  <button class="touch-only close" data-close>Close</button><h2>Ways to fly, ways to run</h2>
  <div class="touch-only touch-ways">
    <p>Drag on the left to bank and climb. Hold Beat for speed or Dive to fold your wings. Swipe sideways on the right to roll.</p>
    <p>Set down over low ground. Drag on the left to ride, a little to creep. Drag on the right to look. Hold Gallop for speed, tap Leap to jump, or hold Call when still. Read appears near a standing stone.</p>
    <p><button data-command="KeyV">Change view</button> <button data-command="KeyM">Sound on / off</button> <button data-command="KeyP">Photograph</button></p>
  </div>
  <dl>
    <dt>Mouse, W A S D, arrows</dt><dd>Steer. Push toward S to sink, W to climb.</dd>
    <dt>Space or left button</dt><dd>Beat your wings. Keep beating to sprint, while your breath lasts.</dd>
    <dt>Shift or right button</dt><dd>Fold and dive. Pull up to turn speed back into height.</dd>
    <dt>Q &middot; E</dt><dd>Roll aside.</dd>
    <dt>F</dt><dd>Set down as a horse. Hold W to run on with your speed, Shift to gallop in, S to halt. Press F again to take wing.</dd>
    <dt>On hooves</dt><dd>W A S D run where you look (mouse; without it A and D turn). Shift gallops while your wind lasts, Space leaps, C creeps.</dd>
    <dt>E &middot; R (hold)</dt><dd>On hooves: read what is written &middot; call.</dd>
    <dt>T (hold)</dt><dd>Hurry the sun.</dd>
    <dt>V</dt><dd>Change the view.</dd>
    <dt>P</dt><dd>Hold the moment and photograph it.</dd>
    <dt>J</dt><dd>Journal and chart.</dd>
    <dt>I &middot; M &middot; N</dt><dd>Invert pitch &middot; silence &middot; hide the compass.</dd>
    <dt>&minus; &middot; =</dt><dd>Lighter or sharper picture.</dd>
    <dt>Gamepad</dt><dd>Left stick steers, right trigger beats, left trigger dives. B changes shape; on hooves the right stick looks, A leaps, X reads, the right trigger gallops.</dd>
  </dl>
  <p class="key-ways">The land is alive and does not wait for you. Animals see, hear and smell: creep, and come from downwind. What hunts you on foot cannot follow you into the air. Fly through the golden rings for a gust. Leave the controls alone on the wing and the wind will carry you. H to close.</p>
</div>
<div id="journal" class="sheet" hidden>
  <button class="touch-only close" data-close>Close</button><h2>Journal</h2>
  <p class="tally"></p>
  <div class="spread">
    <canvas id="chart" width="720" height="720"></canvas>
    <ol></ol>
  </div>
  <div class="spread lower">
    <section class="tales" hidden><h3>Witnessed</h3><ol></ol></section>
    <section class="signs" hidden><h3>Signs</h3><ol></ol></section>
  </div>
  <p class="lands"></p>
  <p class="small">J to close</p>
</div>
<div id="photo" hidden><span class="touch-only photo-tools"><button data-command="Equal">Closer</button><button data-command="Minus">Farther</button><button data-command="Enter">Save</button><button data-command="KeyP">Return</button></span><span class="key-ways">Drag to look around &middot; scroll to move &middot; [ ] to turn the sun &middot; Enter to save &middot; P to fly on</span></div>
`;

export function createUi() {
  const root = document.getElementById('ui');
  root.innerHTML = MARKUP;
  const $ = (s) => root.querySelector(s);
  const loading = $('#loading'), title = $('#title'), hud = $('#hud'), compass = $('#compass'), chart = $('#chart');
  const controls = $('#touch'), read = controls.querySelector('[data-action="rollRight"]');
  const verbs = [...controls.querySelectorAll('[data-action]')];
  let onHooves = false;
  const timers = {};
  const flash = (el, ms, key = el.id) => {
    clearTimeout(timers[key]);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    timers[key] = setTimeout(() => el.classList.remove('show'), ms);
  };
  let shownHeight = '', shownPace = '';

  function drawCompass(yaw, marks) {
    const g = compass.getContext('2d');
    const w = compass.width, h = compass.height;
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
      if (!m.found && Math.abs(px - w / 2) < 34) {
        g.font = 'italic 12px "Iowan Old Style", Palatino, serif';
        g.fillText(`${(m.distance / 1000).toFixed(1)} km`, px, 51);
      }
    }
    g.globalAlpha = 1;
  }

  function drawChart(data) {
    const g = chart.getContext('2d');
    const s = chart.width, mid = s / 2;
    const reach = data.reach;
    g.clearRect(0, 0, s, s);
    g.strokeStyle = 'rgba(246,239,226,0.14)';
    for (const r of [0.33, 0.66, 0.97]) {
      g.beginPath();
      g.arc(mid, mid, mid * r, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = 'rgba(246,239,226,0.55)';
    g.font = '24px "Iowan Old Style", Palatino, serif';
    g.textAlign = 'center';
    g.fillText('N', mid, 34);
    const at = (x, z) => [mid + ((x - data.pos[0]) / reach) * mid, mid + ((z - data.pos[2]) / reach) * mid];
    for (const [x, z] of data.track) {
      const [px, py] = at(x, z);
      g.fillStyle = 'rgba(246,239,226,0.32)';
      g.fillRect(px - 1.5, py - 1.5, 3, 3);
    }
    for (const m of data.marks) {
      const [px, py] = at(m.x, m.z);
      if (Math.hypot(px - mid, py - mid) > mid - 12) continue;
      g.fillStyle = TINT[m.kind];
      g.beginPath();
      g.arc(px, py, m.found ? 8 : 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(246,239,226,0.85)';
      g.font = 'italic 21px "Iowan Old Style", Palatino, serif';
      g.fillText(m.found ? m.name : '?', px, py - 15);
    }
    g.save();
    g.translate(mid, mid);
    g.rotate(data.yaw);
    g.fillStyle = '#fff6e6';
    g.beginPath();
    g.moveTo(0, -16);
    g.lineTo(11, 11);
    g.lineTo(0, 4);
    g.lineTo(-11, 11);
    g.closePath();
    g.fill();
    g.restore();
  }

  return {
    loading(text) { loading.querySelector('p').textContent = text; },
    ready() { loading.classList.add('gone'); setTimeout(() => loading.remove(), 1400); },
    failed(message) { loading.querySelector('p').textContent = message; },
    lost() {
      const dialog = document.createElement('dialog');
      dialog.id = 'recovery';
      dialog.setAttribute('aria-labelledby', 'recovery-title');
      dialog.innerHTML = '<h2 id="recovery-title">The picture was lost</h2><p>Start a new flight to return to this world.</p><button type="button" autofocus>Restart Fernweh</button>';
      dialog.querySelector('button').addEventListener('click', () => location.reload());
      dialog.addEventListener('cancel', (e) => e.preventDefault());
      dialog.addEventListener('keydown', (e) => e.stopPropagation());
      document.body.append(dialog);
      dialog.showModal();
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
    onCommand(fn) {
      root.addEventListener('click', e => {
        const button = e.target.closest('button');
        if (button?.dataset.sheet) fn(button.dataset.sheet === 'help' ? 'KeyH' : 'KeyJ');
        else if (button?.hasAttribute('data-close')) fn('Escape');
        else if (button?.dataset.command) fn(button.dataset.command);
      });
    },
    touchSheet(show) { controls.hidden = show; },
    touchForm(walking, readable) {
      if (walking !== onHooves) {
        onHooves = walking;
        for (const button of verbs) {
          const action = button.dataset.action;
          if (action === 'sing') button.hidden = !walking;
          if (action === 'transform') button.textContent = walking ? 'Take wing' : 'Set down';
          if (action === 'flap') button.textContent = walking ? 'Leap' : 'Beat';
          if (action === 'dive') button.textContent = walking ? 'Gallop' : 'Dive';
        }
      }
      if (read.hidden === !!readable) read.hidden = !readable;
    },
    onBegin(fn) { $('#begin').addEventListener('click', fn); },
    hud(show) { hud.hidden = !show; },
    compass(show) { compass.style.visibility = show ? '' : 'hidden'; },
    clue(ms = 16000) { flash($('#clue'), ms); },
    frame({ yaw, marks, height, speed, quiet, walking = false, pace = null }) {
      drawCompass(yaw, marks);
      const h = `${Math.round(height)} m`, p = walking ? `${pace || 'on foot'}  ${Math.round(speed * 3.6)} km/h` : `${Math.round(speed * 3.6)} km/h`;
      if (h !== shownHeight) $('#height').textContent = shownHeight = h;
      if (p !== shownPace) $('#pace').textContent = shownPace = p;
      hud.classList.toggle('quiet', quiet);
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
      const el = $('#breath');
      el.classList.toggle('show', v !== null);
      el.classList.toggle('blown', blown);
      if (v !== null) el.firstElementChild.style.width = `${Math.round(v * 100)}%`;
    },
    // A line that stays as long as there is something to do. Null takes it away.
    prompt(text) {
      const el = $('#prompt');
      if ((text || '') === el.dataset.text) return;
      el.dataset.text = text || '';
      if (text) el.textContent = text;
      el.classList.toggle('show', !!text);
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
      if (show) for (const id of ['#found', '#region', '#chime', '#witness', '#wake']) $(id).classList.remove('show');
    },
    journal(data) {
      const el = $('#journal');
      el.hidden = !data;
      if (!data) return;
      for (const id of ['#found', '#region', '#chime', '#witness', '#wake']) $(id).classList.remove('show');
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
      el.querySelector('.tally').textContent = found.length
        ? `${found.length} wonder${found.length === 1 ? '' : 's'} found · ${(data.flown / 1000).toFixed(1)} km on the wing`
        : `Nothing written yet. Follow a shaft of light on the horizon. ${(data.flown / 1000).toFixed(1)} km on the wing.`;
      const list = el.querySelector('.spread > ol');
      list.replaceChildren(...found.map((f) => {
        const li = document.createElement('li');
        const strong = document.createElement('strong'), small = document.createElement('small'), em = document.createElement('em');
        strong.textContent = f.name;
        strong.style.color = TINT[f.kind];
        small.textContent = KIND[f.kind];
        em.textContent = f.line;
        li.append(strong, small, em);
        return li;
      }));
      el.querySelector('.lands').textContent = data.lands.length ? `Lands crossed: ${data.lands.join(' · ')}` : '';
      drawChart(data);
    },
    photo(show) { $('#photo').hidden = !show; },
    hideAll(hidden) { root.classList.toggle('bare', hidden); },
  };
}
