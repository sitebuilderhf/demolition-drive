import { generateCity } from '../shared/city.js';
import { K, KTOUGH, AX, PROPS, MAP, WATER_Y, BASE_Y, blockCenter, BLOCK_HALF, QUAY } from '../shared/defs.js';
import { mulberry, clamp } from '../shared/util.js';
import { buildBonds, Structure } from './structure.js';
import { Car } from './car.js';
import { Man } from './man.js';
import { Powers } from './powers.js';

export const L_STATIC = 0, L_DEBRIS = 1, L_CAR = 2, L_PART = 3, L_LIGHT = 4; // light: small rubble in a busy collapse, it lands on things but ignores other moving rubble
// record kinds
const GROUND = 0, CHUNK = 1, ISLAND = 2, LOOSE = 3, CAR = 4, PROP = 5, PART = 6;
const SKIN = 0.012;          // pieces are modelled a hair smaller than drawn so neighbours never start interlocked
const PLOW = 5.5;            // loose rubble feels lighter to the car than to the rest of the world
const MAX_LOOSE = 2600;

export class Sim {
  constructor(J, seed = 11) {
    this.J = J; this.tick = 0; this.time = 0; this.rng = mulberry(seed + 99);
    this.city = generateCity(seed);
    const n = this.city.chunks.length;
    this.NC = n; this.NP = this.city.props.length;
    this.state = new Uint8Array(n);        // 0 standing, 1 in a falling section, 2 loose, 3 gone
    this.rec = new Array(n).fill(null);     // body record per piece (null while part of a section)
    this.tough = new Float32Array(n);
    this.byPtr = new Map(); this.byIdx = new Map(); this.moving = new Set();
    this.breaks = []; this.events = []; this.cold = new Map(); this.warm = []; this.fxCount = 0; this.delayed = []; this.ring = []; this.score = 0;
    this.outIds = new Int32Array(n + this.NP + 16); this.outXf = new Float32Array((n + this.NP + 16) * 7); this.outN = 0;
    this._world(); this._shapes(); this._ground(); this._chunks(); this._props();
    this.bonds = buildBonds(this.city);
    this.structures = this.city.buildings.map((b) => new Structure(this, b));
    this.car = new Car(this);
    this.man = new Man(this); this.gk = 1;
    this.powers = new Powers(this);
    this.ps.OptimizeBroadPhase();
  }
  _world() {
    const J = this.J, s = new J.JoltSettings();
    s.mMaxBodies = 40000; s.mMaxBodyPairs = 65536; s.mMaxContactConstraints = 13000; s.mMaxWorkerThreads = 0;
    const NL = 5, pf = new J.ObjectLayerPairFilterTable(NL);
    for (const [a, b] of [[0, 1], [0, 2], [0, 3], [1, 1], [1, 2], [1, 3], [3, 3], [0, 4], [2, 4]]) pf.EnableCollision(a, b);
    const bp = new J.BroadPhaseLayerInterfaceTable(NL, 2), b0 = new J.BroadPhaseLayer(0), b1 = new J.BroadPhaseLayer(1);
    bp.MapObjectToBroadPhaseLayer(0, b0); for (let i = 1; i < NL; i++) bp.MapObjectToBroadPhaseLayer(i, b1);
    s.mObjectLayerPairFilter = pf; s.mBroadPhaseLayerInterface = bp; s.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, pf, NL);
    this.jolt = new J.JoltInterface(s); this.ps = this.jolt.GetPhysicsSystem(); this.bi = this.ps.GetBodyInterfaceNoLock();
    const P = this.ps.GetPhysicsSettings(); P.mPointVelocitySleepThreshold = 0.22; P.mTimeBeforeSleep = 0.3; P.mNumVelocitySteps = 8; P.mNumPositionSteps = 2; P.mBaumgarte = 0.18; P.mPenetrationSlop = 0.02; P.mSpeculativeContactDistance = 0.03;
    this.ps.SetPhysicsSettings(P);
    const g = new J.Vec3(0, -9.81, 0); this.ps.SetGravity(g); this.gravity = 9.81;
    this.v1 = new J.Vec3(); this.v2 = new J.Vec3(); this.r1 = new J.RVec3(); this.r2 = new J.RVec3(); this.q1 = new J.Quat(0, 0, 0, 1); this.qi = new J.Quat(0, 0, 0, 1);
    this.pr = J.getPointer(this.r1) >> 2; this.pq = J.getPointer(this.q1) >> 2;
    const cl = new J.ContactListenerJS();
    cl.OnContactValidate = () => 0;
    cl.OnContactAdded = (a, b, m, s2) => this._contact(a, b, m, s2, true);
    cl.OnContactPersisted = (a, b, m, s2) => this._contact(a, b, m, s2, false);
    cl.OnContactRemoved = () => {};
    this.ps.SetContactListener(cl); this._cl = cl;
  }
  _shapes() { this.shapeCache = new Map(); }
  /** Convex hull of a piece, relative to its rest centre, in world axes. */
  chunkShape(c) {
    const J = this.J, A = AX[c.orient];
    let k = c.k + '|' + c.orient + '|' + Math.round(c.t * 200) + '|' + Math.round(1000 * c.mass / (c.area * c.t));
    for (const p of c.p) k += '|' + Math.round(p[0] * 200) + ',' + Math.round(p[1] * 200);
    let sh = this.shapeCache.get(k); if (sh) return sh;
    const dens = c.mass / (c.area * c.t);
    const rect = c.p.length === 4 && c.p.every((p, i) => { const q = c.p[(i + 1) % 4]; return Math.abs(p[0] - q[0]) < 1e-3 || Math.abs(p[1] - q[1]) < 1e-3; });
    if (rect) {
      const h = new J.Vec3(Math.max(0.012, c.hx - SKIN), Math.max(0.012, c.hy - SKIN), Math.max(0.012, c.hz - SKIN));
      const cr = Math.min(0.02, Math.min(h.GetX(), h.GetY(), h.GetZ()) * 0.5), st = new J.BoxShapeSettings(h, cr); st.mDensity = dens;
      const r = st.Create(); sh = r.Get(); sh.AddRef(); J.destroy(st); J.destroy(h);
    } else {
      const st = new J.ConvexHullShapeSettings(); st.mMaxConvexRadius = 0.015; st.mHullTolerance = 0.01; st.mDensity = dens;
      const v = this.v1, t = c.t / 2 - Math.min(SKIN, c.t * 0.2);
      for (const p of c.p) { const l = Math.hypot(p[0], p[1]), s = Math.max(0.5, 1 - SKIN * 1.6 / Math.max(l, 0.05)); for (const w of [-t, t]) { const u = p[0] * s, q = p[1] * s; v.Set(A.U[0] * u + A.V[0] * q + A.W[0] * w, A.U[1] * u + A.V[1] * q + A.W[1] * w, A.U[2] * u + A.V[2] * q + A.W[2] * w); st.mPoints.push_back(v); } }
      const r = st.Create(); if (r.HasError()) { // degenerate sliver: fall back to its bounds
        const h = new J.Vec3(Math.max(0.02, c.hx * 0.8), Math.max(0.02, c.hy * 0.8), Math.max(0.02, c.hz * 0.8)), b = new J.BoxShapeSettings(h, 0.01); b.mDensity = dens; sh = b.Create().Get(); sh.AddRef(); J.destroy(b); J.destroy(h);
      } else { sh = r.Get(); sh.AddRef(); }
      J.destroy(st);
    }
    this.shapeCache.set(k, sh); return sh;
  }
  makeBody(shape, x, y, z, q, dyn, layer, o = {}) {
    const J = this.J; this.r2.Set(x, y, z);
    const st = new J.BodyCreationSettings(shape, this.r2, q || this.qi, dyn ? J.EMotionType_Dynamic : J.EMotionType_Static, layer);
    st.mAllowDynamicOrKinematic = !o.fixed; st.mFriction = o.friction ?? 0.75; st.mRestitution = o.rest ?? 0.04; st.mLinearDamping = o.ld ?? 0.03; st.mAngularDamping = o.ad ?? 0.12; st.mMaxLinearVelocity = layer === L_CAR ? 130 : 58; st.mMaxAngularVelocity = layer === L_CAR ? 24 : 14;
    if (o.mass) { st.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; st.mMassPropertiesOverride.mMass = o.mass; }
    if (o.ccd) st.mMotionQuality = J.EMotionQuality_LinearCast;
    const b = this.bi.CreateBody(st); J.destroy(st);
    this.bi.AddBody(b.GetID(), dyn && !o.asleep ? J.EActivation_Activate : J.EActivation_DontActivate);
    return b;
  }
  reg(body, r) {
    r.body = body; r.id = body.GetID(); r.ptr = this.J.getPointer(body); r.idx = r.id.GetIndex(); r.stamp = -1; r.vx = r.vy = r.vz = r.wx = r.wy = r.wz = r.cx = r.cy = r.cz = 0; r.jx = r.jy = r.jz = r.lx = r.ly = r.lz = 0; r.hasJ = false;
    this.byPtr.set(r.ptr, r); this.byIdx.set(r.idx, r); return r;
  }
  drop(r) { if (r.frozen) this.unhash(r); this.byPtr.delete(r.ptr); this.byIdx.delete(r.idx); this.moving.delete(r); this.bi.RemoveBody(r.id); this.bi.DestroyBody(r.id); r.dead = true; }

  hull(points, x = 0, y = 0, z = 0, q = null, friction = 1) {
    const J = this.J, st = new J.ConvexHullShapeSettings(); st.mMaxConvexRadius = 0.01;
    for (const p of points) { this.v1.Set(p[0], p[1], p[2]); st.mPoints.push_back(this.v1); }
    const sh = st.Create().Get(); const b = this.makeBody(sh, x, y, z, q, false, L_STATIC, { fixed: true, friction }); J.destroy(st);
    return this.reg(b, { kind: GROUND, st: true });
  }
  _ground() {
    const I = MAP.island, J = this.J;
    const v = new J.Vec3(I, 2, I), box = new J.BoxShapeSettings(v, 0.02), sh = box.Create().Get();
    this.reg(this.makeBody(sh, 0, -2, 0, null, false, L_STATIC, { fixed: true, friction: 1 }), { kind: GROUND, st: true }); J.destroy(v);
    const kerb = (x0, z0, x1, z1) => { const a = 0.1, h = BASE_Y; this.hull([[x0 - a, -0.2, z0 - a], [x1 + a, -0.2, z0 - a], [x0 - a, -0.2, z1 + a], [x1 + a, -0.2, z1 + a], [x0 - a, 0.02, z0 - a], [x1 + a, 0.02, z0 - a], [x0 - a, 0.02, z1 + a], [x1 + a, 0.02, z1 + a], [x0 + a, h, z0 + a], [x1 - a, h, z0 + a], [x0 + a, h, z1 - a], [x1 - a, h, z1 - a]]); };
    for (let i = 0; i < MAP.n; i++) for (let j = 0; j < MAP.n; j++) { const x = blockCenter(i), z = blockCenter(j), h = BLOCK_HALF; kerb(x - h, z - h, x + h, z + h); }
    const o = MAP.half + MAP.road / 2;
    kerb(-I, o, I, I); kerb(-I, -I, I, -o); kerb(-I, -o + 0.3, -o, o - 0.3); kerb(o, -o + 0.3, I, o - 0.3);
    { const w = I - 0.45, t = 0.3, h = 1.05; for (const [x, z, a, b] of [[0, w, I, t], [0, -w, I, t], [w, 0, t, I], [-w, 0, t, I]]) this.hull([[-a, -0.5, -b], [a, -0.5, -b], [-a, -0.5, b], [a, -0.5, b], [-a, h, -b], [a, h, -b], [-a, h, b], [a, h, b]], x, 0, z, null, 0.25).wall = true; } // sea wall
    QUAY.sides.forEach(([a0, a1], s) => this.hull([a0, a1].flatMap((a) => [I - 0.3, I + QUAY.w].flatMap((d) => [WATER_Y - 2, QUAY.y].map((y) => (s ? [d, y, a] : [a, y, d])))), 0, 0, 0, null, 0.9));
    for (const r of this.city.ramps) {
      const N = r.kind === 'big' ? 12 : 6, dx = -Math.sin(r.dir), dz = -Math.cos(r.dir), sx = -dz, sz = dx, w = r.w / 2, ex = r.kind === 'big' ? 1.6 : 1.35;
      const base = Math.abs(r.x) % 74 > 7.5 && r.kind === 'big' && Math.abs(r.z) < MAP.half ? BASE_Y : 0;
      const Y = (t) => base + r.h * Math.pow(t, ex);
      for (let i = 0; i < N; i++) {
        const a = i / N, b = (i + 1) / N, pts = [];
        for (const [t, y] of [[a, Y(a)], [b, Y(b)]]) for (const s of [-1, 1]) { const px = r.x + dx * r.len * t + sx * w * s, pz = r.z + dz * r.len * t + sz * w * s; pts.push([px, y, pz], [px, Math.max(-0.3, y - (y < 1.4 ? 3 : 0.45)), pz]); }
        this.hull(pts, 0, 0, 0, null, 1.1).ramp = true;
      }
      if (r.kind === 'big') for (let t = 0.45; t <= 1.0; t += 0.27) for (const s of [-1, 1]) { // support legs
        const y = Y(t) - 0.4, px = r.x + dx * r.len * t + sx * (w - 0.3) * s, pz = r.z + dz * r.len * t + sz * (w - 0.3) * s; if (y < 1) continue;
        this.hull([[-0.15, 0, -0.15], [0.15, 0, -0.15], [-0.15, 0, 0.15], [0.15, 0, 0.15], [-0.15, y, -0.15], [0.15, y, -0.15], [-0.15, y, 0.15], [0.15, y, 0.15]], px, 0, pz);
      }
    }
  }
  _chunks() {
    for (const c of this.city.chunks) {
      const b = this.makeBody(this.chunkShape(c), c.x, c.y, c.z, null, false, L_STATIC, c.k === K.GLASS ? { fixed: true, friction: 0.4 } : { friction: 0.8 });
      const vary = 0.78 + this.rng() * 0.44;
      this.tough[c.id] = KTOUGH[c.k] * vary * clamp(c.area / 1.6, 0.45, 1.6);
      this.rec[c.id] = this.reg(b, { kind: CHUNK, st: true, brk: true, chunk: c.id, mass: c.mass, rx: c.x, ry: c.y, rz: c.z });
    }
  }
  _props() {
    const J = this.J, shapes = {}; this.props = [];
    this.city.props.forEach((p, i) => {
      const d = PROPS[p.type]; if (!shapes[p.type]) {
        const v = new J.Vec3(d.h[0] - 0.01, d.h[1] - 0.01, d.h[2] - 0.01), box = new J.BoxShapeSettings(v, Math.min(0.05, d.h[0] * 0.3)); let s = box.Create().Get(); s.AddRef();
        if (d.car) { this.v1.Set(0, -d.h[1] * 0.45, 0); s = new J.OffsetCenterOfMassShape(s, this.v1); s.AddRef(); }
        shapes[p.type] = s; J.destroy(v);
      }
      const q = new J.Quat(0, Math.sin(p.yaw / 2), 0, Math.cos(p.yaw / 2)), loose = !d.tough;
      const b = this.makeBody(shapes[p.type], p.x, p.y + 0.005, p.z, q, loose, loose ? L_DEBRIS : L_STATIC, { mass: d.mass, asleep: true, friction: d.car ? 0.55 : 0.7, ad: p.type === 'barrel' ? 0.4 : 0.15, rest: p.type === 'cone' ? 0.3 : 0.06 });
      J.destroy(q);
      const r = this.reg(b, { kind: PROP, st: !loose, brk: !loose, prop: i, type: p.type, mass: d.mass, tough: d.tough, boom: d.boom || 0, car: !!d.car, hp: d.car ? 1 : 0.4 });
      this.props.push(r); if (loose) this.moving.add(r);
    });
  }

  // ------------------------------------------------------------- velocities
  vel(r) {
    if (r.stamp === this.sub) return; r.stamp = this.sub;
    if (r.st) { r.vx = r.vy = r.vz = r.wx = r.wy = r.wz = 0; return; }
    const F = this.J.HEAPF32, g = this.J.getPointer; let p = g(r.body.GetLinearVelocity()) >> 2; r.vx = F[p]; r.vy = F[p + 1]; r.vz = F[p + 2];
    p = g(r.body.GetAngularVelocity()) >> 2; r.wx = F[p]; r.wy = F[p + 1]; r.wz = F[p + 2];
    p = g(r.body.GetCenterOfMassPosition()) >> 2; r.cx = F[p]; r.cy = F[p + 1]; r.cz = F[p + 2];
  }
  chunkAt(r, sub) { if (r.kind === CHUNK) return r.chunk; const n = r.solid.length; if (n < 2) return r.solid[0]; const bits = 32 - Math.clz32(n - 1); return r.solid[sub & ((1 << bits) - 1)]; }

  // ------------------------------------------------------------- contact hot path
  _contact(pa, pb, pm, ps, added) {
    const a = this.byPtr.get(pa), b = this.byPtr.get(pb); if (!a || !b) return;
    this.nc++; const brk = a.brk || b.brk, car = a.kind === CAR || b.kind === CAR;
    if (!brk && !car && !added) return; const fz = a.frozen || b.frozen;
    const F = this.J.HEAPF32, U = this.J.HEAPU32, m = pm >> 2, S = ps >> 2;
    const nx = F[m + 4], ny = F[m + 5], nz = F[m + 6];
    let px = 0, py = 0, pz = 0; const cnt = Math.min(4, U[m + 12]) || 1;
    for (let i = 0; i < cnt; i++) { px += F[m + 16 + i * 4]; py += F[m + 17 + i * 4]; pz += F[m + 18 + i * 4]; }
    px = px / cnt + F[m]; py = py / cnt + F[m + 1]; pz = pz / cnt + F[m + 2];
    this.vel(a); this.vel(b);
    const ax = px - a.cx, ay = py - a.cy, az = pz - a.cz, bx = px - b.cx, by = py - b.cy, bz = pz - b.cz;
    const vax = a.vx + a.wy * az - a.wz * ay, vay = a.vy + a.wz * ax - a.wx * az, vaz = a.vz + a.wx * ay - a.wy * ax;
    const vbx = b.vx + b.wy * bz - b.wz * by, vby = b.vy + b.wz * bx - b.wx * bz, vbz = b.vz + b.wx * by - b.wy * bx;
    const vn = (vax - vbx) * nx + (vay - vby) * ny + (vaz - vbz) * nz;
    if (car) { // light rubble gets shoved aside
      const o = a.kind === CAR ? b : a;
      if (!o.st && (o.kind !== ISLAND || this.plow > 5) && o.kind !== CAR) { const s = (o.kind === PROP ? (o.car ? 2 : 3) : PLOW) * this.plow, i = o === b ? S + 4 : S + 2, j = o === b ? S + 2 : S + 4; F[i] = s; F[i + 1] = s; const w = this.plow > 5 ? 0.08 : this.plow > 1.5 ? 0.8 : 1; F[j] = (o.car ? 0.42 : 0.6) * w; F[j + 1] = (o.car ? 0.12 : 0.22) * w; F[S] = Math.min(F[S], o.car ? 0.2 : 0.35); }
      else if (o.kind === GROUND) F[S] = 0.3;
      if (vn > 1.5) this.car.hit(o, vn, px, py, pz, o === b ? nx : -nx, o === b ? ny : -ny, o === b ? nz : -nz);
    }
    // remember what a resting section is standing on; settle() crushes it if that is too little
    if (a.kind === ISLAND && ny < -0.5) a.bed.add(this.chunkAt(a, U[m + 9])); if (b.kind === ISLAND && ny > 0.5) b.bed.add(this.chunkAt(b, U[m + 10]));
    if (vn < 0.5) return;
    if (fz && (car ? vn > 0.8 : vn > 3 && (a.frozen ? b : a).mass * vn > 900)) this.warm.push(a.frozen ? a : b);
    const bed = (r, o) => r.st || (o.kind === ISLAND && r.kind !== CAR && r.mass < o.mass * 0.5 && r.vx * r.vx + r.vy * r.vy + r.vz * r.vz < 5);
    const ma = bed(a, b) ? 1e9 : a.mass, mb = bed(b, a) ? 1e9 : b.mass, me = Math.min(ma * mb / (ma + mb), 45000), E = 0.5 * me * vn * vn;
    if (added && vn > 4 && (a.kind === ISLAND && b.kind !== CAR || b.kind === ISLAND && a.kind !== CAR)) { const m = Math.max(a.kind === ISLAND ? a.mass : 0, b.kind === ISLAND ? b.mass : 0); if (m > 25000 && py < 9) this.powers.slams.push({ x: px, y: py, z: pz, E: 0.5 * Math.min(m, 4e5) * vn * vn }); }
    if (!brk) { if (E > 900 && vn > 2.2) this.breaks.push({ tap: 1, a, b, E, vn, px, py, pz, nx, ny, nz }); if (a.boom || b.boom) this.boomHit(a, b, E); return; }
    let ca = -1, cb = -1, ta = 1e12, tb = 1e12;
    if (a.brk) { if (a.kind === PROP) ta = a.tough; else { ca = this.chunkAt(a, U[m + 9]); ta = this.tough[ca] * (a.kind === ISLAND ? 0.55 : 1); } }
    if (b.brk) { if (b.kind === PROP) tb = b.tough; else { cb = this.chunkAt(b, U[m + 10]); tb = this.tough[cb] * (b.kind === ISLAND ? 0.55 : 1); } }
    let ka = false, kb = false;
    if (E > ta + tb) ka = a.brk, kb = b.brk; else if (E > Math.min(ta, tb)) { if (ta < tb) ka = true; else kb = true; }
    if (!ka && !kb) { if (added && E > 900) this.breaks.push({ tap: 1, a, b, E, vn, px, py, pz, nx, ny, nz }); return; }
    this.J.HEAPU8[ps + 24] = 1; // this step the contact passes through; the pieces come apart right after
    if (ka) this.breaks.push({ r: a, c: ca, E, T: ta, vn, px, py, pz, nx: -nx, ny: -ny, nz: -nz, vx: vbx, vy: vby, vz: vbz, by: b });
    if (kb) this.breaks.push({ r: b, c: cb, E, T: tb, vn, px, py, pz, nx, ny, nz, vx: vax, vy: vay, vz: vaz, by: a });
    // crushing work slows whatever is doing the crushing
    const Jn = ((ka ? ta : 0) + (kb ? tb : 0)) * 1.1 / Math.max(vn, 1.5);
    if (!a.st) this.push(a, -nx * Jn, -ny * Jn, -nz * Jn, ax, ay, az); if (!b.st) this.push(b, nx * Jn, ny * Jn, nz * Jn, bx, by, bz);
  }
  push(r, x, y, z, ax, ay, az) { r.jx += x; r.jy += y; r.jz += z; r.lx += ay * z - az * y; r.ly += az * x - ax * z; r.lz += ax * y - ay * x; if (!r.hasJ) { r.hasJ = true; this.pushed.push(r); } }

  // ------------------------------------------------------------- stepping
  step(dt, input) {
    const drive = this.man.on ? this.idle || (this.idle = {}) : input; this.idle && (this.idle.reset = input.reset, this.idle.hand = this.man.on && this.car.speed < 2.5 ? 1 : 0);
    if (!this.structures[0].u0) for (const s of this.structures) s.baseline();
    this.tick++; this.events.length = 0; this.fxCount = 0; this.lastDt = dt;
    const act = this.ps.GetNumActiveBodies(this.J.EBodyType_RigidBody), subs = act < 420 && !(this.nc > 3200) ? 2 : 1; this.nc = 0; const h = dt / subs;
    this.active = act; this.plow = this.powers.jug > 0 ? 6 : this.car.boosting ? 1.8 : 1.3; this.effort(act); this.powers.pre(dt);
    for (let i = 0; i < subs; i++) {
      this.sub = this.tick * 4 + i; this.breaks.length = 0; this.pushed = [];
      this.car.pre(h, drive);
      this.jolt.Step(h, 1);
      this.time += h;
      this.sub += 0.5;
      this.resolve();
      if (this.warm.length) { for (const r of this.warm) if (!r.dead) this.thaw(r); this.warm.length = 0; }
    }
    this.settle();
    for (const s of this.structures) s.update(this.tick, dt);
    if (this.delayed.length) { const now = this.delayed.filter((d) => d.at <= this.tick); this.delayed = this.delayed.filter((d) => d.at > this.tick); for (const d of now) d.fn(); }
    if (this.ring.length) this.ring = this.ring.filter((q) => { if (q.at > this.tick) return true; const c = q.hit[0]; if (this.state[c] === 0) { this.freeStatic(...q.hit, null, 0.9); this.structures[this.city.chunks[c].b].touch(); } return false; });
    this.car.post(dt, drive);
    this.man.step(dt, input);
    this.powers.post(dt);
    this.calm();
    if (this.tick % 30 === 0) this.housekeep();
    this.collect();
  }
  layer(r) { return r.mass < [0, 150, 700, 1500][this.tier || 0] ? L_LIGHT : L_DEBRIS; }
  /** The solver works hard while little moves and eases off as more falls, so a collapse never stalls the game. */
  effort(act) {
    const t = act < 260 ? 0 : act < 520 ? 1 : act < 900 ? 2 : 3; if (t === this.tier || (t < this.tier && this.tick - this.tierAt < 40)) return; this.tier = t; this.tierAt = this.tick;
    const P = this.ps.GetPhysicsSettings(); P.mNumVelocitySteps = [8, 6, 4, 3][t]; P.mNumPositionSteps = [2, 2, 1, 1][t]; P.mTimeBeforeSleep = [0.3, 0.3, 0.2, 0.15][t]; this.ps.SetPhysicsSettings(P);
  }
  resolve() {
    for (const r of this.pushed) if (!r.dead) {
      if (r.kind !== CAR) { // never let crushing work reverse the motion
        this.vel(r); const vx = r.vx, vy = r.vy, vz = r.vz, v = Math.hypot(vx, vy, vz), J = Math.hypot(r.jx, r.jy, r.jz), cap = r.mass * v * 0.16, s = J > cap ? cap / J : 1;
        this.v1.Set(r.jx * s, r.jy * s, r.jz * s); this.bi.AddImpulse(r.id, this.v1); this.v1.Set(r.lx * s * 0.6, r.ly * s * 0.6, r.lz * s * 0.6); this.bi.AddAngularImpulse(r.id, this.v1);
      } else { this.vel(r); const v = Math.hypot(r.vx, r.vy, r.vz), J = Math.hypot(r.jx, r.jy, r.jz), cap = r.mass * v * 0.1, s = J > cap ? cap / J : 1; this.v1.Set(r.jx * s, r.jy * s * 0.3, r.jz * s); this.bi.AddImpulse(r.id, this.v1); }
      r.jx = r.jy = r.jz = r.lx = r.ly = r.lz = 0; r.hasJ = false;
    }
    const isl = new Map();
    for (const k of this.breaks) {
      if (k.tap) { this.tap(k); continue; }
      const r = k.r; if (r.dead) continue;
      if (r.kind === PROP) { this.freeProp(r, k); continue; }
      if (r.kind === CHUNK) { if (this.state[k.c] === 0) this.smash(k.c, k, Math.min(k.E - k.T, 4e5) * 0.3, k.by.kind === ISLAND ? 2.2 : 1.7); continue; }
      let L = isl.get(r); if (!L) isl.set(r, (L = { lost: new Set(), hits: [] })); if (this.state[k.c] === 1) { L.lost.add(k.c); L.hits.push(k); }
    }
    for (const [r, L] of isl) if (!r.dead) this.fractureIsland(r, L);
  }
  /** Static overload: a heavy section balanced on a few pieces grinds them to rubble and keeps coming down. */
  settle() {
    const C = this.city.chunks;
    for (const r of [...this.moving]) {
      if (r.kind !== ISLAND || r.dead) continue; const B = r.bed;
      if (B.size && r.mass > 14000 && r.body.IsActive()) {
        const per = r.mass / B.size, lost = new Set(), hits = [];
        for (const c of B) { const k = C[c].k, cap = k === K.COL ? 15000 : k === K.SLAB ? 6500 : 5200; const p = clamp((per / cap - 1) * 0.12, 0, 0.3); if (this.state[c] === 1 && this.rng() < p) { lost.add(c); hits.push({ c, E: this.tough[c] * 2.2, T: this.tough[c] }); } }
        if (lost.size) { B.clear(); this.fractureIsland(r, { lost, hits }); continue; }
      }
      B.clear();
    }
  }
  tap(k) { if (this.fxCount < 60) this.fx('tap', k.px, k.py, k.pz, Math.min(1, k.E / 40000), k.a.car || k.b.car ? 1 : 0, k.vn); }

  // ------------------------------------------------------------- breaking standing pieces
  /** Knock a standing piece loose and let leftover energy tear at its neighbours. */
  smash(c, k, spread, R) {
    const C = this.city.chunks, bz = this.bonds, c0 = C[c];
    const T = this.structures[c0.b], sp = Math.hypot(k.vx, k.vy, k.vz);
    this.freeStatic(c, k.vx, k.vy, k.vz, k.px, k.py, k.pz, k, k.by.kind === CAR ? 1.02 : 0.72);
    const q = [c], seen = new Set(q);
    for (let h = 0; h < q.length && spread > 0; h++) for (let e = bz.start[q[h]]; e < bz.start[q[h] + 1]; e++) {
      const o = bz.to[e]; if (seen.has(o)) continue; seen.add(o); if (this.state[o] !== 0) continue;
      const d = C[o], dist = Math.hypot(d.x - k.px, d.y - k.py, d.z - k.pz), near = Math.max(0, dist - Math.max(d.hx, d.hy, d.hz) * 0.6);
      if (d.k === K.GLASS) { if (near < R + 1.6) this.breakGlass(o, k.vx * 0.4, k.vy * 0.4, k.vz * 0.4); continue; }
      if (d.k === K.COL) T.hurt(o, clamp((spread / 1.2e5) * (1.25 - near / (R + 1.4)), 0, 0.65)); else if (T.owner.has(o)) T.hurt(o, clamp((spread / 1e5) * (1 - near / (R + 1)), 0, 0.5));
      const cost = this.tough[o] * 0.9; if (near > R || spread < cost || d.k === K.SLAB && d.y < k.py - 0.2) continue;
      spread -= cost; const f = 0.55 * (1 - near / (R + 0.6)); this.freeStatic(o, k.vx * f, k.vy * f, k.vz * f, k.px, k.py, k.pz, null); q.push(o);
    }
    if (k.E > 6000 && c0.k !== K.FURN && c0.k !== K.PART) { const drop = k.by.kind === ISLAND && k.by.mass > 30000; T.shock(c0.k === K.SLAB ? c0.level - 1 : c0.level, k.px, k.pz, k.E, drop ? 11 : k.by.kind === ISLAND ? 7.5 : 6, drop ? 0.42 : 0.2); } // a block of storeys coming down overloads the floor under it, which then fails in turn
    T.touch();
    this.addScore(c0.k === K.FURN ? 300 : c0.k === K.GLASS ? 150 : 900 * Math.min(3, c0.area));
  }
  freeStatic(c, vx, vy, vz, px, py, pz, k, keep = 0.72) {
    const d = this.city.chunks[c], r = this.rec[c]; if (this.state[c] !== 0) return;
    if (d.k === K.GLASS) return this.breakGlass(c, vx, vy, vz);
    this.state[c] = 2; r.st = false; r.brk = false; r.kind = LOOSE; r.solid = [c]; r.born = this.tick; this.thawChunk(d);
    this.bi.SetMotionType(r.id, this.J.EMotionType_Dynamic, this.J.EActivation_Activate); this.bi.SetObjectLayer(r.id, this.layer(r));
    const s = this.rng, sp = Math.hypot(vx, vy, vz), j = 0.1 * sp + 0.2;
    this.v1.Set(vx * keep + (s() - 0.5) * j, vy * keep + s() * j * 0.6, vz * keep + (s() - 0.5) * j);
    const sz = Math.max(d.hx, d.hy, d.hz), w = Math.min(7, sp * 0.22 / Math.max(0.4, sz)); this.v2.Set((s() - 0.5) * w, (s() - 0.5) * w, (s() - 0.5) * w);
    this.bi.SetLinearAndAngularVelocity(r.id, this.v1, this.v2); this.moving.add(r);
    this.fx('burst', k ? (d.x + px) / 2 : d.x, k ? (d.y + py) / 2 : d.y, k ? (d.z + pz) / 2 : d.z, clamp(sp / 30, 0.12, 1), d.mf * 32 + d.k, vx, vy, vz);
    const bz = this.bonds; for (let e = bz.start[c]; e < bz.start[c + 1]; e++) { const o = bz.to[e]; if (this.state[o] === 0 && this.city.chunks[o].k === K.GLASS) this.breakGlass(o, vx * 0.3, vy * 0.3, vz * 0.3); }
  }
  thawChunk(d) { if (this.cold.size) this.thawBox([d.x - d.hx, d.y - d.hy, d.z - d.hz, d.x + d.hx, d.y + d.hy, d.z + d.hz], d.y - 0.1); }
  breakGlass(c, vx, vy, vz, x, y, z) {
    if (this.state[c] === 3) return; const d = this.city.chunks[c], r = this.rec[c]; const was = this.state[c]; this.state[c] = 3;
    if (was === 0) this.drop(r);
    this.gone.push(c);
    this.fx('glass', x ?? d.x, y ?? d.y, z ?? d.z, Math.min(1, d.area / 4), d.orient, vx || 0, vy || 0, vz || 0);
    this.addScore(150);
  }
  gone = [];
  freeProp(r, k) {
    if (!r.st) return; r.st = false; r.brk = false; this.moving.add(r); if (this.cold.size) { this.box(r); this.thawBox(r.bb, r.bb[1]); }
    this.bi.SetMotionType(r.id, this.J.EMotionType_Dynamic, this.J.EActivation_Activate); this.bi.SetObjectLayer(r.id, L_DEBRIS);
    if (k) { this.r1.Set(k.px, k.py, k.pz); this.v1.Set(k.vx * r.mass * 0.5, Math.abs(k.vy) * r.mass * 0.3 + r.mass * 1.2, k.vz * r.mass * 0.5); this.bi.AddImpulse(r.id, this.v1, this.r1); }
    const p = this.city.props[r.prop]; this.emit({ t: 'prop', k: r.type, i: r.prop, x: p.x, y: p.y, z: p.z }); this.addScore(400);
    if (r.boom && k && k.E > 6000) this.boom(r, 2);
  }
  crushSupport(s, T) { // a column or pier gives way under load
    for (const c of s.ch) if (this.state[c] === 0) { const d = this.city.chunks[c], a = this.rng() * 6.28; this.freeStatic(c, Math.cos(a) * 1.6, -0.5, Math.sin(a) * 1.6, d.x, d.y, d.z, null); this.fx('crush', d.x, d.y, d.z, 0.7, d.b); }
  }
  /** Standing pieces that lost support start falling, still bonded to each other. */
  releaseStatic(list, lean) {
    const live = list.filter((c) => this.state[c] === 0); if (!live.length) return;
    for (const g of this.components(live, null)) {
      const solid = g.filter((c) => this.city.chunks[c].k !== K.GLASS);
      if (!solid.length) { for (const c of g) this.breakGlass(c, 0, -1, 0); continue; }
      if (solid.length === 1) { for (const c of g) if (c !== solid[0]) this.breakGlass(c, 0, -1, 0); this.freeStatic(solid[0], 0, -0.3, 0, 0, 0, 0, null); continue; }
      for (const c of g) { this.drop(this.rec[c]); this.thawChunk(this.city.chunks[c]); }
      this.island(g, null, lean);
    }
  }
  components(list, within) {
    const set = new Set(list), out = [], bz = this.bonds, C = this.city.chunks;
    for (const s of list) {
      if (!set.has(s)) continue; set.delete(s); const q = [s];
      for (let h = 0; h < q.length; h++) { const glass = C[q[h]].k === K.GLASS; if (glass && h) continue; for (let e = bz.start[q[h]]; e < bz.start[q[h] + 1]; e++) { const o = bz.to[e]; if (set.has(o) && !bz.broken[e]) { set.delete(o); q.push(o); } } }
      out.push(q);
    }
    return out;
  }
  compound(solid, ox, oy, oz) {
    const J = this.J, C = this.city.chunks;
    const st = new J.StaticCompoundShapeSettings();
    for (const c of solid) { const d = C[c]; this.v1.Set(d.x - ox, d.y - oy, d.z - oz); st.AddShapeShape(this.v1, this.qi, this.chunkShape(d), 0); }
    const sh = st.Create().Get(); J.destroy(st); return sh;
  }
  /** One rigid section made of many bonded pieces. src carries the parent's motion when a section splits. */
  island(g, src, lean) {
    const C = this.city.chunks; let m = 0, ox = 0, oy = 0, oz = 0; const solid = [], glass = [];
    for (const c of g) { const d = C[c]; this.state[c] = 1; if (d.k === K.GLASS) { glass.push(c); continue; } solid.push(c); m += d.mass; ox += d.x * d.mass; oy += d.y * d.mass; oz += d.z * d.mass; }
    ox /= m; oy /= m; oz /= m;
    let x = ox, y = oy, z = oz, q = this.qi, v = null;
    if (src) { const p = this.xf(src, ox, oy, oz); x = p[0]; y = p[1]; z = p[2]; this.q1.Set(src.q[0], src.q[1], src.q[2], src.q[3]); q = this.q1; v = this.ptVel(src, x, y, z); }
    const one = solid.length === 1, shape = one ? this.chunkShape(C[solid[0]]) : this.compound(solid, ox, oy, oz);
    const b = this.makeBody(shape, x, y, z, q, true, L_DEBRIS, { friction: 0.8, ad: one ? 0.15 : 0.05 });
    const r = this.reg(b, { kind: one ? LOOSE : ISLAND, st: false, brk: !one, solid, glass, mass: m, rx: ox, ry: oy, rz: oz, born: this.tick, bed: new Set() });
    if (one) { this.state[solid[0]] = 2; r.chunk = solid[0]; }
    for (const c of solid) this.rec[c] = null;
    if (one) { this.rec[solid[0]] = r; for (const c of glass) this.breakGlass(c, v ? v[0] : 0, v ? v[1] : 0, v ? v[2] : 0, x, y, z); r.glass = null; }
    if (v) { this.v1.Set(v[0], v[1], v[2]); this.v2.Set(src.wx, src.wy, src.wz); this.bi.SetLinearAndAngularVelocity(r.id, this.v1, this.v2); }
    else if (lean) { const dx = ox - lean.px, dy = oy - lean.py, dz = oz - lean.pz; this.v1.Set(-lean.az * dy, lean.az * dx - lean.ax * dz, lean.ax * dy); this.v2.Set(lean.ax, 0, lean.az); this.bi.SetLinearAndAngularVelocity(r.id, this.v1, this.v2); }
    this.moving.add(r); return r;
  }
  xf(s, rx, ry, rz) { // rest-space point -> world through a section's transform
    const [a, b, c, w] = s.q, x = rx - s.rx, y = ry - s.ry, z = rz - s.rz, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
    return [s.p[0] + x + w * tx + b * tz - c * ty, s.p[1] + y + w * ty + c * tx - a * tz, s.p[2] + z + w * tz + a * ty - b * tx];
  }
  ptVel(s, x, y, z) { const dx = x - s.cx, dy = y - s.cy, dz = z - s.cz; return [s.vx + s.wy * dz - s.wz * dy, s.vy + s.wz * dx - s.wx * dz, s.vz + s.wx * dy - s.wy * dx]; }
  pose(r) { this.bi.GetPositionAndRotation(r.id, this.r1, this.q1); const F = this.J.HEAPF32; r.p = [F[this.pr], F[this.pr + 1], F[this.pr + 2]]; r.q = [F[this.pq], F[this.pq + 1], F[this.pq + 2], F[this.pq + 3]]; r.stamp = -1; this.vel(r); r.stamp = -1; }

  /** A falling section hit something: spend the impact energy on snapping bonds around the hits. */
  fractureIsland(r, L) {
    const C = this.city.chunks, bz = this.bonds; this.pose(r);
    const mem = new Set(r.solid); let work = 0;
    L.hits.sort((a, b) => b.E - a.E);
    for (const k of L.hits.slice(0, 14)) {
      let budget = Math.min((k.E - k.T) * 0.45, 1.6e6); const q = [k.c], seen = new Set(q), R = clamp(1.2 + Math.cbrt(k.E) * 0.03, 1.4, 6.5), c0 = C[k.c];
      for (let h = 0; h < q.length && budget > 0; h++) for (let e = bz.start[q[h]]; e < bz.start[q[h] + 1]; e++) {
        const o = bz.to[e]; if (!mem.has(o) || seen.has(o)) continue; seen.add(o);
        const d = C[o]; if (Math.hypot(d.x - c0.x, d.y - c0.y, d.z - c0.z) > R) continue;
        budget -= this.tough[o] * 0.32; if (budget <= 0) break; work++;
        for (let f = bz.start[o]; f < bz.start[o + 1]; f++) if (this.rng() < 0.62) this.snap(f, o);
        q.push(o);
      }
      const p = this.xf(r, c0.x, c0.y, c0.z); this.fx('crush', p[0], p[1], p[2], clamp(k.E / 4e5, 0.15, 1), c0.b);
      this.addScore(700);
    }
    for (const c of L.lost) for (let e = bz.start[c]; e < bz.start[c + 1]; e++) this.snap(e, c);
    const solid = r.solid.filter((c) => !L.lost.has(c)), glass = r.glass || [];
    if (this.cold.size) { this.box(r); this.thawBox(r.bb, r.bb[1]); }
    const src = r; const list = solid.concat(glass.filter((c) => this.state[c] === 1));
    this.drop(r);
    const comps = this.components(list, null); // each connected remainder keeps the parent's motion
    for (const c of L.lost) this.single(c, src, 0.8);
    for (const g of comps) {
      const s = g.filter((c) => C[c].k !== K.GLASS);
      if (!s.length) { for (const c of g) { const p = this.xf(src, C[c].x, C[c].y, C[c].z); this.breakGlass(c, src.vx, src.vy * 0.5, src.vz, p[0], p[1], p[2]); } continue; }
      if (s.length === 1) { for (const c of g) if (c !== s[0]) { const p = this.xf(src, C[c].x, C[c].y, C[c].z); this.breakGlass(c, src.vx, src.vy * 0.5, src.vz, p[0], p[1], p[2]); } this.single(s[0], src, 1); } else this.island(g, src, null);
    }
  }
  snap(e, a) { const bz = this.bonds; if (bz.broken[e]) return; bz.broken[e] = 1; const o = bz.to[e]; for (let f = bz.start[o]; f < bz.start[o + 1]; f++) if (bz.to[f] === a) { bz.broken[f] = 1; break; } }
  single(c, src, keep) {
    const d = this.city.chunks[c]; if (this.state[c] === 3) return;
    const p = this.xf(src, d.x, d.y, d.z), v = this.ptVel(src, p[0], p[1], p[2]);
    // tiny leftovers turn into particles once the scene is busy
    if ((this.moving.size > MAX_LOOSE && this.rng() < 0.6) || d.k === K.FURN && this.rng() < 0.5) { this.state[c] = 3; this.gone.push(c); this.fx('burst', p[0], p[1], p[2], 0.5, d.mf * 32 + d.k, v[0], v[1], v[2]); return; }
    this.state[c] = 2; this.q1.Set(src.q[0], src.q[1], src.q[2], src.q[3]);
    const b = this.makeBody(this.chunkShape(d), p[0], p[1], p[2], this.q1, true, this.layer(d), { friction: 0.8 });
    const r = this.reg(b, { kind: LOOSE, st: false, brk: false, solid: [c], chunk: c, mass: d.mass, rx: d.x, ry: d.y, rz: d.z, born: this.tick }); this.rec[c] = r;
    const s = this.rng; this.v1.Set(v[0] * keep + (s() - 0.5) * 1.6, v[1] * keep * 0.7 + s() * 0.6, v[2] * keep + (s() - 0.5) * 1.6); this.v2.Set(src.wx + (s() - 0.5) * 2, src.wy + (s() - 0.5) * 2, src.wz + (s() - 0.5) * 2);
    this.bi.SetLinearAndAngularVelocity(r.id, this.v1, this.v2); this.moving.add(r);
  }

  // ------------------------------------------------------------- explosions
  boomHit(a, b, E) { for (const r of [a, b]) if (r.boom && !r.dead) { const o = r === a ? b : a; const need = r.type === 'tanker' ? 60000 : 3500; if (E > need && (o.kind === CAR || E > need * 3)) this.boom(r, 3); } }
  boom(r, delay) { if (r.lit) return; r.lit = true; this.delayed.push({ at: this.tick + delay, fn: () => { this.pose(r); const p = r.p, R = r.boom; r.boom = 0; this.explode(p[0], p[1], p[2], R, r); } }); }
  explode(x, y, z, R, self, o) {
    if (o) R *= this.powers.mods.boom; const C = this.city.chunks, S = R * (o ? o.p || 27000 : 30000); this.powers.scare(x, z, R * 7);
    this.emit({ t: 'boom', x, y, z, r: R, g: o ? 1 : 0, w: o?.w ?? -1, car: o?.car ? 1 : 0 }); this.man.blast(x, y, z, R);
    for (const b of this.city.buildings) {
      const dx = Math.max(0, Math.abs(x - b.x) - b.W / 2 - 1), dz = Math.max(0, Math.abs(z - b.z) - b.D / 2 - 1); if (dx * dx + dz * dz > R * R) continue;
      let any = false;
      for (let i = b.first; i < b.first + b.count; i++) if (this.state[i] === 0) {
        const c = C[i], ex = c.x - x, ey = c.y - y, ez = c.z - z, d = Math.hypot(ex, ey, ez) || 0.01; if (d > R) continue;
        const f = 1 - d / R, E = S * (o ? clamp(9 / b.floors, 0.5, 1) : 1) * f * f * (0.7 + this.rng() * 0.6);
        if (c.k === K.GLASS) { this.breakGlass(i, ex / d * 9 * f, 2, ez / d * 9 * f); continue; }
        if (E > this.tough[i]) { const v = 7 + 25 * f, hit = [i, ex / d * v, ey / d * v + 4 * f, ez / d * v, x, y, z]; if (d > 5) this.ring.push({ at: this.tick + 1 + ((d - 5) / 2.6 | 0), hit }); else { this.freeStatic(...hit, null, 0.9); any = true; } } // the blast travels outwards, a few metres per tick else if (c.k === K.COL || c.k === K.WALL) this.structures[b.id].hurt(i, clamp(E / this.tough[i] * 0.6, 0, 0.6));
      }
      if (any) this.structures[b.id].touch();
    }
    for (const r of this.props) if (!r.dead && r !== self) {
      if (r.st) { const p = this.city.props[r.prop], d = Math.hypot(p.x - x, p.y - y, p.z - z); if (d < R) { const f = 14 * (1 - d / R); this.freeProp(r, { E: 1e5, px: p.x, py: p.y, pz: p.z, vx: (p.x - x) / d * f, vy: 3, vz: (p.z - z) / d * f }); } }
      if (r.boom && !r.lit) { this.pose(r); const d = Math.hypot(r.p[0] - x, r.p[1] - y, r.p[2] - z); if (d < R * 0.95) this.boom(r, 4 + Math.floor(d * 2.2)); }
    }
    for (const r of [...this.moving, this.car.rec]) {
      if (r.dead) continue; this.pose(r); if (r.kind === ISLAND) { this.blastIsland(r, x, y, z, R, S); if (r.dead) continue; } const dx = r.cx - x, dy = r.cy - y + 0.6, dz = r.cz - z, d = Math.max(0.6, Math.hypot(dx, dy, dz)); if (d > R * 1.5) continue; if (r.frozen) this.thaw(r);
      const f = 1 - d / (R * 1.5), v = (r.kind === CAR ? 11 : 24) * f * Math.min(1, 900 / Math.max(300, r.mass) + 0.35);
      this.bi.ActivateBody(r.id); this.v1.Set(r.vx + dx / d * v, r.vy + (dy / d * 0.6 + 0.45) * v, r.vz + dz / d * v); const s = this.rng; this.v2.Set(r.wx + (s() - 0.5) * 6 * f, r.wy + (s() - 0.5) * 6 * f, r.wz + (s() - 0.5) * 6 * f);
      this.bi.SetLinearAndAngularVelocity(r.id, this.v1, this.v2);
      if (r.kind === PROP && r.car && !r.boom && !r.blown && (o?.hit === r || d < R * 0.62)) { r.blown = true; r.boom = r.mass > 2000 ? 8.5 : 6.5; this.emit({ t: 'fire', i: r.prop }); this.boom(r, 18 + Math.floor(this.rng() * 55)); } // the fuel goes up a moment later
    }
    this.addScore(5000); this.powers.wave(x, y, z, R, o?.car);
  }
  /** A blast against a section that is already falling: tear out what it reaches and let the rest split. */
  blastIsland(r, x, y, z, R, S) {
    const C = this.city.chunks, lost = new Set(), hits = [];
    for (const c of r.solid) { const d = C[c], p = this.xf(r, d.x, d.y, d.z), l = Math.hypot(p[0] - x, p[1] - y, p[2] - z); if (l > R) continue; const f = 1 - l / R, E = S * f * f * (0.8 + this.rng() * 0.5); if (E > this.tough[c] * 0.5) { lost.add(c); hits.push({ c, E: E + this.tough[c] * 1.5, T: this.tough[c] * 0.5 }); } }
    if (lost.size) this.fractureIsland(r, { lost, hits });
  }

  // ------------------------------------------------------------- output
  addScore(v) { this.score += v; }
  emit(e) { this.events.push(e); }
  fx(t, x, y, z, s, a, b, c, d) { if (this.fxCount++ > 90 && t !== 'glass' && t !== 'collapse') return; if (this.fxCount > 170) return; this.events.push({ t, x, y, z, s, a, b, c, d }); }
  /**
   * Rubble bookkeeping. Pieces that have nearly stopped gain internal friction, then lock into the pile as static
   * bodies, so thousands of pieces can lie around for free. Anything that disturbs them wakes them up again.
   */
  calm() {
    const hot = this.tier > 1, m0 = hot ? 4 : 6, soon = hot ? 0.5 : 1; let n = this.tick % m0;
    for (const r of this.moving) {
      if (n++ % m0 || r.frozen || r.kind === ISLAND && r.mass > 60000) continue; if (!r.body.IsActive()) continue;
      if (hot && r.kind === LOOSE && !r.light && this.layer(r) === L_LIGHT) { r.light = true; this.bi.SetObjectLayer(r.id, L_LIGHT); }
      r.stamp = -1; this.vel(r); r.stamp = -1; const v = r.vx * r.vx + r.vy * r.vy + r.vz * r.vz + 0.3 * (r.wx * r.wx + r.wy * r.wy + r.wz * r.wz);
      if (v > 0.3 && this.cold.size && r.kind !== ISLAND) { this.box(r); this.thawBox(r.bb, r.cy); }
      if (v < 0.9 && this.tick - (r.born || 0) > 45 * soon) {
        r.still = (r.still || 0) + 1;
        if (r.still === (hot ? 1 : 3) || r.still === 7) { const m = r.body.GetMotionProperties(), k = r.still < 4 ? 1 : 3; m.SetLinearDamping(1.6 * k); m.SetAngularDamping(2.5 * k); r.damp = true; }
        if (r.kind === LOOSE && (r.still > (hot ? 3 : 6) && v < (hot ? 0.5 : 0.12) || r.still > 13 * soon)) this.freeze(r);
      } else if (v > 2.5) { r.still = 0; if (r.damp) this.undamp(r); }
    }
  }
  undamp(r) { r.damp = false; const m = r.body.GetMotionProperties(); m.SetLinearDamping(0.03); m.SetAngularDamping(0.12); }
  box(r) { const g = this.J.getPointer, F = this.J.HEAPF32, b = r.body.GetWorldSpaceBounds(), a = g(b.mMin) >> 2, c = g(b.mMax) >> 2; r.bb = [F[a], F[a + 1], F[a + 2], F[c], F[c + 1], F[c + 2]]; }
  freeze(r) {
    this.box(r); r.frozen = r.st = true; r.slept = false; const b = r.bb; r.cell = (Math.floor((b[0] + b[3]) / 8) + 512) * 1024 + Math.floor((b[2] + b[5]) / 8) + 512;
    let c = this.cold.get(r.cell); if (!c) this.cold.set(r.cell, (c = new Set())); c.add(r);
    this.bi.SetMotionType(r.id, this.J.EMotionType_Static, this.J.EActivation_DontActivate); this.bi.SetObjectLayer(r.id, L_STATIC);
  }
  unhash(r) { const c = this.cold.get(r.cell); if (c) { c.delete(r); if (!c.size) this.cold.delete(r.cell); } r.frozen = false; }
  thaw(r) {
    if (!r.frozen) return; this.unhash(r); r.st = false; r.still = 0; r.born = this.tick; r.slept = false;
    r.light = this.layer(r) === L_LIGHT; this.bi.SetObjectLayer(r.id, r.light ? L_LIGHT : L_DEBRIS); this.bi.SetMotionType(r.id, this.J.EMotionType_Dynamic, this.J.EActivation_Activate); this.undamp(r);
  }
  /** Wake locked rubble that touches a box and sits above height y. */
  thawBox(b, y, max = 1e9) {
    if (!this.cold.size) return; const e = 0.07, x0 = Math.floor((b[0] - 3) / 4), x1 = Math.floor((b[3] + 3) / 4), z0 = Math.floor((b[2] - 3) / 4), z1 = Math.floor((b[5] + 3) / 4);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const c = this.cold.get((i + 512) * 1024 + j + 512); if (!c) continue;
      for (const r of [...c]) { const q = r.bb; if (q[1] + q[4] > 2 * y && q[0] < b[3] + e && q[3] > b[0] - e && q[1] < b[4] + e && q[4] > b[1] - e && q[2] < b[5] + e && q[5] > b[2] - e) { this.thaw(r); if (--max <= 0) return; } }
    }
  }
  housekeep() {
    for (const r of this.moving) {
      if (r.kind === GROUND) continue;
      if (!r.body.IsActive()) continue;
      this.pose(r);
      if (r.p[1] < WATER_Y - 6) { if (r.chunk >= 0) this.vanish(r); else if (r.kind === ISLAND) { for (const c of r.solid.concat(r.glass || [])) { this.state[c] = 3; this.gone.push(c); } this.drop(r); } else if (r.kind === PROP) { this.bi.DeactivateBody(r.id); } }
    }
    if (this.moving.size > MAX_LOOSE + 700) { let n = 0; const c = this.car.rec; for (const r of this.moving) { if (r.kind !== LOOSE || r.body.IsActive()) continue; this.pose(r); if (Math.hypot(r.p[0] - c.cx, r.p[2] - c.cz) > 45) { this.vanish(r); if (++n > 40) break; } } }
  }
  vanish(r) { const c = r.chunk; this.state[c] = 3; this.gone.push(c); this.drop(r); }
  /** World transforms of everything that moved this tick. */
  collect() {
    const F = this.J.HEAPF32, ids = this.outIds, X = this.outXf, C = this.city.chunks; let n = 0;
    for (const r of this.moving) {
      if (r.frozen && r.slept) continue; const on = r.body.IsActive(); if (!on && r.slept) continue; r.slept = !on;
      this.bi.GetPositionAndRotation(r.id, this.r1, this.q1);
      const px = F[this.pr], py = F[this.pr + 1], pz = F[this.pr + 2], a = F[this.pq], b = F[this.pq + 1], c = F[this.pq + 2], w = F[this.pq + 3];
      if (r.kind === PROP || r.kind === PART) { const o = n * 7; ids[n++] = r.kind === PROP ? this.NC + r.prop : this.NC + this.NP + r.part; X[o] = px; X[o + 1] = py; X[o + 2] = pz; X[o + 3] = a; X[o + 4] = b; X[o + 5] = c; X[o + 6] = w; continue; }
      const g = r.glass, S = r.solid, ns = S.length, nt = ns + (g ? g.length : 0);
      for (let i = 0; i < nt; i++) {
        const id = i < ns ? S[i] : g[i - ns];
        if (i >= ns) { if (this.state[id] !== 1) continue; if (this.rng() < 0.012) { const p = this.xf({ q: [a, b, c, w], p: [px, py, pz], rx: r.rx, ry: r.ry, rz: r.rz }, C[id].x, C[id].y, C[id].z); this.breakGlass(id, 0, -2, 0, p[0], p[1], p[2]); continue; } }
        const d = C[id], x = d.x - r.rx, y = d.y - r.ry, z = d.z - r.rz, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x), o = n * 7;
        ids[n++] = id; X[o] = px + x + w * tx + b * tz - c * ty; X[o + 1] = py + y + w * ty + c * tx - a * tz; X[o + 2] = pz + z + w * tz + a * ty - b * tx; X[o + 3] = a; X[o + 4] = b; X[o + 5] = c; X[o + 6] = w;
      }
    }
    this.outN = n;
  }
}
