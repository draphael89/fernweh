// The same space above the horizon holds either a bearing or a fight. Distance
// is horizontal for landings, three-dimensional for the flying Singer.
import { clamp, V, wrap } from '../core/math.js';

const FEATHER = '<svg viewBox="0 0 18 28" aria-hidden="true"><path d="M2 25C16 20 17 8 15 2Q5 5 4 14L8 12L4 17L3 21L12 7Z" fill="currentColor"/><path d="M1 27Q8 18 12 8" fill="none" stroke="currentColor"/></svg>';
export const WAY = `
  <div id="way" hidden>
    <div class="bearing"><span></span><b></b><i></i></div>
    <div class="where"><strong></strong><span></span></div>
  </div>
  <div id="struggle" hidden>
    <strong></strong>
    <div class="hearts">${'<i></i>'.repeat(8)}</div>
    <div class="feathers">${FEATHER.repeat(3)}</div>
    <div class="timing"><i></i></div>
  </div>
  <div id="verse" hidden><strong></strong><em></em></div>
  <div id="bruise" hidden></div>`;

const set = (el, value) => { if (el.textContent !== value) el.textContent = value; };
const threat = c => c.fight || c.reply || c.watch > 0 || c.listen > 0 || c.escape;
const range = d => d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 5) * 5} m`;
const isRed = h => ['warn', 'rush', 'hush'].includes(h.phase);

function fightPrompt(h, b, call, hand, pad) {
  const roll = hand ? 'Swipe sideways' : pad ? 'LB or RB' : 'Q or E';
  if (h.phase === 'scatter') return '';
  if (h.phase === 'arrive') return `When its heart opens, tap ${call}`;
  if (h.phase === 'hush') return h.broken ? 'It heard you' : 'Stay silent   ·   Wait for the calf';
  if (h.phase === 'echo') return `Tap ${call}   ·   Answer the calf`;
  if (h.rolling) return hand ? 'Swipe sideways now' : `${roll}   ·   Roll now`;
  if (isRed(h)) {
    const warning = h.follow ? 'Second strike' : h.volley ? 'Red star' : 'Wings closing';
    return `${warning}   ·   ${hand ? 'Get ready to swipe' : 'Prepare to roll with ' + roll}`;
  }
  if (h.feedback > 0) return h.last;
  if (h.phase === 'pass') return h.power > 0 ? 'Your next call strikes twice' : 'Listen for its return';
  if (h.ready && !h.aimed) return 'Turn toward its heart';
  if (h.ready) return `Tap ${call}   ·   ${h.power > 0 || b.speed >= 68 ? 'Pierce' : 'Strike'} the heart`;
  return '';
}

function seaPrompt(c, b, floor, call, hand, pad) {
  const up = hand ? 'Surface' : pad ? 'B' : 'F';
  const down = hand ? 'Stick down' : pad ? 'Left stick down' : 'S';
  if (b.surfacing) return 'Rising to the surface';
  if (!c.done.gate || c.done.deep) return `${up}   ·   Return to the sky`;
  if (c.canSound) return `Tap ${call}   ·   Sound for the calf`;
  if (c.distance <= 62) return `${down}   ·   Dive to 12 m`;
  if (c.distance < 440) return 'Swim toward the coral arch';
  if (floor < -123 || b.depth > 64) return `${down}   ·   Dive to 120 m to hear the calf`;
  return `${up}   ·   Fly to the reef, or find deeper water`;
}

function flightPrompt(c, b, floor, call, hand, pad) {
  const land = hand ? 'Land' : pad ? 'B' : 'F';
  const beat = hand ? 'Beat' : pad ? 'RT' : 'Space';
  if (!c.done.gate) {
    if (c.time < 2.7) return hand || pad ? 'Left stick to steer' : 'W A S D to steer   ·   Space to climb';
    if (c.moment) return '';
    if (c.distance < 800 && b.y - c.mark.pos[1] > 120) return `${hand ? 'Stick down' : pad ? 'Left stick down' : 'S'}   ·   Descend to the arch`;
    if (c.distance < 360) return `Fly through the arch   ·   Or tap ${call}`;
    return 'Follow the Singer through the arch';
  }
  // Let the horizon breathe on long crossings. The bearing stays visible,
  // and a call brings the words and the brighter beacon back.
  const hint = c.routeTime < 11 || c.beacon > 0;
  if (c.mark?.kind === 'singer') {
    if (c.mark.pos[1] - b.y > 235) return `Hold ${beat} and climb to the Singer`;
    if (b.y - c.mark.pos[1] > 265) return 'Dive toward the Old Singer';
    return hint || c.distance < 830 ? 'Fly to the Old Singer' : '';
  }
  if (c.mark?.kind === 'stone' && c.distance < 245 && floor > -1.65) return `${land}   ·   Land and ride to the stone`;
  if (c.moment) return '';
  if (c.mark?.kind === 'deep') {
    if (c.distance < 195 && floor < -6) return `${hand ? 'Plunge' : land}   ·   Dive to the coral arch`;
    if (c.distance > 1200) return hint ? `Hold ${beat} to sprint   ·   Ride the wind to the reef` : '';
    return 'Follow the blue light to the reef';
  }
  if (hand && floor < -1.65) return hint ? 'Follow the light to the shore' : '';
  return hint || c.distance < 620 ? `Follow the light to the stone   ·   ${land} to land` : '';
}

// Null leaves the word to the ordinary flight, diving and reading prompts.
// Empty deliberately leaves room for a reveal.
export function guide(c, b, input, floor) {
  const hand = input.touch, pad = input.usingPad;
  const call = hand ? b.form === 'dolphin' ? 'Sound' : 'Call' : pad ? b.form === 'human' ? 'View' : 'X' : 'R';
  if (c.fight) return fightPrompt(c.fight, b, call, hand, pad);
  if (c.reply) return c.reply.open ? `Tap ${call} again   ·   Break its gaze` : 'Wait for the eye to open';
  if (c.escape) return `${hand || pad ? 'Stick forward' : 'W + Shift'}   ·   Ride clear!   ${Math.ceil(c.escape.remaining)} m`;
  if (c.watch) return c.tired > 0 ? 'It hears you. Be still.' : `Release ${call}   ·   Stay still`;
  if (c.breach) return `Tap ${call}   ·   Catch the wind`;
  if (c.cue === 'wild') return `${call}   ·   Challenge the Hollow`;
  if (c.cue === 'wind') return `${call}   ·   Ride the singer’s wind`;
  if (c.done.home) return c.run ? '' : null;
  if (b.form === 'dolphin') return seaPrompt(c, b, floor, call, hand, pad);
  if (b.form === 'human') {
    if (c.done.stone && c.moment) return `${hand ? 'Fly' : pad ? 'B' : 'F'}   ·   Take wing`;
    if (c.near && !c.done.stone && c.done.gate) return `Stop and hold ${call}   ·   Wake the stone`;
    if (c.mark?.kind === 'stone' && c.distance < 350) return hand || pad ? 'Ride toward the light' : 'W   ·   Ride toward the light';
    return null;
  }
  return flightPrompt(c, b, floor, call, hand, pad);
}

export function createJourneyUI(root) {
  const $ = q => root.querySelector(q);
  const way = $('#way'), where = $('.where strong'), meters = $('.where span'), needle = $('.bearing i');
  const struggle = $('#struggle'), foe = $('#struggle strong'), timing = $('.timing i'), hearts = $('.hearts'), feathers = $('.feathers');
  const title = $('#verse strong'), line = $('#verse em'), verse = $('#verse'), bruise = $('#bruise');

  function journey(c) {
    root.classList.toggle('journey', !!c);
    if (c) {
      const lead = c.done.home ? 'The song has returned. The sky is yours.'
        : c.done.gate ? 'The Old Singer still waits for you.' : 'A sky whale sings for her lost calf.';
      set($('#title .def'), lead);
    }
  }

  function struggleFrame(c) {
    const h = c.fight;
    const red = h ? isRed(h) : c.watch > 0 || c.escape || c.reply && !c.reply.open;
    struggle.classList.toggle('red', !!red);
    const enemy = h?.haunt === 'spire' ? 'The Watcher' : h?.haunt === 'isles' ? 'The Harrier' : h?.elder ? 'The Hollow Sun' : 'The Hollow';
    set(foe, h ? enemy : c.reply ? 'Beneath the swell' : 'The listening stone');
    for (const row of [hearts, feathers]) {
      row.hidden = !h;
      if (!h) continue;
      const count = row === hearts ? h.life : 3, remaining = row === hearts ? h.hearts : h.feathers;
      for (let i = 0; i < row.children.length; i++) {
        row.children[i].hidden = i >= count;
        row.children[i].classList.toggle('spent', i >= remaining);
      }
      row.setAttribute('aria-label', `${remaining} of ${count} ${row === hearts ? 'hearts' : 'feathers'}`);
    }
    timing.parentElement.hidden = !!h && !red && h.phase !== 'echo';
    const progress = h ? h.timing
      : c.reply ? c.reply.time / 4.35 : c.watch ? c.watch / 4.6 : c.escape ? 1 - c.escape.time / 8 : c.listen;
    timing.style.transform = `scaleX(${clamp(progress)})`;
  }

  function crossing(c, b, shown) {
    const busy = c && shown && threat(c);
    const target = c && shown && !busy && c.mark;
    root.classList.toggle('encounter', !!busy);
    root.classList.toggle('reunion', !!(shown && c?.run && c.run.time < 14));
    root.classList.toggle('guided', !!target || !!busy);
    root.classList.toggle('speaking', !!(c?.moment && shown && !busy));
    way.hidden = !target;
    struggle.hidden = !busy;
    verse.hidden = !(c?.moment && shown && !busy);
    if (!verse.hidden) {
      set(title, c.moment.title);
      set(line, c.moment.line);
    }
    if (target) {
      const a = wrap(Math.atan2(target.pos[0] - b.x, b.z - target.pos[2]) - b.yaw);
      const d = target.kind === 'singer' ? V.dist(target.pos, b.pos) : c.distance;
      const edge = Math.abs(a) > 1.1;
      way.classList.toggle('behind', edge);
      way.classList.toggle('blue', target.kind === 'deep' || target.kind === 'singer');
      needle.style.left = `${50 + 47 * clamp(a / 1.1, -1, 1)}%`;
      needle.style.transform = `translate(-50%,-50%) rotate(${edge ? Math.sign(a) * 90 : 0}deg)`;
      set(where, target.name);
      set(meters, d < 15 ? '' : range(d));
    }
    const h = c?.fight;
    root.classList.toggle('now', !!(busy && (h?.rolling || h?.phase === 'echo' || c.reply?.open || c.escape)));
    bruise.hidden = !busy || !h?.sting;
    if (!bruise.hidden) bruise.style.opacity = h.sting;
    if (busy) struggleFrame(c);
  }

  function page(c) {
    const section = $('#journey');
    section.hidden = !c;
    if (!c) return;
    const d = c.done;
    const place = c.mark?.name || 'The Old Singer';
    const title = d.home ? 'The sky sings again' : c.fight ? c.fight.elder ? 'The Hollow Sun' : 'The Hollow'
      : d.gate && !d.stone && !d.deep ? 'One voice in two places' : place;
    set(section.querySelector('strong'), title);
    const text = d.home ? 'The calf swims beside her mother. Call near floating islands and towers to draw the Hollows out. Each singer you free stays there. Call again to ride its wind.'
      : !d.gate ? 'Fly through the arch. Call into the gold heart. When the wings fold red, roll through the strike to turn it back.'
        : d.deep && d.stone ? 'Bring both notes to the Old Singer above the bay. Fall silent when the heart closes around the calf’s voice. Answer in gold. A well-timed roll doubles your next call.'
          : [!d.stone && 'On hooves, stop by a standing stone and call. Fall silent while the eye watches. Ride clear the instant it blinks.',
            !d.deep && 'Sound at 12 m by the coral arch, or at 120 m in open water. Answer the eye when its pupil turns gold.'].filter(Boolean).join(' ');
    set(section.querySelector('p'), text);
    set(section.querySelector('small'), c.saved ? '' : 'Storage is unavailable. Progress lasts until this page closes.');
    for (const name in d) {
      const step = section.querySelector(`[data-note="${name}"]`);
      step.classList.toggle('done', d[name]);
      step.setAttribute('aria-label', step.textContent + (d[name] ? ', complete' : ', ahead'));
    }
  }

  return { journey, crossing, page, guide };
}
