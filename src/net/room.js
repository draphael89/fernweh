// One seat in a room on the relay (server/src/index.js). The relay says who else is here and
// which world the room is; everything the travellers tell each other passes through as frames
// this file never looks inside.

const WAIT = 5000;

export function joinRoom(base, name, { wait = WAIT } = {}) {
  const room = {
    name, seat: -1, order: 0, meta: null, open: false, full: false,
    peers: new Map(),            // seat -> { order }
    onJoin: null, onLeave: null, onFrame: null, onLost: null, onBack: null,
    send(buffer) {
      if (room.open && socket.readyState === 1 && socket.bufferedAmount < 262144) socket.send(buffer);
    },
    // Tells the room which world it is. Only the first telling is kept.
    found(meta) {
      if (room.open && !room.meta) socket.send(JSON.stringify({ t: 'meta', meta }));
    },
    // Resolves with the room's world once somebody has told it, or null if nobody does.
    world(within = 3000) {
      if (room.meta) return Promise.resolve(room.meta);
      return new Promise((resolve) => {
        const timer = setTimeout(() => { told = null; resolve(null); }, within);
        told = (meta) => { clearTimeout(timer); resolve(meta); };
      });
    },
    close() {
      closing = true;
      room.open = false;
      left++;
      // Its closing is this seat's own doing: nothing is to be made of it when it comes.
      const ws = socket;
      socket = null;
      try { ws?.close(1000); } catch { /* already shut */ }
    },
    // Takes a seat again: after close() (a page put away, and brought back as it was), or when
    // every try to mend a dropped line has been spent. Resolves with whether there is a seat.
    reopen() {
      if (room.open) return Promise.resolve(true);
      if (!closing) {
        // The line dropped by itself and is being tried already; if the tries ran out, begin again.
        if (tries >= 6) { tries = 0; retry(); }
        return Promise.resolve(false);
      }
      closing = false;
      tries = 0;
      const attempt = (more) => connect().then(() => { room.onBack?.(); return true; }, (e) => {
        if (e.message === 'left') return false;
        // The seat this one left may not have been cleared away yet: a moment, and again.
        if (e.message === 'full' && more > 0) return new Promise((r) => setTimeout(r, 400)).then(() => (closing ? false : attempt(more - 1)));
        room.onLost?.();
        if (e.message !== 'full') retry();
        return false;
      });
      return attempt(4);
    },
  };
  // left: how many times this seat has been given up. A way in that was being opened before the
  // last of them is not taken when it answers.
  let socket = null, told = null, closing = false, tries = 0, left = 0;

  function connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${base}/room/${name}`);
      ws.binaryType = 'arraybuffer';
      const begun = left;
      let settled = false;
      const timer = setTimeout(() => fail(new Error('no answer')), wait);
      const fail = (e) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { ws.close(); } catch { /* never opened */ }
        reject(e);
      };
      ws.onerror = () => fail(new Error('could not reach the meeting place'));
      ws.onmessage = (m) => {
        if (typeof m.data !== 'string') return room.onFrame?.(m.data);
        let said;
        try { said = JSON.parse(m.data); } catch { return; }
        if (said.t === 'welcome') {
          if (begun !== left) return fail(new Error('left'));
          socket = ws;
          Object.assign(room, { seat: said.seat, order: said.order, meta: said.meta ?? room.meta, open: true });
          const before = [...room.peers.keys()];
          room.peers.clear();
          for (const s of before) room.onLeave?.(s);
          for (const p of said.peers) {
            room.peers.set(p.seat, { order: p.order });
            room.onJoin?.(p.seat, p.order);
          }
          settled = true;
          clearTimeout(timer);
          resolve(room);
        } else if (said.t === 'full') {
          room.full = true;
          fail(new Error('full'));
        } else if (said.t === 'join') {
          room.peers.set(said.seat, { order: said.order });
          room.onJoin?.(said.seat, said.order);
        } else if (said.t === 'leave') {
          if (room.peers.delete(said.seat)) room.onLeave?.(said.seat);
        } else if (said.t === 'meta') {
          room.meta = said.meta;
          told?.(said.meta);
        }
      };
      ws.onclose = () => {
        if (!settled) return fail(new Error('closed'));
        if (ws !== socket) return;
        room.open = false;
        if (closing) return;
        // The line dropped. Everyone is gone as far as this seat can tell, until it is back.
        for (const s of [...room.peers.keys()]) { room.peers.delete(s); room.onLeave?.(s); }
        room.onLost?.();
        retry();
      };
    });
  }

  function retry() {
    if (closing || tries >= 6) return;
    const begun = left;
    setTimeout(() => {
      // Given up since, and perhaps taken again by reopen(): that is no longer this try's to mend.
      if (closing || begun !== left) return;
      connect().then(() => { tries = 0; room.onBack?.(); }, (e) => { if (e.message !== 'full' && e.message !== 'left') retry(); });
    }, Math.min(8000, 800 * 2 ** tries++));
  }

  return connect();
}
