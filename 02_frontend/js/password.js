// The password never leaves the browser. It is turned into a key here, slowly on purpose, and the server only sees the key.
// Stored passwords only work while this stays exactly the same.
const enc = new TextEncoder(), ROUNDS = 600000;
export async function keyOf(login, password) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('ward-roster:' + login.trim().toLowerCase()), iterations: ROUNDS }, base, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// A first password that is easy to read out: no l, 1, o or 0
export function newPassword() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(16));
  return [...r].map((x, i) => (i && i % 4 === 0 ? '-' : '') + abc[x % 32]).join('');
}
