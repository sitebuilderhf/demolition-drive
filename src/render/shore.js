import * as THREE from 'three';
import { MAP, WATER_Y, QUAY } from '../shared/defs.js';
import { mulberry } from '../shared/util.js';
import { shared, NOISE, AIR } from './engine.js';
import { Skyline, sectors } from './skyline.js';
// The water's edge just outside the sea wall: a stone quay with trees and lamps on the south and east, a marina on the west, rocks on the north. Then boats, a helicopter, a plane and gulls.
// The quay is solid (see QUAY in defs.js); the rest is only drawn.
const I = MAP.island, TAU = Math.PI * 2, W = WATER_Y, F = { PLAIN: 0, STONE: 1, PLANK: 2, GLOSS: 3, LAMP: 4, LEAF: 5, ROCK: 6, DECK: 7 };
/** Real trees on the quay: x, y, z, seed. props.js plants them next to the street trees. */
export const QUAY_TREES = QUAY.sides.flatMap(([a0, a1], s) => { const r = mulberry(61 + s), o = []; for (let a = a0 + 8; a < a1 - 5; a += r.range(12, 17)) o.push([...(s ? [I + 3.1, QUAY.y, a] : [a, QUAY.y, I + 3.1]), r.int(0, 99999)]); return o; });
const M4 = THREE.Matrix4, E = new THREE.Euler(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
const mat4 = (x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new M4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
const BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 8), BALL = new THREE.IcosahedronGeometry(1, 1);
class Kit { // coloured primitives baked into one geometry
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; }
  add(g, m, col, flag = 0) { const q = g.index ? g.toNonIndexed() : g, a = q.attributes.position, b = q.attributes.normal, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m); this.p.push(v.x, v.y, v.z); v.fromBufferAttribute(b, i).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); this.c.push(...col); this.f.push(flag); } return this; }
  box(x, y, z, w, h, d, col, flag = 0, ry = 0, rx = 0, rz = 0) { return this.add(BOX, mat4(x, y, z, ry, rx, rz, w, h, d), col, flag); }
  rod(a, b, r, col, flag = 0) { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); return this.add(CYL, new M4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(r, L, r)), col, flag); }
  put(k, m) { const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m); for (let i = 0; i < k.f.length; i++) { v.fromArray(k.p, i * 3).applyMatrix4(m); this.p.push(v.x, v.y, v.z); v.fromArray(k.n, i * 3).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); this.c.push(k.c[i * 3], k.c[i * 3 + 1], k.c[i * 3 + 2]); this.f.push(k.f[i]); } return this; }
  tris(pts, col, flag = 0) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); g.computeVertexNormals(); return this.add(g, new M4(), col, flag); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(this.f, 1)); return g; }
}
const WHITE = [0.8, 0.79, 0.76], TINT = [0.012, 0.016, 0.022], TEAK = [0.37, 0.27, 0.18], GREY = [0.3, 0.31, 0.33];
/** A hull lofted through sections, bow at +z. */
function hull(k, L, w, h, draft, col, stripe) {
  const n = 16, sec = []; for (let i = 0; i <= n; i++) { const t = i / n, b = t < 0.45 ? 1 : Math.pow(1 - Math.pow((t - 0.45) / 0.55, 2.1), 0.75), z = -L / 2 + L * t, deck = h * (0.82 + 0.45 * Math.pow(t, 2.2)), rake = Math.pow(t, 5) * L * 0.06; sec.push([[w * b, deck, z + rake], [w * b * 0.97, deck * 0.62, z + rake * 0.7], [w * b * (0.8 - 0.25 * t), 0.05, z], [0.001, -draft * (1 - 0.6 * t * t), z]]); }
  const T = [[], [], []], D = []; for (let i = 0; i < n; i++) for (const e of [1, -1]) { const A = sec[i].map((p) => [p[0] * e, p[1], p[2]]), B = sec[i + 1].map((p) => [p[0] * e, p[1], p[2]]); for (let j = 0; j < 3; j++) e > 0 ? T[j].push(A[j], A[j + 1], B[j + 1], A[j], B[j + 1], B[j]) : T[j].push(A[j], B[j + 1], A[j + 1], A[j], B[j], B[j + 1]); const a = [0, A[0][1] - 0.02, A[0][2]], b = [0, B[0][1] - 0.02, B[0][2]]; e > 0 ? D.push(a, B[0], A[0], a, b, B[0]) : D.push(a, A[0], B[0], a, B[0], b); }
  const s = sec[0]; T[1].push(s[0], [-s[0][0], s[0][1], s[0][2]], s[2], [-s[0][0], s[0][1], s[0][2]], [-s[2][0], s[2][1], s[2][2]], s[2]); k.tris(T[0], col, F.GLOSS); k.tris(T[1], stripe || col, F.GLOSS); k.tris(T[2], [0.1, 0.12, 0.16], F.GLOSS); k.tris(D, L > 10 ? TEAK : WHITE, L > 10 ? F.DECK : F.PLAIN); for (let i = k.n.length - D.length * 3; i < k.n.length; i += 3) { k.n[i] = k.n[i + 2] = 0; k.n[i + 1] = 1; }
}
/** Cabin with slanted ends: z0..z1 at the bottom, slope a at the front and b at the back. */
function cabin(k, z0, z1, w, y, h, a, b, col, flag = F.GLOSS) { const v = [[-w, y, z0], [w, y, z0], [w, y, z1], [-w, y, z1], [-w * 0.88, y + h, z0 + b], [w * 0.88, y + h, z0 + b], [w * 0.88, y + h, z1 - a], [-w * 0.88, y + h, z1 - a]], q = (i, j, m, n) => [v[i], v[j], v[m], v[i], v[m], v[n]]; k.tris([...q(1, 0, 4, 5), ...q(2, 1, 5, 6), ...q(3, 2, 6, 7), ...q(0, 3, 7, 4), ...q(4, 7, 6, 5)], col, flag); }
const STEEL = [0.7, 0.7, 0.72], MAST = [0.6, 0.6, 0.62];
const KINDS = {
  yacht() {
    const k = new Kit(); hull(k, 21, 2.7, 2.2, 1, WHITE, [0.7, 0.7, 0.69]); for (const e of [-1, 1]) k.box(e * 2.62, 1.25, -1.5, 0.06, 0.42, 7, TINT, F.GLOSS);
    cabin(k, -6.5, 5.6, 2.2, 2, 0.5, 0.4, 0.2, WHITE); cabin(k, -6, 5.3, 2.12, 2.5, 1.05, 2.4, 0.3, TINT); cabin(k, -8, 3.4, 2.4, 3.5, 0.24, 0.8, 0, WHITE); cabin(k, -5, 2.2, 1.7, 3.74, 0.8, 1.3, 0.4, [0.05, 0.055, 0.065]); cabin(k, -6, 1, 1.9, 4.9, 0.16, 0.5, 0, WHITE);
    for (const x of [-1.6, 1.6]) for (const z of [-5.4, 0]) k.rod([x, 3.7, z], [x, 5, z], 0.05, WHITE); k.rod([0, 5, -3], [0, 7, -3.6], 0.06, WHITE); k.add(BALL, mat4(0, 6, -3.2, 0, 0, 0, 0.4), WHITE, F.GLOSS);
    for (const e of [-1, 1]) { k.rod([e * 2.5, 2.8, 3], [e * 1.1, 3.3, 10.2], 0.025, STEEL, F.GLOSS); for (let i = 0; i < 5; i++) { const t = i / 4; k.rod([e * (2.55 - 1.4 * t), 2.1 + t * 0.4, 3 + 7 * t], [e * (2.5 - 1.4 * t), 2.8 + t * 0.5, 3 + 7.2 * t], 0.02, STEEL, F.GLOSS); } }
    k.box(0, 0.45, -11.2, 4.2, 0.12, 1.6, TEAK, F.PLANK); k.box(0, 2.6, -8.6, 2.6, 0.5, 0.8, [0.72, 0.68, 0.6]); k.box(0, 3.4, -5.9, 1.6, 0.16, 0.05, [1, 0.8, 0.55], F.LAMP); return k;
  },
  cruiser() { const k = new Kit(); hull(k, 13, 1.95, 1.6, 0.7, [0.03, 0.04, 0.07], [0.025, 0.035, 0.06]); cabin(k, -3.6, 4, 1.6, 1.5, 0.35, 0.3, 0, WHITE); cabin(k, -2.6, 3.4, 1.5, 1.85, 0.72, 2.1, 0.2, TINT); cabin(k, -4, 1.4, 1.55, 2.57, 0.14, 0.4, 0, WHITE); k.box(0, 1.8, -5, 2.6, 0.5, 0.8, [0.7, 0.3, 0.16]); k.box(0, 0.35, -7, 2.8, 0.1, 1.1, TEAK, F.PLANK); k.rod([0, 2.7, -2], [0, 3.8, -2.4], 0.04, WHITE); return k; },
  speed() { const k = new Kit(), seat = [0.7, 0.64, 0.52]; hull(k, 8.4, 1.25, 1.05, 0.45, WHITE, [0.05, 0.07, 0.12]); cabin(k, -0.4, 1.5, 1.0, 1.02, 0.55, 1.1, 0.1, TINT); k.box(0, 1.15, -1.4, 1.9, 0.4, 0.6, seat); k.box(0, 1.15, -2.8, 1.9, 0.4, 0.6, seat); for (const x of [-0.45, 0.45]) k.box(x, 1.0, -4.4, 0.4, 1.0, 0.5, [0.03, 0.03, 0.035], F.GLOSS); k.box(0.4, 1.75, -0.8, 0.42, 0.62, 0.28, [0.12, 0.14, 0.18]); k.add(BALL, mat4(0.4, 2.2, -0.8, 0, 0, 0, 0.15), [0.42, 0.26, 0.18]); return k; },
  sail() {
    const k = new Kit(); hull(k, 12, 1.7, 1.25, 0.8, WHITE, [0.02, 0.05, 0.16]); cabin(k, -2.6, 2.6, 1.0, 1.15, 0.5, 0.9, 0.2, WHITE); k.rod([0, 1, 1.2], [0, 16.5, 1.2], 0.09, MAST); k.rod([0, 2.2, 1.2], [0.9, 2.2, -4.6], 0.07, MAST);
    const m = 8, A = [], f = (t) => { const y = 2.4 + 13.6 * t, z = 1.1 - 5.7 * (1 - t); return [[0, y, 1.1], [0.5 * Math.sin(t * 3.14) + 0.55, y, (1.1 + z) / 2], [0.9 * (1 - t), y, z]]; }; for (let i = 0; i < m; i++) { const a = f(i / m), b = f((i + 1) / m); for (const j of [0, 1]) A.push(a[j], a[j + 1], b[j + 1], a[j], b[j + 1], b[j]); } k.tris(A, [0.84, 0.82, 0.77]); k.tris([[0, 14.5, 1.4], [0.7, 2, 1.7], [0, 1.7, 6.2]], [0.82, 0.8, 0.76]); return k;
  },
  moored() { const k = new Kit(); hull(k, 12, 1.7, 1.25, 0.8, [0.03, 0.07, 0.2], [0.028, 0.06, 0.18]); cabin(k, -2.6, 2.6, 1.0, 1.15, 0.5, 0.9, 0.2, WHITE); k.rod([0, 1, 1.2], [0, 16.5, 1.2], 0.09, MAST); k.rod([0, 2.3, 1.2], [0, 2.3, -4.6], 0.2, [0.05, 0.12, 0.3]); k.rod([0, 16.3, 1.2], [0, 1.4, 6.4], 0.018, GREY); k.rod([0, 16.3, 1.2], [0, 1.2, -5.8], 0.018, GREY); return k; },
};
export class Shore {
  constructor(engine) { this.e = engine; this.sky = new Skyline(engine); this.mat = this.material(); this.statics(); this.fleet(); this.air(); }
  material() {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), lo = (d) => (W + d).toFixed(2);
    return this.e.setup(m, 'shore', (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aF; varying float vF; varying vec2 vDk; uniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = aF; vDk = position.xz; if ( aF > 4.5 && aF < 5.5 ) { float t = uTime * 1.5 + position.x * 0.35 + position.z * 0.3; transformed += vec3( 0.13, 0.05, 0.1 ) * sin( t ) + 0.035 * sin( t * 3.7 + position.y * 3.0 ); }');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uTime; varying float vF; varying vec2 vDk; ${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
        int sf = int( vF + 0.5 ); float rgh = 0.78; vec3 sp = vFogW;
        if ( sf == 1 ) { // cut stone: slabs on top, big courses with a weed line on the face
          vec3 fn = abs( normalize( cross( dFdx( sp ), dFdy( sp ) ) ) ); float up = step( 0.7, fn.y ), al = fn.x > fn.z ? sp.z : sp.x; vec2 q = up > 0.5 ? vec2( sp.x, sp.z ) / 0.9 : vec2( al / 1.9, sp.y / 0.62 ); q.x += 0.5 * mod( floor( q.y ), 2.0 ); vec2 id = floor( q ), g = abs( fract( q ) - 0.5 ) * 2.0, w = fwidth( q ) * 2.0 + 0.001; float jn = max( smoothstep( 0.965 - w.x, 0.985 + w.x, g.x ), smoothstep( 0.95 - w.y, 0.975 + w.y, g.y ) ) * ( 1.0 - smoothstep( 0.3, 1.2, max( w.x, w.y ) ) );
          float big = fbm( sp.xz * 0.23 + sp.y ), fine = vn( ( up > 0.5 ? sp.xz : vec2( al, sp.y ) ) * 17.0 ); diffuseColor.rgb *= ( 0.84 + 0.26 * h21( id + 3.0 ) ) * ( 0.68 + 0.5 * big ) * ( 0.9 + 0.2 * fine ) * ( 1.0 - 0.55 * jn ); rgh = 0.86 - 0.12 * fine;
          float wet = 1.0 - smoothstep( ${lo(0.25)}, ${lo(1.0)}, sp.y + 0.25 * vn( vec2( al * 1.3, 1.0 ) ) ); diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.34, 0.37, 0.27 ), wet * ( 1.0 - up ) ); rgh = mix( rgh, 0.3, wet * ( 1.0 - up ) ); }
        else if ( sf == 2 ) { float a = fract( ( sp.x + sp.z ) * 2.9 ), pl = h21( vec2( floor( ( sp.x + sp.z ) * 2.9 ), 2.0 ) ); diffuseColor.rgb *= ( 0.7 + 0.5 * pl ) * smoothstep( 0.0, 0.08, min( a, 1.0 - a ) ) * ( 0.85 + 0.25 * vn( sp.xz * vec2( 9.0, 2.0 ) ) ); }
        else if ( sf == 7 ) { float q = vDk.x * 6.5, w = fwidth( q ) + 0.001, a = abs( fract( q ) - 0.5 ) * 2.0, near = 1.0 - smoothstep( 0.25, 0.9, w ), pl = h21( vec2( floor( q ), floor( vDk.y * 0.45 + h21( vec2( floor( q ), 5.0 ) ) ) ) ); diffuseColor.rgb *= mix( 0.86, ( 0.78 + 0.34 * pl ) * ( 1.0 - 0.72 * smoothstep( 0.86 - w, 0.92 + w, a ) ), near ) * ( 0.88 + 0.22 * vn( vDk * vec2( 14.0, 1.6 ) ) ); rgh = 0.6; }
        else if ( sf == 3 ) rgh = 0.16; else if ( sf == 6 ) { diffuseColor.rgb *= 0.55 + 0.8 * fbm( sp.xz * 1.3 + sp.y ); diffuseColor.rgb *= mix( vec3( 0.35, 0.4, 0.32 ), vec3( 1.0 ), smoothstep( ${lo(0.1)}, ${lo(0.9)}, sp.y ) ); }
        else if ( sf == 5 ) rgh = 0.5;`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rgh;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif ( sf == 4 ) totalEmissiveRadiance += vColor.rgb * uNight * 6.0;')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif ( sf == 5 ) { float th = max( 0.0, dot( normalize( vFogW - cameraPosition ), uSun ) ); reflectedLight.directDiffuse += diffuseColor.rgb * vec3( 1.3, 1.25, 0.35 ) * uSunCol * ( 0.18 + 0.9 * th * th ); }');
    });
  }
  statics() {
    const k = new Kit(), r = mulberry(31), post = [0.2, 0.15, 0.11], ST = [0.42, 0.4, 0.37], CAP = [0.5, 0.485, 0.45], IRN = [0.035, 0.037, 0.04], Y = QUAY.y, D = QUAY.w;
    // the quay: deck, kerb stone, bollards, ladders, tyres on the face, steps down to the water, lamps, benches and tree pits
    QUAY.sides.forEach(([a0, a1], s) => {
      const box = (a, y, d, la, h, ld, c, fl = 0) => (s ? k.box(I + d, y, a, ld, h, la, c, fl) : k.box(a, y, I + d, la, h, ld, c, fl)), rod = (a, y, d, a2, y2, d2, q, c, fl) => (s ? k.rod([I + d, y, a], [I + d2, y2, a2], q, c, fl) : k.rod([a, y, I + d], [a2, y2, I + d2], q, c, fl)), L = a1 - a0, stairs = [a0 + L * 0.24, a0 + L * 0.52, a0 + L * 0.8], clear = (a, m) => stairs.every((q) => Math.abs(q - a) > m);
      box((a0 + a1) / 2, (Y + W - 2) / 2, D / 2 - 0.15, L, Y - W + 2, D + 0.3, ST, F.STONE);
      for (let a = a0 + 1; a < a1; a += 2) if (clear(a, 3)) box(a, Y + 0.02, D - 0.22, 1.985, 0.36, 0.62, CAP.map((v) => v * r.range(0.9, 1.08)), F.STONE);
      for (const q of stairs) { for (let i = 0; i < 8; i++) box(q, Y - 0.13 - i * 0.24 - 0.6, D + 0.2 + i * 0.36, 4.4, 1.2, 0.38, CAP, F.STONE); for (const e of [-1, 1]) { rod(q + e * 2.1, Y + 0.95, D - 0.3, q + e * 2.1, Y - 0.75, D + 2.5, 0.03, IRN); for (const [d, y] of [[-0.3, Y], [1.1, Y - 0.85], [2.5, Y - 1.75]]) rod(q + e * 2.1, y, D + d, q + e * 2.1, y + 1 - (d > 0 ? 0.04 : 0.05), D + d, 0.028, IRN); } }
      for (let a = a0 + 6; a < a1 - 3; a += 9) if (clear(a, 3.4)) { rod(a, Y, D - 0.95, a, Y + 0.42, D - 0.95, 0.14, IRN); rod(a, Y + 0.42, D - 0.95, a, Y + 0.52, D - 0.95, 0.21, IRN); }
      for (let a = a0 + 3; a < a1 - 2; a += 6) if (clear(a, 3.4)) { const t = new THREE.TorusGeometry(0.34, 0.13, 6, 12); if (s) t.rotateY(Math.PI / 2); k.add(t, mat4(...(s ? [I + D + 0.13, W + 1.0, a] : [a, W + 1.0, I + D + 0.13])), [0.025, 0.025, 0.027]); }
      for (let a = a0 + 14; a < a1 - 4; a += 37) if (clear(a, 4)) { for (const e of [-0.22, 0.22]) rod(a + e, Y + 0.5, D + 0.12, a + e, W - 0.6, D + 0.12, 0.025, [0.2, 0.12, 0.08]); for (let i = 0; i < 9; i++) rod(a - 0.22, Y + 0.2 - i * 0.3, D + 0.12, a + 0.22, Y + 0.2 - i * 0.3, D + 0.12, 0.016, [0.2, 0.12, 0.08]); }
      for (let a = a0 + 11; a < a1 - 3; a += 19) { rod(a, Y, 5.1, a, Y + 0.5, 5.1, 0.1, IRN); rod(a, Y + 0.5, 5.1, a, Y + 4.3, 5.1, 0.05, IRN); box(a, Y + 4.42, 5.1, 0.3, 0.26, 0.3, [1, 0.78, 0.5], F.LAMP); box(a, Y + 4.6, 5.1, 0.42, 0.08, 0.42, IRN); }
      for (let a = a0 + 5; a < a1 - 4; a += 13) { for (let i = 0; i < 4; i++) box(a, Y + 0.46, 1.0 + i * 0.12, 1.8, 0.04, 0.1, TEAK); for (let i = 0; i < 3; i++) box(a, Y + 0.62 + i * 0.13, 0.86 - i * 0.03, 1.8, 0.1, 0.035, TEAK); for (const e of [-0.75, 0.75]) { box(a + e, Y + 0.23, 1.18, 0.06, 0.46, 0.42, IRN); box(a + e, Y + 0.6, 0.83, 0.06, 0.7, 0.05, IRN); } }
      for (const [x, , z] of QUAY_TREES) if ((s ? x : z) > I && (s ? Math.abs(z) < I : Math.abs(x) < I)) { k.box(x, Y + 0.012, z, 1.7, 0.03, 1.7, [0.1, 0.075, 0.05]); for (const e of [-1, 1]) { k.box(x + e * 0.88, Y + 0.03, z, 0.09, 0.08, 1.85, IRN); k.box(x, Y + 0.03, z + e * 0.88, 1.85, 0.08, 0.09, IRN); } }
    });
    // rocks against the wall on the north and at the ends of the quay
    const rock = (x, z, y, s) => k.add(BALL, mat4(x, y, z, r() * 6, r() * 6, r() * 6, s * r.range(0.8, 1.4), s * r.range(0.6, 1), s), [0.36, 0.33, 0.29].map((v) => v * r.range(0.75, 1.15)), F.ROCK);
    for (let i = 0; i < 230; i++) { const a = r.range(-I, I); if (Math.abs(a) < 13) continue; const d = r.range(0.6, 6.5); rock(a, -I - d, W + 1.7 - d * 0.36, r.range(0.7, 1.5)); } for (let i = 0; i < 70; i++) { const d = r.range(0.6, 5); rock(I + d, i % 2 ? r.range(-I, -86) : r.range(116, I + 4), W + 1.4 - d * 0.34, r.range(0.7, 1.4)); }
    // west: marina. Two long wooden piers with fingers, lamps and posts
    for (const z of [-52, 42]) {
      const x1 = -I - 74, wood = [0.42, 0.33, 0.24]; k.box((-I + x1) / 2, W + 1.75, z, 74, 0.16, 3.2, wood, F.PLANK); for (const e of [-1.5, 1.5]) k.box((-I + x1) / 2, W + 1.55, z + e, 74, 0.3, 0.16, [0.24, 0.18, 0.13]);
      for (let x = -I - 4; x >= x1; x -= 7) for (const e of [-1.75, 1.75]) { k.rod([x, W - 2, z + e], [x, W + 2.6, z + e], 0.17, post); k.rod([x, W + 2.6, z + e], [x, W + 2.72, z + e], 0.2, WHITE); }
      for (let x = -I - 9; x >= x1; x -= 14) { k.rod([x, W + 1.8, z - 1.4], [x, W + 5, z - 1.4], 0.05, [0.12, 0.13, 0.14]); k.box(x, W + 5.05, z - 1.2, 0.3, 0.14, 0.6, [1, 0.75, 0.45], F.LAMP); }
      for (let i = 0; i < 4; i++) { const x = -I - 16 - i * 18; for (const e of [-1, 1]) { k.box(x, W + 1.4, z + e * 9.6, 1.5, 0.14, 16, wood, F.PLANK); for (const q of [6, 12, 17]) k.rod([x + 0.85, W - 2, z + e * q], [x + 0.85, W + 2.5, z + e * q], 0.14, post); } }
      k.box(x1 + 1, W + 1.75, z, 5, 0.16, 12, wood, F.PLANK); k.box(x1 + 1, W + 3.1, z, 3, 2.4, 3, [0.33, 0.35, 0.36]); k.box(x1 + 1, W + 4.5, z, 4, 0.3, 4, WHITE);
    }
    for (const [x, z, c] of [[-262, -4, [0.05, 0.4, 0.12]], [-262, -16, [0.7, 0.05, 0.04]], [120, -240, [0.7, 0.05, 0.04]], [-60, 250, [0.05, 0.4, 0.12]]]) { k.rod([x, W - 1, z], [x, W + 1.2, z], 0.9, c); k.rod([x, W + 1.2, z], [x, W + 4, z], 0.25, c); k.box(x, W + 4.1, z, 0.4, 0.4, 0.4, c.map((v) => v * 2), F.LAMP); }
    const g = k.build(); for (const m of sectors(g, this.mat, 16, true)) { m.castShadow = m.receiveShadow = true; this.e.scene.add(m); } this.tris = g.attributes.position.count / 3;
  }
  fleet() {
    const r = mulberry(12), G = Object.fromEntries(Object.entries(KINDS).map(([n, f]) => [n, f().build()])), L = (this.boats = []), add = (t, o) => L.push({ t, ph: r() * TAU, bob: r() * 9, ...o });
    const WID = { yacht: 3.9, cruiser: 3.1, speed: 2.4, moored: 2.9 }, LEN = { yacht: 21, cruiser: 13, speed: 8.4, moored: 12 };
    for (const z of [-52, 42]) for (let i = 0; i < 4; i++) for (const e of [-1, 1]) for (const side of [-1, 1]) { if ((i === 3 && side < 0) || r.chance(0.14)) continue; const t = r.pick(['yacht', 'cruiser', 'cruiser', 'speed', 'moored', 'moored']); add(t, { x: -I - 16 - i * 18 + side * WID[t], z: z + e * (3.4 + LEN[t] / 2), yaw: r.chance(0.7) === e > 0 ? Math.PI : 0 }); }
    for (const [cx, cz, R, v, d, t, ph] of [[0, 0, 262, 17, 1, 'speed', 4.4], [10, 0, 292, 14, -1, 'speed', 1.2], [0, 20, 318, 9, 1, 'cruiser', 5.3], [0, 0, 345, 6.5, -1, 'yacht', 4.75], [60, -262, 34, 13, 1, 'speed', 0], [60, 262, 38, 14, -1, 'speed', 2], [252, 20, 30, 12, 1, 'speed', 1], [-300, -30, 40, 12, -1, 'cruiser', 3], [0, 0, 336, 7, 1, 'yacht', 1.6], [0, 0, 275, 12, -1, 'cruiser', 2.6]]) add(t, { cx, cz, R, w: v / R * d, v, d, ph, wake: 1 });
    for (const [x, z, R] of [[180, -300, 60], [-90, -300, 70], [-120, 300, 60], [310, 120, 70], [140, 330, 50], [-330, 130, 60]]) add('sail', { cx: x, cz: z, R, w: 2.6 / R * (r.chance(0.5) ? 1 : -1) });
    for (const [x, z] of [[70, 238], [-215, 118], [238, -120], [-150, -240], [205, 190]]) add(r.pick(['moored', 'cruiser', 'yacht']), { x, z, yaw: r() * TAU, swing: 1 });
    this.sets = Object.keys(G).map((n) => { const l = L.filter((b) => b.t === n), m = new THREE.InstancedMesh(G[n], this.mat, Math.max(1, l.length)); m.count = l.length; m.frustumCulled = false; m.receiveShadow = false; m.matrixAutoUpdate = false; this.e.scene.add(m); return { m, l }; });
    // wakes: a strip laid back along the circle each boat follows
    const w = L.filter((b) => b.wake), n = 48, g = new THREE.InstancedBufferGeometry(), p = [], ix = [], WK = { speed: [72, 1.15, 3.6], cruiser: [80, 1.8, 6], yacht: [95, 2.5, 10] }; for (let i = 0; i <= n; i++) for (const s of [-1, -0.33, 0.33, 1]) p.push(s, 0, i / n); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = i * 4 + j; ix.push(a, a + 1, a + 5, a, a + 5, a + 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.instanceCount = w.length; this.wp = new Float32Array(w.length * 4); w.forEach((b, i) => (b.wi = i)); this.wa = new THREE.InstancedBufferAttribute(this.wp, 4); g.setAttribute('aC', this.wa); g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(w.flatMap((b) => [b.d, ...WK[b.t]])), 4));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -20, side: THREE.DoubleSide, uniforms: shared,
      vertexShader: `attribute vec4 aC, aS; varying vec2 vU; varying vec3 vW; void main() { float s = position.z * aS.y - aS.w, w = aS.z * 1.1 + max( 0.0, s + aS.w ) * 0.15, a = aC.w - aS.x * s / aC.z; vec2 q = aC.xy + vec2( cos( a ), sin( a ) ) * ( aC.z + position.x * w ); vU = position.xz; vW = vec3( q.x, ${(W + 0.09).toFixed(2)}, q.y ); gl_Position = projectionMatrix * viewMatrix * vec4( vW, 1.0 ); }`,
      fragmentShader: `${AIR}${NOISE} uniform float uTime; varying vec2 vU; varying vec3 vW; void main() { float x = abs( vU.x ), t = vU.y, n = vn( vW.xz * 1.5 + uTime * 0.25 ) * 0.6 + vn( vW.xz * 4.3 - uTime * 0.4 ) * 0.4; float arms = smoothstep( 0.24 + 0.1 * t, 0.0, abs( x - 0.76 ) ) * ( 1.0 - t ), mid = smoothstep( mix( 0.75, 0.2, sqrt( t ) ), 0.0, x ) * pow( 1.0 - t, 0.8 ); float a = smoothstep( 0.2, 0.52, max( arms, mid * 1.3 ) * ( 0.55 + 0.75 * n ) + 0.12 * ( 1.0 - t ) ) * smoothstep( 0.0, 0.02, t ) * smoothstep( 1.0, 0.55, t ); vec3 c = vec3( 0.75, 0.8, 0.8 ) * ( uSunCol * 1.5 * max( uSun.y, 0.05 ) + uAmb ); vec3 v = normalize( vW - cameraPosition ); gl_FragColor = vec4( mix( c, airlight( v ), haze( cameraPosition, vW ) ), a * 0.95 ); }` });
    const mw = new THREE.Mesh(g, m); mw.frustumCulled = false; mw.matrixAutoUpdate = false; mw.renderOrder = 4; this.e.scene.add(mw);
  }
  air() {
    const h = new Kit(), red = [0.55, 0.05, 0.04], beacon = [1, 0.1, 0.08]; h.add(BALL, mat4(0, 0, 0.6, 0, 0, 0, 0.95, 1, 1.9), WHITE, F.GLOSS); h.add(BALL, mat4(0, 0.12, 1.25, 0, 0, 0, 0.86, 0.85, 1.4), TINT, F.GLOSS); h.box(0, 0.45, -3.6, 0.42, 0.5, 5, WHITE, F.GLOSS); h.box(0, 0.42, -2, 0.98, 0.24, 2.4, red, F.GLOSS); h.box(0, 1.1, -6, 0.12, 1.7, 0.9, red, F.GLOSS, 0, -0.4); h.box(0, 0.6, -5.5, 2.1, 0.08, 0.5, WHITE); h.rod([0, 0.8, 0], [0, 1.6, 0], 0.13, GREY);
    for (const e of [-1, 1]) { h.rod([e * 0.95, -1.35, -1.6], [e * 0.95, -1.35, 2.3], 0.05, GREY); for (const z of [-0.6, 1.2]) h.rod([e * 0.95, -1.35, z], [e * 0.6, -0.6, z], 0.04, GREY); } h.box(0, -0.98, 0.4, 0.16, 0.12, 0.16, beacon, F.LAMP);
    this.heli = new THREE.Group(); this.heli.add(new THREE.Mesh(h.build(), this.mat)); const b = new Kit(); for (let i = 0; i < 3; i++) b.box(Math.cos(i * TAU / 3) * 2.6, 1.62, Math.sin(i * TAU / 3) * 2.6, 5.2, 0.05, 0.26, [0.06, 0.06, 0.07], 0, -i * TAU / 3); this.rotor = new THREE.Mesh(b.build(), this.mat); this.heli.add(this.rotor);
    const j = new Kit(); j.add(new THREE.CapsuleGeometry(2, 30, 4, 12).rotateX(Math.PI / 2), new M4(), WHITE, F.GLOSS); for (const e of [-1, 1]) { j.tris([[e * 1.6, -0.6, 5], [e * 17, 0.6, -5], [e * 17, 0.6, -7.2], [e * 1.6, -0.6, 5], [e * 17, 0.6, -7.2], [e * 1.6, -0.6, -3]], WHITE, F.GLOSS); j.rod([e * 6, -1.6, 0], [e * 6, -1.6, 4.4], 1.05, GREY, F.GLOSS); j.tris([[e * 0.4, 1, -14], [e * 6.4, 1.4, -18], [e * 6.4, 1.4, -19.6], [e * 0.4, 1, -14], [e * 6.4, 1.4, -19.6], [e * 0.4, 1, -18]], WHITE, F.GLOSS); }
    j.tris([[0, 1.5, -12.5], [0, 8.2, -18.4], [0, 8.2, -20.4], [0, 1.5, -12.5], [0, 8.2, -20.4], [0, 1.5, -18]], [0.06, 0.12, 0.24], F.GLOSS); j.box(0, -2.2, 0, 0.4, 0.4, 0.4, beacon, F.LAMP); this.plane = new THREE.Mesh(j.build(), this.mat); for (const o of [this.heli, this.plane]) { o.traverse((q) => (q.frustumCulled = false)); this.e.scene.add(o); }
    // gulls flap in the vertex shader
    const w = (e) => [[0, 0, 0.16], [e * 0.42, 0.06, 0.12], [e * 0.42, 0.06, -0.12], [0, 0, 0.16], [e * 0.42, 0.06, -0.12], [0, 0, -0.14], [e * 0.42, 0.06, 0.12], [e * 0.95, 0, -0.16], [e * 0.42, 0.06, -0.12]].flat(), p = [...w(1), ...w(-1), -0.06, 0, 0.34, 0.06, 0, 0.34, 0, 0, -0.42, 0, 0.09, 0.2, 0, -0.07, 0.2, 0, 0, -0.4], N = 22, R = new Float32Array(N * 4), r = mulberry(3); for (let i = 0; i < N * 4; i++) R[i] = r(); const G = new THREE.InstancedBufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('aR', new THREE.InstancedBufferAttribute(R, 4)); G.instanceCount = N;
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: shared,
      vertexShader: `uniform float uTime; attribute vec4 aR; varying vec3 vW; varying float vT; void main() { float sp = 0.16 + 0.12 * aR.x, d = aR.y > 0.5 ? 1.0 : -1.0, a = aR.z * 6.283 + uTime * sp * d, R = 9.0 + 22.0 * aR.w; vec2 c = aR.x < 0.4 ? vec2( mix( -100.0, 120.0, aR.y ), 188.0 ) : aR.x < 0.75 ? vec2( -205.0, mix( -80.0, 70.0, aR.y ) ) : vec2( mix( -90.0, 90.0, aR.w ), -195.0 );
        vec3 p = position; float flap = sin( uTime * ( 6.0 + 3.0 * aR.w ) + aR.z * 40.0 ) * step( 0.1, sin( uTime * 0.5 + aR.x * 20.0 ) ) * 0.75 + 0.22; p.y += abs( p.x ) * flap * 0.8 - ( abs( p.x ) > 0.5 ? flap * 0.12 : 0.0 ); p *= 1.25; p.y += p.x * 0.35 * d; vec3 f = vec3( -sin( a ) * d, 0.0, cos( a ) * d ), s = vec3( f.z, 0.0, -f.x );
        vW = vec3( c.x + cos( a ) * R, 7.0 + 14.0 * aR.w + 1.5 * sin( uTime * 0.4 + aR.z * 9.0 ) + p.y, c.y + sin( a ) * R ) + s * p.x + f * p.z; vT = abs( position.x ); gl_Position = projectionMatrix * viewMatrix * vec4( vW, 1.0 ); }`,
      fragmentShader: `${AIR} varying vec3 vW; varying float vT; void main() { vec3 c = mix( vec3( 0.7 ), vec3( 0.12 ), smoothstep( 0.68, 0.85, vT ) ), v = normalize( vW - cameraPosition ), o = c * ( uSunCol * 1.1 * max( uSun.y, 0.1 ) + uAmb * 0.8 ); gl_FragColor = vec4( mix( o, airlight( v ), haze( cameraPosition, vW ) ), 1.0 ); }` });
    const M = new THREE.Mesh(G, m); M.frustumCulled = false; M.matrixAutoUpdate = false; this.e.scene.add(M);
  }
  frame(dt) {
    const T = (this.t = (this.t || 60) + dt), A = new M4(); this.sky.frame(dt);
    for (const { m, l } of this.sets) {
      l.forEach((b, i) => {
        const bob = Math.sin(T * 0.9 + b.bob); let { x, z, yaw } = b, pitch = 0.012 * bob, roll = 0.02 * Math.sin(T * 0.7 + b.bob * 2), y = W + 0.05 * bob;
        if (b.R) { const a = b.ph + b.w * T, d = Math.sign(b.w); x = b.cx + Math.cos(a) * b.R; z = b.cz + Math.sin(a) * b.R; yaw = Math.atan2(-Math.sin(a) * d, Math.cos(a) * d); if (b.wake) { this.wp.set([b.cx, b.cz, b.R, a], b.wi * 4); pitch -= Math.min(0.08, b.v * 0.005); y += b.v * 0.012; roll -= (b.R < 60 ? 0.16 : 0.03) * d; } else roll += 0.13; } else if (b.swing) yaw += 0.2 * Math.sin(T * 0.05 + b.bob);
        m.setMatrixAt(i, A.compose(P.set(x, y, z), Q.setFromEuler(E.set(pitch, yaw, roll, 'YXZ')), S));
      }); m.instanceMatrix.needsUpdate = true;
    }
    this.wa.needsUpdate = true; const a = T * 0.075, R = 330, h = this.heli; h.position.set(Math.cos(a) * R - 20, 92 + 9 * Math.sin(T * 0.13), Math.sin(a) * R * 0.92); h.rotation.set(0.12, Math.atan2(-Math.sin(a), Math.cos(a)), -0.14, 'YXZ'); this.rotor.rotation.y = T * 31;
    const u = (T * 62) % 5200 - 2600, p = this.plane; p.position.set(u * 0.92, 330 + u * 0.03, -980 + u * 0.3); p.rotation.set(-0.03, Math.atan2(0.92, 0.3), 0, 'YXZ');
  }
}
