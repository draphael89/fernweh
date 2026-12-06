# The meeting place

Two travellers in one Fernweh world find each other here. It is a relay and nothing else: a
Cloudflare Worker (`src/index.js`) that hands each room to one Durable Object, which seats two
travellers, remembers which world the room is (its seed, where it wakes and the hour it was
opened; the first whole telling is kept, and half a one is refused), and passes every message
from one to the other. It runs no game, keeps no timers, and
sleeps whenever nobody is talking. The game's side of it is `src/net/` in the project above.

## On this machine

```bash
npm install
```

```bash
npm run dev
```

That serves it at `ws://127.0.0.1:8787`, which is where a game served from this machine
(`npm run play` in the project above) looks for it. Press L in the game and open the link in a
second window beside the first (a tab you cannot see stands still, and the other game takes it
for gone). `npm run check:coop`, from the project above, starts its own copy on a free port.

## For the live site

This needs a Cloudflare account (the free plan covers it: Durable Objects with SQLite storage
are on it).

1. Sign in, once:

   ```bash
   npx wrangler login
   ```

2. Put it up. This prints its address, `https://fernweh-rooms.<your account>.workers.dev`:

   ```bash
   npm run deploy
   ```

3. Write that address, with `wss://` in place of `https://`, into `DEPLOYED` at the top of
   `src/net/config.js` in the project above, and publish the game as usual.

Only pages from the addresses in `ORIGINS` (`wrangler.jsonc`) and from this machine may open a
room. If the game is ever served from somewhere other than `https://draphael89.github.io`, add
that origin there, separated by a comma, and deploy again.

## What it costs

A room is one Durable Object. Each traveller sends fifteen small messages a second while
someone else is in the room, and none when alone, so two flying together send 108,000 messages
an hour and keep the room awake for that hour.

Cloudflare's pricing page (as read on 6 December 2026) gives the free plan 100,000 Durable
Object requests and 13,000 GB-seconds of duration a day, both starting again at midnight UTC;
past either, rooms fail until then.

- Requests. Twenty incoming WebSocket messages are billed as one request, but the page calls
  that ratio "billing-only" and does not say whether the free plan's daily count uses it. If it
  does, an hour for two is about 5,400 requests and the free plan holds some eighteen hours of
  play a day. If it does not, it holds about fifty-five minutes. This has not been tried: look
  at the Durable Objects numbers in the Cloudflare dashboard after a first session. On the paid
  plan ($5 a month) the ratio does apply, and the million requests a month it includes are
  about 185 hours for two.
- Duration. An awake room is counted at 128 MB, which is 461 GB-seconds for an hour of play:
  about 28 room-hours a day on the free plan. A room with one traveller or none sleeps and
  costs nothing.
- Storage is one row for each room.

## What it will and will not do

- `GET /room/<name>` with a WebSocket upgrade joins a room. The name is 13 to 32 lower-case
  letters and digits; the game makes one with 80 random bits, and the link is the only key.
- A third traveller is told the room is full and the socket is closed with code 4001.
- The first `{"t":"meta"}` a room receives is kept for good and later ones are ignored, so a
  reloaded link opens the same world.
- Binary messages up to 64 KB are passed on with the sender's seat written into the second
  byte, so nobody can speak as somebody else. Nothing else about them is read.
