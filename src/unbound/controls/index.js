// Track 3, controls (docs/unbound.md): the three bodies and how the hands reach them.
//
// What stands here is the walking skeleton: 1, 2 and 3 change body at once, wherever you are, and
// the key card says what every key of the mode does. Still to come from this track: the dodge
// (X is kept for it), input held over a busy moment, aiming, the camera that softly frames a foe
// (the aim hook; never a lock), camera force and the punch of the view (the eye hook).
const BODIES = [
  ['bird', 'Digit1', 'Bird'],
  ['horse', 'Digit2', 'Horse'],
  ['wizard', 'Digit3', 'Wizard, on foot'],
];
const ON_FOOT = 10;      // seconds the wizard's own keys are said after a change to that body
// The sandbox's own keys, which the card lists beside Unbound's (src/spell/sandbox.js).
const BLADE = [['B', 'hold: the blade, then draw a cut'], ['U', 'take back the last cut']];

/** @param {any} S the shared services */
export function create(S) {
  const { keys, player, hud } = S;
  for (const [form, code, says] of BODIES) keys.bind(form, { codes: [code], owner: 'controls', says });
  keys.bind('card', { codes: ['Backquote'], owner: 'controls', says: 'Show or hide these keys' });

  const panel = hud.panel('keys', 'bottom-left');
  let shown = true, drawn = '', was = '';
  // Asked every tick; made again only when what it says has changed.
  function card() {
    const form = player.form, now = `${shown}|${form}|${keys.verbs.size}`;
    if (now === was) return;
    was = now;
    if (!shown) { panel.innerHTML = drawn = ''; return; }
    const rows = keys.card().filter((k) => k.verb !== 'card').map((k) =>
      `<div class="${k.verb === form ? 'on' : ''}"><kbd>${k.keys}</kbd>${k.says}</div>`);
    const html = `<div class="ub-card"><h4>Unbound</h4>${rows.join('')}` +
      `<div><kbd>F</kbd>${form === 'bird' ? 'Set down' : form === 'dolphin' ? 'Leave the sea on the wing' : 'Take wing'}</div>` +
      BLADE.map(([k, says]) => `<div><kbd>${k}</kbd>${says}</div>`).join('') +
      '<div><kbd>`</kbd>Hide these keys</div></div>';
    if (html !== drawn) panel.innerHTML = drawn = html;
  }

  return {
    name: 'controls',
    input(cmd) {
      if (player.form === 'dolphin') {
        // In the sea the bodies rest, bar one: 1 sends the dolphin up to leave the water on the
        // wing, the game's own way out of it (F does the same).
        if (keys.tapped('bird') && !player.body().surfacing) cmd = { ...cmd, transform: true };
        else if (keys.tapped('horse') || keys.tapped('wizard')) S.say('Not in the sea  ·  1 leaves it on the wing', 3);
      } else for (const [form] of BODIES) if (keys.tapped(form)) player.shift(form);
      if (keys.tapped('card')) shown = !shown;
      return cmd;
    },
    after() { card(); },
    // On foot the game would say what the horse's keys are (the wizard walks on its legs).
    prompt: () => (player.form === 'wizard' && player.alive && player.sinceShift < ON_FOOT ? 'W walk  ·  Shift run  ·  Space leap  ·  F take wing' : null),
    begin() { S.say('Unbound  ·  1 bird  ·  2 horse  ·  3 wizard', 6); },
    check: { get cardShown() { return shown; } },
  };
}
