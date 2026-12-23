import { hash3, mulberry, clipHalf, polyArea, polyCentroid } from './util.js';
import { AX } from './defs.js';

/* A structural piece that is hit hard comes apart into irregular lumps. The physics and the page cut it with the same
 * function, so a lump travels between them as one number: FRAG + piece * 16 + its place in the list. */
export const FRAG = 1 << 20;
const SIZE = [0.36, 1.15, 0.46, 1, 0.8, 1, 1]; // m2 of face per lump, by kind of piece
const memo = new Map();

export function lumps(c) {
  let out = memo.get(c.id); if (out) return out; if (memo.size > 3000) memo.clear();
  const r = mulberry(hash3(c.id, 77, 5)), n = Math.max(2, Math.min(13, Math.round(c.area / SIZE[c.k] * r.range(0.8, 1.2)))), cell = Math.sqrt(c.area / n), dens = c.mass / (c.area * c.t), S = [];
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [u, v] of c.p) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  for (let i = 0; i < n; i++) { // sites keep their distance; a weight on each makes some lumps big and some small
    let b = null, bd = -1e9; for (let k = 0; k < 5; k++) { const u = r.range(u0, u1), v = r.range(v0, v1); let d = 1e9; for (const s of S) d = Math.min(d, Math.hypot(s[0] - u, s[1] - v) - Math.sqrt(Math.abs(s[2])) * 0.5); if (d > bd) { bd = d; b = [u, v]; } }
    const w = r.range(-0.55, 0.62) * cell; S.push([b[0], b[1], w * Math.abs(w)]);
  }
  out = []; const A = AX[c.orient];
  for (let i = 0; i < n; i++) {
    let q = { p: c.p, e: c.e };
    for (let j = 0; j < n && q.p.length > 2; j++) if (j !== i) { const a = S[i], b = S[j], id = 16 + (hash3(c.id, Math.min(i, j) * 32 + Math.max(i, j), 91) & 0x3fffffff); q = clipHalf(q, b[0] - a[0], b[1] - a[1], (b[0] * b[0] + b[1] * b[1] - a[0] * a[0] - a[1] * a[1] + a[2] - b[2]) / 2, i < j ? id : -id); }
    if (q.p.length < 3) continue; const area = polyArea(q.p); if (area < 0.02) continue;
    const [cu, cv] = polyCentroid(q.p), leaf = c.t > 0.24 && r() < 0.34 ? r.range(0.42, 0.7) : 1, t = c.t * leaf, side = leaf < 1 ? (r() < 0.5 ? 1 : -1) : 0, w = side * (c.t - t) / 2; // some split through the thickness as well
    out.push({ n: out.length, p: q.p.map(([u, v]) => [u - cu, v - cv]), e: q.e, cu, cv, w, t, side, area, mass: area * t * dens, x: A.U[0] * cu + A.V[0] * cv + A.W[0] * w, y: A.U[1] * cu + A.V[1] * cv + A.W[1] * w, z: A.U[2] * cu + A.V[2] * cv + A.W[2] * w });
  }
  memo.set(c.id, out); return out;
}
