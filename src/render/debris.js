import * as THREE from 'three';
import { AX, K, M } from '../shared/defs.js';
import { hash3, mulberry } from '../shared/util.js';
import { lumps, FRAG } from '../shared/shatter.js';
import { NOISE } from './engine.js';
// Everything a wall leaves behind that is smaller than a wall: the lumps it breaks into (they have bodies in the physics)
// and the bricks, stones and flakes between them, which fall by formula on the graphics card and stay where they land.
const r = mulberry(31), R = (a, b) => a + (b - a) * r();

/** Which building, if any, a point is inside: loose bits and dust are darker there until it has come down. */
export const indoors = { map: null, B: null, down: new Uint8Array(64),
  init(B) { this.B = B; const n = 344, m = (this.map = new Uint8Array(n * n)); for (const b of B) for (let j = Math.ceil(b.z - b.D / 2 + n / 2); j < b.z + b.D / 2 + n / 2 - 1; j++) for (let i = Math.ceil(b.x - b.W / 2 + n / 2); i < b.x + b.W / 2 + n / 2 - 1; i++) if (i >= 0 && j >= 0 && i < n && j < n) m[j * n + i] = b.id + 1; },
  at(x, y, z) { const i = Math.floor(x + 172), j = Math.floor(z + 172); if (!this.map || i < 0 || j < 0 || i > 343 || j > 343) return 0; const b = this.map[j * 344 + i]; return b && !this.down[b - 1] && y < this.B[b - 1].H - 0.3 ? 1 : 0; } };

/** How high the rubble lies, metre by metre, so that loose bits come to rest on top of a pile and not inside it. */
class Heap {
  constructor() { this.n = 344; this.h = new Float32Array(this.n * this.n); }
  ground(x, z) { const a = Math.max(Math.abs(x), Math.abs(z)); if (a > 168.3) return -3.6; if (a > 155.5) return 0.15; const f = (v) => Math.abs(v) < 148 && Math.abs(((v + 148) % 74) - 37) < 29.6; return f(x) && f(z) ? 0.15 : 0; }
  at(x, z) { const n = this.n, i = Math.floor(x + n / 2), j = Math.floor(z + n / 2), g = this.ground(x, z); return i < 0 || j < 0 || i >= n || j >= n ? g : Math.max(g, this.h[j * n + i]); }
  raise(x, z, w, y) { const n = this.n, a = Math.max(0, Math.floor(x - w + n / 2)), b = Math.min(n - 1, Math.floor(x + w + n / 2)), c = Math.max(0, Math.floor(z - w + n / 2)), d = Math.min(n - 1, Math.floor(z + w + n / 2)); for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) { const o = j * n + i, k = Math.hypot(i + 0.5 - n / 2 - x, j + 0.5 - n / 2 - z), q = Math.min(y - Math.max(0, k - w * 0.6) * 0.5, this.h[o] + 0.8, 3); if (q > this.h[o]) this.h[o] = q; } }
}
export const heap = new Heap();
export const pit = { bits: null, pile: null }; // the page's one set of loose bits, shared by the buildings and the effects

/** The rubble as it really lies: every broken piece near the ground as a box, sorted into one-metre squares. Bits are thrown before anyone knows
 *  how the pile will end up, so later each of them is checked against these boxes, and one that hangs in the air falls again. */
export class Pile {
  constructor(B) { this.B = B; this.head = new Int32Array(344 * 344); this.next = new Int32Array(90000); this.item = new Int32Array(90000); this.box = new Float32Array(12000 * 15); this.clear(); }
  clear() { this.head.fill(-1); this.i = this.nb = this.ne = 0; }
  /** Take in up to k more pieces. True when all of them are in. */
  scan(k) {
    const { B, box, head, next, item } = this, D = B.data, S = B.stamp, C = B.city.chunks, NC = C.length, at = B.lumps.at, base = B.lumps.base;
    for (; this.i < S.length && k > 0; this.i++) {
      const i = this.i, d = i * 16; if (S[i] < 0 || D[d + 3] !== 1) continue; const c = i < NC ? C[i] : at[i - base]; if (!c || c.k === K.GLASS || this.nb >= 12000) continue; k--;
      const x = D[d + 4], y = D[d + 5], z = D[d + 6], w = D[d + 7], o = this.nb * 15, m = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
      let h = c.half; if (!h) { if (c.l) { const { U, V, W } = AX[c.c.orient]; let u = 0, v = 0; for (const p of c.l.p) { u = Math.max(u, Math.abs(p[0])); v = Math.max(v, Math.abs(p[1])); } h = c.half = [0, 1, 2].map((q) => Math.abs(U[q]) * u * 0.9 + Math.abs(V[q]) * v * 0.9 + Math.abs(W[q]) * c.l.t / 2); } else h = c.half = [c.hx, c.hy, c.hz]; }
      const p = [0, 1, 2].map((q) => m[q * 3] * c.x + m[q * 3 + 1] * c.y + m[q * 3 + 2] * c.z + D[d + q]), e = [0, 1, 2].map((q) => Math.abs(m[q * 3]) * h[0] + Math.abs(m[q * 3 + 1]) * h[1] + Math.abs(m[q * 3 + 2]) * h[2]); if (p[1] - e[1] > 4.5 || !(p[1] + e[1] > 0.05)) continue;
      box.set(p, o); box.set(m, o + 3); box.set(h, o + 12); const x1 = Math.min(343, Math.floor(p[0] + e[0] + 172)), z1 = Math.min(343, Math.floor(p[2] + e[2] + 172));
      for (let b = Math.max(0, Math.floor(p[2] - e[2] + 172)); b <= z1; b++) for (let a = Math.max(0, Math.floor(p[0] - e[0] + 172)); a <= x1 && this.ne < 90000; a++) { const q = b * 344 + a; item[this.ne] = this.nb; next[this.ne] = head[q]; head[q] = this.ne++; } this.nb++;
    }
    return this.i >= S.length;
  }
  /** Where something that rests at height y should lie: the same y if a piece holds it there, else the top of whatever is below it. */
  under(x, y, z) {
    const a = Math.floor(x + 172), b = Math.floor(z + 172), B = this.box; let g = heap.ground(x, z); if (a < 0 || b < 0 || a > 343 || b > 343) return g;
    for (let e = this.head[b * 344 + a]; e >= 0; e = this.next[e]) {
      const o = this.item[e] * 15, dx = x - B[o], dz = z - B[o + 2]; let t0 = -1e9, t1 = 1e9;
      for (let k = 0; k < 3; k++) { const s = B[o + 3 + k] * dx + B[o + 9 + k] * dz, v = B[o + 6 + k], h = B[o + 12 + k]; if (Math.abs(v) < 1e-4) { if (Math.abs(s) > h) t1 = -1e9; continue; } const p = (-h - s) / v, q = (h - s) / v; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      if (t0 > t1) continue; const lo = B[o + 1] + t0, hi = B[o + 1] + t1; if (y > lo - 0.1 && y < hi + 0.1) return y; if (hi <= y && hi > g) g = hi;
    }
    return g;
  }
}

// ------------------------------------------------------------------ lumps
const PAGE = 256, PAGES = 7, VS = 170, IS = 330;
export const SLOTS = PAGE * PAGES;
const CORE = (m) => (m < 3 ? m : m === M.STUCCO ? 0 : M.RUBBLE); // what a wall is made of behind its face

/** Meshes of broken lumps, cut and uploaded at the moment a piece breaks. Each lump owns one row of the transform texture, like every other piece. */
export class Lumps {
  constructor(B, base) { this.B = B; this.base = base; this.map = new Map(); this.at = new Array(SLOTS).fill(null); this.pages = []; this.free = []; for (let i = SLOTS - 1; i >= 0; i--) this.free.push(i); }
  /** Row of the transform texture for a lump; the first call builds it. */
  row(wire) { const s = this.map.get(wire); return s === undefined ? this.make(wire) : s + this.base; }
  page(k) {
    if (this.pages[k]) return this.pages[k]; const g = new THREE.BufferGeometry(), n = PAGE * VS, dyn = (a, m, norm) => new THREE.BufferAttribute(a, m, norm).setUsage(THREE.DynamicDrawUsage), a = { position: dyn(new Float32Array(n * 3), 3), normal: dyn(new Int8Array(n * 4), 4, true), aUv: dyn(new Float32Array(n * 2), 2), aData: dyn(new Uint8Array(n * 4), 4), aCol: dyn(new Uint8Array(n * 4), 4, true), aId: dyn(new Float32Array(n), 1) };
    for (const q in a) g.setAttribute(q, a[q]); g.setIndex(new THREE.BufferAttribute(new Uint16Array(PAGE * IS), 1).setUsage(THREE.DynamicDrawUsage)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    const m = new THREE.Mesh(g, this.B.mat); m.customDepthMaterial = this.B.depth; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.matrixAutoUpdate = false; this.B.e.scene.add(m); return (this.pages[k] = { m, g, a, x: g.index, hi: 0 });
  }
  make(wire) {
    if (!this.free.length) return -1; const s = this.free.pop(), k = wire - FRAG, c = this.B.city.chunks[k >> 4], l = lumps(c)[k & 15]; if (!l) return -1; this.map.set(wire, s); this.at[s] = { x: c.x + l.x, y: c.y + l.y, z: c.z + l.z, c, l, b: -1 }; this.build(this.page(s / PAGE | 0), s % PAGE, s + this.base, c, l); return s + this.base;
  }
  drop(wire) { const s = this.map.get(wire); if (s === undefined) return -1; this.map.delete(wire); this.at[s] = null; this.free.push(s); return s + this.base; }
  reset() { for (const w of [...this.map.keys()]) this.drop(w); }
  /** A block with a finished face where the wall had one and rough, faceted breaks everywhere else. */
  build(P, s, row, c, l) {
    const { U, V, W } = AX[c.orient], h = l.t / 2, id = hash3(c.id, l.n, 13), rnd = (a, b) => (hash3(id, a, b) % 2000) / 1000 - 1, A = P.a, X = P.x.array, v0 = s * VS, i0 = s * IS, cx = c.x + l.x, cy = c.y + l.y, cz = c.z + l.z; let n = 0, m = 0;
    const put = (u, v, w, nx, ny, nz, uu, vv, lay, ins, col, k) => { if (n >= VS) return v0; const i = v0 + n++, o = i * 4; A.position.array[i * 3] = cx + U[0] * u + V[0] * v + W[0] * w; A.position.array[i * 3 + 1] = cy + U[1] * u + V[1] * v + W[1] * w; A.position.array[i * 3 + 2] = cz + U[2] * u + V[2] * v + W[2] * w;
      A.normal.array[o] = (U[0] * nx + V[0] * ny + W[0] * nz) * 127; A.normal.array[o + 1] = (U[1] * nx + V[1] * ny + W[1] * nz) * 127; A.normal.array[o + 2] = (U[2] * nx + V[2] * ny + W[2] * nz) * 127; A.aUv.array[i * 2] = uu; A.aUv.array[i * 2 + 1] = vv; A.aData.array[o] = lay; A.aData.array[o + 1] = ins; A.aData.array[o + 2] = 0; A.aData.array[o + 3] = 0; for (let q = 0; q < 3; q++) A.aCol.array[o + q] = Math.min(255, col[q] * k * 188); A.aCol.array[o + 3] = 255; A.aId.array[i] = row; return i; };
    const tri = (a, b, d) => { if (m + 3 > IS) return; X[i0 + m++] = a; X[i0 + m++] = b; X[i0 + m++] = d; };
    // outline: the straight cuts of the pattern become ragged
    const O = [], q = l.p.length; for (let i = 0; i < q; i++) { const a = l.p[i], b = l.p[(i + 1) % q], L = Math.hypot(b[0] - a[0], b[1] - a[1]), rough = Math.abs(l.e[i]) >= 16, k = rough ? Math.min(3, Math.max(1, Math.round(L / 0.24)), Math.floor((14 - O.length) / (q - i))) || 1 : 1; for (let j = 0; j < k; j++) { const t = j / k, z = rough ? Math.min(0.055, L * 0.12) : 0; O.push([a[0] + (b[0] - a[0]) * t + (j ? (b[1] - a[1]) / L * rnd(i, j) * z : -a[0] * 0.03 * (1 + rnd(i, 9))), a[1] + (b[1] - a[1]) * t + (j ? -(b[0] - a[0]) / L * rnd(i, j) * z : -a[1] * 0.03 * (1 + rnd(i, 9))), l.e[i]]); } }
    const N = O.length, inn = c.k === K.PART || c.k === K.COL || (c.k === K.SLAB && c.mf !== M.ROOF) ? 1 : 0, core = CORE(c.mf), brick = core < 3, tc = brick ? [c.tint[0] * 0.92, c.tint[1] * 0.92, c.tint[2] * 0.92] : [0.96, 0.95, 0.93], flat = (a) => (a === M.METAL ? 15 : a), F = l.side < 0 ? core : flat(c.mf), Bk = l.side > 0 ? core : flat(c.mb);
    for (const f of [1, -1]) { const lay = f > 0 ? F : Bk, torn = l.side === -f, col = torn ? tc : f > 0 ? c.tint : c.tintB, k = torn ? 0.8 : 1, ins = f > 0 ? inn : 1, o = [put(0, 0, h * f + (torn ? rnd(1, 77) * 0.045 : 0), 0, 0, f, c.cu + l.cu, c.cv + l.cv, lay, ins, col, k)]; for (let i = 0; i < N; i++) { const a = O[i], e = Math.abs(a[2]) >= 16 ? 1 - 0.03 * (1 + rnd(i, f + 40)) : 1; o.push(put(a[0] * e, a[1] * e, h * f + (torn ? rnd(i, 78) * 0.03 : 0), 0, 0, f, c.cu + l.cu + a[0], c.cv + l.cv + a[1], lay, ins, col, k)); } for (let i = 0; i < N; i++) f > 0 ? tri(o[0], o[1 + i], o[1 + (i + 1) % N]) : tri(o[0], o[1 + (i + 1) % N], o[1 + i]); }
    const bands = l.t > 0.15 ? [h, 0, -h] : [h, -h], pt = (i, k) => { const a = O[i], w = bands[k], mid = bands.length > 2 && k === 1, e = Math.abs(a[2]) >= 16 ? (mid ? 1 + 0.05 + 0.09 * rnd(i, 50) : 1 - 0.03 * (1 + rnd(i, k ? 39 : 41))) : 1; return [a[0] * e, a[1] * e, mid ? h * 0.5 * rnd(i, 51) : w]; };
    for (let i = 0; i < N; i++) { const j = (i + 1) % N, fin = Math.abs(O[i][2]) < 16; for (let k = 0; k + 1 < bands.length; k++) { const a = pt(i, k), b = pt(j, k), d = pt(j, k + 1), e = pt(i, k + 1), x1 = b[0] - e[0], y1 = b[1] - e[1], z1 = b[2] - e[2], x2 = a[0] - d[0], y2 = a[1] - d[1], z2 = a[2] - d[2]; let nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2; const L = Math.hypot(nx, ny, nz) || 1, sg = nx * (a[0] + d[0]) + ny * (a[1] + d[1]) < 0 ? -1 : 1; nx *= sg / L; ny *= sg / L; nz *= sg / L; const up = Math.abs(ny) > 0.75 && c.orient !== 4, bed = up || !brick || hash3(id, i, 3) % 3 === 0, lay = fin && O[i][2] === 1 ? flat(c.mr) : bed ? M.RUBBLE : core, col = fin && O[i][2] === 1 ? c.tint : bed ? [0.95, 0.93, 0.9] : tc, sh = 0.86 + 0.14 * rnd(i, k + 60);
      const o = [a, b, d, e].map((z) => (up ? put(z[0], z[1], z[2], nx, ny, nz, c.cu + l.cu + z[0], z[2] + l.w, lay, inn, col, sh) : put(z[0], z[1], z[2], nx, ny, nz, z[2] + l.w + c.cu + l.cu + z[0] * Math.abs(ny), c.cv + l.cv + z[1], lay, inn, col, sh))); tri(o[0], o[2], o[1]); tri(o[0], o[3], o[2]); } }
    // steel left sticking out of concrete
    if (c.rebar) for (let g = 0, i = hash3(id, 2, 2) % N; g < 2; g++, i = (i + 3) % N) { const a = O[i], b = O[(i + 1) % N]; if (Math.abs(a[2]) < 16 || hash3(id, i, 21) % 100 > (c.k === K.COL ? 88 : 62)) continue; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nu = (b[1] - a[1]) / L, nv = -(b[0] - a[0]) / L, len = 0.2 + 0.36 * Math.abs(rnd(i, 22)), bu = rnd(i, 23) * 0.12, bw = rnd(i, 24) * 0.12, mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2; let last = null;
      for (const [d, k] of [[-0.04, 0], [len * 0.55, 0.3], [len, 1]]) { const o = []; for (let z = 0; z < 3; z++) { const an = z * 2.094, ca = Math.cos(an), sa = Math.sin(an), tu = ca * 0.012 + bu * k; o.push(put(mu + nu * d - nv * tu, mv + nv * d + nu * tu, sa * 0.012 + bw * k + rnd(i, 25) * h * 0.5, -nv * ca, nu * ca, sa, 0, d, 15, 0, [0.3, 0.19, 0.13], 1)); } if (last) for (let z = 0; z < 3; z++) { const y = (z + 1) % 3; tri(last[z], o[z], o[y]); tri(last[z], o[y], last[y]); } last = o; } }
    X.fill(v0, i0 + m, i0 + IS); const up = (t, a, b) => { t.addUpdateRange(a, b); t.needsUpdate = true; }; for (const k in A) up(A[k], v0 * A[k].itemSize, n * A[k].itemSize); up(P.x, i0, IS); P.hi = Math.max(P.hi, s + 1); P.g.setDrawRange(0, P.hi * IS);
  }
}

// ------------------------------------------------------------------ loose bits
const FALL = `
uniform float uBT; attribute vec4 aP, aV, aR; attribute vec4 aC; varying vec4 vC; varying vec3 vL;
void fall( inout vec3 p, inout vec3 n ) { // thrown, one bounce, a short slide, then it lies still; the turning ends exactly when the movement does
  float t = max( uBT - aP.w, 0.0 ), tg = aR.y, vi = max( 9.81 * tg - aV.y, 0.0 ), e = 0.28 * vi, t1 = e * 0.2039, T = tg + t1 + 0.6; vec2 h = aV.xz * 0.4; vec3 c;
  if ( t < tg ) c = vec3( aP.x + aV.x * t, aP.y + aV.y * t - 4.905 * t * t, aP.z + aV.z * t ); else { float s = t - tg, b = min( s, t1 ), k = clamp( ( s - t1 ) / 0.6, 0.0, 1.0 ); c.xz = aP.xz + aV.xz * tg + h * ( b + 0.6 * ( k - 0.5 * k * k ) ); c.y = aR.x + max( 0.0, e * b - 4.905 * b * b ); }
  float a = aR.w * ( 1.0 - pow( 1.0 - clamp( t / T, 0.0, 1.0 ), 1.4 ) ), y = aR.z * 41.0, sy = sin( y ), cy = cos( y ), ca = cos( a ), sa = sin( a ); vec3 x = normalize( vec3( sin( aR.z * 97.0 ), 0.3, cos( aR.z * 97.0 ) ) );
  vL = p * aV.w + aR.z * 7.0; vC = aC; p *= aV.w * vec3( 1.0, mix( 0.75, 1.25, fract( aR.z * 13.0 ) ), mix( 0.7, 1.3, fract( aR.z * 29.0 ) ) ); p = vec3( cy * p.x + sy * p.z, p.y, cy * p.z - sy * p.x ); n = vec3( cy * n.x + sy * n.z, n.y, cy * n.z - sy * n.x );
  p = p * ca + cross( x, p ) * sa + x * dot( x, p ) * ( 1.0 - ca ); n = n * ca + cross( x, n ) * sa + x * dot( x, n ) * ( 1.0 - ca ); p += c; p.y += aV.w * 0.16;
}`;
class Bits {
  constructor(e, max, geo, key, time, shadow) {
    this.max = max; this.n = this.hi = 0; this.lo = 1e9; this.up = -1; const g = (this.g = new THREE.InstancedBufferGeometry()); g.setAttribute('position', geo.attributes.position); g.setAttribute('normal', geo.attributes.normal); if (geo.index) g.setIndex(geo.index); g.instanceCount = 1;
    const A = (k, a, norm) => { const t = new THREE.InstancedBufferAttribute(a, 4, norm); t.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, t); return a; }; this.P = A('aP', new Float32Array(max * 4)); this.V = A('aV', new Float32Array(max * 4)); this.Q = A('aR', new Float32Array(max * 4)); this.C = A('aC', new Uint8Array(max * 4), true);
    const mat = e.setup(new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: !!geo.index }), key, (s) => { s.uniforms.uBT = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + FALL).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, placed = position; fall( placed, objectNormal );').replace('#include <begin_vertex>', 'vec3 transformed = placed;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vC; varying vec3 vL;\n${NOISE}`).replace('#include <map_fragment>', 'float gn = vn( vL.xy * 23.0 + vL.z * 17.0 ), gm = vn( vL.zy * 9.0 + vL.x * 5.0 ), gs = vn( vL.xz * 61.0 + vL.y * 47.0 ), gz = vn( vL.xy * 170.0 + vL.z * 130.0 ); diffuseColor.rgb = mix( vC.rgb * ( 0.5 + 0.5 * gn + 0.3 * gz ) * mix( 0.72, 1.28, smoothstep( 0.42, 0.62, gs ) ), vec3( 0.5, 0.475, 0.44 ) * ( 0.75 + 0.5 * gz ), vC.a * smoothstep( 0.52, 0.72, gm ) );')
        .replace('#include <normal_fragment_maps>', '{ float nh = gs * 0.008 + gz * 0.0022 + gn * 0.012; vec3 nx = dFdx( vViewPosition ), ny = dFdy( vViewPosition ), a = cross( ny, normal ), b = cross( normal, nx ); float det = dot( nx, a ), k = smoothstep( 0.02, 0.004, length( nx ) ); if ( k > 0.0 ) normal = normalize( abs( det ) * normal + k * sign( det ) * ( dFdx( nh ) * a + dFdy( nh ) * b ) ); }'); });
    const m = (this.m = new THREE.Mesh(g, mat)); m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = !!shadow; m.visible = true;
    if (shadow) { const d = (m.customDepthMaterial = new THREE.MeshDepthMaterial()); d.onBeforeCompile = (s) => { s.uniforms.uBT = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + FALL).replace('#include <begin_vertex>', 'vec3 transformed = position, nn = vec3( 0.0, 1.0, 0.0 ); fall( transformed, nn );'); }; d.customProgramCacheKey = () => 'bitsDepth'; }
    e.scene.add(m);
  }
  add(t, x, y, z, vx, vy, vz, s, c, k, mortar) {
    // some stop on top of the pile, some fall in between
    const lie = 0.25 + 0.75 * r(), top = (a, b) => { const e = heap.ground(a, b); return e + (heap.at(a, b) - e) * lie; }; let g = top(x, z), T = 0; if (y < g) y = g + 0.02; T = (vy + Math.sqrt(vy * vy + 19.62 * (y - g))) / 9.81; const q = top(x + vx * T, z + vz * T); if (q !== g) { g = q; T = (vy + Math.sqrt(Math.max(0, vy * vy + 19.62 * (y - g)))) / 9.81; } const all = T + 0.057 * (9.81 * T - vy) + 0.6;
    const i = this.n, o = i * 4; this.n = (i + 1) % this.max; if (this.n === 0) this.g.instanceCount = this.max; this.hi = Math.max(this.hi, i + 1); this.lo = Math.min(this.lo, i); this.up = Math.max(this.up, i);
    this.P[o] = x; this.P[o + 1] = y; this.P[o + 2] = z; this.P[o + 3] = t; this.V[o] = vx; this.V[o + 1] = vy; this.V[o + 2] = vz; this.V[o + 3] = s; this.Q[o] = g; this.Q[o + 1] = T; this.Q[o + 2] = r(); this.Q[o + 3] = 6.28318 * Math.round(R(3, 13) * all / 6.283); this.C[o] = Math.min(255, c[0] * k * 255); this.C[o + 1] = Math.min(255, c[1] * k * 255); this.C[o + 2] = Math.min(255, c[2] * k * 255); this.C[o + 3] = mortar;
  }
  flush() { if (this.up < 0) return; for (const k of ['aP', 'aV', 'aR', 'aC']) { const a = this.g.attributes[k]; a.addUpdateRange(this.lo * 4, (this.up - this.lo + 1) * 4); a.needsUpdate = true; } this.lo = 1e9; this.up = -1; this.g.instanceCount = this.hi; this.m.visible = true; }
  reset() { this.n = this.hi = 0; this.g.instanceCount = 0; this.m.visible = false; }
  /** Bits a to b that came to rest a while ago: those with nothing under them drop to what is there now. */
  settle(a, b, pile, now) {
    const { P, V, Q } = this; let lo = 1e9, hi = -1;
    for (let i = a; i < b; i++) {
      const o = i * 4, tg = Q[o + 1], t1 = 0.0571 * Math.max(9.81 * tg - V[o + 1], 0); if (now < P[o + 3] + tg + t1 + 1.9) continue; const k = tg + 0.4 * (t1 + 0.3), x = P[o] + V[o] * k, z = P[o + 2] + V[o + 2] * k, y = Q[o], g = pile.under(x, y, z); if (y - g < 0.1) continue;
      P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = now; V[o] = V[o + 1] = V[o + 2] = 0; Q[o] = g; Q[o + 1] = Math.sqrt((y - g) / 4.905); Q[o + 3] = y - g > 0.6 ? 6.28318 : 0; if (i < lo) lo = i; hi = i; this.fell = (this.fell || 0) + 1;
    }
    if (hi >= 0) for (const k of ['aP', 'aV', 'aR']) { const t = this.g.attributes[k]; t.addUpdateRange(lo * 4, (hi - lo + 1) * 4); t.needsUpdate = true; }
  }
}
/** A lump as concrete breaks: a ball cut by a few flat faces at random, few points, flat shading. */
const lump = (detail, seed) => { const s = new THREE.IcosahedronGeometry(1, detail), p = s.attributes.position, q = mulberry(seed), C = Array.from({ length: 8 }, () => { const z = q() * 2 - 1, a = q() * 6.283, k = Math.sqrt(1 - z * z); return [k * Math.cos(a), z, k * Math.sin(a), 0.27 + q() * 0.2]; }), P = [], X = [], seen = {};
  for (let i = 0; i < p.count; i++) { const u = [p.getX(i), p.getY(i), p.getZ(i)], k = u.map((v) => v.toFixed(3)).join(); if (seen[k] === undefined) { let d = 0.62 + q() * 0.08; for (const [x, y, z, h] of C) { const c = x * u[0] + y * u[1] + z * u[2]; if (c > 0.05) d = Math.min(d, h / c); } d *= 0.97 + q() * 0.06; seen[k] = P.length / 3; P.push(u[0] * d * 1.15, u[1] * d * 0.82, u[2] * d); } X.push(seen[k]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(X); g.computeVertexNormals(); return g; };
const facet = (g, f) => { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, h = {}, q = mulberry(8); for (let i = 0; i < p.count; i++) { const v = [p.getX(i), p.getY(i), p.getZ(i)], k = v.map((a) => a.toFixed(2)).join(); const s = (h[k] ||= f(v, q)); p.setXYZ(i, s[0], s[1], s[2]); } g.computeVertexNormals(); return g; };

export class Rubble {
  constructor(e) {
    this.time = { value: 0 }; const brick = facet(new THREE.BoxGeometry(1, 0.44, 0.31, 2, 1, 1), (v, q) => [v[0] > 0.4 ? v[0] - q() * 0.32 : v[0] + (q() - 0.5) * 0.04, v[1] + (q() - 0.5) * 0.05, v[2] + (q() - 0.5) * 0.05]), chip = facet(new THREE.CylinderGeometry(0.5, 0.46, 0.15, 5, 1), (v, q) => { const k = 0.62 + q() * 0.6; return [v[0] * k, v[1] * (0.7 + q() * 0.6), v[2] * k]; });
    this.stone = new Bits(e, 2600, lump(1, 8), 'bitstone', this.time, 1); this.brick = new Bits(e, 7000, brick, 'bitbrick', this.time, 1); this.grit = new Bits(e, 9000, lump(0, 21), 'bitgrit', this.time, 0); this.flake = new Bits(e, 3600, chip, 'bitflake', this.time, 0); this.all = [this.stone, this.brick, this.grit, this.flake]; this.left = this.fr = 0; pit.bits = this;
  }
  /** One bit of rubble. kind: 0 stone, 1 brick, 2 grit, 3 flake. */
  put(kind, x, y, z, vx, vy, vz, s, c, mortar = 0) { if (this.left-- <= 0) return; this.all[kind].add(this.time.value, x, y, z, vx, vy, vz, s, c, R(0.62, 1.2) * (indoors.at(x, y, z) ? 0.6 : 1), mortar); }
  /** What crumbles off when a lump comes to rest, so that piles have small stuff between the big. */
  dress(x, y, z, w, c, col) { const n = Math.min(5, 1 + w * 3), bk = CORE(c.mf) < 3 && c.k === K.WALL; for (let i = 0; i < n; i++) { const a = r() * 6.28, d = w * R(0.4, 1.5); this.put(bk && r() < 0.55 ? 1 : r() < 0.3 ? 0 : 2, x + Math.cos(a) * d, y + R(0.1, 0.5), z + Math.sin(a) * d, Math.cos(a) * 0.5, R(0, 0.8), Math.sin(a) * 0.5, bk ? 0.22 : R(0.06, 0.24), bk ? col : [0.4, 0.385, 0.355], 130); } }
  step(dt) { this.time.value += dt; for (const b of this.all) { b.flush(); if (this.fr === 6 && !b.hi) { b.m.visible = false; b.g.instanceCount = 0; } } this.fr++; if (this.left < 1500) this.until = this.time.value + 9; this.left = 1500; this.settle(); } // for the first frames each kind is drawn once with no size, so that the shaders are ready before the first crash
  /** Round and round, a slice per frame: first the pieces, then the bits that lie on them. It stops some seconds after the last movement. */
  settle() {
    const p = pit.pile; if (!p || !this.all.some((b) => b.hi)) return; if (p.B.last.length + p.B.lastL.length) this.until = this.time.value + 9; if (!(this.time.value < this.until)) return; if (!this.ready) { if (p.scan(350)) { this.ready = true; this.kd = this.id = 0; } return; }
    let k = 700; while (k > 0 && this.kd < 4) { const b = this.all[this.kd], e = Math.min(b.hi, this.id + k); b.settle(this.id, e, p, this.time.value); k -= e - this.id + 1; this.id = e; if (e >= b.hi) { this.kd++; this.id = 0; } }
    if (this.kd > 3) { p.clear(); this.ready = false; }
  }
  reset() { for (const b of this.all) b.reset(); heap.h.fill(0); indoors.down.fill(0); pit.pile?.clear(); this.ready = false; this.until = 0; }
}
