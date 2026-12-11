// Every key and button of Unbound, and whose it is (docs/unbound.md has the same table in words).
//
// No key does two things. That is kept here and not by care: a verb is bound through
// services.keys.bind(), which refuses a key the game itself uses (BASE), a key another verb
// has, and a key that is not kept for the track asking. To give a verb a key, a track binds one
// of its own keys below; to want a key that is not its own, it asks for this file to be changed.
//
// A key is named as the browser names it (KeyboardEvent.code); mouse buttons are Mouse0 (left),
// Mouse1 (middle), Mouse2 (right), Mouse3 and Mouse4 (the side buttons).

// What the game answers to with or without Unbound (src/core/input.js, src/main.js,
// src/spell/sandbox.js). Unbound leaves every one of these doing what it does.
export const BASE = Object.freeze({
  KeyW: 'forward / pitch', KeyS: 'back / pitch', KeyA: 'left', KeyD: 'right',
  ArrowUp: 'forward / pitch', ArrowDown: 'back / pitch', ArrowLeft: 'left', ArrowRight: 'right',
  Space: 'beat the wings / leap', ShiftLeft: 'dive / run', ShiftRight: 'dive / run',
  KeyQ: 'roll left', KeyE: 'roll right / read', KeyT: 'hurry the sun',
  KeyF: 'set down / take wing / plunge', KeyC: 'creep', KeyR: 'call',
  KeyP: 'photograph', KeyJ: 'journal', Tab: 'journal', KeyH: 'all the ways', Escape: 'close',
  KeyL: 'invite (off in Unbound)', KeyV: 'the eye', KeyN: 'compass', KeyM: 'sound', KeyI: 'invert pitch',
  Minus: 'picture smaller', Equal: 'picture larger', Enter: 'begin',
  KeyB: 'hold the blade', KeyU: 'take back a cut', Mouse2: 'hold the blade',
});

// Whose each of the other keys is. A track may bind only its own.
export const RESERVED = Object.freeze({
  // Track 3, controls: the bodies, the dodge, aiming, the key card.
  controls: ['Digit1', 'Digit2', 'Digit3', 'Backquote', 'KeyX', 'KeyZ', 'CapsLock', 'Mouse1', 'Mouse3', 'Mouse4'],
  // Track 2, combat: the attacks.
  combat: ['Mouse0', 'KeyG', 'KeyY'],
  // Track 1, spells: one key to a cataclysm (the blade keeps B, U and the right button).
  spells: ['Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'],
  // Two each for the rest, for whatever a sandbox needs to be shown: a toggle, a summons, a mount.
  fx: ['BracketLeft', 'Comma'],
  world: ['BracketRight', 'Period'],
  beasts: ['KeyO', 'Quote'],
  living: ['KeyK', 'Semicolon'],
});

// Free, and nobody's until this file says so: Slash, Backslash, Backspace, the F-keys (the
// browser's), Alt and Control (the system's).

const NAMES = { Mouse0: 'Left button', Mouse1: 'Middle button', Mouse2: 'Right button', Mouse3: 'Side button', Mouse4: 'Side button 2', Backquote: '`', BracketLeft: '[', BracketRight: ']', CapsLock: 'Caps', Comma: ',', Period: '.', Quote: "'", Semicolon: ';' };
/** What a key is called on the key card. @param {string} code */
export const keyName = (code) => NAMES[code] ?? code.replace(/^Key|^Digit/, '');
/** Which track a key is kept for, or null. @param {string} code */
export const ownerOf = (code) => Object.keys(RESERVED).find((track) => RESERVED[/** @type {keyof typeof RESERVED} */ (track)].includes(code)) ?? null;
