// Where two travellers meet: the address of the relay in server/, and the names of rooms.

// The relay's address once it has been put on Cloudflare (`npm run deploy` in server/ prints it),
// as wss://<name>.<account>.workers.dev. While this is empty the live site has nowhere to meet,
// and the invitation key says so.
const DEPLOYED = '';

const HERE = new Set(['127.0.0.1', 'localhost', '[::1]']);

// ?server= names another relay; a page served from this machine uses the one run by `npm run dev`
// in server/.
export function meetingPlace(params, at = location) {
  const given = params.get('server');
  if (given) return given.replace(/\/+$/, '');
  return HERE.has(at.hostname) ? 'ws://127.0.0.1:8787' : DEPLOYED;
}

// Eighty bits from the system's own dice: the link is the only key to a room.
export function roomName() {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => letters[b & 31]).join('');
}

export const validRoom = (name) => /^[a-z0-9]{13,32}$/.test(name || '');

// The address to send a friend: this page, in this room, by the same relay.
export function inviteLink(room, params, at = location) {
  const q = new URLSearchParams({ room });
  if (params.get('server')) q.set('server', params.get('server'));
  return `${at.origin}${at.pathname}?${q}`;
}
