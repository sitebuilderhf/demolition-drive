// Shared constants: everything here is used by both the physics worker and the renderer.
export const K = { WALL: 0, SLAB: 1, COL: 2, GLASS: 3, PART: 4, FURN: 5, ROOFTOP: 6 };
export const M = {
  BRICK_RED: 0, BRICK_BROWN: 1, BRICK_PALE: 2, PANEL: 3, CONCRETE: 4, RUBBLE: 5, PLASTER: 6, WOOD: 7,
  CARPET: 8, TILE: 9, CEILING: 10, ROOF: 11, STONE: 12, METAL: 13, STUCCO: 14, FLAT: 15,
};
export const KDENS = [620, 760, 900, 30, 200, 110, 160];       // game density, kg/m3 (hollow-section equivalents)
export const KTOUGH = [15000, 40000, 52000, 120, 2200, 350, 2500]; // energy (J) to knock a piece loose
export const KSPAN = [4.4, 5.6, 5.0, 3.5, 4.0, 4.5, 6.0];      // how far a piece may cantilever before it drops (m)
export const BASE_Y = 0.15;

export const MAP = { pitch: 74, road: 15, n: 4, walk: 4.2, edge: 13 };
MAP.half = (MAP.n * MAP.pitch) / 2;           // centre line of the outermost road
MAP.island = MAP.half + MAP.road / 2 + MAP.edge; // half extent of the island
export const blockCenter = (i) => -MAP.half + MAP.pitch * (i + 0.5);
export const BLOCK_HALF = (MAP.pitch - MAP.road) / 2;
export const WATER_Y = -3.2;
// The stone quay outside the sea wall, south (side 0, +z) and east (side 1, +x): height of its top, width, and from where to where it runs.
export const QUAY = { y: -1.25, w: 7, sides: [[-118, 140], [-78, 108]] };

// axis frames: U (along), V (up in the face), W (outward)
export const AX = [
  { U: [1, 0, 0], V: [0, 1, 0], W: [0, 0, 1] },
  { U: [0, 0, -1], V: [0, 1, 0], W: [1, 0, 0] },
  { U: [-1, 0, 0], V: [0, 1, 0], W: [0, 0, -1] },
  { U: [0, 0, 1], V: [0, 1, 0], W: [-1, 0, 0] },
  { U: [1, 0, 0], V: [0, 0, -1], W: [0, 1, 0] },
];
// Street objects: half extents, mass, energy to knock loose (0 = already loose), collider centre height
export const PROPS = {
  lamp:     { h: [0.1, 3.6, 0.1], mass: 130, tough: 2600 },
  tree:     { h: [0.17, 2.6, 0.17], mass: 260, tough: 9000 },
  hydrant:  { h: [0.2, 0.42, 0.2], mass: 90, tough: 1500 },
  bench:    { h: [0.95, 0.42, 0.35], mass: 60, tough: 300 },
  bin:      { h: [0.3, 0.5, 0.3], mass: 25, tough: 120 },
  cone:     { h: [0.18, 0.36, 0.18], mass: 4, tough: 0 },
  barrier:  { h: [1.0, 0.42, 0.28], mass: 420, tough: 0 },
  barrel:   { h: [0.3, 0.44, 0.3], mass: 60, tough: 0, boom: 7 },
  crate:    { h: [0.5, 0.5, 0.5], mass: 45, tough: 0 },
  sedan:    { h: [0.93, 0.62, 2.28], mass: 950, tough: 0, car: 1 },
  suv:      { h: [0.98, 0.82, 2.35], mass: 1150, tough: 0, car: 1 },
  van:      { h: [1.05, 1.15, 2.75], mass: 1400, tough: 0, car: 1 },
  truck:    { h: [1.25, 1.6, 4.0], mass: 2600, tough: 0, car: 1 },
  tanker:   { h: [1.25, 1.55, 4.6], mass: 3200, tough: 0, car: 1, boom: 17 },
  bus:      { h: [1.28, 1.5, 5.8], mass: 3600, tough: 0, car: 1 },
  pump:     { h: [0.45, 0.95, 0.35], mass: 160, tough: 2500, boom: 11 },
  signal:   { h: [0.11, 2.9, 0.11], mass: 150, tough: 2600 },
  container:{ h: [1.22, 1.3, 3.05], mass: 1500, tough: 0 },
};
export const PROP_NAMES = Object.keys(PROPS);

// How each car drives. torque: engine, grip: tyres, ram: how easily it goes through walls, nitro: push, tank: how slowly the bottle empties.
export const HANDLING = {
  vette:   { torque: 1050, grip: 1.0,  ram: 1.0,  nitro: 1.0,  tank: 1.0 },
  porsche: { torque: 980,  grip: 1.14, ram: 0.92, nitro: 0.95, tank: 1.25 },
  kenmeri: { torque: 1120, grip: 0.88, ram: 1.35, nitro: 0.95, tank: 1.0 },
  concept: { torque: 1300, grip: 1.06, ram: 0.85, nitro: 1.2,  tank: 0.85 },
};
