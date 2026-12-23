import * as THREE from 'three';
import { K, M, AX } from '../shared/defs.js';
import { hash3 } from '../shared/util.js';
import { shared, NOISE } from './engine.js';
import { FRAG } from '../shared/shatter.js'; import { Lumps, Pile, SLOTS, heap, pit } from './debris.js';
import { SCALE, DEPTH } from './matlib.js'; import { dress } from './dress.js';

const BITS = [[0.42, 0.2, 0.15], [0.4, 0.3, 0.24], [0.6, 0.53, 0.42], [0.6, 0.59, 0.56], [0.5, 0.49, 0.47], [0.48, 0.45, 0.41], [0.72, 0.7, 0.66], [0.42, 0.27, 0.15], [0.25, 0.26, 0.28], [0.5, 0.48, 0.45], [0.7, 0.69, 0.66], [0.25, 0.24, 0.23], [0.42, 0.42, 0.43], [0.45, 0.46, 0.47], [0.42, 0.24, 0.18], [0.6, 0.6, 0.6]]; // colour of the small stuff, by material
const CM = 1 / 1.35; // tints may exceed one
// Triangles of a building are kept in this order, so that one run of the index list is all that any pass has to draw:
// back faces | front faces (both as plain polygons) | big parts | small parts | tiny parts | the same faces with torn outlines | broken edges and steel.
// Nobody can see torn outlines, broken edges and steel before something in the building has moved.
const BACK = 0, FRONT = 1, BIG = 2, SMALL = 3, TINY = 4, TORN = 5, EDGE = 6, FAR_SMALL = 105, FAR_TINY = 52;
class Buf { // growable vertex store
  constructor(n) { this.cap = n; this.n = 0; this.alloc(n); this.lv = BIG; this.L = Array.from({ length: 7 }, () => ({ a: new Uint32Array(Math.max(64, n >> 1)), n: 0 })); }
  get ni() { return this.L.reduce((s, l) => s + l.n, 0); }
  alloc(n) { const g = (T, k, o) => { const a = new T(n * k); if (o) a.set(o); return a; }; this.P = g(Float32Array, 3, this.P); this.N = g(Int8Array, 4, this.N); this.U = g(Float32Array, 2, this.U); this.D = g(Uint8Array, 4, this.D); this.C = g(Uint8Array, 4, this.C); this.I = g(Float32Array, 1, this.I); this.cap = n; }
  v(x, y, z, nx, ny, nz, u, v, id, lay, inside, em, r, g, b, ao, face) {
    if (this.n >= this.cap) this.alloc(Math.ceil(this.cap * 1.6)); const i = this.n++;
    this.P[i * 3] = x; this.P[i * 3 + 1] = y; this.P[i * 3 + 2] = z; this.N[i * 4] = nx * 127; this.N[i * 4 + 1] = ny * 127; this.N[i * 4 + 2] = nz * 127; this.U[i * 2] = u; this.U[i * 2 + 1] = v; this.I[i] = id;
    this.D[i * 4] = lay; this.D[i * 4 + 1] = inside; this.D[i * 4 + 2] = Math.min(255, em * 32); this.D[i * 4 + 3] = face || 0; const c = (q) => Math.max(0, Math.min(255, q * CM * 255)); this.C[i * 4] = c(r); this.C[i * 4 + 1] = c(g); this.C[i * 4 + 2] = c(b); this.C[i * 4 + 3] = (ao ?? 1) * 255; return i;
  }
  t(a, b, c) { const l = this.L[this.lv]; if (l.n + 3 > l.a.length) { const o = l.a; l.a = new Uint32Array(Math.ceil(o.length * 1.6) + 3); l.a.set(o); } l.a[l.n++] = a; l.a[l.n++] = b; l.a[l.n++] = c; }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.n, A = (a, k, norm) => new THREE.BufferAttribute(a.slice(0, n * k), k, norm);
    g.setAttribute('position', A(this.P, 3)); g.setAttribute('normal', A(this.N, 4, true)); g.setAttribute('aUv', A(this.U, 2)); g.setAttribute('aData', A(this.D, 4)); g.setAttribute('aCol', A(this.C, 4, true)); g.setAttribute('aId', A(this.I, 1)); const idx = new Uint32Array(this.ni), at = [0]; for (const l of this.L) { idx.set(l.a.subarray(0, l.n), at[at.length - 1]); at.push(at[at.length - 1] + l.n); } g.setIndex(new THREE.BufferAttribute(idx, 1)); g.userData.at = at; return g;
  }
}

/** A box in the piece's own frame. skip: bitmask of faces to leave out (1:+W 2:-W 4:+U 8:-U 16:+V 32:-V). */
function box(B, c, A, u, v, w, hu, hv, hw, lay, col, em, inside, skip = 0, face = 0, su = 0, sw = 0) { // su, sw: rise along U and along W, for awnings and stairs
  { const p = Math.max(hu, hv, hw), q = hu + hv + hw - p - Math.min(hu, hv, hw); B.lv = B.fix ?? (em > 0.5 ? BIG : q < 0.027 || p < 0.075 ? TINY : inside || q < 0.075 || p < 0.21 ? SMALL : BIG); } // by how thick and how long it is
  const { U, V, W } = A, F = [[W, U, V, hw, hu, hv, 1], [W, U, V, -hw, -hu, hv, 2], [U, W, V, hu, -hw, hv, 4], [U, W, V, -hu, hw, hv, 8], [V, U, W, hv, hu, -hw, 16], [V, U, W, -hv, hu, hw, 32]];
  const ox = c.x + U[0] * u + V[0] * v + W[0] * w, oy = c.y + U[1] * u + V[1] * v + W[1] * w, oz = c.z + U[2] * u + V[2] * v + W[2] * w;
  for (const [n, a, b, d, ea, eb, bit] of F) {
    if (skip & bit) continue; const s = Math.sign(d), k = []; const ua = c.cu + u, vb = c.cv + v, sl = su || sw, nl = Math.hypot(1, su, sw), nr = sl && n === V ? [0, 1, 2].map((i) => (V[i] - U[i] * su - W[i] * sw) / nl) : n;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = n[0] * d + a[0] * ea * p + b[0] * eb * q, y = n[1] * d + a[1] * ea * p + b[1] * eb * q, z = n[2] * d + a[2] * ea * p + b[2] * eb * q, up = sl ? su * (x * U[0] + y * U[1] + z * U[2]) + sw * (x * W[0] + y * W[1] + z * W[2]) : 0; k.push(B.v(ox + x + V[0] * up, oy + y + V[1] * up, oz + z + V[2] * up, nr[0] * s, nr[1] * s, nr[2] * s, ua + Math.abs(ea) * p, vb + Math.abs(eb) * q, c.id, lay, inside, em, col[0], col[1], col[2], 1, face)); }
    B.t(k[0], k[1], k[2]); B.t(k[0], k[2], k[3]);
  }
}
const CLOTH = [[0.24, 0.3, 0.38], [0.42, 0.2, 0.16], [0.3, 0.34, 0.26], [0.5, 0.44, 0.36], [0.16, 0.17, 0.2], [0.52, 0.36, 0.18]], WD = [0.95, 0.85, 0.72], DK = [0.1, 0.1, 0.11];
function furniture(B, c) {
  const A = c.rot ? { U: [0, 0, 1], V: [0, 1, 0], W: [-1, 0, 0] } : { U: [1, 0, 0], V: [0, 1, 0], W: [0, 0, 1] }, H = c.hy, X = c.rot ? c.hz : c.hx, Z = c.rot ? c.hx : c.hz, r = (n) => (hash3(c.id, n, 7) % 1000) / 1000;
  const b = (u, y, w, hu, hv, hw, m, col, em = 0) => box(B, c, A, u, y - H, w, hu, hv, hw, m, col, em, 1, 0), cl = CLOTH[c.fc];
  switch (c.furn) {
    case 0: b(0, 0.73, 0, X, 0.02, Z, M.WOOD, WD); b(-X + 0.2, 0.36, 0, 0.19, 0.35, Z * 0.85, M.FLAT, [0.7, 0.7, 0.72]); b(X - 0.04, 0.36, 0, 0.025, 0.35, Z * 0.85, M.FLAT, [0.7, 0.7, 0.72]); b(0.1, 1.0, -Z * 0.35, 0.29, 0.17, 0.015, M.FLAT, DK, 0); b(0.1, 1.0, -Z * 0.35 + 0.017, 0.275, 0.155, 0.002, M.FLAT, [0.35, 0.5, 0.7], r(1) < 0.6 ? 1.4 : 0); b(0.1, 0.79, -Z * 0.35, 0.03, 0.05, 0.03, M.FLAT, DK); b(0.1, 0.44, Z * 0.9, 0.23, 0.04, 0.22, M.CARPET, cl); b(0.1, 0.78, Z * 0.9 + 0.2, 0.22, 0.28, 0.035, M.CARPET, cl); break;
    case 1: b(-X + 0.02, H, 0, 0.02, H, Z, M.WOOD, WD); b(X - 0.02, H, 0, 0.02, H, Z, M.WOOD, WD); for (let i = 0; i < 5; i++) { b(0, 0.05 + i * (2 * H - 0.08) / 4, 0, X, 0.015, Z, M.WOOD, WD); if (i < 4) { const w = 0.35 + 0.6 * r(i); b(-X * (1 - w), 0.05 + i * (2 * H - 0.08) / 4 + 0.15, 0, X * w - 0.03, 0.14, Z * 0.7, M.FLAT, CLOTH[(r(i + 9) * 6) | 0]); } } break;
    case 2: b(0, 0.24, 0, X, 0.18, Z, M.CARPET, cl); b(0, 0.55, -Z + 0.12, X, 0.25, 0.12, M.CARPET, cl); b(-X + 0.11, 0.42, 0, 0.11, 0.2, Z, M.CARPET, cl); b(X - 0.11, 0.42, 0, 0.11, 0.2, Z, M.CARPET, cl); break;
    case 3: b(0, 0.74, 0, X * 0.8, 0.025, Z * 0.8, M.WOOD, WD); for (const [a, q] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) b(a * X * 0.7, 0.36, q * Z * 0.7, 0.03, 0.36, 0.03, M.WOOD, WD); b(-X * 0.85, 0.42, 0, 0.2, 0.03, 0.2, M.WOOD, cl); b(X * 0.85, 0.42, 0, 0.2, 0.03, 0.2, M.WOOD, cl); break;
    case 4: b(0, H, 0, X, H, Z, M.FLAT, [0.55, 0.56, 0.55]); for (let i = 0; i < 3; i++) b(0, 0.22 + i * 0.4, Z + 0.006, X * 0.92, 0.17, 0.008, M.FLAT, [0.66, 0.67, 0.66]); break;
    case 5: b(0, 0.2, 0, X, 0.18, Z, M.WOOD, WD); b(0, 0.47, 0.04, X * 0.96, 0.12, Z * 0.95, M.CARPET, [1.2, 1.18, 1.1]); b(0, 0.5, Z * 0.25, X, 0.12, Z * 0.72, M.CARPET, cl); b(0, 0.55, -Z + 0.04, X, 0.55, 0.04, M.WOOD, WD); break;
    default: b(0, H, 0, X, H, 0.02, M.FLAT, [0.75, 0.74, 0.7]); for (let i = 0; i < 4; i++) { const y = 0.1 + i * 0.42; b(0, y, 0, X, 0.02, Z, M.FLAT, [0.8, 0.79, 0.76]); for (const s of [-1, 1]) b(X * (r(i * 2 + s) - 0.5) * 0.3, y + 0.16, s * Z * 0.5, X * (0.55 + 0.25 * r(i + s * 3)), 0.13, Z * 0.36, M.FLAT, CLOTH[(r(i * 5 + s + 3) * 6) | 0].map((v) => v * 1.5)); }
  }
}
function rooftop(B, c, tint) {
  B.lv = BIG;
  const A = AX[0], H = c.hy, X = c.hx, Z = c.hz, b = (u, y, w, hu, hv, hw, m, col, skip = 0) => box(B, c, A, u, y - H, w, hu, hv, hw, m, col, 0, 0, skip);
  if (c.roof === 'ac') { b(0, 0.7, 0, X, 0.52, Z, M.FLAT, [0.78, 0.78, 0.75]); b(0, 0.09, 0, X * 0.9, 0.09, Z * 0.9, M.FLAT, [0.3, 0.3, 0.3]); for (const s of [-0.5, 0.5]) { b(s * X, 1.235, 0, X * 0.4, 0.015, X * 0.4, M.FLAT, DK); b(s * X, 0.72, Z + 0.01, X * 0.42, 0.36, 0.012, M.METAL, [0.35, 0.36, 0.37]); } }
  else if (c.roof === 'bulk') { b(0, H, 0, X, H, Z, c.mf, c.tint, 32); b(0, 2 * H - 0.06, 0, X + 0.12, 0.08, Z + 0.12, M.CONCRETE, [0.9, 0.88, 0.84]); b(-X * 0.3, 1.05, Z + 0.02, 0.5, 1.05, 0.03, M.FLAT, [0.22, 0.26, 0.27]); }
  else if (c.roof === 'tank') {
    for (const [a, q] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) b(a * X * 0.68, 0.7, q * Z * 0.68, 0.07, 0.7, 0.07, M.FLAT, [0.25, 0.22, 0.2]); b(0, 1.4, 0, X * 0.92, 0.06, Z * 0.92, M.WOOD, [0.6, 0.55, 0.5]);
    const n = 20, R = X * 0.92, y0 = c.y - H + 1.46, y1 = y0 + 2.0, ap = y1 + 0.7; for (let i = 0; i < n; i++) { const a = i / n * 6.2832, q = (i + 1) / n * 6.2832, k = []; for (const [t, y] of [[a, y0], [q, y0], [q, y1], [a, y1]]) k.push(B.v(c.x + Math.cos(t) * R, y, c.z + Math.sin(t) * R, Math.cos(t), 0, Math.sin(t), y, t * R, c.id, M.WOOD, 0, 0, 0.75, 0.62, 0.52)); B.t(k[0], k[2], k[1]); B.t(k[0], k[3], k[2]); const m = (a + q) / 2, R2 = R * 1.08; const e = [B.v(c.x + Math.cos(a) * R2, y1, c.z + Math.sin(a) * R2, Math.cos(m) * 0.6, 0.8, Math.sin(m) * 0.6, a * 3, 0, c.id, M.ROOF, 0, 0, 0.5, 0.5, 0.5), B.v(c.x + Math.cos(q) * R2, y1, c.z + Math.sin(q) * R2, Math.cos(m) * 0.6, 0.8, Math.sin(m) * 0.6, q * 3, 0, c.id, M.ROOF, 0, 0, 0.5, 0.5, 0.5), B.v(c.x, ap, c.z, 0, 1, 0, m * 3, 1, c.id, M.ROOF, 0, 0, 0.5, 0.5, 0.5)]; B.t(e[0], e[2], e[1]); }
    for (const y of [1.7, 2.3, 2.9, 3.3]) { const m = 20; for (let i = 0; i < m; i++) { const a = i / m * 6.2832, q = (i + 1) / m * 6.2832, k = []; for (const [t, h] of [[a, 0], [q, 0], [q, 0.05], [a, 0.05]]) k.push(B.v(c.x + Math.cos(t) * (R + 0.02), c.y - H + y + h, c.z + Math.sin(t) * (R + 0.02), Math.cos(t), 0, Math.sin(t), 0, 0, c.id, M.FLAT, 0, 0, 0.14, 0.13, 0.13)); B.t(k[0], k[2], k[1]); B.t(k[0], k[3], k[2]); } }
  } else { b(0, H, 0, 0.09, H, 0.09, M.FLAT, [0.8, 0.8, 0.8]); for (let i = 1; i < 6; i++) b(0, i * 1.75, 0, 0.5 - i * 0.05, 0.03, 0.03, M.FLAT, [0.75, 0.2, 0.15]); b(0, 2 * H - 0.05, 0, 0.12, 0.12, 0.12, M.FLAT, [1, 0.1, 0.05]); }
}

/** One structural piece: finished faces, rough broken edges that interlock with its neighbours, mouldings and rebar. */
function piece(B, c, flat) {
  const A = AX[c.orient], { U, V, W } = A, h = c.t / 2, slab = c.k === K.SLAB, inn = c.k === K.PART || c.k === K.COL || (slab && c.mf !== M.ROOF) ? 1 : 0, id = c.id;
  const mf = flat && c.mf === M.METAL ? 15 : c.mf, mb = flat && c.mb === M.METAL ? 15 : c.mb, ms = flat && c.ms === M.METAL ? 15 : c.ms, mr = flat && c.mr === M.METAL ? 15 : c.mr; const T = c.tint, TB = c.tintB, metal = flat && c.mf === M.METAL;
  const fc = c.k === K.WALL && c.face !== undefined ? c.face + 1 : 0, put = (u, v, w, n, uu, vv, lay, inside, col, ao, fa) => B.v(c.x + U[0] * u + V[0] * v + W[0] * w, c.y + U[1] * u + V[1] * v + W[1] * w, c.z + U[2] * u + V[2] * v + W[2] * w, n[0], n[1], n[2], uu, vv, id, lay, inside, 0, col[0], col[1], col[2], ao, fa);
  // outline with jagged cracks
  const pts = [], kind = [], own = [], P = c.p, E = c.e, n = P.length, rough = c.k !== K.PART && !(ms === M.METAL || ms === 15);
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), e = E[i]; own.push(pts.length); pts.push(a); kind.push(e);
    if (Math.abs(e) >= 16 && L > 0.35) {
      const m = Math.min(7, Math.max(2, Math.round(L / 0.3))), nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, s = e > 0 ? 1 : -1, seed = Math.abs(e), amp = rough ? 0.075 : 0.03;
      for (let j = 1; j < m; j++) { const jj = e > 0 ? j : m - j, q = ((hash3(seed, jj, 3) % 2000) / 1000 - 1) * amp * s, t = j / m; pts.push([a[0] + (b[0] - a[0]) * t + nx * q, a[1] + (b[1] - a[1]) * t + ny * q]); kind.push(e); }
    }
  }
  const N = pts.length, W1 = W, W2 = [-W[0], -W[1], -W[2]], glow = metal ? 2 : 0;
  // front and back faces
  let k0 = put(0, 0, h, W1, c.cu, c.cv, mf, inn | glow, T, 1, fc), r = []; for (const p of pts) r.push(put(p[0], p[1], h, W1, c.cu + p[0], c.cv + p[1], mf, inn | glow, T, 1, fc)); const torn = N > n, room = c.k === K.PART; B.lv = torn ? TORN : room ? SMALL : FRONT; for (let i = 0; i < N; i++) B.t(k0, r[i], r[(i + 1) % N]); if (torn) { B.lv = room ? SMALL : FRONT; for (let i = 1; i < n - 1; i++) B.t(r[own[0]], r[own[i]], r[own[i + 1]]); }
  k0 = put(0, 0, -h, W2, c.cu, c.cv, mb, 1, TB); r = []; for (const p of pts) r.push(put(p[0], p[1], -h, W2, c.cu + p[0], c.cv + p[1], mb, 1, TB)); B.lv = torn ? TORN : room ? SMALL : BACK; for (let i = 0; i < N; i++) B.t(k0, r[(i + 1) % N], r[i]); if (torn) { B.lv = room ? SMALL : BACK; for (let i = 1; i < n - 1; i++) B.t(r[own[0]], r[own[i + 1]], r[own[i]]); }
  // sides
  for (let i = 0; i < N; i++) {
    const a = pts[i], b = pts[(i + 1) % N], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-4) continue; const nu = (b[1] - a[1]) / L, nv = -(b[0] - a[0]) / L, e = kind[i], crack = Math.abs(e) >= 16 && rough;
    const nn = [U[0] * nu + V[0] * nv, U[1] * nu + V[1] * nv, U[2] * nu + V[2] * nv], end = fc && e !== 1 && Math.abs(e) < 16 && Math.abs(nu) > 0.9, lay = e === 1 ? mr : end ? mf : ms, col = e === 1 || end ? T : ms === 15 ? T : [1, 1, 1], ins = e === 1 || end ? (inn | glow) : inn; B.lv = Math.abs(e) >= 16 ? EDGE : room ? SMALL : BIG; // the end of a wall at a street corner is finished like its face
    const s0 = c.cu + a[0] * Math.abs(nv) + a[1] * Math.abs(nu), rows = crack && c.t > 0.2 ? [h, 0, -h] : [h, -h]; let last = null;
    rows.forEach((w, ri) => {
      const mid = rows.length === 3 && ri === 1, j = (q) => mid ? ((hash3(id, i + q, 5) % 1000) / 1000) * 0.09 - 0.02 : 0, j0 = j(0), j1 = j(1), tw = rows.length === 3 ? (ri === 0 ? 0.35 : ri === 2 ? -0.35 : 0) : 0;
      const m2 = [nn[0] + W[0] * tw, nn[1] + W[1] * tw, nn[2] + W[2] * tw], fs = e === 1 || end ? fc : 0, cur = [put(a[0] + nu * j0, a[1] + nv * j0, w, m2, s0, w, lay, ins, col, mid ? 1 : 0.9, fs), put(b[0] + nu * j1, b[1] + nv * j1, w, m2, s0 + L, w, lay, ins, col, mid ? 1 : 0.9, fs)];
      if (last) { B.t(last[0], cur[0], cur[1]); B.t(last[0], cur[1], last[1]); } last = cur;
    });
    // steel left sticking out of a broken edge; it starts hidden inside the neighbouring piece
    if (c.rebar && Math.abs(e) >= 16 && L > 0.15 && hash3(id, i, 21) % 100 < (c.k === K.COL ? 85 : 42)) {
      const len = 0.16 + (hash3(id, i, 22) % 100) / 100 * (c.k === K.COL ? 0.3 : 0.34), bu = ((hash3(id, i, 23) % 100) / 100 - 0.5) * 0.1, bw = ((hash3(id, i, 24) % 100) / 100 - 0.5) * c.t * 0.4, R = 0.013, mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2; let prev = null;
      for (const [d, k] of [[-0.02, 0], [len * 0.6, 0.35], [len, 1]]) { const ring = []; for (let q = 0; q < 3; q++) { const an = q * 2.094, tu = Math.cos(an) * R, tw = Math.sin(an) * R; ring.push(B.v(c.x + U[0] * (mu + nu * d - nv * (tu + bu * k)) + V[0] * (mv + nv * d + nu * (tu + bu * k)) + W[0] * (tw + bw * (1 - k * 0.4)), c.y + U[1] * (mu + nu * d - nv * (tu + bu * k)) + V[1] * (mv + nv * d + nu * (tu + bu * k)) + W[1] * (tw + bw * (1 - k * 0.4)), c.z + U[2] * (mu + nu * d - nv * (tu + bu * k)) + V[2] * (mv + nv * d + nu * (tu + bu * k)) + W[2] * (tw + bw * (1 - k * 0.4)), W[0] * Math.sin(an) - nn[1] * Math.cos(an), W[1] * Math.sin(an) + nn[0] * Math.cos(an), W[2] * Math.sin(an), 0, d, id, 15, 0, 0, 0.3, 0.19, 0.13)); } if (prev) for (let q = 0; q < 3; q++) { const z = (q + 1) % 3; B.t(prev[q], ring[q], ring[z]); B.t(prev[q], ring[z], prev[z]); } prev = ring; }
    }
  }
  if (c.det) for (const d of c.det) if (d.out) { box(B, c, A, d.u, d.v, d.w, d.hu, d.hv, d.hw, d.m, d.c, d.em, 0, slab ? 2 : d.w - d.hw < h + 0.01 && !d.sw ? 2 : 0, 0, d.su, d.sw);
    if (d.sg !== undefined) { B.lv = BIG; const u0 = (d.sg % 2) * 0.5, v0 = Math.floor(d.sg / 2) / 12, k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => put(d.u + p * (d.hu - 0.05), d.v + q * (d.hv - 0.04), d.w + d.hw + 0.004, W1, u0 + 0.004 + (p + 1) * 0.246, v0 + 0.002 + (1 - q) * 0.0396, 21, 0, [1, 1, 1], 1)); B.t(k[0], k[1], k[2]); B.t(k[0], k[2], k[3]); }
  } else box(B, c, A, d.u, d.v, d.w, d.hu, d.hv, d.hw, flat && d.m === M.METAL ? 15 : d.m, d.c, d.em, d.w < -0.02 && !slab ? 1 : slab ? 1 : flat && d.m === M.METAL ? 2 : 0, d.w > h - 0.03 && !slab && !d.sw ? 2 : 0, 0, d.su, d.sw);
}

const XF = `
uniform highp sampler2D uXf; uniform float uAlpha; attribute float aId; varying float vMoved;
vec3 qrot( vec4 q, vec3 v ) { return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
void place( inout vec3 p, inout vec3 n ) {
  int i = int( aId + 0.5 ); ivec2 c = ivec2( ( i & 127 ) * 4, i >> 7 ); vec4 T = texelFetch( uXf, c, 0 ); vMoved = min( T.w, 1.0 );
  if ( T.w > 1.5 ) { p = vec3( 0.0, -400.0, 0.0 ); return; } if ( T.w < 0.5 ) return;
  vec4 q = texelFetch( uXf, c + ivec2( 1, 0 ), 0 ), T0 = texelFetch( uXf, c + ivec2( 2, 0 ), 0 ), q0 = texelFetch( uXf, c + ivec2( 3, 0 ), 0 );
  p = mix( qrot( q0, p ) + T0.xyz, qrot( q, p ) + T.xyz, uAlpha ); n = normalize( mix( qrot( q0, n ), qrot( q, n ), uAlpha ) );
}`;
export const CUT = ` // see-through hole between the camera and the car, so walls never hide the driving
uniform vec3 uCar; uniform float uCut;
bool cutaway( vec3 w ) { if ( uCut < 0.01 ) return false; vec3 a = cameraPosition, d = uCar - a; float L = length( d ), t = dot( w - a, d ) / ( L * L ); if ( t < -0.05 || t > 0.93 ) return false; float r = length( w - a - d * clamp( t, 0.0, 1.0 ) ), R = mix( 1.1, 2.3, t ) * uCut; float e = 1.0 - smoothstep( R * 0.93, R, r ); return e > 0.02 + 0.96 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ); }
`;

export class Buildings {
  constructor(engine, city, tex) {
    this.e = engine; this.city = city; const n = city.chunks.length, W = 512, rows = Math.ceil(n / 128), H = rows + Math.ceil(SLOTS / 128); this.W = W; this.H = H; // the last rows belong to broken lumps
    this.data = new Float32Array(W * H * 4); this.tex = new THREE.DataTexture(this.data, W, H, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true; engine.renderer.initTexture(this.tex);
    this.uni = { uXf: { value: this.tex }, uAlpha: { value: 1 }, tA: { value: tex.a }, tN: { value: tex.n }, tH: { value: tex.h }, uCar: shared.uCar, uCut: shared.uCut };
    { const t = performance.now(), D = (this.dress = dress(city)), F = D.faces; this.uni.tFace = { value: D.map.t }; this.uni.uFace = { value: F.map((f) => new THREE.Vector4(f.A.U[0], f.A.U[2], (f.L + 0.6) * D.map.PX + f.at[0] - (f.b.x * f.A.U[0] + f.b.z * f.A.U[2]) * D.map.PX, f.at[1])) }; this.uni.uFaceS = { value: new THREE.Vector3(D.map.PX, 1 / D.map.W, 1 / D.map.H) }; this.dressMs = performance.now() - t;
    }
    this.last = []; this.lastL = []; this.lumps = new Lumps(this, rows * 128); this.stamp = new Int32Array(rows * 128 + SLOTS).fill(-1); this.set = new Uint8Array(rows * 128 + SLOTS); this.dirty = new Uint8Array(H); this.opaque = []; this.glass = [];
    this.material(); this.verts = 0; this.lumps.page(0); this.lumps.page(1); pit.pile = new Pile(this); // room for the first broken lumps is ready before anything breaks
  }
  material() {
    const U = this.uni, xfv = (s) => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + XF); };
    // two versions: only walls that may stand between the camera and the car can have a hole in them. The rest never discard, so the card can skip what is hidden
    const wall = (cut) => this.e.setup(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.FrontSide }), cut ? 'bldcut' : 'bld', (s) => {
      xfv(s);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aUv; attribute vec4 aData, aCol; uniform vec4 uFace[88]; uniform vec3 uFaceS; varying vec2 vU, vG; varying vec4 vC; varying vec3 vRest; flat varying vec4 vD;`)
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normal, placed = position; place( placed, objectNormal ); vU = aUv; vD = aData; vC = vec4( aCol.rgb * 1.35, aCol.a ); if ( aData.x < 2.5 ) vC.rgb = mix( vec3( dot( vC.rgb, vec3( 0.3, 0.59, 0.11 ) ) ), vC.rgb, 0.45 ); vRest = position; vG = vec2( 0.0 ); if ( aData.w > 0.5 ) { vec4 F = uFace[ int( aData.w + 0.5 ) - 1 ]; vG = ( vec2( dot( position.xz, F.xy ), position.y ) * uFaceS.x + F.zw ) * uFaceS.yz; }`).replace('#include <begin_vertex>', `vec3 transformed = placed;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform mediump sampler2DArray tA, tN, tH; uniform sampler2D tFace; varying vec2 vU, vG; varying vec4 vC; varying vec3 vRest; varying float vMoved; flat varying vec4 vD; float gIn, gSh = 1.0; const float SC[23] = float[23]( ${SCALE.map((v) => v.toFixed(4)).join(',')} ), DP[23] = float[23]( ${DEPTH.map((v) => v.toFixed(3)).join(',')} );
        float lum( vec3 c ) { return dot( c, vec3( 0.3, 0.59, 0.11 ) ); }
        ${NOISE}${CUT}`)
        .replace('#include <map_fragment>', `${cut ? 'if ( cutaway( vFogW ) ) discard;' : ''}
          float lay = vD.x, dist = length( vViewPosition ); int li = int( lay + 0.5 ); bool ins = mod( vD.y, 2.0 ) > 0.5, coated = vD.y > 1.5; vec2 suv = vU * SC[li], gx = dFdx( suv ), gy = dFdy( suv );
          vec3 fN = normalize( vNormal ), tT, tB; { vec3 q0 = dFdx( -vViewPosition ), q1 = dFdy( -vViewPosition ); vec2 d0 = dFdx( vU ), d1 = dFdy( vU ); vec3 c1 = cross( q1, fN ), c0 = cross( fN, q0 ); tT = c1 * d0.x + c0 * d1.x; tB = c1 * d0.y + c0 * d1.y; float dt = max( dot( tT, tT ), dot( tB, tB ) ), sc = dt == 0.0 ? 0.0 : inversesqrt( dt ); tT *= sc; tB *= sc; }
          float near = 1.0 - smoothstep( 18.0, 60.0, dist ), pk = 1.0 - smoothstep( 14.0, 24.0, dist );
          if ( DP[li] > 0.0 && pk > 0.0 && !coated ) { // relief: walk the view ray into the height map, then look back at the sun from where it lands
            vec3 V = normalize( vViewPosition ); float vz = max( dot( V, fN ), 0.22 ); vec2 P = vec2( dot( V, tT ), dot( V, tB ) ) / vz * DP[li] * SC[li] * pk; float n = mix( 12.0, 4.0, smoothstep( 0.25, 0.9, vz ) * 0.7 + 0.3 * ( 1.0 - pk ) ), st = 1.0 / n, z = 1.0, h = textureGrad( tH, vec3( suv, lay ), gx, gy ).r, ph = h; vec2 uv = suv;
            for ( int i = 0; i < 14; i++ ) { if ( h >= z ) break; z -= st; uv -= P * st; ph = h; h = textureGrad( tH, vec3( uv, lay ), gx, gy ).r; } if ( z < 1.0 ) { float a = h - z, b = z + st - ph; uv += P * st * clamp( a / max( a + b, 1e-4 ), 0.0, 1.0 ); } suv = uv;
            vec3 S = ( viewMatrix * vec4( uSun, 0.0 ) ).xyz; float sz = dot( S, fN ); if ( sz > 0.02 && !ins ) { float h0 = textureGrad( tH, vec3( suv, lay ), gx, gy ).r + 0.04, oc = 0.0; vec2 Q = vec2( dot( S, tT ), dot( S, tB ) ) / max( sz, 0.12 ) * DP[li] * SC[li]; for ( int i = 1; i < 5; i++ ) { float t = float( i ) / 4.0 * ( 1.0 - h0 ); oc = max( oc, textureGrad( tH, vec3( suv + Q * t, lay ), gx, gy ).r - h0 - t ); } gSh = 1.0 - pk * smoothstep( 0.0, 0.22, oc ) * 0.85; } }
          vec4 ta = textureGrad( tA, vec3( suv, lay ), gx, gy ); vec2 nm = textureGrad( tN, vec3( suv, lay ), gx, gy ).xy * 2.0 - 1.0;
          if ( !ins && ( li == 4 || li == 5 || li == 11 || li == 14 ) ) { float k = smoothstep( 0.4, 0.6, vn( vU * 0.37 + 5.0 ) ); vec3 s2 = vec3( suv + vec2( 0.37, 0.61 ), lay ); ta = mix( ta, textureGrad( tA, s2, gx, gy ), k ); nm = mix( nm, textureGrad( tN, s2, gx, gy ).xy * 2.0 - 1.0, k ); } // a second, shifted copy hides the repeat
          float cl = 1.0 - smoothstep( 2.5, 9.0, dist ); if ( cl > 0.0 && li != 21 && li != 15 ) { vec2 s5 = suv * 5.3 + 0.21; nm += ( textureGrad( tN, vec3( s5, lay ), gx * 5.3, gy * 5.3 ).xy * 2.0 - 1.0 ) * 0.45 * cl; ta.rgb *= mix( 1.0, clamp( lum( textureGrad( tA, vec3( s5, lay ), gx * 5.3, gy * 5.3 ).rgb ) / max( 0.02, lum( textureLod( tA, vec3( s5, lay ), 9.0 ).rgb ) ), 0.55, 1.6 ), 0.35 * cl ); } // grain that only shows up close
          bool wall = !ins && li != 21, big = wall && vD.w > 0.5; float mac = fbm( vRest.xz * 0.21 + vRest.yy * vec2( 0.17, 0.11 ) ), hw = vRest.x * 0.93 + vRest.z * 1.07; vec2 wp = vec2( hw, vRest.y ); float rough = ta.a;
          diffuseColor.rgb = li == 14 && wall ? vC.rgb * 0.8 * clamp( ta.rgb / vec3( 0.672, 0.631, 0.565 ), 0.4, 1.5 ) : ta.rgb * vC.rgb; diffuseColor.rgb *= 0.84 + 0.32 * mac;
          vec2 fa = vD.w > 0.5 ? texture2D( tFace, vG ).rg : vec2( 1.0 );
          if ( wall ) {
            vec4 gr = texture( tA, vec3( wp * 0.13, 22.0 ) ), gs = texture( tA, vec3( wp * vec2( 0.31, 0.045 ), 22.0 ) ); float g1 = lum( gr.rgb ) / 0.3, g2 = lum( gs.rgb ) / 0.3; // real grime from a stained concrete scan, once as patches and once pulled down into runs
            float run = smoothstep( 1.02, 0.55, g2 ) * smoothstep( 0.35, 0.7, vn( vec2( hw * 0.8, vRest.y * 0.09 ) ) ), low = 1.0 - smoothstep( 0.05, 1.3 + 0.9 * mac, vRest.y + 0.5 * ( g1 - 1.0 ) ), under = 1.0 - fa.g; float dirt = clamp( 0.5 * run + 0.55 * low + under * ( 0.55 + 0.6 * run ) + 0.32 * smoothstep( 0.95, 0.5, g1 ), 0.0, 0.92 ); if ( coated || li == 15 || li == 13 ) dirt *= 0.4; if ( li == 12 ) dirt *= 0.6;
            if ( big && ( li == 14 || li == 3 ) ) { // render that has blown off and shows the brick behind
              float c0 = vn( wp * 0.33 + 40.0 ) * 0.62 + vn( wp * 1.7 ) * 0.24 + vn( wp * 7.0 ) * 0.14 + 0.1 * low, th = li == 3 ? 0.86 : 0.775, ch = smoothstep( th, th + 0.012, c0 ), rim = smoothstep( th - 0.03, th, c0 ) * ( 1.0 - ch ); if ( ch > 0.0 ) { vec3 b = vec3( vU * SC[li == 3 ? 5 : 0], li == 3 ? 5.0 : 0.0 ); vec4 bk = texture( tA, b ); diffuseColor.rgb = mix( diffuseColor.rgb, bk.rgb * 0.8, ch ); nm = mix( nm, texture( tN, b ).xy * 2.0 - 1.0, ch ); rough = mix( rough, 0.95, ch ); } diffuseColor.rgb *= 1.0 - 0.28 * rim; if ( near > 0.0 ) { vec2 ge = vec2( dFdx( c0 ), dFdy( c0 ) ); nm -= near * rim * normalize( vec2( ge.x, ge.y ) + 1e-6 ) * 0.5; } }
            if ( big && ( li == 4 || li == 3 || li == 14 || li == 12 ) && near > 0.0 ) { float v = vn( wp * 0.9 + 1.7 * vn( wp * 0.7 + 3.0 ) + 0.3 * vn( wp * 6.0 ) + 0.09 * vn( wp * 23.0 ) ), w = fwidth( v ) + 0.004, ck = smoothstep( w, 0.0, abs( v - 0.5 ) ) * smoothstep( 0.7, 0.8, vn( wp * 0.21 + 70.0 ) ) * near; diffuseColor.rgb *= 1.0 - 0.5 * ck; } // hairline cracks
            if ( li < 3 ) { float ef = smoothstep( 0.6, 0.85, vn( wp * vec2( 0.5, 0.35 ) + 20.0 ) ) * smoothstep( 0.9, 1.25, g1 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.5, 0.47, 0.43 ), 0.22 * ef ); diffuseColor.rgb *= 0.86 + 0.28 * vn( wp * vec2( 1.1, 2.3 ) ); } // salt bloom on brick
            diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.36, 0.33, 0.29 ), dirt ); rough = mix( rough, 0.93, dirt * 0.6 );
            if ( li == 15 || li == 13 || li == 4 ) { float ru = ( li == 15 && vC.r + vC.g + vC.b > 1.6 ? 0.4 : 1.0 ) * smoothstep( 0.62, 0.86, fbm( vRest.xz * 1.9 + vRest.yy * vec2( 0.7, 1.3 ) ) ) * ( li == 4 ? 0.3 : 0.6 ); diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.42 + vec3( 0.06, 0.026, 0.01 ), ru ); rough = mix( rough, 0.9, ru ); } }
          float dusty = vMoved * ( 0.25 + 0.5 * mac ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.335, 0.3 ), dusty * ( li == 5 ? 0.25 : 0.62 ) );`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp( coated ? 0.3 + 0.16 * mac + 0.2 * ( rough - 0.6 ) : rough, 0.05, 1.0 ); roughnessFactor = mix( roughnessFactor, 0.95, dusty );`)
        .replace('#include <metalnessmap_fragment>', `float metalnessFactor = coated ? 0.65 * ( 1.0 - dusty ) : li == 13 ? 0.35 * ( 1.0 - dusty ) : 0.0;`)
        .replace('#include <normal_fragment_maps>', `{ nm *= coated ? 0.1 : li == 15 ? 0.18 : li == 14 ? 0.55 : li == 5 ? 1.5 : 1.25; normal = normalize( tT * nm.x + tB * nm.y + normal * sqrt( max( 0.05, 1.0 - dot( nm, nm ) ) ) ); }`)
        .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vC.rgb * vD.z / 32.0 * ( 1.0 - vMoved ) * ( ins ? 1.0 : 0.12 + 3.0 * uNight ); if ( li == 21 ) totalEmissiveRadiance += ta.rgb * ta.rgb * uNight * 2.4 * ( 1.0 - vMoved );`)
        .replace('#include <aomap_fragment>', `gIn = ins ? mix( 0.3, 0.85, vMoved ) : mix( fa.r, 1.0, vMoved * 0.6 ); gIn *= vC.a; reflectedLight.directDiffuse *= mix( 1.0, fa.r, 0.45 * ( 1.0 - vMoved ) ) * gSh; reflectedLight.directSpecular *= gSh; reflectedLight.indirectDiffuse *= gIn; reflectedLight.indirectSpecular *= gIn * ( ins ? 0.55 : 1.0 );`);
    });
    this.mat = wall(false); this.matCut = wall(true);
    const d = (this.depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })); d.onBeforeCompile = (s) => { xfv(s); s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position, nn = vec3( 0.0, 1.0, 0.0 ); place( transformed, nn );`); }; d.customProgramCacheKey = () => 'bldDepth';
    const g = (this.gmat = new THREE.MeshStandardMaterial({ roughness: 0.04, metalness: 0, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1 }));
    this.e.setup(g, 'glass', (s) => {
      xfv(s);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aData, aCol; varying vec4 vC; flat varying vec4 vD; flat varying float vId; varying vec3 vRest;`).replace('#include <beginnormal_vertex>', `vec3 objectNormal = normal, placed = position; place( placed, objectNormal ); vD = aData; vC = aCol; vRest = position; vId = aId;`).replace('#include <begin_vertex>', `vec3 transformed = placed;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vC; flat varying vec4 vD; flat varying float vId; varying vec3 vRest; varying float vMoved;\n${NOISE}${CUT}`)
        .replace('#include <map_fragment>', `if ( cutaway( vFogW ) ) discard; diffuseColor.rgb = vC.rgb * 0.05;`)
        .replace('#include <normal_fragment_maps>', `normal = normalize( normal + 0.022 * ( vec3( h21( vec2( vId, 1.7 ) ), h21( vec2( vId, 5.1 ) ), h21( vec2( vId, 9.3 ) ) ) - 0.5 ) + 0.014 * ( vec3( vn( vRest.xy * 0.9 + vRest.z ), vn( vRest.yz * 0.9 + vRest.x ), vn( vRest.zx * 0.9 + vRest.y ) ) - 0.5 ) );`)
        .replace('#include <opaque_fragment>', `float fr = 0.05 + 0.95 * pow( 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ), 5.0 ); float up = vD.y; float tintA = mix( 0.12, 0.62, up ) ; vec3 refl = reflectedLight.indirectSpecular * mix( 1.6, 5.2, up );
          { // the other side of the street in the glass: a row of fronts with windows, lit by the same sun, and the road below
            vec3 wn = inverseTransformDirection( normal, viewMatrix ), rd = reflect( normalize( vFogW - cameraPosition ), wn ); float hl = max( length( rd.xz ), 0.05 ), ax = abs( wn.x ) > abs( wn.z ) ? 1.0 : 0.0, D = 26.0; vec2 pl = ax > 0.5 ? vec2( vFogW.z + rd.z / max( abs( rd.x ), 0.08 ) * D, vFogW.y + rd.y / max( abs( rd.x ), 0.08 ) * D ) : vec2( vFogW.x + rd.x / max( abs( rd.z ), 0.08 ) * D, vFogW.y + rd.y / max( abs( rd.z ), 0.08 ) * D );
            float ce = floor( pl.x / 17.0 ), q1 = h21( vec2( ce, 3.0 + ax ) ), q2 = h21( vec2( ce, 9.0 + ax ) ), top = q1 < 0.22 ? 0.0 : 6.0 + 17.0 * q2, blur = clamp( fwidth( pl.y ) * 2.0, 0.05, 2.0 ), hit = smoothstep( top + blur, top - blur, pl.y ) * smoothstep( 0.0, 0.6, 8.5 - abs( fract( pl.x / 17.0 ) - 0.5 ) * 17.0 ); vec3 fc = q1 < 0.5 ? vec3( 0.3, 0.17, 0.12 ) : q1 < 0.75 ? vec3( 0.42, 0.39, 0.34 ) : vec3( 0.3, 0.3, 0.3 ); vec2 wf = abs( fract( pl / vec2( 2.4, 3.3 ) ) - 0.5 ); float ww = smoothstep( 0.3 + blur * 0.2, 0.26, wf.x ) * smoothstep( 0.32 + blur * 0.2, 0.28, wf.y ); fc = mix( fc, vec3( 0.05, 0.06, 0.07 ), ww * 0.85 * smoothstep( 1.2, 0.2, blur ) );
            vec3 fw = -( ax > 0.5 ? vec3( sign( rd.x ), 0, 0 ) : vec3( 0, 0, sign( rd.z ) ) ); vec3 fl = fc * ( uSunCol * 1.5 * max( dot( fw, uSun ), 0.0 ) + uAmb * 0.75 ) + uNight * ww * step( 0.6, h21( floor( pl / vec2( 2.4, 3.3 ) ) ) ) * vec3( 0.9, 0.55, 0.26 ); vec3 rdc = vec3( 0.09, 0.09, 0.095 ) * ( uSunCol * uSun.y * 1.2 + uAmb * 0.7 ); fl = mix( rdc, fl, smoothstep( -0.4, 0.2, pl.y ) ); float gone = max( hit, smoothstep( 0.2, -0.4, pl.y ) ) * ( 1.0 - vMoved ); float k = ( 0.045 + 0.955 * pow( 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ), 5.0 ) ) * mix( 1.6, 5.2, up ); refl = mix( refl, fl * k, gone * 0.9 ); }
          refl += reflectedLight.directSpecular * mix( 1.6, 5.2, up );
          float grime = smoothstep( 0.45, 0.8, fbm( vRest.xy * 1.3 + vRest.zz ) ) * 0.06; float hr = h21( vec2( vId, 3.7 ) ); vec3 lit = ( vD.z > 0.5 || hr < 0.34 * uNight ) && vMoved < 0.5 ? mix( vec3( 1.0, 0.62, 0.28 ), vec3( 0.85, 0.9, 1.0 ), step( 0.8, fract( hr * 37.0 ) ) ) * ( 0.25 + 2.2 * uNight ) * ( 0.55 + 0.9 * fract( hr * 91.0 ) ) * ( 0.75 + 0.35 * vn( vRest.xy * 1.6 + vRest.z ) ) : vec3( 0.0 );
          outgoingLight = refl + ( vC.rgb * 0.05 * tintA + grime * 0.25 ) + lit * 0.28; gl_FragColor = vec4( outgoingLight, clamp( tintA + fr * 0.6 + grime, 0.0, 0.96 ) );`)
        .replace('#include <premultiplied_alpha_fragment>', '');
    });
  }
  /** Build one building's meshes (called in slices so loading can show progress). */
  build(b) {
    const C = this.city.chunks, B = new Buf(b.count * 80), G = new Buf(4096), flat = b.style === 'tower';
    for (let i = b.first; i < b.first + b.count; i++) {
      const c = C[i];
      if (c.k === K.GLASS) { const A = AX[c.orient], P = c.p, tw = b.style === 'tower' ? 255 : b.style === 'office' ? 190 : 0; for (const s of [1]) { const k = P.map((p) => G.v(c.x + A.U[0] * p[0] + A.V[0] * p[1], c.y + A.U[1] * p[0] + A.V[1] * p[1], c.z + A.U[2] * p[0] + A.V[2] * p[1], A.W[0] * s, A.W[1] * s, A.W[2] * s, 0, 0, i, 15, tw / 255, c.lit, c.tint[0], c.tint[1], c.tint[2])); G.t(k[0], k[1], k[2]); G.t(k[0], k[2], k[3]); } continue; }
      if (c.k === K.FURN) { B.fix = TINY; furniture(B, c); B.fix = undefined; } else if (c.roof) rooftop(B, c); else piece(B, c, flat);
    }
    const bs = new THREE.Sphere(new THREE.Vector3(b.x, b.H / 2, b.z), Math.hypot(b.W / 2 + 2, b.D / 2 + 2, b.H / 2 + 9));
    const m = new THREE.Mesh(B.geometry(), this.mat); m.geometry.boundingSphere = bs.clone(); m.castShadow = m.receiveShadow = true; m.customDepthMaterial = this.depth; m.matrixAutoUpdate = false; this.e.scene.add(m); this.opaque.push(m); this.parts(m, b); this.verts += B.n; this.tris = (this.tris || 0) + B.ni / 3;
    if (G.n) { const g = new THREE.Mesh(G.geometry(), this.gmat); g.geometry.boundingSphere = bs.clone(); g.receiveShadow = true; g.matrixAutoUpdate = false; g.renderOrder = 10; this.e.scene.add(g); this.glass.push(g); } else this.glass.push(null);
  }
  /** Tell a building's mesh which run of triangles each pass gets. */
  parts(m, b) {
    const g = m.geometry, at = g.userData.at, run = (p, q) => { g.drawRange.start = at[p]; g.drawRange.count = at[q] - at[p]; }, E = this.e;
    m.onBeforeRender = (R, s, cam) => {
      if (cam !== E.camera) { if (m.woke) run(BIG, EDGE + 1); else run(BACK, SMALL); return; } const p = cam.position, d = Math.hypot(Math.max(0, Math.abs(p.x - b.x) - b.W / 2), Math.max(0, p.y - b.H), Math.max(0, Math.abs(p.z - b.z) - b.D / 2)) * cam.fov / 62 * 900 / E.renderer.domElement.height;
      if (m.woke) run(BIG, EDGE + 1); else run(BACK, d < FAR_TINY ? TORN : d < FAR_SMALL ? TINY : SMALL);
    };
    m.onBeforeShadow = (R, o, cam, sc) => { const i = E.cull.slice(sc); if (m.woke) run(BIG, EDGE + 1); else run(FRONT, i ? SMALL : TINY); };
  }
  gone(list) { const D = this.data, C = this.city.chunks; for (let i of list) { if (i < C.length && C[i].k !== K.GLASS && C[i].k !== K.FURN) this.wake(C[i].b); if (i >= FRAG) { i = this.lumps.drop(i); if (i < 0) continue; } const o = i * 16; D[o + 3] = 2; this.dirty[i >> 7] = 1; } }
  /** Feed one physics tick: ids + transforms of every piece that moved. */
  tick(t, ids, xf, n) {
    const D = this.data, C = this.city.chunks, NC = C.length, L = this.lumps, base = L.base;
    for (const list of [this.last, this.lastL]) for (const i of list) if (this.stamp[i] !== t) { const o = i * 16; if (D[o + 3] === 1) this.rest(i < NC ? C[i] : L.at[i - base], o); for (let k = 0; k < 3; k++) { D[o + 8 + k] = D[o + k]; } for (let k = 4; k < 8; k++) D[o + 8 + k] = D[o + k]; this.dirty[i >> 7] = 1; }
    const now = [], nowL = []; // the crowd looks through `last`, so it holds whole pieces only
    for (let j = 0; j < n; j++) {
      let i = ids[j], c = C[i]; if (i >= NC) { if (i < FRAG) continue; const w = i; i = L.map.has(w) ? L.map.get(w) + base : L.make(w); if (i < 0) continue; c = L.at[i - base]; if (this.stamp[i] < 0 || D[i * 16 + 3] > 1.5) D[i * 16 + 3] = this.set[i] = 0; } const o = i * 16, s = j * 7; if (D[o + 3] > 1.5) continue; (i < NC ? now : nowL).push(i); this.stamp[i] = t; this.dirty[i >> 7] = 1;
      if (D[o + 3] < 0.5) { D[o + 8] = D[o + 9] = D[o + 10] = D[o + 12] = D[o + 13] = D[o + 14] = 0; D[o + 15] = 1; if (i < NC) this.wake(c.b); else { D[o + 8] = NaN; } } else for (let k = 0; k < 8; k++) if (k !== 3) D[o + 8 + k] = D[o + k];
      const qx = xf[s + 3], qy = xf[s + 4], qz = xf[s + 5], qw = xf[s + 6], x = c.x, y = c.y, z = c.z, tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
      D[o] = xf[s] - (x + qw * tx + qy * tz - qz * ty); D[o + 1] = xf[s + 1] - (y + qw * ty + qz * tx - qx * tz); D[o + 2] = xf[s + 2] - (z + qw * tz + qx * ty - qy * tx); D[o + 3] = 1; D[o + 4] = qx; D[o + 5] = qy; D[o + 6] = qz; D[o + 7] = qw; if (D[o + 8] !== D[o + 8]) for (let k = 0; k < 8; k++) if (k !== 3) D[o + 8 + k] = D[o + k]; // a new lump starts where it is
      if (qx * D[o + 12] + qy * D[o + 13] + qz * D[o + 14] + qw * D[o + 15] < 0) for (let k = 12; k < 16; k++) D[o + k] = -D[o + k];
    }
    this.last = now; this.lastL = nowL;
  }
  /** A piece has come to rest: the pile is that much higher now, and small stuff settles round it. */
  rest(c, o) {
    if (!c) return; const D = this.data, qx = D[o + 4], qy = D[o + 5], qz = D[o + 6], qw = D[o + 7], rot = (x, y, z) => { const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x); return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx]; };
    const p = rot(c.x, c.y, c.z), k = c.c || c, l = c.l || c, x = p[0] + D[o], y = p[1] + D[o + 1], z = p[2] + D[o + 2]; if (y > 9 || k.k === K.FURN || k.k === K.ROOFTOP || k.k === K.GLASS) return; const up = Math.abs(rot(...AX[k.orient].W)[1]), w = Math.sqrt(l.area) / 2, top = y + up * l.t / 2 + Math.sqrt(1 - Math.min(1, up * up)) * w * 0.7; if (top < 0.1 || top > heap.at(x, z) + 1) return; // higher than that it lies on a floor that still stands
    heap.raise(x, z, Math.max(0.5, w * (0.4 + 0.6 * up)), top); if (pit.bits && !this.set[o >> 4]) this.set[o >> 4] = 1, pit.bits.dress(x, top, z, w, k, BITS[k.mf] || BITS[4]);
  }
  wake(b) { const m = this.opaque[b]; if (m && !m.woke) { m.woke = 1; m.geometry.boundingSphere.radius += 45; if (this.glass[b]) this.glass[b].geometry.boundingSphere.radius += 45; } }
  /** Give the hole-cutting material to the few buildings near the line from the camera to the car. */
  pick() {
    const a = this.e.camera.position, c = shared.uCar.value, on = shared.uCut.value > 0.01, B = this.city.buildings, first = (this.fr = (this.fr || 0) + 1) < 4;
    for (let i = 0; i < B.length; i++) { const m = this.opaque[i], b = B[i]; if (!m) continue; let hit = first && i === 0; if (on && !hit) { const g = m.woke ? 14 : 3; let t0 = 0, t1 = 1; for (const [p, q, lo, hi] of [[a.x, c.x, b.x - b.W / 2 - g, b.x + b.W / 2 + g], [a.z, c.z, b.z - b.D / 2 - g, b.z + b.D / 2 + g], [a.y, c.y, -5, b.H + 12]]) { const d = q - p; if (Math.abs(d) < 1e-5) { if (p < lo || p > hi) t1 = -1; continue; } const u = (lo - p) / d, v = (hi - p) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } hit = t0 <= t1; } const w = hit ? this.matCut : this.mat; if (m.material !== w) m.material = w; }
  }
  upload(alpha) {
    this.pick();
    this.uni.uAlpha.value = alpha; const R = this.e.renderer, gl = R.getContext(); let any = false; for (let y = 0; y < this.H; y++) if (this.dirty[y]) { any = true; break; } if (!any) return;
    const t = R.properties.get(this.tex).__webglTexture; R.state.activeTexture(gl.TEXTURE0); R.state.bindTexture(gl.TEXTURE_2D, t); const px = (k, v) => R.state.pixelStorei ? R.state.pixelStorei(k, v) : gl.pixelStorei(k, v); px(gl.UNPACK_FLIP_Y_WEBGL, false); px(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); px(gl.UNPACK_ALIGNMENT, 4); px(gl.UNPACK_ROW_LENGTH, 0); px(gl.UNPACK_SKIP_ROWS, 0); px(gl.UNPACK_SKIP_PIXELS, 0);
    for (let y = 0; y < this.H; y++) if (this.dirty[y]) { let e = y; while (e < this.H && this.dirty[e]) this.dirty[e++] = 0; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, this.W, e - y, gl.RGBA, gl.FLOAT, this.data, y * this.W * 4); y = e; }
  }
  reset() { const D = this.data; this.lumps.reset(); this.opaque.forEach((m, i) => { if (!m?.woke) return; m.woke = 0; m.geometry.boundingSphere.radius -= 45; if (this.glass[i]) this.glass[i].geometry.boundingSphere.radius -= 45; }); for (let i = 0; i < this.stamp.length; i++) D[i * 16 + 3] = i < this.lumps.base ? 0 : 2; this.dirty.fill(1); this.last = []; this.lastL = []; this.stamp.fill(-1); this.set.fill(0); }
}
