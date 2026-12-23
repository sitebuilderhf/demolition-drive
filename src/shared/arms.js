// What the launcher can fire. The physics and the display read the same table. R: blast radius in metres, v: speed in m/s.
// flat: flies straight, without dropping. tint: colour of the round and its trail. ammo: must be earned, see Powers in sim/powers.js.
export const ROUNDS = [
  { id: 'he', name: 'Grenade', note: 'Goes off on impact', R: 6, v: 82, load: 0.62 },
  { id: 'bunker', name: 'Bunker buster', note: 'Punches in, then blows up inside', R: 9.4, v: 74, load: 1.7 },
  { id: 'cluster', name: 'Cluster', note: 'Splits into eight more', R: 3.6, v: 76, load: 1.4 },
  { id: 'charge', name: 'Charges', note: 'Stick them anywhere, then press G', R: 7, v: 46, load: 0.26, max: 16 },
  { id: 'rocket', name: 'Rocket', note: 'Flies dead straight and hits harder', R: 8, v: 130, load: 1.05, flat: 1, tint: [1, 0.62, 0.3] },
  { id: 'vortex', name: 'Vortex', note: 'Pulls everything in, then lets go', R: 7.8, v: 62, load: 2.6, tint: [0.45, 0.35, 1] },
  { id: 'quake', name: 'Quake', note: 'Shakes the columns of every building nearby', R: 3.4, v: 54, load: 3.4, tint: [0.35, 0.9, 0.55] },
  { id: 'nuke', name: 'Big one', note: 'Earned with damage. Stand well back', R: 15, v: 58, load: 4, ammo: 1, tint: [1, 0.85, 0.2] },
];
export const CHARGE = 3, NUKE = 7;
export const BOMBLET = 20, BOMB = 21, METEOR = 22, STUCK = 40; // other things that fly; STUCK is added to a charge that has landed
export const STRIKE_WAIT = 18, METEOR_WAIT = 32; // seconds between calls
export const NUKE_AT = 1.5e6; // damage that earns one Big one
