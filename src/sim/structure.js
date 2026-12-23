import { K, KTOUGH, KSPAN, BASE_Y } from '../shared/defs.js';
import { mulberry } from '../shared/util.js';

// adjacency type, seen from the dependent piece
export const REST = 0, LATERAL = 1, HANG = 2;

/** Finds which pieces touch, so load can travel through the building. */
export function buildBonds(city) {
  const C = city.chunks, n = C.length, lists = new Array(n);
  for (let i = 0; i < n; i++) lists[i] = [];
  const cell = 2.6, E = 0.09;
  for (const b of city.buildings) {
    const grid = new Map(), key = (i, j, k) => ((i + 512) * 1024 + (j + 512)) * 256 + k + 8;
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = C[id];
      const i0 = Math.floor((c.x - c.hx - E) / cell), i1 = Math.floor((c.x + c.hx + E) / cell);
      const j0 = Math.floor((c.z - c.hz - E) / cell), j1 = Math.floor((c.z + c.hz + E) / cell);
      const k0 = Math.floor((c.y - c.hy - E) / cell), k1 = Math.floor((c.y + c.hy + E) / cell);
      const seen = new Set();
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
        const kk = key(i, j, k); let g = grid.get(kk);
        if (!g) grid.set(kk, (g = []));
        for (const o of g) {
          if (seen.has(o)) continue; seen.add(o);
          const d = C[o];
          const ox = Math.min(c.x + c.hx, d.x + d.hx) - Math.max(c.x - c.hx, d.x - d.hx);
          const oy = Math.min(c.y + c.hy, d.y + d.hy) - Math.max(c.y - c.hy, d.y - d.hy);
          const oz = Math.min(c.z + c.hz, d.z + d.hz) - Math.max(c.z - c.hz, d.z - d.hz);
          if (ox < -E || oy < -E || oz < -E) continue;
          const pos = (ox > 0.02) + (oy > 0.02) + (oz > 0.02);
          if (pos < 2) continue;
          // contact axis: the least overlapping one, ignoring the shared plane of coplanar pieces
          let ax = ox, ay = oy, az = oz;
          if (c.orient === d.orient && c.k !== K.COL) { if (c.orient === 4) { if (Math.abs(c.y - d.y) < 0.05) ay = 1e9; } else if (c.orient % 2 === 0) { if (Math.abs(c.z - d.z) < 0.05) az = 1e9; } else if (Math.abs(c.x - d.x) < 0.05) ax = 1e9; }
          const vertical = ay <= ax && ay <= az;
          const furn = c.k === K.FURN || d.k === K.FURN;
          if (furn && !vertical) continue;
          const lat = Math.hypot(c.x - d.x, c.z - d.z);
          const wallish = c.k === K.WALL && d.k === K.WALL;
          if (vertical) {
            const up = c.y > d.y ? id : o, lo = up === id ? o : id;
            lists[up].push(lo, REST, 0.05); lists[lo].push(up, HANG, wallish ? 1.3 : 2.2);
          } else {
            const w = Math.max(0.3, lat) * (wallish ? 0.8 : 1);
            lists[id].push(o, LATERAL, w); lists[o].push(id, LATERAL, w);
          }
        }
        g.push(id);
      }
    }
  }
  const start = new Int32Array(n + 1);
  let tot = 0;
  for (let i = 0; i < n; i++) { start[i] = tot; tot += lists[i].length / 3; }
  start[n] = tot;
  const to = new Int32Array(tot), type = new Uint8Array(tot), cost = new Float32Array(tot);
  for (let i = 0, q = 0; i < n; i++) for (let j = 0; j < lists[i].length; j += 3) { to[q] = lists[i][j]; type[q] = lists[i][j + 1]; cost[q++] = lists[i][j + 2]; }
  return { start, to, type, cost, broken: new Uint8Array(tot) };
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const NB = 220, QS = 0.08;
const buckets = Array.from({ length: NB }, () => []);

/** Live structural state of one building. */
export class Structure {
  constructor(sim, b) {
    this.sim = sim; this.b = b; this.dirty = false; this.next = 0; this.active = false;
    this.rng = mulberry(b.id * 977 + 5);
    const n = b.count, C = sim.city.chunks;
    this.reach = new Float32Array(n);           // cantilever distance to solid support
    this.limit = new Float32Array(n);
    this.doom = new Int32Array(n);
    this.supports = b.supports.map((s) => ({ ...s, hp: 1, fat: 0, alive: true, crush: 0 }));
    this.byStorey = Array.from({ length: b.floors }, () => []);
    for (const s of this.supports) this.byStorey[s.s].push(s);
    this.owner = new Map();
    for (const s of this.supports) for (const c of s.ch) this.owner.set(c, s);
    this.solve();
    for (let i = 0; i < n; i++) { const c = C[b.first + i]; this.limit[i] = Math.max(KSPAN[c.k] * this.rng.range(0.85, 1.15), Math.min(this.reach[i], 12) * 1.3 + 0.6); }
    // design stress of the undamaged building defines each storey's capacity
    this.cap = new Float32Array(b.floors); this.area0 = new Float32Array(b.floors);
    for (let s = 0; s < b.floors; s++) { const r = this.stress(s); this.cap[s] = r.mean * b.sf; this.area0[s] = r.A; }
    this.mass0 = this.massAbove(0).m; this.massT = this.massAbove(-1).m; this.fallen = false; this.toppled = new Uint8Array(b.floors);
  }
  /** Dijkstra from the foundations: horizontal travel is expensive, resting on something is nearly free. */
  solve() {
    const { b, sim, reach } = this, C = sim.city.chunks, st = sim.state, B = sim.bonds, f = b.first, n = b.count;
    reach.fill(1e3);
    for (let i = 0; i < NB; i++) buckets[i].length = 0;
    for (let i = 0; i < n; i++) { const c = C[f + i]; if (st[f + i] === 0 && c.k !== K.GLASS && c.y - c.hy < BASE_Y + 0.05) { reach[i] = 0; buckets[0].push(i); } }
    for (let q = 0; q < NB; q++) {
      const bk = buckets[q];
      for (let h = 0; h < bk.length; h++) {
        const i = bk[h], ri = reach[i];
        if (Math.floor(ri / QS) !== q) continue;
        const id = f + i, k = C[id].k;
        if (k === K.GLASS || k === K.FURN || k === K.ROOFTOP) continue; // cannot carry others
        for (let e = B.start[id]; e < B.start[id + 1]; e++) {
          const o = B.to[e]; if (st[o] !== 0 || B.broken[e]) continue;
          const ok = C[o].k; if (k === K.PART && ok !== K.PART && ok !== K.GLASS) continue;
          // edge is stored as (dependent=id -> o); flip its meaning for o depending on id
          const t = B.type[e]; let w = B.cost[e];
          if (t === REST) w = ok === K.COL || ok === K.SLAB ? 2.6 : 1.5; else if (t === HANG) w = 0.05;
          const r = ri + w, j = o - f;
          if (r < reach[j] - 1e-3) { reach[j] = r; const z = Math.floor(r / QS); if (z < NB) buckets[z].push(j); }
        }
      }
    }
  }
  massAbove(s) {
    const { b, sim } = this, C = sim.city.chunks, st = sim.state; let m = 0, x = 0, z = 0, y = 0;
    for (let i = b.first; i < b.first + b.count; i++) if (st[i] === 0) { const c = C[i]; if (c.level > s) { m += c.mass; x += c.mass * c.x; z += c.mass * c.z; y += c.mass * c.y; } }
    return m > 0 ? { m, x: x / m, z: z / m, y: y / m } : { m: 0, x: b.x, z: b.z, y: 0 };
  }
  /** Beam theory over the storey's surviving columns and piers: axial load plus bending from eccentricity. */
  stress(s) {
    const L = this.byStorey[s], P = this.massAbove(s); let A = 0, x0 = 0, z0 = 0;
    for (const q of L) if (q.alive) { const a = q.A * q.hp; A += a; x0 += a * q.x; z0 += a * q.z; }
    if (A < 1e-3 || P.m <= 0) return { A, P, mean: 0, max: P.m > 0 ? 1e9 : 0, x0: P.x, z0: P.z };
    x0 /= A; z0 /= A;
    let xx = 1, zz = 1, xz = 0;
    for (const q of L) if (q.alive) { const a = q.A * q.hp, dx = q.x - x0, dz = q.z - z0; xx += a * dx * dx; zz += a * dz * dz; xz += a * dx * dz; }
    const mx = P.m * (P.x - x0), mz = P.m * (P.z - z0), det = xx * zz - xz * xz;
    const ka = det > 1 ? (mx * zz - mz * xz) / det : 0, kb = det > 1 ? (mz * xx - mx * xz) / det : 0;
    let max = 0;
    for (const q of L) if (q.alive) { q.sig = P.m / A + ka * (q.x - x0) + kb * (q.z - z0); if (q.sig > max) max = q.sig; }
    return { A, P, mean: P.m / A, max, x0, z0 };
  }
  hurt(chunkId, amount) { const s = this.owner.get(chunkId); if (s && s.alive) { s.hp = Math.max(0.05, s.hp - amount); this.touch(); } }
  /** A heavy hit racks the whole frame around it, not just the pieces it touches. */
  shock(level, x, z, E, R, most = 0.2) {
    const L = this.byStorey[Math.min(level, this.b.floors - 1)], k = Math.min(1, E / 5e5) * most; if (!L) return;
    for (const q of L) if (q.alive) { const d = Math.hypot(q.x - x, q.z - z); if (d < R) q.hp = Math.max(0.12, q.hp - k * (1 - d / R)); }
    this.touch();
  }
  /** The ground jumps: a sound building only loses its windows, one that is already hurt may go. */
  jolt(k) {
    for (let s = 0; s < Math.min(2, this.b.floors); s++) { let left = 0, all = 0; for (const q of this.byStorey[s]) { all += q.A; if (q.alive) left += q.A * q.hp; } const hurt = left < all * 0.85; for (const q of this.byStorey[s]) if (q.alive) q.hp = Math.min(q.hp, Math.max(hurt ? 0.3 : 0.96, q.hp - k * (hurt ? 0.1 : 0.03))); }
    this.touch();
  }
  touch() { this.dirty = true; this.active = true; }
  /** Load on each storey while the building is still whole. */
  baseline() { this.u0 = []; for (let i = 0; i < this.b.floors; i++) { const r = this.stress(i); this.u0[i] = this.cap[i] ? Math.min(0.9, r.max / this.cap[i]) : 1; } }

  update(tick, dt) {
    if (!this.active) return;
    const { b, sim } = this, st = sim.state, f = b.first, C = sim.city.chunks;
    for (const s of this.supports) if (s.alive) {
      if (s.crush && tick >= s.crush) { s.alive = false; sim.crushSupport(s, this); this.dirty = true; continue; }
      for (const c of s.ch) if (st[c] !== 0) { s.alive = false; this.dirty = true; break; }
    }
    let busy = false;
    // --- storeys: overload fatigue, then progressive failure -----------------
    for (let s = 0; s < b.floors; s++) {
      if (this.toppled[s]) continue;
      const r = this.stress(s); if (r.P.m < 200 || !this.cap[s]) continue;
      const util = r.max / this.cap[s], left = r.A / this.area0[s];
      if (util > 0.92) {
        busy = true;
        for (const q of this.byStorey[s]) if (q.alive) {
          const u = q.sig / this.cap[s]; if (u <= 0.92) continue;
          q.fat += dt * (u < 1 ? (u - 0.92) * 5 : 0.4 + 7 * Math.pow(u - 1, 1.25));
          if (this.rng() < 0.03) sim.fx('creak', q.x, this.b.y[s] + 2, q.z, clamp01(u - 0.9), b.id);
          if (q.fat > 1) { q.alive = false; sim.crushSupport(q, this); this.dirty = true; }
        }
      }
      else if (left < 0.94 && util > this.u0[s] * 1.07) { // wounded: the overloaded columns creep, groan and finally buckle
        busy = true; const lim = this.cap[s] * this.u0[s];
        for (const q of this.byStorey[s]) if (q.alive) { const u = q.sig / lim; if (u < 1.07) continue; q.fat += dt * Math.min(0.45, 0.05 + (u - 1.07) * 1.5); if (this.rng() < 0.006) sim.fx('creak', q.x, this.b.y[s] + 2, q.z, 0.5, b.id); if (q.fat > 1) { q.alive = false; sim.crushSupport(q, this); this.dirty = true; } }
      }
      if (left < 0.36 || util > 2.7) { this.topple(s, r, tick); this.dirty = true; busy = true; break; }
    }
    // --- pieces that lost their path to the ground -----------------------------
    if (this.dirty && tick >= this.next) {
      this.dirty = false; this.next = tick + 3; this.solve();
      let any = false;
      for (let i = 0; i < b.count; i++) {
        if (st[f + i] !== 0) { this.doom[i] = 0; continue; }
        if (this.reach[i] > this.limit[i]) { if (!this.doom[i]) this.doom[i] = tick + Math.floor(this.rng.range(2, this.reach[i] > 900 ? 9 : 34)); any = true; } else this.doom[i] = 0;
      }
      this.hasDoom = any;
    }
    if (this.hasDoom) {
      busy = true; const due = []; let left = 0;
      for (let i = 0; i < b.count; i++) if (this.doom[i]) { if (st[f + i] !== 0) this.doom[i] = 0; else if (tick >= this.doom[i]) due.push(f + i); else left++; }
      if (due.length) {
        const seen = new Set(), out = [];
        for (const d of due) if (!seen.has(d)) { // neighbours that are doomed too come down in the same slab
          seen.add(d); const q = [d];
          for (let h = 0; h < q.length && q.length < 26; h++) for (let e = sim.bonds.start[q[h]]; e < sim.bonds.start[q[h] + 1]; e++) { const o = sim.bonds.to[e]; if (!seen.has(o) && st[o] === 0 && this.doom[o - f] && this.rng() < 0.75) { seen.add(o); q.push(o); } }
          out.push(q);
        }
        for (const q of out) { for (const c of q) this.doom[c - f] = 0; sim.releaseStatic(q, null); }
        this.dirty = true;
      }
      if (!left && !due.length) this.hasDoom = false;
    }
    if (!busy && !this.dirty) this.active = this.supports.some((s) => s.alive && s.crush);
    if (!this.fallen) { const m = this.massAbove(0).m; if (m < this.mass0 * 0.42) { this.fallen = true; sim.emit({ t: 'leveled', b: b.id, x: b.x, y: 2, z: b.z, v: b.value }); } }
  }
  /** The storey has failed: everything above becomes free bodies, survivors act as the hinge. */
  topple(s, r, tick) {
    const { b, sim } = this, st = sim.state, C = sim.city.chunks, up = [];
    this.toppled[s] = 1;
    for (let i = b.first; i < b.first + b.count; i++) if (st[i] === 0 && C[i].level > s) up.push(i);
    if (!up.length) return;
    // which way it leans: from surviving supports towards the centre of mass
    let dx = 0, dz = 0, w = 0; // damage centroid: the building falls towards the side that was hollowed out
    for (const q of this.byStorey[s]) { const l = q.A * (q.alive ? 1 - q.hp : 1); dx += l * (q.x - b.x); dz += l * (q.z - b.z); w += l; }
    if (w > 0) { dx /= w; dz /= w; }
    let ex = r.P.x - r.x0 + dx * 0.8, ez = r.P.z - r.z0 + dz * 0.8; if (Math.hypot(ex, ez) < 0.25) { const a = this.rng() * 6.283; ex += Math.cos(a) * 0.3; ez += Math.sin(a) * 0.3; }
    const e = Math.hypot(ex, ez), k = Math.max(0.55, Math.min(1, e / 1.5)); ex /= e; ez /= e;
    const span = Math.abs(ex) * b.W / 2 + Math.abs(ez) * b.D / 2, hold = 40 + 9 * (b.floors - s);
    for (const q of this.byStorey[s]) if (q.alive) { // near side gives way at once, far side holds as the hinge
      const d = ((q.x - r.P.x) * ex + (q.z - r.P.z) * ez) / span, far = d < -0.35; q.crush = tick + (far ? Math.floor(hold * this.rng.range(0.8, 1.5)) : Math.floor(this.rng.range(1, 9)));
      if (far) for (const c of q.ch) sim.tough[c] *= 8;
    }
    for (let q = s + 1; q < b.floors; q++) this.toppled[q] = 1;
    // crack the falling mass into a few storeys-high sections
    const top = b.floors - s - 1; const cut = [];
    if (top >= 5) cut.push(s + 1 + Math.round(top * this.rng.range(0.42, 0.62)));
    if (top >= 10) cut.push(s + 1 + Math.round(top * this.rng.range(0.2, 0.32)));
    const groups = cut.length ? [[], [], []] : [up];
    if (cut.length) { cut.sort((a, z) => a - z); for (const i of up) { const l = C[i].level, slab = C[i].k === K.SLAB ? 0 : 1; let g = 0; for (const c of cut) if (l + slab * 0.5 > c) g++; groups[g].push(i); } }
    sim.fx('collapse', b.x, b.y[s] + 2, b.z, Math.min(1, r.P.m / 6e5), b.id, b.W, b.D);
    for (const g of groups) if (g.length) sim.releaseStatic(g, { ax: ez * 0.09 * k, az: -ex * 0.09 * k, px: r.x0, py: b.y[s + 1], pz: r.z0 });
    // walls of the failed storey shatter outward
    for (let i = b.first; i < b.first + b.count; i++) if (st[i] === 0 && C[i].level === s && C[i].k !== K.COL && !this.owner.has(i) && this.rng() < 0.5) this.doom[i - b.first] = tick + Math.floor(this.rng.range(2, 26));
    this.hasDoom = true;
  }
}
