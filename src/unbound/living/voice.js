// What the living world says on screen, in the game's own quiet voice (docs/unbound/living.md).
//
// Two things. News: one short line when something begins, turns or ends ("A storm is building in
// the south-west"), said through the game's own notice so that it never takes the line a spell
// uses to say why it was refused. And the almanac: a small panel of what is abroad just now,
// which way it lies and how far, so that there is always somewhere to fly to. `;` puts it away.

const CSS = `
#unbound-living { text-align: right; line-height: 1.7; letter-spacing: 0.1em; font-size: 11px; max-width: 30vw; transition: opacity 400ms ease; }
#unbound-living[data-shown="0"] { opacity: 0; }
#unbound-living h4 { margin: 0 0 1px; font-weight: 400; font-size: 10px; letter-spacing: 0.3em; text-transform: uppercase; opacity: 0.6; }
#unbound-living .ub-living-row { white-space: nowrap; opacity: 0.92; }
#unbound-living .ub-living-row b { font-weight: 400; color: #ffd98a; }
#unbound-living .ub-living-row.near b { color: #ff9b6a; }
#unbound-living .ub-living-row i { font-style: normal; opacity: 0.66; }
`;

/** @param {any} S the shared services @param {any} help src/unbound/living/help.js */
export function createVoice(S, help) {
  const { time, hud, game } = S;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const panel = hud.panel('living', 'top-right');
  panel.dataset.shown = '1';
  /** @type {{ t: number, line: string }[]} */
  const said = [];
  /** @type {{ line: string, by: number }[]} */
  const waiting = [];
  let free = 0, shown = true, drawn = '', sinceDrawn = 0;

  const voice = {
    /**
     * A line of news. Lines are spoken one at a time with a breath between them; one that has
     * waited too long to matter is let go. `now` puts a warning before everything else.
     * @param {string} line @param {{ now?: boolean, keep?: number }} [how]
     */
    say(line, { now = false, keep = 9 } = {}) {
      if (!line || said.at(-1)?.line === line && time.now - said.at(-1).t < 6) return;
      if (now) waiting.unshift({ line, by: time.now + keep });
      else waiting.push({ line, by: time.now + keep });
      if (now) free = 0;
    },
    /** Everything said so far: [{ t, line }]. */
    said,
    get last() { return said.at(-1)?.line ?? ''; },
    toggle() {
      shown = !shown;
      panel.dataset.shown = shown ? '1' : '0';
      return shown;
    },
    get shown() { return shown; },

    /**
     * @param {number} dt
     * @param {{ what: string, at: number[], state?: string }[]} abroad what is going on, and where
     */
    step(dt, abroad) {
      free -= dt;
      while (waiting.length && waiting[0].by < time.now) waiting.shift();
      if (waiting.length && free <= 0) {
        const { line } = /** @type {{ line: string }} */ (waiting.shift());
        said.push({ t: time.now, line });
        if (said.length > 200) said.shift();
        game.toast(line);
        free = 2.7;
      }
      if ((sinceDrawn += dt) < 0.5) return;
      sinceDrawn = 0;
      const rows = abroad.map((a) => ({ ...a, d: help.far(a.at[0], a.at[1]) })).sort((a, b) => a.d - b.d).slice(0, 5)
        .map((a) => `<div class="ub-living-row${a.d < 700 ? ' near' : ''}"><b>${a.what}</b>${a.state ? ` <i>${a.state}</i>` : ''} · ${a.d < 260 ? 'here' : `${help.toward(a.at[0], a.at[1])} · ${help.span(a.d)}`}</div>`);
      const html = rows.length ? `<h4>Abroad</h4>${rows.join('')}` : '<h4>Abroad</h4><div class="ub-living-row"><i>The world is quiet</i></div>';
      if (html !== drawn) panel.innerHTML = drawn = html;
    },
    /** What the almanac reads just now, as words. */
    get almanac() { return panel.textContent ?? ''; },
    dispose() { style.remove(); },
  };
  return voice;
}
