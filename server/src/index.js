// A room is two travellers in one world. This passes what each says to the other and remembers
// which world the room is: its seed and the place it wakes. It keeps no positions and runs no
// world; each traveller's own game does that (src/net/coop.js). The link is the only key.
import { DurableObject } from 'cloudflare:workers';

const SEATS = 2;
const LARGEST = 64 * 1024;        // bytes in one frame; a full roster of animals is about a quarter of this
const ROOM = /^\/room\/([a-z0-9]{13,32})$/;

function allowed(origin, env) {
  if (!origin) return true;       // not a browser page: a check script, or curl
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin)) return true;
  return String(env.ORIGINS || '').split(',').map((o) => o.trim()).includes(origin);
}

// The world a room is: a seed, the place it wakes, and the hour it was opened at. Null for
// anything else: what is kept here is kept for good, and told to everyone who comes after.
// src/net/config.js judges what it is told the same way.
function worldOf(m) {
  const s = m?.spawn;
  if (!s || ![m.seed, m.hours, s.x, s.y, s.z, s.yaw].every(Number.isFinite)) return null;
  return { seed: m.seed, hours: m.hours, spawn: { x: s.x, y: s.y, z: s.z, yaw: s.yaw } };
}

export default {
  async fetch(request, env) {
    const room = ROOM.exec(new URL(request.url).pathname);
    if (!room) return new Response('Fernweh rooms\n', { status: 404 });
    if (request.method !== 'GET' || request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket\n', { status: 426 });
    if (!allowed(request.headers.get('Origin'), env)) return new Response('Not from here\n', { status: 403 });
    return env.ROOMS.getByName(room[1]).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS world (id INTEGER PRIMARY KEY CHECK (id = 1), meta TEXT NOT NULL)');
  }

  // Who is here, read from the sockets themselves: this object may have slept since they joined.
  seated(except = null) {
    const out = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const who = ws.deserializeAttachment();
      if (who) out.push({ ws, ...who });
    }
    return out;
  }

  meta() {
    const row = this.ctx.storage.sql.exec('SELECT meta FROM world WHERE id = 1').toArray()[0];
    return row ? JSON.parse(row.meta) : null;
  }

  async fetch() {
    const here = this.seated();
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    if (here.length >= SEATS) {
      server.send(JSON.stringify({ t: 'full' }));
      server.close(4001, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }
    // The lowest free seat, and a place in the order of arrival: whoever has been here longest
    // keeps the sky and wins a contested piece of land.
    let seat = 0;
    while (here.some((p) => p.seat === seat)) seat++;
    const order = 1 + Math.max(0, ...here.map((p) => p.order));
    server.serializeAttachment({ seat, order });
    server.send(JSON.stringify({ t: 'welcome', seat, order, meta: this.meta(), peers: here.map((p) => ({ seat: p.seat, order: p.order })) }));
    for (const p of here) p.ws.send(JSON.stringify({ t: 'join', seat, order }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    const me = ws.deserializeAttachment();
    if (!me) return;
    if (typeof message === 'string') {
      // The only thing said in words: which world this room is. The first telling stands.
      if (message.length > 2048) return;
      let said;
      try { said = JSON.parse(message); } catch { return; }
      const world = said?.t === 'meta' ? worldOf(said.meta) : null;
      if (!world || this.meta()) return;
      this.ctx.storage.sql.exec('INSERT OR IGNORE INTO world (id, meta) VALUES (1, ?)', JSON.stringify(world));
      const told = JSON.stringify({ t: 'meta', meta: this.meta() });
      for (const p of this.seated()) p.ws.send(told);
      return;
    }
    if (message.byteLength < 2 || message.byteLength > LARGEST) return;
    // Everything else is passed on as it came, marked with the seat it came from.
    new Uint8Array(message)[1] = me.seat;
    for (const p of this.seated(ws)) {
      try { p.ws.send(message); } catch { /* that one is on its way out */ }
    }
  }

  gone(ws) {
    const me = ws.deserializeAttachment();
    if (!me) return;
    ws.serializeAttachment(null);
    const told = JSON.stringify({ t: 'leave', seat: me.seat });
    for (const p of this.seated(ws)) {
      try { p.ws.send(told); } catch { /* also leaving */ }
    }
  }

  webSocketClose(ws) { this.gone(ws); }
  webSocketError(ws) { this.gone(ws); }
}
