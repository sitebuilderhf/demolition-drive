import * as THREE from 'three';
// Values every shader in the scene reads: sun, air, weather, lamps.
export const SKY_AZ = Math.atan2(-0.62, 0.8);
export const SUN = new THREE.Vector3(Math.cos(SKY_AZ) * 0.84, 0.54, Math.sin(SKY_AZ) * 0.84).normalize(); // moved by sky.js
const white = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); white.needsUpdate = true;
// Soft noise is made of random values at the corners of a grid. Working them out takes four hashes, and asphalt alone asks for noise forty times per pixel,
// so the four corner values of every cell are kept in a small picture (repeats after 256 cells).
const TVN = (() => {
  const f = Math.fround, A = f(123.34), B = f(456.21), S = f(45.32), fr = (x) => f(x - Math.floor(x)), wr = (i) => ((i + 128) & 255) - 128, h = (x, y) => { let a = fr(f(x * A)), b = fr(f(y * B)); const d = f(f(a * f(a + S)) + f(b * f(b + S))); a = f(a + d); b = f(b + d); return fr(f(a * b)) * 255 + 0.5; };
  const d = new Uint8Array(65536 * 8), g = new Uint8Array(65536); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) g[j * 256 + i] = Math.min(255, h(wr(i), wr(j))); for (let j = 0, o = 0; j < 256; j++) for (let i = 0; i < 256; i++) for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) d[o++] = g[((j + q) & 255) * 256 + ((i + p) & 255)];
  // Rows 256 to 511: how thick the clouds are over 16 x 16 of those cells, one value every 10 m, so their shadow costs a single look-up. It repeats without a seam.
  const at = (x, y, n, o) => { const i = Math.floor(x), j = Math.floor(y), e = (t) => t * t * (3 - 2 * t), u = e(x - i), v = e(y - j), G = (a, b) => g[(((j + b) % n) + o) * 256 + ((i + a) % n) + o] / 255; return (G(0, 0) * (1 - u) + G(1, 0) * u) * (1 - v) + (G(0, 1) * (1 - u) + G(1, 1) * u) * v; };
  const c = new Uint8Array(65536); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) c[j * 256 + i] = 255 * Math.min(1, Math.max(0, (at(i / 16, j / 16, 16, 40) * 0.68 + at(i / 16 * 2.6875, j / 16 * 2.6875, 43, 100) * 0.32 - 0.42) / 0.4));
  for (let j = 0, o = 262144; j < 256; j++) for (let i = 0; i < 256; i++) for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) d[o++] = c[((j + q) & 255) * 256 + ((i + p) & 255)];
  const t = new THREE.DataTexture(d, 256, 512); t.needsUpdate = true; return t;
})();
export const NOISE = `
#ifndef VNT
#define VNT
uniform highp sampler2D tVN;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); vec4 g = texelFetch( tVN, ivec2( i ) & 255, 0 ); vec2 m = mix( g.xz, g.yw, f.x ); return mix( m.x, m.y, f.y ); }
float fbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 4; i++ ) { s += a * vn( p ); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
#endif
`;
export const shared = { tVN: { value: TVN },  uTime: { value: 0 }, uSun: { value: SUN }, uSunCol: { value: new THREE.Color(1.0, 0.84, 0.64) }, uFogCol: { value: new THREE.Color(0.52, 0.62, 0.74) }, uCar: { value: new THREE.Vector3() }, uCut: { value: 0 }, uCamP: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Color(0.42, 0.5, 0.62) }, uHaze: { value: 1 }, uNight: { value: 0 }, uRain: { value: 0 }, uShCl: { value: 0 }, uWind: { value: 0 }, tLamp: { value: white }, tGrid: { value: null }, uBeam: { value: null }, uTailK: { value: 0 }, uHeadP: { value: new THREE.Vector3() }, uHeadD: { value: new THREE.Vector3(0, 0, 1) }, uHeadK: { value: 0 }, uFire: { value: new THREE.Vector4(0, -99, 0, 0) } };
