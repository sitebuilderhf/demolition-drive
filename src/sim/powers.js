import { K, WATER_Y } from '../shared/defs.js';
import { loopAt } from '../shared/city.js';
import { METEOR, METEOR_WAIT, NUKE_AT } from '../shared/arms.js';
import { clamp } from '../shared/util.js';
// Everything that acts on the world besides the car, the player and plain explosions: driving traffic, vortexes, quakes, meteors, earned rounds.
const ISLAND = 2, PROP = 5;

export class Powers {
  constructor(sim) {
    this.sim = sim; this.vortexes = []; this.quakes = []; this.waves = []; this.slams = []; this.slamAt = -99; this.panes = sim.city.buildings.map((b) => { const L = []; for (let i = b.first; i < b.first + b.count; i++) if (sim.city.chunks[i].k === K.GLASS) L.push(i); return L; }); this.nukes = 1; this.nextNuke = NUKE_AT; this.meteorAt = -1e9; this.jug = 0; this.hopAt = -99;
    this.mods = { gravity: 1, boom: 1, nitro: 0, ready: 0 }; this.hp = new Float32Array(sim.structures.length).fill(1);
    this.traffic = sim.props.filter((r) => sim.city.props[r.prop].drive).map((r) => { const d = sim.city.props[r.prop].drive; return { r, ...d, now: 0, want: d.v, cmd: null, out: false, stop: 0, fear: 0, k: r.prop % 5 }; });
  }
  /** Settings from the page. */
  world(m) { Object.assign(this.mods, m); const s = this.sim, g = 9.81 * this.mods.gravity; s.gk = this.mods.gravity; s.v1.Set(0, -g, 0); s.ps.SetGravity(s.v1); for (const r of s.moving) if (!r.dead && !r.frozen) s.bi.ActivateBody(r.id); }
  /** Pick-ups and rewards. */
  give(k, v) {
    const s = this.sim, c = s.car;
    if (k === 'nitro') c.nitro = 1; else if (k === 'jug') this.jug = Math.max(this.jug, v || 12); else if (k === 'strike') { s.man.strikeAt = -1e9; this.meteorAt = -1e9; } else if (k === 'nuke') { this.nukes++; s.emit({ t: 'nuke+', n: this.nukes }); } else if (k === 'repair') { c.zone = { hood: 1, doorL: 1, doorR: 1 }; for (let i = 0; i < 3; i++) if (c.parts[i]) { s.drop(c.parts[i]); c.parts[i] = null; } s.emit({ t: 'fixed' }); }
  }
  hop() { const s = this.sim, c = s.car; if (s.man.on || c.grounded < 2 || s.tick - this.hopAt < 50) return; this.hopAt = s.tick; s.v1.Set(c.u[0] * 2, 6.6, c.u[2] * 2); s.bi.AddLinearVelocity(c.rec.id, s.v1); s.emit({ t: 'hop', x: c.p[0], y: c.p[1], z: c.p[2] }); }
  horn() { const s = this.sim, c = s.man.on ? s.man.p : s.car.p; for (const t of this.traffic) if (!t.out && t.r.p && Math.hypot(t.r.p[0] - c[0], t.r.p[2] - c[2]) < 28) t.fear = Math.max(t.fear, 2.5); }
  scare(x, z, R) { for (const t of this.traffic) if (!t.out && t.r.p && Math.hypot(t.r.p[0] - x, t.r.p[2] - z) < R) t.fear = Math.max(t.fear, 5); }

  // ---- traffic: velocity is set along the lane until something hits the car, then it is an ordinary wreck ----
  drive(dt) {
    const s = this.sim;
    for (const t of this.traffic) {
      if (t.out) continue; const r = t.r; if (r.dead) { t.out = true; continue; } s.pose(r); const q = r.q, up = 1 - 2 * (q[0] * q[0] + q[2] * q[2]);
      const [px, pz, yaw] = loopAt(t.x, t.z, t.s), off = Math.hypot(px - r.p[0], pz - r.p[2]);
      if (r.lit || r.blown || up < 0.8 || off > 3.4 || (t.cmd && Math.hypot(r.vx - t.cmd[0], r.vz - t.cmd[1]) > 3)) { t.out = true; s.emit({ t: 'crash', i: r.prop, x: r.p[0], y: r.p[1], z: r.p[2], near: Math.hypot(r.p[0] - s.car.p[0], r.p[2] - s.car.p[2]) }); s.addScore(1500); continue; }
      t.fear = Math.max(0, t.fear - dt); const h = Math.atan2(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] * q[0] + q[1] * q[1]));
      if (s.tick % 5 === t.k) { // look down the lane for anything in the way
        const [ax, az] = loopAt(t.x, t.z, t.s + 7), L = 3 + t.now * 0.9, hz = s.car && 2.45; let dx = ax - r.p[0], dz = az - r.p[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; const fx = Math.sin(h), fz = Math.cos(h);
        const hit = s.man.cast(r.p[0] + fx * (hz + 0.35), 0.75, r.p[2] + fz * (hz + 0.35), dx * L, 0, dz * L); const o = s.car.p, me = Math.hypot(o[0] - r.p[0] - fx * (hz + L / 2), o[2] - r.p[2] - fz * (hz + L / 2)) < L / 2 + 1.6; // rays do not see the player's car
        const gap = hit ? hit.f * L : 99; t.want = gap < 2.2 || me && s.car.speed < 5 ? 0 : (t.fear > 0 ? t.v * 1.75 : t.v) * Math.min(1, gap / 7); if (t.want === 0) { t.stop++; if (t.stop % 14 === 6 && s.rng() < 0.6) s.emit({ t: 'honk', x: r.p[0], y: 1, z: r.p[2], i: r.prop }); } else t.stop = 0;
      }
      t.now += clamp(t.want - t.now, -14 * dt, 5 * dt); if (t.now < 0.05 && t.want === 0) { t.cmd = null; continue; } t.s += t.now * dt;
      const vx = Math.sin(yaw) * t.now + (px - r.p[0]) * 2.2, vz = Math.cos(yaw) * t.now + (pz - r.p[2]) * 2.2; let dy = yaw - h; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); t.cmd = [vx, vz]; s.v1.Set(vx, r.vy, vz); s.v2.Set(r.wx * 0.85, dy * 7, r.wz * 0.85); s.bi.SetLinearAndAngularVelocity(r.id, s.v1, s.v2);
    }
  }

  // ---- vortex: gathers loose things for a moment, then goes off ----
  vortex(x, y, z, car) { const s = this.sim; y = Math.max(y, 2.5); this.vortexes.push({ x, y, z, t: 2.3, car }); s.emit({ t: 'vortex', x, y, z, s: 2.3 }); }
  suck(v, dt) {
    const s = this.sim, C = s.city.chunks, R = 24; v.t -= dt; if (s.cold.size && s.tick % 3 === 0) { const e = 2 + (2.3 - v.t) * 6; s.thawBox([v.x - e, v.y - e, v.z - e, v.x + e, v.y + e, v.z + e], -99, 14); } // loose rubble joins in from the middle outwards
    for (const r of [...s.moving, s.car.rec]) {
      if (r.dead || r.frozen || r.kind === ISLAND && r.mass > 90000) continue; s.pose(r); const dx = v.x - r.cx, dy = v.y - r.cy, dz = v.z - r.cz, d = Math.hypot(dx, dy, dz); if (d > R) continue;
      const mine = r === s.car.rec, k = (mine ? 9 : r.car ? 26 : 44) * (1 - d / R) * dt, n = Math.max(d, 1.5), near = d < 4 && !mine ? Math.exp(-dt * 5) : 1; s.bi.ActivateBody(r.id);
      s.v1.Set((r.vx + dx / n * k - dz / n * k * 0.7) * near, (r.vy + dy / n * k + 9.81 * s.gk * dt * (mine ? 0 : 0.9)) * near, (r.vz + dz / n * k + dx / n * k * 0.7) * near); s.v2.Set(r.wx, r.wy, r.wz); s.bi.SetLinearAndAngularVelocity(r.id, s.v1, s.v2);
    }
    if (s.man.on) { const p = s.man.p, dx = v.x - p[0], dz = v.z - p[2], d = Math.hypot(dx, dz); if (d < R) { const k = 14 * (1 - d / R) * dt / Math.max(d, 1); s.man.v[0] += dx * k; s.man.v[2] += dz * k; } }
    if (s.tick % 9 === 0) for (const b of s.city.buildings) { // tear light pieces off the nearest walls
      if (Math.abs(v.x - b.x) > b.W / 2 + 10 || Math.abs(v.z - b.z) > b.D / 2 + 10) continue; let n = 0;
      for (let i = b.first; i < b.first + b.count && n < 9; i++) { if (s.state[i] !== 0) continue; const c = C[i], dx = v.x - c.x, dy = v.y - c.y, dz = v.z - c.z, d = Math.hypot(dx, dy, dz); if (d > 10 || c.k === K.COL || c.k === K.SLAB && d > 5 || s.rng() > (c.k === K.GLASS ? 0.5 : 0.12)) continue; n++; s.freeStatic(i, dx / d * 7, dy / d * 7 + 2, dz / d * 7, c.x, c.y, c.z, null); }
      if (n) s.structures[b.id].touch();
    }
    if (v.t > 0) return true; s.explode(v.x, v.y, v.z, 7.8, null, { g: 1, w: 5, p: 26000, car: v.car }); return false;
  }

  // ---- shock wave: a ring that runs out from every blast at 130 m/s, takes windows, shoves cars and tips lamps and trees as it passes ----
  wave(x, y, z, R, car) {
    const s = this.sim, C = s.city.chunks, W = R * 3.6 + 4, near = [], put = (d, k, i) => near.push({ d, k, i });
    for (const b of s.city.buildings) { const dx = Math.max(0, Math.abs(x - b.x) - b.W / 2), dz = Math.max(0, Math.abs(z - b.z) - b.D / 2); if (dx * dx + dz * dz > W * W) continue; for (const i of this.panes[b.id]) { if (s.state[i] !== 0) continue; const c = C[i], d = Math.hypot(c.x - x, c.y - y, c.z - z), f = 1 - d / W; if (f > 0 && s.rng() < f * 1.5) put(d, 0, i); } }
    for (const r of s.props) if (!r.dead) { const p = r.st ? s.city.props[r.prop] : (s.pose(r), { x: r.p[0], y: r.p[1], z: r.p[2] }), d = Math.hypot(p.x - x, p.y - y, p.z - z); if (d < W && d > R * (r.st ? 1 : 1.5)) put(d, r.st ? 1 : 2, r); }
    if (R > 4) for (const r of s.moving) if (!r.dead && r.kind === 3 && r.mass < 500 && !(r.frozen && s.tier > 1)) { const d = Math.hypot(r.cx - x, r.cy - y, r.cz - z); if (d < W * 0.7 && d > R * 1.5 && near.length < 700) put(d, 2, r); }
    near.sort((a, b) => a.d - b.d); this.waves.push({ x, y, z, R, W, r: 2, n: 0, near }); s.emit({ t: 'wave', x, y, z, r: R, w: W, car: car ? 1 : 0 });
  }
  spread(w, dt) {
    const s = this.sim; w.r += 130 * dt; let k = 0; const c = s.car.rec, cd = Math.hypot(c.cx - w.x, c.cy - w.y, c.cz - w.z);
    if (!w.car && cd < w.r) { w.car = 1; const f = 1 - cd / w.W; if (f > 0 && cd > w.R * 1.5) { s.v1.Set((c.cx - w.x) / cd * 5 * f, 1.6 * f, (c.cz - w.z) / cd * 5 * f); s.bi.AddLinearVelocity(c.id, s.v1); } }
    for (; w.n < w.near.length && w.near[w.n].d < w.r && k < 60; w.n++, k++) {
      const { d, k: kind, i } = w.near[w.n], f = 1 - d / w.W;
      if (kind === 0) { if (s.state[i] === 0) { const q = s.city.chunks[i]; s.breakGlass(i, (q.x - w.x) / d * 10 * f, 1, (q.z - w.z) / d * 10 * f); } continue; }
      const r = i; if (r.dead) continue;
      if (kind === 1) { if (r.st && 34 * w.R * f * f * 30 > r.tough) { const p = s.city.props[r.prop], v = 9 * f; s.freeProp(r, { E: 5000, px: p.x, py: p.y + 1, pz: p.z, vx: (p.x - w.x) / d * v, vy: 1, vz: (p.z - w.z) / d * v }); } continue; }
      if (r.frozen) { if (k > 24) continue; s.thaw(r); } s.pose(r); const v = (r.car ? 7 : 9) * f * f * Math.min(1.4, w.R / 6); if (v < 0.4) continue; s.bi.ActivateBody(r.id); s.v1.Set((r.cx - w.x) / d * v, v * 0.45, (r.cz - w.z) / d * v); s.bi.AddLinearVelocity(r.id, s.v1); if (r.car) { s.v2.Set((s.rng() - 0.5) * v * 0.3, (s.rng() - 0.5) * v * 0.3, (s.rng() - 0.5) * v * 0.3); s.bi.SetAngularVelocity(r.id, s.v2); }
    }
    return w.n < w.near.length || w.r < w.W;
  }
  // ---- a block of storeys hits the ground: the street jumps, windows go and hurt neighbours lose more of their frame ----
  ground() {
    const s = this.sim; if (!this.slams.length) return; let E = 0, x = 0, y = 0, z = 0; for (const q of this.slams) if (q.E > E) ({ x, y, z, E } = q); this.slams.length = 0; if (E < 6e5 || s.tick - this.slamAt < 14) return; this.slamAt = s.tick;
    const R = clamp(Math.cbrt(E) * 0.16, 14, 44), near = []; s.emit({ t: 'slam', x, y: 0.3, z, r: R, s: clamp(R / 40, 0.3, 1) });
    for (const S of s.structures) { const b = S.b, d = Math.hypot(Math.max(0, Math.abs(x - b.x) - b.W / 2), Math.max(0, Math.abs(z - b.z) - b.D / 2)); if (d > R || S.fallen) continue; const f = 1 - d / R; if (d > 3) S.jolt(f); for (const i of this.panes[b.id]) { const c = s.city.chunks[i]; if (s.state[i] === 0 && c.y < 16 && s.rng() < f * 0.35) near.push({ d: Math.hypot(c.x - x, c.z - z), k: 0, i }); } }
    for (const r of s.props) if (!r.dead && !r.st) { s.pose(r); const d = Math.hypot(r.p[0] - x, r.p[2] - z); if (d < R && d > 4) { const f = 1 - d / R; s.bi.ActivateBody(r.id); s.v1.Set(0, 3.2 * f, 0); s.bi.AddLinearVelocity(r.id, s.v1); } }
    near.sort((a, b) => a.d - b.d); if (near.length) this.waves.push({ x, y, z, R: 1, W: R, r: 1, n: 0, near, car: 1 }); this.scare(x, z, R * 2);
  }

  // ---- quake: racks the frames of the buildings around it until the weak ones give way ----
  quake(x, y, z, R = 46, T = 1.7) { this.quakes.push({ x, y, z, R, t: T }); this.sim.emit({ t: 'quake', x, y, z, r: R, s: T }); }
  shake(q, dt) {
    const s = this.sim; q.t -= dt; if (s.tick % 6) return q.t > 0;
    for (const S of s.structures) { const b = S.b, d = Math.max(0, Math.hypot(b.x - q.x, b.z - q.z) - Math.min(b.W, b.D) / 2); if (d > q.R || S.fallen) continue; const k = 1 - d / q.R; for (let l = 0; l < Math.min(2, b.floors); l++) S.shock(l, b.x + (s.rng() - 0.5) * b.W, b.z + (s.rng() - 0.5) * b.D, 5e5 * k, 34, 0.05); for (let i = 0, n = 0; i < 40 && n < 7 * k; i++) { const c = b.first + Math.floor(s.rng() * b.count); if (s.state[c] === 0 && s.city.chunks[c].k === K.GLASS) { s.breakGlass(c, 0, -1, 0); n++; } } }
    for (const r of s.moving) { if (r.dead || r.frozen || r.kind === ISLAND) continue; s.pose(r); const d = Math.hypot(r.cx - q.x, r.cz - q.z); if (d > q.R * 0.7 || r.cy > 6) continue; const k = 1 - d / (q.R * 0.7); s.v1.Set((s.rng() - 0.5) * 3 * k, 3.4 * k * s.rng(), (s.rng() - 0.5) * 3 * k); s.bi.AddLinearVelocity(r.id, s.v1); }
    return q.t > 0;
  }

  // ---- meteors: a scatter of burning rock around the point you look at ----
  meteors(q) {
    const s = this.sim, left = this.mods.ready ? 0 : METEOR_WAIT - (s.tick - this.meteorAt) / 60; if (left > 0) { s.emit({ t: 'nometeor', s: left }); return; } this.meteorAt = s.tick; const { T } = s.man.aim(q), a0 = s.rng() * 6.283;
    for (let i = 0; i < 13; i++) { const a = s.rng() * 6.283, d = i === 6 ? 0 : 5 + s.rng() * 25, x = T[0] + Math.cos(a) * d, z = T[2] + Math.sin(a) * d, t = 2.1, vx = Math.cos(a0) * 34, vz = Math.sin(a0) * 34, vy = 78; s.man.due.push({ at: s.tick + 50 + i * 15, g: [METEOR, x - vx * t, vy * t + 4.9 * t * t, z - vz * t, vx, -vy, vz, i === 6 ? 8.5 : 4.6 + s.rng() * 1.6] }); }
    s.emit({ t: 'meteors', x: T[0], y: T[1], z: T[2] });
  }

  /** Before the physics step. */
  pre(dt) { this.drive(dt); }
  /** After it. */
  post(dt) {
    const s = this.sim; if (this.mods.nitro) s.car.nitro = 1; this.jug = Math.max(0, this.jug - dt);
    if (this.vortexes.length) this.vortexes = this.vortexes.filter((v) => this.suck(v, dt)); if (this.quakes.length) this.quakes = this.quakes.filter((q) => this.shake(q, dt));
    if (this.waves.length) this.waves = this.waves.filter((w) => this.spread(w, dt)); this.ground();
    if (s.score > this.nextNuke) { this.nextNuke += NUKE_AT; this.give('nuke'); }
    if (s.tick % 12 === 0) for (const S of s.structures) if (S.active || this.hp[S.b.id] === 1) { if (!S.active && s.tick % 60) continue; this.hp[S.b.id] = S.massAbove(-1).m / S.massT; }
  }
}
