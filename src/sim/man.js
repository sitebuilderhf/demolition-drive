import { K, MAP, WATER_Y } from '../shared/defs.js';
import { clamp } from '../shared/util.js';
import { ROUNDS, BOMBLET, BOMB, STUCK, STRIKE_WAIT, METEOR_WAIT, CHARGE } from '../shared/arms.js';
// The player on foot: a Jolt character that walks over kerbs, floors and rubble, plus the grenades it fires.
const L_STATIC = 0, L_DEBRIS = 1, L_PART = 3, H = 1.78, RAD = 0.29, G = 9.81;
const NG = 64, GW = 6; // rounds reported per tick, numbers for each

export class Man {
  constructor(sim) {
    this.sim = sim; const J = (this.J = sim.J), v = sim.v1; this.on = false; this.gren = []; this.gid = 0; this.state = new Float32Array(24); this.out = new Float32Array(NG * GW); this.nout = 0; this.queue = []; this.due = []; this.strikeAt = -1e9; this.stun = 0; this.buried = 0; this.cool = 0; this.vy = 0; this.kick = [0, 0, 0]; this.fuel = 1; this.jet = false;
    const capsule = (r) => { v.Set(0, H / 2, 0); const sh = new J.RotatedTranslatedShapeSettings(v, sim.qi, new J.CapsuleShapeSettings(H / 2 - RAD, r)).Create().Get(); sh.AddRef(); return sh; }, shape = capsule(RAD), inner = capsule(RAD * 0.92); // origin at the feet
    const s = new J.CharacterVirtualSettings(); s.mShape = shape; s.mMass = 90; s.mMaxStrength = 420; s.mMaxSlopeAngle = 0.96; s.mCharacterPadding = 0.02; s.mPredictiveContactDistance = 0.1; s.mPenetrationRecoverySpeed = 0.8; s.mInnerBodyShape = inner; s.mInnerBodyLayer = L_PART; v.Set(0, 1, 0); s.mSupportingVolume = new J.Plane(v, -RAD - 0.12);
    sim.r1.Set(0, -40, 0); this.ch = new J.CharacterVirtual(s, sim.r1, sim.qi, sim.ps); this.innerID = this.ch.GetInnerBodyID(); this.innerIdx = this.innerID.GetIndex();
    const j = sim.jolt; this.bpF = new J.DefaultBroadPhaseLayerFilter(j.GetObjectVsBroadPhaseLayerFilter(), L_DEBRIS); this.olF = new J.DefaultObjectLayerFilter(j.GetObjectLayerPairFilter(), L_DEBRIS); this.bF = new J.BodyFilter(); this.notMe = new J.IgnoreSingleBodyFilter(this.innerID); this.sF = new J.ShapeFilter(); this.tmp = j.GetTempAllocator();
    this.fixBP = new J.SpecifiedBroadPhaseLayerFilter(new J.BroadPhaseLayer(0)); this.fixOL = new J.SpecifiedObjectLayerFilter(L_STATIC);
    this.xs = new J.ExtendedUpdateSettings(); this.xs.mWalkStairsStepUp = new J.Vec3(0, 0.5, 0); this.down = new J.Vec3(0, -0.5, 0); this.none = new J.Vec3(0, 0, 0); this.g = new J.Vec3(0, -G, 0);
    this.ray = new J.RRayCast(); this.rs = new J.RayCastSettings(); this.rc = new J.CastRayClosestHitCollisionCollector();
    this.p = [0, 0, 0]; this.v = [0, 0, 0]; this.off();
  }
  off() { this.on = false; this.sim.r1.Set(0, -40, 0); this.ch.SetPosition(this.sim.r1); this.v = [0, 0, 0]; this.hideInner(); }
  hideInner() { const s = this.sim; s.r1.Set(0, -40, 0); s.bi.SetPosition(this.innerID, s.r1, this.J.EActivation_DontActivate); }
  /** Closest hit along a segment: distance fraction and record, or null. */
  cast(x, y, z, dx, dy, dz, fixed, skip) {
    const s = this.sim; s.r1.Set(x, y, z); s.v1.Set(dx, dy, dz); this.ray.mOrigin = s.r1; this.ray.mDirection = s.v1; this.rc.Reset(); s.ps.GetNarrowPhaseQueryNoLock().CastRay(this.ray, this.rs, this.rc, fixed ? this.fixBP : this.bpF, fixed ? this.fixOL : this.olF, skip || this.notMe, this.sF);
    if (!this.rc.HadHit()) return null; const h = this.rc.mHit, i = h.mBodyID.GetIndex(); return { f: h.mFraction, r: s.byIdx.get(i), sub: h.mSubShapeID2.GetValue() };
  }
  // ------------------------------------------------------------- in and out of the car
  use() {
    const s = this.sim, c = s.car;
    if (this.on) { const d = Math.hypot(this.p[0] - c.p[0], this.p[2] - c.p[2]); if (d > 4.2 || Math.abs(this.p[1] - c.p[1]) > 3) { s.emit({ t: 'far', d }); return; } this.off(); if (c.u[1] < 0.3) c.right(); s.emit({ t: 'enter' }); return; }
    // step out on a side that is free
    const spots = [[1.55, 0.1], [-1.55, 0.1], [0, -3], [0, 3.1], [0, 0, 1.5]]; let pick = null;
    for (const [l, f, up] of spots) { const ox = c.l[0] * l + c.f[0] * f, oy = Math.max(0, c.l[1] * l + c.f[1] * f) + (up || 0), oz = c.l[2] * l + c.f[2] * f; const a = [c.p[0], c.p[1] + 0.85, c.p[2]]; const hit = up ? null : this.cast(a[0] + ox * 0.6, a[1], a[2] + oz * 0.6, ox * 0.62, 0, oz * 0.62); if (hit) continue; const g = this.cast(a[0] + ox, a[1] + oy + 0.6, a[2] + oz, 0, -4, 0); pick = [a[0] + ox, g ? a[1] + oy + 0.6 - 4 * g.f + 0.06 : c.p[1] + 0.2, a[2] + oz]; break; }
    pick ||= [c.p[0], c.p[1] + 1.7, c.p[2]]; this.place(...pick); this.v = [c.rec.vx * 0.85, Math.max(0, c.rec.vy) + (c.speed > 6 ? 2.2 : 0), c.rec.vz * 0.85]; this.stun = c.speed > 9 ? 0.9 : 0; this.on = true; s.emit({ t: 'exit', v: c.speed, side: Math.sign((pick[0] - c.p[0]) * c.l[0] + (pick[2] - c.p[2]) * c.l[2]) });
  }
  place(x, y, z) { const s = this.sim; s.r1.Set(x, y, z); this.ch.SetPosition(s.r1); this.p = [x, y, z]; this.v = [0, 0, 0]; this.buried = 0; }
  // ------------------------------------------------------------- walking
  step(dt, inp) {
    const s_ = this.sim; for (const q of this.queue) if (q.t === 'use') this.use(); else if (q.t === 'fire' && (this.on || q.car)) this.fire(q); else if (q.t === 'det') this.detonate(); else if (q.t === 'strike') this.strike(q); else if (q.t === 'meteors') s_.powers.meteors(q); this.queue.length = 0;
    if (this.on) this.walk(dt, inp.man || {}); this.fly(dt); this.report(inp.man || {});
  }
  walk(dt, m) {
    const s = this.sim, J = this.J, ch = this.ch, F = J.HEAPF32, gp = J.getPointer; this.stun = Math.max(0, this.stun - dt); const ctl = this.stun > 0 ? 0.12 : 1;
    ch.UpdateGroundVelocity(); const st = ch.GetGroundState(), ground = st === J.EGroundState_OnGround && this.v[1] < 0.6; const gv = gp(ch.GetGroundVelocity()) >> 2, gx = ground ? F[gv] : 0, gy = ground ? F[gv + 1] : 0, gz = ground ? F[gv + 2] : 0;
    const top = m.zoom ? 2.1 : m.run ? 7.6 : 4.3, wx = (m.x || 0) * top + gx, wz = (m.z || 0) * top + gz, k = (ground ? 13 : 2.6) * ctl; const f = 1 - Math.exp(-k * dt); this.v[0] += (wx - this.v[0]) * f; this.v[2] += (wz - this.v[2]) * f;
    if (ground) { this.v[1] = Math.max(gy, -2); if (m.jump && !this.jumped && ctl === 1) { this.v[1] = 5.7 + Math.max(0, gy); this.jumped = true; s.emit({ t: 'jump' }); } } else this.v[1] -= G * s.gk * 1.15 * dt; if (!m.jump) this.jumped = false;
    // jump again in the air and hold: the pack lifts for a couple of seconds, and refills on the ground
    this.jet = m.jump && !this.jumped && !ground && this.fuel > 0.02 && ctl === 1; if (this.jet) { this.fuel = Math.max(0, this.fuel - dt / (s.powers.mods.nitro ? 1e3 : 2.8)); this.v[1] = Math.min(9, this.v[1] + (G * s.gk * 1.15 + 15) * dt); const h = 1 - Math.exp(-3.5 * dt); this.v[0] += ((m.x || 0) * 10 - this.v[0]) * h; this.v[2] += ((m.z || 0) * 10 - this.v[2]) * h; } else if (ground) this.fuel = Math.min(1, this.fuel + dt * 0.7);
    const was = this.v[1]; s.v1.Set(...this.v); ch.SetLinearVelocity(s.v1); this.xs.mStickToFloorStepDown = this.v[1] > 0.5 ? this.none : this.down;
    ch.ExtendedUpdate(dt, this.g, this.xs, this.bpF, this.olF, this.notMe, this.sF, this.tmp);
    const p = gp(ch.GetPosition()) >> 2; const ox = this.p[0], oy = this.p[1], oz = this.p[2]; this.p = [F[p], F[p + 1], F[p + 2]]; const v = gp(ch.GetLinearVelocity()) >> 2; this.v = [F[v], ground && !this.jumped ? F[v + 1] : Math.min(was, F[v + 1]), F[v + 2]];
    const now = ch.GetGroundState() === J.EGroundState_OnGround; if (now && !this.grounded && was < -4) s.emit({ t: 'land', v: -was, x: this.p[0], y: this.p[1], z: this.p[2] }); this.grounded = now; if (now && this.v[1] < 0) this.v[1] = 0;
    this.real = Math.hypot(this.p[0] - ox, this.p[2] - oz) / dt;
    // moving rubble shoves, a falling section can bury: climb out on top
    const C = ch.GetActiveContacts(); let deep = 0; for (let i = 0, n = Math.min(24, C.size()); i < n; i++) { const c = C.at(i), d = c.mDistance; if (d < deep) deep = d; const r = s.byIdx.get(c.mBodyB.GetIndex()); if (r && r.frozen && d < -0.02) s.thaw(r); if (r && !r.st) { s.vel(r); const sp = Math.hypot(r.vx, r.vy, r.vz); if (sp > 5 && r.mass > 25) this.knock(r.vx * 0.35, 1.5, r.vz * 0.35, Math.min(1, sp / 16)); } }
    this.buried = deep < -0.16 ? this.buried + dt : Math.max(0, this.buried - dt * 2); if (this.buried > 0.55 || this.p[1] < -1.5 && this.p[1] > WATER_Y + 1 && Math.abs(this.p[0]) < MAP.island && Math.abs(this.p[2]) < MAP.island) { const g = this.cast(this.p[0], this.p[1] + 60, this.p[2], 0, -62, 0); this.place(this.p[0], g ? this.p[1] + 60 - 62 * g.f + 0.1 : 0.2, this.p[2]); }
    if (this.p[1] < WATER_Y + 0.2) { s.emit({ t: 'splash', x: this.p[0], y: WATER_Y, z: this.p[2], s: 0.3, man: 1 }); const e = MAP.half + 4; const x = clamp(this.p[0], -e, e), z = clamp(this.p[2], -e, e); this.place(x, 0.4, z); }
  }
  knock(x, y, z, k) { if (this.stun > 0.25) return; this.v[0] += x; this.v[1] = Math.max(this.v[1], y); this.v[2] += z; this.stun = Math.max(this.stun, 0.25 + k * 0.7); this.sim.emit({ t: 'hurt', k }); }
  /** Explosions throw the player too; close ones hard enough to fly. */
  blast(x, y, z, R) {
    if (!this.on) return; const dx = this.p[0] - x, dy = this.p[1] + 0.9 - y, dz = this.p[2] - z, d = Math.max(0.5, Math.hypot(dx, dy, dz)); if (d > R * 1.7) return; const f = 1 - d / (R * 1.7), v = (6 + R * 0.75) * f; this.v[0] += dx / d * v; this.v[2] += dz / d * v; this.v[1] = Math.max(this.v[1], 0) + v * 0.75 + 1; this.stun = Math.max(this.stun, 0.3 + f * 0.8); this.sim.emit({ t: 'hurt', k: clamp(f * 1.3, 0.1, 1) });
  }
  // ------------------------------------------------------------- rounds, charges, air strike
  get notCar() { return (this.nc ||= new this.J.IgnoreSingleBodyFilter(this.sim.car.rec.id)); }
  /** Where a view ray lands: c camera, d direction, skip: how far along to start so it misses the player or the car. */
  aim(q) {
    const [cx, cy, cz] = q.c, [dx, dy, dz] = q.d, L = 420, skip = q.car ? q.s : Math.max(0, (this.p[0] - cx) * dx + (this.p[1] + 1.4 - cy) * dy + (this.p[2] - cz) * dz) + 0.5;
    const h = this.cast(cx + dx * skip, cy + dy * skip, cz + dz * skip, dx * L, dy * L, dz * L, false, q.car ? this.notCar : null), D = h ? h.f * L + skip : L; return { h, T: [cx + dx * D, cy + dy * D, cz + dz * D] };
  }
  /** q: camera position c, view direction d (unit), muzzle m, round w. It is lobbed so it lands where the crosshair points. */
  fire(q) {
    const s = this.sim, W = ROUNDS[q.w] || ROUNDS[0], w = ROUNDS.indexOf(W), [dx, dy, dz] = q.d; if (W.max && this.placed() >= W.max) { s.emit({ t: 'full', n: W.max }); return; } if (W.ammo && s.powers.nukes < 1 && !s.powers.mods.ready) { s.emit({ t: 'noammo' }); return; } const { h, T } = this.aim(q);
    let [mx, my, mz] = q.m; if (!q.car) { const ex = this.p[0], ey = this.p[1] + 1.42, ez = this.p[2], b = this.cast(ex, ey, ez, mx - ex, my - ey, mz - ez); if (b) { const f = Math.max(0, b.f - 0.12); mx = ex + (mx - ex) * f; my = ey + (my - ey) * f; mz = ez + (mz - ez) * f; } }
    const c = s.car.rec, V = W.v + (q.car ? Math.max(0, c.vx * dx + c.vy * dy + c.vz * dz) : 0); let ax = T[0] - mx, ay = T[1] - my, az = T[2] - mz; const range = Math.hypot(ax, ay, az), g9 = G * s.gk, flat = !W.flat && h && range < Math.min(330, V * V / g9 * 0.8); let t = range / V, up = 0; for (let i = 0; i < 5 && flat; i++) { up = 0.5 * g9 * t * t; t = Math.hypot(ax, ay + up, az) / V; } ay += up; const l = Math.hypot(ax, ay, az) || 1;
    this.add(w, mx, my, mz, ax / l * V, ay / l * V, az / l * V, W.R, q.car); if (W.ammo && !s.powers.mods.ready) s.powers.nukes--; s.emit({ t: 'shot', id: 1, x: mx, y: my, z: mz }); if (!q.car && !this.grounded) { this.v[0] -= dx * 1.2; this.v[1] -= dy * 1.2; this.v[2] -= dz * 1.2; }
  }
  add(w, x, y, z, vx, vy, vz, R, car) { this.gren.push({ id: this.gid++ & 1023, w, x, y, z, vx, vy, vz, age: 0, R, car }); }
  placed() { let n = 0; for (const g of this.gren) if (g.w === CHARGE && !g.det) n++; return n; }
  /** Set off every charge, in the order they were placed. */
  detonate() { const s = this.sim, L = this.gren.filter((g) => g.w === CHARGE && !g.det); L.forEach((g, i) => (g.det = s.tick + 2 + i * 5)); if (L.length) s.emit({ t: 'det', n: L.length }); else s.emit({ t: 'nodet' }); }
  /** A line of nine bombs along the view direction, a few seconds after the call. */
  strike(q) {
    const s = this.sim, left = s.powers.mods.ready ? 0 : STRIKE_WAIT - (s.tick - this.strikeAt) / 60; if (left > 0) { s.emit({ t: 'nostrike', s: left }); return; } this.strikeAt = s.tick; const { T } = this.aim(q); let dx = q.d[0], dz = q.d[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const y0 = 165, vy = 80, vh = 60, g9 = G * s.gk, t = (-vy + Math.sqrt(vy * vy + 2 * g9 * y0)) / g9; for (let i = 0; i < 9; i++) { const a = (i - 4) * 7.5, b = (s.rng() - 0.5) * 7, x = T[0] + dx * a - dz * b, z = T[2] + dz * a + dx * b; this.due.push({ at: s.tick + 96 + i * 5, g: [BOMB, x - dx * vh * t, y0, z - dz * vh * t, dx * vh, -vy, dz * vh, 8.4] }); }
    s.emit({ t: 'strike', x: T[0], y: T[1], z: T[2], dx, dz });
  }
  /** Fix a charge to whatever it touched, so it rides along if that thing moves. */
  hold(g, r) { g.stuck = true; g.host = r || null; if (!r) return; if (r.chunk >= 0) g.ch = r.chunk; this.sim.pose(r); const [x, y, z, w] = r.q, a = g.x - r.p[0], b = g.y - r.p[1], c = g.z - r.p[2], tx = 2 * (b * -z + c * y), ty = 2 * (c * -x + a * z), tz = 2 * (a * -y + b * x); g.l = [a + w * tx + (ty * -z + tz * y), b + w * ty + (tz * -x + tx * z), c + w * tz + (tx * -y + ty * x)]; }
  ride(g) {
    const r = g.host; if (!r) return true; if (r.dead) { const alive = this.sim.rec[g.ch]; let n = g.ch >= 0 && alive && !alive.dead ? alive : null; if (!n && g.ch >= 0) for (const m of this.sim.moving) if (m.solid && !m.dead && m.solid.includes(g.ch)) { n = m; break; } if (n && n !== r) { this.hold(g, n); return true; } g.stuck = false; g.host = null; g.vx = g.vz = 0; g.vy = -0.5; return false; }
    if (!r.st) { this.sim.pose(r); const [x, y, z, w] = r.q, [a, b, c] = g.l, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); g.x = r.p[0] + a + w * tx + (y * tz - z * ty); g.y = r.p[1] + b + w * ty + (z * tx - x * tz); g.z = r.p[2] + c + w * tz + (x * ty - y * tx); } return true;
  }
  fly(dt) {
    const s = this.sim; if (this.due.length) this.due = this.due.filter((d) => { if (s.tick < d.at) return true; this.add(...d.g); return false; }); if (!this.gren.length) return; const live = [], born = this.gren; this.gren = []; let bangs = 0;
    const bang = (g, r, R = g.R, p) => { const v = Math.hypot(g.vx, g.vy, g.vz) || 1, b = g.stuck ? 0 : 0.12; bangs++; s.explode(g.x - g.vx / v * b, g.y - g.vy / v * b, g.z - g.vz / v * b, R, null, { g: 1, hit: r, w: g.w, p, car: g.car }); if (!g.car && this.on && (g.w === 0 || g.w === 4)) { const d = Math.hypot(g.x - this.p[0], g.z - this.p[2]); if (d > 60) { const pay = Math.round(d) * 100; s.addScore(pay); s.emit({ t: 'long', d, pay }); } } };
    for (const g of born) {
      if (g.det && s.tick >= g.det) { if (bangs < 2) { bang(g, g.host, g.R, 34000); continue; } live.push(g); continue; }
      if (g.stuck && this.ride(g)) { if (g.y > WATER_Y - 1) live.push(g); continue; } if (bangs >= 2) { live.push(g); continue; } // at most two blasts a tick, the rest wait a sixtieth
      g.age += dt; let left = dt, dead = false; if (!ROUNDS[g.w]?.flat) g.vy -= G * s.gk * dt;
      if (g.deep > 0) { const v = Math.hypot(g.vx, g.vy, g.vz); g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt; g.deep -= v * dt; if (g.deep <= 0 || g.y < 0.5) bang(g, null); else live.push(g); continue; } // a bunker buster on its way in
      for (let k = 0; k < 6 && left > 1e-5; k++) {
        const dx = g.vx * left, dy = g.vy * left, dz = g.vz * left, h = this.cast(g.x, g.y, g.z, dx, dy, dz, false, g.car ? this.notCar : null); if (!h) { g.x += dx; g.y += dy; g.z += dz; break; }
        g.x += dx * h.f; g.y += dy * h.f; g.z += dz * h.f; const r = h.r, c = r && r.chunk >= 0 ? s.city.chunks[r.chunk] : null;
        if (c && c.k === K.GLASS && s.state[r.chunk] === 0) { s.breakGlass(r.chunk, g.vx * 0.12, g.vy * 0.12, g.vz * 0.12); left *= 1 - h.f; continue; } // straight through the window
        if (g.w === CHARGE) { const v = Math.hypot(g.vx, g.vy, g.vz) || 1; g.x -= g.vx / v * 0.05; g.y -= g.vy / v * 0.05; g.z -= g.vz / v * 0.05; this.hold(g, r); s.emit({ t: 'stick', x: g.x, y: g.y, z: g.z }); break; }
        if (g.w === 1 && c) { bang(g, r, 2.3, 90000); g.vx *= 0.6; g.vy *= 0.6; g.vz *= 0.6; g.deep = 5; break; }
        if (g.w === 5) { const v = Math.hypot(g.vx, g.vy, g.vz) || 1; s.powers.vortex(g.x - g.vx / v * 1.5, g.y - g.vy / v * 1.5, g.z - g.vz / v * 1.5, g.car); dead = true; break; }
        if (g.w === 6) s.powers.quake(g.x, g.y, g.z); else if (g.w === 7) s.powers.quake(g.x, g.y, g.z, 30, 0.5);
        bang(g, r, g.R, g.w === 4 ? 36000 : g.w === BOMB ? 34000 : g.w === 7 ? 30000 : undefined); dead = true; if (g.w === 2) { const v = Math.hypot(g.vx, g.vy, g.vz), q = s.rng; for (let i = 0; i < 8; i++) { const a = (i + q()) / 8 * 6.283, u = 5 + q() * 9; this.add(BOMBLET, g.x - g.vx / v * 0.7, g.y - g.vy / v * 0.7 + 0.3, g.z - g.vz / v * 0.7, Math.cos(a) * u - g.vx / v * 3, 6 + q() * 8, Math.sin(a) * u - g.vz / v * 3, 3.3, g.car); } } break;
      }
      if (!dead && g.y < WATER_Y) { s.emit({ t: 'splash', x: g.x, y: WATER_Y, z: g.z, s: 0.4, man: 1 }); dead = true; } if (!dead && g.age < 12) live.push(g);
    }
    this.gren = live.concat(this.gren);
  }
  // ------------------------------------------------------------- what the renderer needs
  report(m) {
    const S = this.state; S[7] = this.on ? 1 : 0; S[15] = this.placed(); const pw = this.sim.powers; S[16] = pw.mods.ready ? 0 : Math.max(0, STRIKE_WAIT - (this.sim.tick - this.strikeAt) / 60); S[17] = pw.nukes; S[18] = pw.mods.ready ? 0 : Math.max(0, METEOR_WAIT - (this.sim.tick - pw.meteorAt) / 60); S[19] = this.fuel; S[20] = pw.jug; S[21] = this.on && this.jet ? 1 : 0; this.nout = Math.min(NG, this.gren.length); for (let i = 0; i < this.nout; i++) { const g = this.gren[i]; this.out.set([g.id, g.x, g.y, g.z, g.age, g.w + (g.stuck ? STUCK : 0)], i * GW); } if (!this.on) return;
    const c = this.sim.car; S.set(this.p, 0); S.set(this.v, 3); S[6] = this.grounded ? 1 : 0; S[12] = this.stun; S[13] = this.real || 0; S[14] = Math.hypot(this.p[0] - c.p[0], this.p[2] - c.p[2]);
    if (m.piv) { // how far back the camera may sit, and what the crosshair rests on
      let [px, py, pz] = m.piv; const [dx, dy, dz] = m.dir, D = m.dist, [bx, by, bz] = this.p, w = this.cast(bx, by + 1.5, bz, px - bx, py - by - 1.5, pz - bz, true), k = w ? Math.max(0, w.f - 0.35) : 1; S[11] = k; px = bx + (px - bx) * k; pz = bz + (pz - bz) * k; py = by + 1.5 + (py - by - 1.5) * k; let best = D; for (const [ox, oy] of [[0, 0], [0.22, 0.12], [-0.22, 0.12], [0, -0.2]]) { const rx = -dz * ox, rz = dx * ox, h = this.cast(px + rx, py + oy, pz + rz, -dx * (D + 0.25), -dy * (D + 0.25), -dz * (D + 0.25), true); if (h) best = Math.min(best, Math.max(0.35, h.f * (D + 0.25) - 0.28)); } S[8] = best;
      const h = this.cast(px + dx * 0.6, py + dy * 0.6, pz + dz * 0.6, dx * 400, dy * 400, dz * 400); S[9] = h ? h.f * 400 + 0.6 : 400; S[10] = h && h.r ? (h.r.chunk >= 0 || h.r.kind === 2 ? 1 : h.r.kind === 5 ? 2 : 0) : 0;
    }
  }
}
