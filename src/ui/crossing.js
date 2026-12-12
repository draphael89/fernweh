// The same space above the horizon holds either a bearing or a fight. Distance
// is horizontal for landings, three-dimensional for the flying Singer.
import { clamp, V, wrap } from '../core/math.js';

const SIGIL = {
  Sunbreak: 'M16 4L18 13 27 16 18 19 16 28 14 19 5 16 14 13Z M16 13L14 16 16 19 18 16Z M8 8L13 11 11 13Z M24 8L21 13 19 11Z M24 24L19 21 21 19Z M8 24L11 19 13 21Z',
  Mirrorwind: 'M4 10Q11 16 16 9Q21 16 28 10L23 17Q18 20 16 24Q14 20 9 17Z M10 15Q16 21 22 15Q16 10 10 15Z M16 13L18 15 16 17 14 15Z M7 18L12 21 13 24Z M25 18L20 21 19 24Z',
  Windstep: 'M5 15Q22 15 20 10Q19 8 16 11Q17 6 21 8C27 14 16 17 5 15Z M6 18Q22 17 26 13C26 19 14 20 6 18Z M10 21Q22 19 21 23Q20 27 16 24Q20 24 18 22Z',
  Emberwind: 'M16 5C20 9 14 14 20 15L22 11C30 24 15 30 9 22Q6 17 11 13L12 17Q17 14 16 5Z M16 17Q9 24 16 25Q22 24 16 17Z',
};
const DIAL = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14" pathLength="1"/><path fill="currentColor" fill-rule="evenodd"/></svg><span></span>';

const FEATHER = '<svg viewBox="0 0 18 28" aria-hidden="true"><path d="M2 25C16 20 17 8 15 2Q5 5 4 14L8 12L4 17L3 21L12 7Z" fill="currentColor"/><path d="M1 27Q8 18 12 8" fill="none" stroke="currentColor"/></svg>';
export const WAY = `
  <div id="way" hidden>
    <div class="bearing"><span></span><b></b><i></i></div>
    <div class="where"><strong></strong><span></span></div>
  </div>
  <div id="struggle" hidden>
    <strong></strong>
    <div class="hearts">${'<i></i>'.repeat(18)}</div>

    <div class="timing"><i></i></div>
  </div>
  <div id="pulse" hidden>
    <div class="feathers" role="img">${FEATHER.repeat(5)}</div>
    <div class="spell" hidden>${DIAL}</div>
    <div class="spell wind" hidden>${DIAL}</div>
  </div>
  <div id="choice" hidden>
    <em>The crown comes loose.</em>
    <div><span><b class="mercy"></b> Spare the Hart<small>Gain a fourth heart</small></span>
    <span><b class="thorn"></b> Take the crown<small>Strengthen your spells</small></span></div>
  </div>
  <div id="verse" hidden><strong></strong><em></em></div>
  <div id="bruise" hidden></div>`;

const set = (el, value) => { if (el.textContent !== value) el.textContent = value; };
const threat = c => c.fight || c.hart?.active || c.herd?.active || c.bell?.active || c.wyrm?.active || c.reply || c.watch > 0 || c.listen > 0 || c.escape;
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

function mountainPrompt(c, rise, beat, stick, hint) {
  if (rise < -550 && c.distance < 2200) return `${stick ? 'Stick down' : 'S'}   ·   Descend to the crater`;
  if (c.distance < 2400 && rise > 50) return `${stick ? 'Stick up' : 'W'}   ·   Climb above the crater`;
  if (c.trackFire && c.distance > 550) return hint || c.current < .5 ? `Hold ${beat} toward the mountain   ·   Ride the high wind` : '';
  return 'Follow the red light to the rim';
}

function flightPrompt(c, b, call, hand, pad) {
  const beat = hand ? 'Beat' : pad ? 'RT' : 'Space';
  const hint = c.routeTime < 10 || c.beacon > 0;
  const m = c.mark;
  if (b.landing) return '';
  if (c.perch) {
    const place = { herd: 'Land beside the mare', bell: 'Land at the bell', grove: 'Land beside the Ashen Hart', mountain: 'Land on the crater rim' };
    return `${hand ? 'Land' : pad ? 'B' : 'F'}   ·   ${place[m.kind]}`;
  }
  if (!c.done.gate) {
    if (c.firstWing > 0) return hand || pad ? 'Left stick to steer and climb' : 'W A S D   ·   Steer      Space   ·   Beat your wings';
    if (c.distance < 800 && b.y - m.pos[1] > 120) return `${hand ? 'Stick down' : pad ? 'Left stick down' : 'S'}   ·   Descend to the arch`;
    if (c.distance < 360) return `Fly through the arch   ·   Or tap ${call}`;
    return hint ? 'Through the arch, into the bay' : '';
  }
  if (!m || c.moment) return '';
  if (c.routes.length > 1 && !c.pinned && c.routeTime < 10 && c.distance > 800) {
    return hand ? 'Choose a path in your journal' : `${pad ? 'View' : 'J'}   ·   Choose which voice to follow`;
  }
  const rise = m.pos[1] - b.y;
  if (m.kind === 'mountain') {
    return mountainPrompt(c, rise, beat, hand || pad, hint);
  }
  if (rise > 210) return `Climb toward the light   ·   Hold ${beat}`;
  if (rise < -238) return `${hand || pad ? 'Stick down' : 'S'}   ·   Descend toward the light`;
  if (m.kind === 'singer') return hint || c.distance < 830 ? 'Fly to the Old Singer' : '';
  if (m.spot) return hint || c.distance < 800 ? 'Follow the light and set down beside it' : '';
  if (m.kind === 'voice') return hint || c.distance < 630 ? `Follow the voice   ·   Call with ${call} when near` : '';
  return '';
}

function herdPrompt(c, call, spell, hand, pad) {
  const h = c.herd;
  const run = hand ? 'Spur' : pad ? 'RT' : 'W + Shift';
  const leap = hand ? 'Leap' : pad ? 'A' : 'Space';
  if (c.form === 'human') return `${hand ? 'Horse' : pad ? 'B' : 'F'}   ·   Ride with the mare`;
  if (!h.active) return h.distance >= 45 ? 'Ride close to the mare' : `${call}   ·   Call to the mare`;
  if (h.away > 0.45) return `${run}   ·   Catch up before you lose her`;
  const a = h.warning;
  if (a && !a.hit) {
    if (a.kind === 'star') {
      if (h.distance > 24) return `${run}   ·   Get closer to protect her`;
      if (c.hero.spell) return 'The star is falling!';
      return `${spell}   ·   Shield the mare with Sunbreak`;
    }
    return a.time - a.age > 0.52 ? `Watch the ground   ·   Prepare to jump with ${leap}` : `${leap}   ·   Jump now`;
  }
  if (h.note) return h.last;
  return `Hold ${run}   ·   Match her stride`;
}

function hartPrompt(c, call, hand, pad) {
  const h = c.hart, p = c.hero;
  const roll = hand ? 'Dodge' : pad ? 'LB' : 'Q';
  const step = hand ? 'Stick forward' : pad ? 'Left stick' : 'W A S D';
  const leap = hand ? 'Leap' : pad ? 'A' : 'Space';
  if (h?.variant && !h.active) return h.distance > 27 ? 'Approach the Ashen Hart' : `${call}   ·   Challenge the Ashen Hart`;
  if (!h?.active) return hand ? 'Move with your left thumb' : `${step}   ·   Move      ${pad ? 'RT' : 'Shift'}   ·   Run`;
  if (!h.hearts) return '';
  if (h.window) return h.tell === 'shock' ? `${leap}   ·   Jump now` : `${roll}   ·   Dodge now`;
  if (h.tell === 'charge') return `Crown lowered   ·   Dodge with ${roll}`;
  if (h.tell === 'shock') return `Shockwave   ·   Jump with ${leap}`;
  if (h.tell === 'stars') return 'Falling star   ·   Run clear or break it with Sunbreak';
  if (p.charge >= 0.9 && c.starfall) return `Release ${call}   ·   Starfall`;
  if (p.charge >= 0.54) return `Release ${call}   ·   Heavy strike`;
  if (p.feedback && p.last) return p.last;
  if (h.guarded) return `Watch the antlers   ·   ${roll} to dodge`;
  if (p.counter) return `Tap ${call}   ·   Counterstrike`;
  if (h.distance > 18) return `Close the gap   ·   Hold ${call} to charge`;
  if (h.exposed > 0.36) return `Heart exposed   ·   Strike with ${call}`;
  return `Tap ${call} to strike   ·   Hold for a heavy blow`;
}

function bellPrompt(c, call, hand, pad) {
  const h = c.bell, p = c.hero;
  const roll = hand ? 'Dodge' : pad ? 'LB' : 'Q';
  const leap = hand ? 'Leap' : pad ? 'A' : 'Space';
  if (!h.active) return h.distance > 30 ? 'Walk closer to the bell' : `${call}   ·   Ring the bell`;
  if (!h.hearts) return '';
  if (h.window) return h.tell === 'shock' ? `${leap}   ·   Jump now` : `${roll}   ·   Dodge now`;
  if (h.tell === 'draw' || h.tell === 'breath') {
    if (h.distance > 27) return 'Close the gap to break the note';
    return p.charge >= 0.54 && h.tell === 'draw' ? `Release ${call}   ·   Break the note` : `Hold ${call}   ·   Charge a heavy blow`;
  }
  if (h.tell === 'hand' || h.tell === 'raise') return `Watch the hands   ·   Dodge with ${roll}`;
  if (h.tell === 'shock' || h.tell === 'lift') return `Listen for two tolls   ·   Jump with ${leap}`;
  if (p.feedback && p.last) return p.last;
  if (h.guarded) return 'Watch for the next blow';
  if (p.charge >= 0.54) return `Release ${call}   ·   Heavy strike`;
  return h.distance > 18 ? `Hold ${call} for a longer strike` : `The cage is open   ·   Strike with ${call}`;
}

function dragonPrompt(c, call, hand, pad) {
  const a = c.wyrm, h = c.hero;
  const dodge = hand ? 'Dodge' : pad ? 'LB' : 'Q';
  const leap = hand ? 'Leap' : pad ? 'A' : 'Space';
  if (a.tell === 'shock') return a.window ? `${leap}   ·   Jump now` : 'The tail is rising   ·   Prepare to leap';
  if (a.tell) {
    const attack = a.tell === 'bite' ? 'Fangs' : 'Fire';
    return a.window ? `${dodge}   ·   Dodge now` : `${attack}   ·   Watch the mark`;
  }
  if (h.feedback) return h.last;
  if (a.phase !== 'bound' && a.phase !== 'open') return '';
  if (a.distance > 52) return 'Draw closer to the red star';
  if (h.charge >= .9) return `Release ${call}   ·   Starfall`;
  return a.active ? `The star is open   ·   Hold ${call}` : `Hold ${call} until white   ·   Break the red star`;
}

function skyPrompt(c, b, call, spell, hand, pad) {
  if (c.fight.ward) return 'Mirrorwind rises';
  if (c.done.gate && !c.hero.spell && c.fight.phase === 'warn') return `${hand ? 'Ward' : spell}   ·   Mirrorwind reflects the blow`;
  return fightPrompt(c.fight, b, call, hand, pad);
}

function wildPrompt(c, call, hand, pad) {
  if (!(c.predator || c.hero.repel) || threat(c)) return null;
  if (!c.predator) return c.hero.last;
  if (c.hero.counter) return `${call}   ·   Counter now`;
  if (c.predator.window) return `${hand ? 'Dodge' : pad ? 'LB' : 'Q'}   ·   Dodge now`;
  if (c.hero.repel) return c.hero.last;
  const enemy = c.predator.sp === 'bear' ? 'Bear' : 'Wolves';
  if (c.predator.distance > 27) return `${enemy} closing in`;
  return c.predator.distance > 18 ? `Hold ${call}   ·   Charge a strike` : `${call}   ·   Drive it back`;
}

// An empty line is space for a reveal. Null hands the prompt back to
// exploration, where a nearby stone or creature can have its own verb.
export function guide(c, b, input, floor) {
  const hand = input.touch, pad = input.usingPad;
  const call = hand ? b.form === 'dolphin' ? 'Sound' : c.form === 'human' ? 'Strike' : 'Call' : pad ? 'X' : 'R';
  const change = hand ? 'Fly' : pad ? 'B' : 'F';
  const spell = hand ? 'Flare' : pad ? 'Y' : 'G';
  c.controls = hand ? 'touch' : pad ? 'pad' : 'keys';
  const warning = wildPrompt(c, call, hand, pad);
  if (warning) return warning;
  if (c.offshore > 1) return 'Turn back   ·   The tide is pulling you out';
  if (!c.done.hart || c.hart) return hartPrompt(c, call, hand, pad);
  if (c.herd) return herdPrompt(c, call, spell, hand, pad);
  if (c.bell) return bellPrompt(c, call, hand, pad);
  if (b.form === 'human' && c.mark?.kind === 'mountain' && c.distance < 84) {
    if (c.loading) return 'A sound beneath the stone…';
    if (c.wyrm?.hearts) return dragonPrompt(c, call, hand, pad);
  }
  if (c.fight) {
    return skyPrompt(c, b, call, spell, hand, pad);
  }
  if (c.reply) return c.reply.open ? `Tap ${call} again   ·   Break its gaze` : 'Wait for the eye to open';
  if (c.escape) return `${hand || pad ? 'Stick forward' : 'W + Shift'}   ·   Ride clear!   ${Math.ceil(c.escape.remaining)} m`;
  if (c.watch) return b.singing ? `Release ${call}   ·   Stay still` : 'Stay still until the eye blinks';
  if (c.breach) return `Tap ${call}   ·   Catch the wind`;
  if (c.cue === 'wild') return `${call}   ·   Challenge the Hollow`;
  if (c.cue === 'wind') return `${call}   ·   Ride the singer’s wind`;
  if (b.form === 'dolphin') return seaPrompt(c, b, floor, call, hand, pad);
  if (b.form === 'human' && c.starfall && c.hero.charge >= .9) return `Release ${call}   ·   Starfall`;
  if (c.done.home && !['grove', 'mountain'].includes(c.mark?.kind)) return c.run ? '' : null;
  if (b.form === 'human') return groundPrompt(c, change, call, spell, hand, pad);
  return flightPrompt(c, b, call, hand, pad);
}

function groundPrompt(c, change, call, spell, hand, pad) {
  if (c.mark?.kind === 'bell' && c.distance < 90 && c.form === 'horse') return `${hand ? 'Human' : pad ? 'D-pad down' : '3'}   ·   Touch the bell as a human`;
  if (c.pursuit && !c.pursuit.hit) return c.hero.spell ? 'Keep moving!' : `Run clear or cast Sunbreak with ${spell}`;
  if (c.form === 'human') return `${hand ? 'Horse' : change}   ·   Take the shape of the horse`;
  if (c.done.stone) return `${change}   ·   Take wing`;
  if (c.near) return `Stop   ·   Hold ${call} until the eye opens`;
  if (c.distance < 65) return `${hand || pad ? 'Stick back' : 'S'}   ·   Slow by the stone`;
  return hand ? 'Spur to gallop toward the stone' : `${pad ? 'RT' : 'W + Shift'}   ·   Gallop to the stone`;
}

export function createJourneyUI(root) {
  const $ = q => root.querySelector(q);
  const way = $('#way'), where = $('.where strong'), meters = $('.where span'), needle = $('.bearing i');
  const struggle = $('#struggle'), foe = $('#struggle strong'), timing = $('.timing i'), hearts = $('.hearts');
  const title = $('#verse strong'), line = $('#verse em'), verse = $('#verse'), bruise = $('#bruise');

  const blood = $('#pulse'), feathers = $('#pulse .feathers'), spell = $('#pulse .spell');
  const choice = $('#choice');
  const wind = $('#pulse .wind');

  function journey(c, calm = false) {
    root.classList.toggle('journey', !!c);
    root.classList.toggle('calm', calm);
    for (const close of root.querySelectorAll('#keys .close, #journal .close')) close.classList.toggle('fingers', !c);
    if (c) {
      const lead = c.done.home ? 'The song has returned. The sky is yours.'
        : c.done.gate ? 'The Old Singer still waits for you.'
          : c.done.hart ? 'The wind knows your name.' : 'Once, you could take the shape of anything.';
      set($('#title .def'), lead);
      set($('#begin'), c.done.hart ? 'Continue' : 'Begin');
    }
  }

  // A spell can still be recharging after a change of form. Keep the
  // original cast's duration, even when the glyph and touch pad change.
  function dial(row, name, verb, left, delay, pad) {
    if (row.dataset.spell !== name) {
      row.dataset.spell = name;
      row.querySelector('path').setAttribute('d', SIGIL[name]);
    }
    set(row.querySelector('span'), verb + name);
    row.classList.toggle('ready', !left);
    const spent = clamp(left / delay).toFixed(3);
    if (row.style.getPropertyValue('--spent') !== spent) row.style.setProperty('--spent', spent);
    if (pad) {
      pad.classList.toggle('cooling', !!left);
      if (left) pad.style.setProperty('--rest', `${(1 - left / delay) * 360}deg`);
    }
  }

  function pulse(c, shown) {
    choice.hidden = !(c?.choice && shown);
    if (!choice.hidden) {
      set($('#choice .mercy'), c.controls === 'touch' ? 'Spare' : c.controls === 'pad' ? 'X' : 'R');
      set($('#choice .thorn'), c.controls === 'touch' ? 'Take' : c.controls === 'pad' ? 'Y' : 'G');
    }
    blood.hidden = !shown || !c || !!c.run || !choice.hidden;
    if (blood.hidden) return;
    const h = c.hero;
    blood.classList.toggle('danger', h.health === 1);
    for (let i = 0; i < feathers.children.length; i++) {
      const f = feathers.children[i];
      f.toggleAttribute('hidden', i >= h.max);
      f.classList.toggle('spent', i >= h.health);
    }
    feathers.setAttribute('aria-label', `${h.health} of ${h.max} hearts`);
    const air = c.form === 'bird';
    wind.hidden = !c.done.herd || c.form === 'dolphin';
    if (!wind.hidden) {
      const verb = c.controls === 'touch' ? '' : c.controls === 'pad' ? '→   ' : 'Z   ';
      dial(wind, air && c.done.fire ? 'Emberwind' : 'Windstep', verb, h.wind, h.windDelay,
        c.controls === 'touch' && $('#touch [data-cast=wind]'));
    }
    spell.hidden = c.form === 'dolphin' || (air ? !c.done.gate : !c.done.hart);
    if (!spell.hidden) {
      const verb = c.controls === 'touch' ? '' : c.controls === 'pad' ? 'Y   ' : 'G   ';
      dial(spell, air ? 'Mirrorwind' : 'Sunbreak', verb, h.spell, h.spellDelay,
        c.controls === 'touch' && $('#touch [data-cast=spell]'));
    }
  }

  function struggleFrame(c) {
    if (c.herd?.active) {
      const h = c.herd, a = h.warning;
      set(foe, h.health === h.life ? 'The last mare' : 'The wounded mare');
      struggle.classList.toggle('red', !!a && !a.hit);
      hearts.hidden = true;
      timing.parentElement.hidden = false;
      const t = a && !a.hit ? a.age / a.time : h.along / c.valleys.road.length;
      timing.style.transform = `scaleX(${clamp(t)})`;
      return;
    }
    const hart = c.hart?.active ? c.hart : null;
    const bell = c.bell?.active ? c.bell : null;
    const wyrm = c.wyrm?.active ? c.wyrm : null;
    const h = c.fight || hart || bell || wyrm;
    const red = hart || bell || wyrm ? !!h.tell : h ? isRed(h) : c.watch > 0 || c.escape || c.reply && !c.reply.open;
    struggle.classList.toggle('red', !!red);
    const enemy = wyrm ? 'The Bound Dragon' : bell ? 'The Bell of Morrow' : hart?.variant ? 'The Ashen Hart' : hart ? 'The Crowned Hart' : h?.haunt === 'spire' ? 'The Watcher' : h?.haunt === 'isles' ? 'The Harrier' : h?.elder ? 'The Hollow Sun' : 'The Hollow';
    set(foe, h ? enemy : c.reply ? 'Beneath the swell' : 'The listening stone');
    hearts.hidden = !h;
    if (h) {
      for (let i = 0; i < hearts.children.length; i++) {
        hearts.children[i].hidden = i >= h.life;
        hearts.children[i].classList.toggle('spent', i >= h.hearts);
      }
      hearts.setAttribute('aria-label', `${h.hearts} of ${h.life} hearts`);
    }
    timing.parentElement.hidden = !!h && !red && h.phase !== 'echo';
    const progress = h ? h.timing
      : c.reply ? c.reply.time / 4.35 : c.watch ? c.watch / 4.6 : c.escape ? c.escape.progress : c.listen;
    timing.style.transform = `scaleX(${clamp(progress)})`;
  }

  function pointWay(c, b, target) {
    const a = wrap(Math.atan2(target.pos[0] - b.x, b.z - target.pos[2]) - b.yaw);
    const d = ['singer', 'voice'].includes(target.kind) ? V.dist(target.pos, b.pos) : c.distance;
    const edge = Math.abs(a) > 1.1;
    way.classList.toggle('behind', edge);
    way.classList.toggle('blue', target.kind === 'deep' || target.kind === 'singer');
    needle.style.left = `${50 + 47 * clamp(a / 1.1, -1, 1)}%`;
    needle.style.transform = `translate(-50%,-50%) rotate(${edge ? Math.sign(a) * 90 : 0}deg)`;
    set(where, target.name);
    set(meters, d < 15 ? '' : range(d));
  }

  function urgent(c) {
    const leap = c.herd?.warning;
    const protect = leap && !leap.hit && (leap.kind === 'star' || leap.time - leap.age < 0.52);
    return c.fight?.rolling || c.hart?.window || c.bell?.window || c.wyrm?.window || c.predator?.window || protect || c.fight?.phase === 'echo' || c.reply?.open || c.escape;
  }

  function crossing(c, b, shown) {
    pulse(c, shown);
    const busy = c && shown && threat(c);
    const target = c && shown && !busy && c.mark;
    root.classList.toggle('encounter', !!busy);
    root.classList.toggle('reunion', !!(shown && c?.run && c.run.time < 14));
    root.classList.toggle('guided', !!target || !!busy);
    root.classList.toggle('speaking', !!(c?.moment && shown && !busy));
    way.hidden = !target || c.moment?.title === target.name;
    struggle.hidden = !busy || c.hart?.phase === 'fall' || c.bell?.phase === 'fall';
    verse.hidden = !(c?.moment && shown && !busy) || c?.parting?.age < 1.7;
    if (!verse.hidden) {
      set(title, c.moment.title);
      set(line, c.moment.line);
    }
    if (target) pointWay(c, b, target);
    root.classList.toggle('now', !!(busy && urgent(c)));
    const sting = c?.fight?.sting || c?.hero.sting;
    bruise.hidden = !shown || !sting;
    if (!bruise.hidden) bruise.style.opacity = sting;
    if (busy) struggleFrame(c);
  }

  function bearings(section, c, expedition) {
    const routes = section.querySelector('.routes');
    routes.hidden = (!expedition && c.routes.length < 2) || !!threat(c) || !!c.run || c.camp;
    if (!routes.hidden) {
      for (const button of routes.querySelectorAll('button')) {
        const peak = button.dataset.route === 'mountain';
        button.hidden = peak !== expedition;
        if (button.hidden) continue;
        if (peak) {
          set(button, c.trackFire ? 'Leave the high wind' : 'Follow the red star');
          button.setAttribute('aria-pressed', String(c.trackFire));
          button.classList.toggle('current', c.trackFire);
          continue;
        }
        const place = c.routes.find(p => p.voice.id === button.dataset.route);
        set(button, place.kind === 'voice' ? 'The Harrier' : place.name);
        button.setAttribute('aria-pressed', String(c.pinned === button.dataset.route));
        button.classList.toggle('current', place === c.mark);
      }
      set(routes.querySelector('i'), expedition ? c.controls === 'touch' ? 'Tap to change course.' : 'Use ← or → to change course.'
        : c.pinned ? 'Choose the same path again to follow the nearest voice.'
        : c.controls === 'touch' ? 'Tap a name to follow that voice.' : 'Choose a bearing with ← or →. Otherwise follow the nearest voice.');
    }
  }

  function page(c) {
    const section = $('#journey');
    section.hidden = !c;
    if (!c) return;
    const d = c.done;
    const place = c.mark?.name || 'The Old Singer';
    const expedition = d.home && c.starfall && !d.fire;
    const title = expedition ? 'The Red Mountain' : d.home ? 'The sky sings again' : c.choice ? 'A crown in the grass' : c.fight?.elder && !c.fight.haunt ? 'The Hollow Sun' : place;
    set(section.querySelector('strong'), title);
    const text = expedition ? 'A fallen star holds a dragon by the tongue. The singers can lift me to its perch. I must strike the star when the dragon stops breathing fire.'
      : d.fire ? 'The dragon flew over the rim. Its breath still stirs my feathers. The calf swims beside her mother. Elsewhere, wings still beat inside the dark.'
      : d.home ? 'The calf swims beside her mother. Beyond the bay a white Hart waits under the great tree. At the islands and towers, call to free the captive singers.'
      : c.choice ? 'The Hart is at your mercy. Spare its life for another heart, or take the crown to strike harder with your spells.'
        : !d.hart ? 'The Hart stole my shapes. When it lowers its crown I must dodge. When it rears, I must leap. The eye at its throat opens after each attack.'
          : !d.stone ? 'Ride down to the stone. Stand still and call. When the eye opens, keep silent. When it blinks, run.'
            : !d.gate ? 'Take wing and follow the wind to the arch. There I heard a mother calling for her calf. Strike when the heart opens gold. Roll through the red wings.'
              : c.mark?.kind === 'herd' ? 'Land by the mare and call to her as a horse. Ride close. Sunbreak can save her from the falling stars. Leap over the waves.'
                : c.mark?.kind === 'bell' ? 'Land on the summit near the Morrow Needle. Only human hands can break the bell that holds the voice.'
                  : c.mark?.kind === 'voice' ? 'The Harrier fled to the high islands. Fly up and call to draw it out. Mirrorwind can turn a dive against it.'
                : 'Fly to the Old Singer. Stay silent when the Hollow Sun closes around the calf’s voice. Answer in gold.';
    const hunt = c.hart?.variant || c.mark?.kind === 'grove';
    set(section.querySelector('p'), hunt
      ? 'A white Hart walks under the world tree. Its falling stars follow your footsteps. Run until the mark stops moving, or break the spell with Sunbreak.'
      : text);
    bearings(section, c, expedition);
    const skills = [c.oath === 'mercy' ? 'Mercy  ·  One extra heart' : c.oath === 'thorn' ? 'Thorns  ·  Stronger spells' : '',
      d.hart && 'Horse  ·  Sunbreak', d.stone && 'Bird  ·  Flight', d.gate && 'Mirrorwind', d.herd && 'Windstep', c.echo && 'Echo', c.starfall && 'Starfall', d.fire && 'Emberwind', d.home && 'Dolphin', d.deep && 'Breach'].filter(Boolean);
    set(section.querySelector('em'), skills.join('    /    '));
    set(section.querySelector('small'), c.saved ? '' : 'Storage is unavailable. Progress lasts until this page closes.');
    for (const step of section.querySelectorAll('[data-note]')) {
      const name = step.dataset.note;
      step.classList.toggle('done', !!(d[name] || c.freed.has(name)));
      step.setAttribute('aria-label', step.textContent + (step.classList.contains('done') ? ', complete' : ', ahead'));
    }
  }

  function controls(c, input) {
    const d = c.done, hand = input.touch, pad = input.usingPad;
    const rows = [];
    const row = (key, thumb, button, text) => rows.push([hand ? thumb : pad ? button : key, text]);
    row('W A S D  ·  Shift', 'Left thumb  ·  Run', 'Left stick  ·  RT', 'Move and run. Turn the view to change direction.');
    row('Mouse', 'Right thumb', 'Right stick', hand ? 'Drag to look around.' : pad ? 'Look around.' : 'Click the world to look around. Escape releases the pointer.');
    if (pad) row('', '', 'Start  ·  View', 'Pause for controls or journal. Use the D-pad to choose a path in the journal.');
    row('R  ·  Left click', 'Strike', 'X', 'Tap three times for a finishing blow. Hold until the blue flash and release for a heavy strike.');
    row('Q  ·  Right click', 'Dodge', 'LB', 'Dodge just before contact. Strike while the blue light lasts for a counter.');
    row('Space', 'Leap', 'A', 'Jump above a shockwave as it reaches you.');
    if (d.hart) {
      row('F  ·  2 horse, 3 human', 'Horse  ·  Human', 'B  ·  ↓ human', 'Change shape. Ride close to a standing stone, stop and hold your call to sing.');
      row('W + Shift  ·  S', 'Spur  ·  Stick back', 'RT  ·  Stick back', 'Gallop or pull up. Match the mare’s stride by holding the gallop without steering.');
      row('G  ·  Sunbreak', 'Flare', 'Y  ·  Sunbreak', 'Burn nearby threats and shatter falling stars. ' + (c.oath === 'thorn' ? 'Thorns doubles the damage.' : 'Mercy guards you for longer.'));
    }
    if (d.stone) {
      row('1  ·  F', 'Fly  ·  Land', 'B', 'Take wing from horseback. Set down over a light to approach the place it marks.');
      row('Space  ·  Shift', 'Beat  ·  Dive', 'RT  ·  LT', 'Beat to climb. Fold to dive. Pull up to carry your speed into the sky.');
      row('R  ·  Q or E', 'Call  ·  Swipe sideways', 'X  ·  LB or RB', 'Aim into the gold heart and call. Roll as the red wings reach you. Speed and counters strengthen your next hit.');
    }
    if (d.gate) row('G  ·  Mirrorwind', 'Ward', 'Y  ·  Mirrorwind', 'Reflect the next blow in flight. ' + (c.echo ? 'With Echo, your first perfect roll after a wound restores a heart.' : 'Keep the shield for a close pass.'));
    if (d.herd) row('Z  ·  Windstep', 'Dash', '→  ·  Windstep', 'Slip ahead on foot, spring from a gallop or surge in flight.');
    if (c.starfall) row('Hold R', 'Hold Strike or Call', 'Hold X', 'Keep charging past the blue light. When it turns white, release to call down a star.');
    if (d.fire) row('Z  ·  Emberwind', 'Dash', '→  ·  Emberwind', 'In the air Windstep carries the dragon’s breath. Turn upward to ride it above the clouds.');
    if (d.home) row('F  ·  S  ·  R', 'Plunge  ·  Sound', 'B  ·  X', 'Plunge over water, swim down and sound for the calf. Surface to take wing.');
    if (!hand && !pad) {
      row('J  ·  H  ·  P', '', '', 'Journal and chart, controls, photograph. All three pause a solo journey.');
      row('V  ·  I  ·  M  ·  N', '', '', 'Change view, invert pitch, mute or hide the compass.');
      if (d.stone) row('L', '', '', 'Copy an invitation to free flight with a friend. Your solo progress stays here.');
    }
    const panel = $('#keys .crossing-help');
    panel.querySelector('dl').replaceChildren(...rows.flatMap(([key, desc]) => {
      const a = document.createElement('dt'), b = document.createElement('dd');
      a.textContent = key;
      b.textContent = desc;
      return [a, b];
    }));
    set(panel.querySelector('p'), hand ? 'Open the menu to read your journal and chart.'
      : pad ? 'Right stick to scroll   ·   B to return'
        : 'H or Escape to return.');
  }

  return { journey, crossing, page, guide, controls };
}
