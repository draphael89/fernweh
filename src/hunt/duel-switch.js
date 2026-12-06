// The Wizard Duel's one switch. Shelved for now (Dec 2026): a review found the rival could beat a
// player in about a minute without ever being seen, so the duel is out of play until it is reworked.
//
// Off, nothing of the duel reaches a player: no Wizard Duel button on the title, ?duel=1 is ignored,
// duel.js and the other wizard's bird are never fetched (so no health bars, no rival mark, no rival
// in the sky), the help sheet does not speak of it, and tales a won duel wrote into the journal stay
// saved but are not shown. Every duel module (duel.js, duel-seats.js, duel-tune.js) is kept as it was.
//
// To bring the duel back, set this to true. Nothing else needs to change.
export const WIZARD_DUEL = false;

// The names the rival goes by, one per victory tier (duel.js). The journal knows a duel's tales by them.
export const DUEL_TITLES = ['The Ash-Wing', 'The Storm-Talon', 'Sovereign of Cinders'];

// A tale a won duel wrote: "<title> vanquished".
export const isDuelTale = (story) => !!story && DUEL_TITLES.some((t) => story.title === `${t} vanquished`);
