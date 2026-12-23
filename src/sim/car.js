import { K, MAP, WATER_Y, KTOUGH, HANDLING } from '../shared/defs.js';
import { clamp, lerp } from '../shared/util.js';

const L_STATIC = 0, L_DEBRIS = 1, L_CAR = 2, L_PART = 3;
export const WHEELS = [ // x, z, steer, drive   (+z is forward, +x is left)
  [0.98, 1.486], [-0.98, 1.486], [0.985, -1.314], [-0.985, -1.314],
];
const R = 0.384, MASS = 1550, REST = 0.22, SAG = 0.128; // SAG: how far the springs sit compressed under the car's own weight
const GEARS = [3.1, 2.15, 1.62, 1.28, 1.04, 0.86, 0.72], FINAL = 3.5;
const GRIP = [1, 1.1], SLIDE = 0.56; // side grip front and rear, and what is left at the back in a handbrake slide

export class Car {
  constructor(sim) {
    this.sim = sim; const J = (this.J = sim.J);
    const hull = (pts) => { const st = new J.ConvexHullShapeSettings(); st.mMaxConvexRadius = 0.03; for (const p of pts) { sim.v1.Set(p[0], p[1], p[2]); st.mPoints.push_back(sim.v1); } return st; };
    const both = (a) => a.flatMap(([x, y, z]) => [[x, y, z], [-x, y, z]]);
    // lower body: wedge nose so rubble rides under or over instead of catching
    const low = hull(both([[0.86, 0.27, 2.0], [0.8, 0.44, 2.36], [0.95, 0.62, 1.75], [1.04, 0.24, 1.0], [1.06, 0.78, 0.9], [1.04, 0.24, -1.2], [1.06, 0.86, -1.0], [0.9, 0.34, -1.85], [0.92, 0.84, -1.86]]));
    const cab = hull(both([[0.8, 0.78, 1.1], [0.62, 1.11, 0.25], [0.62, 1.12, -0.45], [0.82, 0.8, -1.55]]));
    const comp = new J.StaticCompoundShapeSettings(); sim.v1.Set(0, 0, 0);
    comp.AddShapeShapeSettings(sim.v1, sim.qi, low, 0); comp.AddShapeShapeSettings(sim.v1, sim.qi, cab, 1);
    const cs = comp.Create().Get(), com = cs.GetCenterOfMass();
    const target = [0, 0.4, 0.02]; sim.v2.Set(target[0] - com.GetX(), target[1] - com.GetY(), target[2] - com.GetZ());
    this.shape = new J.OffsetCenterOfMassShape(cs, sim.v2); this.shape.AddRef(); this.com = target;
    this.spawn = { x: 3.6, y: 0.05, z: 118, yaw: Math.PI };
    const q = new J.Quat(0, Math.sin(this.spawn.yaw / 2), 0, Math.cos(this.spawn.yaw / 2));
    const b = sim.makeBody(this.shape, this.spawn.x, this.spawn.y, this.spawn.z, q, true, L_CAR, { mass: MASS, friction: 0.35, rest: 0.05, ld: 0.0, ad: 0.12, ccd: true }); J.destroy(q);
    b.SetAllowSleeping(false);
    this.rec = sim.reg(b, { kind: 4, st: false, brk: false, mass: MASS }); this.body = b;

    // --- drivetrain -----------------------------------------------------------
    const vs = new J.VehicleConstraintSettings(); vs.mMaxPitchRollAngle = Math.PI;
    vs.mWheels.clear(); this.ws = [];
    WHEELS.forEach(([x, z], i) => {
      const w = new J.WheelSettingsWV(), front = i < 2;
      w.mPosition = new J.Vec3(x, R + REST, z); w.mRadius = R; w.mWidth = front ? 0.27 : 0.3;
      w.mSuspensionMinLength = 0.05; w.mSuspensionMaxLength = REST + SAG; w.mSuspensionSpring.mFrequency = front ? 1.58 : 1.62; w.mSuspensionSpring.mDamping = 0.36;
      w.mMaxSteerAngle = front ? 0.62 : 0; w.mInertia = 1.1; w.mAngularDamping = 0.15;
      w.mMaxBrakeTorque = front ? 3300 : 1500; w.mMaxHandBrakeTorque = front ? 0 : 7000;
      w.mLongitudinalFriction.Clear(); for (const p of [[0, 0], [0.09, 2.3], [0.25, 1.72], [0.7, 1.15], [1, 1.05]]) w.mLongitudinalFriction.AddPoint(p[0], p[1]);
      this.lat(w, GRIP[front ? 0 : 1]); vs.mWheels.push_back(w); this.ws.push(w);
    });
    const cset = new J.WheeledVehicleControllerSettings(), E = cset.mEngine, T = cset.mTransmission;
    E.mMaxTorque = 1050; E.mMinRPM = 1000; E.mMaxRPM = 8400; E.mInertia = 0.32; E.mAngularDamping = 0.48; /* engine braking */
    E.mNormalizedTorque.Clear(); for (const p of [[0, 0.72], [0.3, 0.92], [0.55, 1], [0.8, 0.96], [1, 0.78]]) E.mNormalizedTorque.AddPoint(p[0], p[1]);
    T.mMode = J.ETransmissionMode_Auto; T.mGearRatios.clear(); for (const g of GEARS) T.mGearRatios.push_back(g);
    T.mReverseGearRatios.clear(); T.mReverseGearRatios.push_back(-3.0); T.mSwitchTime = 0.09; T.mClutchReleaseTime = 0.07; T.mSwitchLatency = 0.25; T.mShiftUpRPM = 7700; T.mShiftDownRPM = 4300; T.mClutchStrength = 22;
    cset.mDifferentials.clear();
    for (const [l, r, share] of [[0, 1, 0.36], [2, 3, 0.64]]) { const d = new J.VehicleDifferentialSettings(); d.mLeftWheel = l; d.mRightWheel = r; d.mEngineTorqueRatio = share; d.mDifferentialRatio = FINAL; d.mLimitedSlipRatio = 1.35; cset.mDifferentials.push_back(d); }
    cset.mDifferentialLimitedSlipRatio = 1.4;
    vs.mController = cset; vs.mAntiRollBars.clear();
    for (const [l, r, k] of [[0, 1, 380], [2, 3, 300]]) /* the engine turns this number into a speed, so 400 is already a firm bar and thousands weld the body flat */ { const a = new J.VehicleAntiRollBar(); a.mLeftWheel = l; a.mRightWheel = r; a.mStiffness = k; vs.mAntiRollBars.push_back(a); }
    this.vc = new J.VehicleConstraint(b, vs);
    this.tester = new J.VehicleCollisionTesterCastCylinder(L_CAR, 0.12); this.vc.SetVehicleCollisionTester(this.tester);
    sim.ps.AddConstraint(this.vc); sim.ps.AddStepListener(new J.VehicleConstraintStepListener(this.vc));
    this.ctl = J.castObject(this.vc.GetController(), J.WheeledVehicleController);
    this.wheels = [0, 1, 2, 3].map((i) => J.castObject(this.vc.GetWheel(i), J.WheelWV));

    // --- look-ahead sweep that opens walls just before the bumper arrives ----
    this.css = new J.CollideShapeSettings(); this.css.mMaxSeparationDistance = 0.02;
    this.col = new J.CollideShapeCollectorJS(); this.hits = [];
    this.col.Reset = () => {}; this.col.OnBody = () => {};
    this.col.AddHit = (p) => { const h = J.wrapPointer(p, J.CollideShapeResult), a = h.mPenetrationAxis, c = h.mContactPointOn1, l = Math.hypot(a.GetX(), a.GetY(), a.GetZ()) || 1; this.hits.push({ i: h.mBodyID2.GetIndex(), nx: a.GetX() / l, ny: a.GetY() / l, nz: a.GetZ() / l, x: c.GetX(), y: c.GetY(), z: c.GetZ() }); };
    this.bpF = new J.SpecifiedBroadPhaseLayerFilter(new J.BroadPhaseLayer(0)); this.olF = new J.SpecifiedObjectLayerFilter(L_STATIC); this.bF = new J.BodyFilter(); this.sF = new J.ShapeFilter(); this.one = new J.Vec3(1, 1, 1); this.zero = new J.RVec3(0, 0, 0);

    this.steer = this.hands = 0; this.slide = this.spin = this.path = 0; this.air = 0; this.nitro = 1; this.drift = false; this.p = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.speed = 0; this.dents = 0; this.wet = 0; this.stuck = 0;
    this.zone = { hood: 1, doorL: 1, doorR: 1 }; this.parts = [null, null, null]; this.airMax = 0; this.boosting = false;
    this.state = new Float32Array(48); this.profile('vette'); this.refresh();
  }
  /** Each car in the garage pulls, grips and rams differently. */
  profile(id) { const H = (this.H = HANDLING[id] || HANDLING.vette); this.ctl.GetEngine().mMaxTorque = H.torque; this.loose = -1; this.ws.forEach((w, i) => this.lat(w, GRIP[i >> 1] * H.grip)); }
  /** Side grip by slip angle: it builds over the first few degrees, rounds off at the peak and lets go gently, so the limit can be felt coming. */
  lat(w, k) { w.mLateralFriction.Clear(); for (const p of [[0, 0], [2, 1.05 * k], [4.5, 1.72 * k], [8, 1.95 * k], [14, 1.8 * k], [26, 1.48 * k], [90, 1.12 * k]]) w.mLateralFriction.AddPoint(p[0], p[1]); }
  refresh() {
    const F = this.J.HEAPF32, s = this.sim, r = this.rec; s.bi.GetPositionAndRotation(r.id, s.r1, s.q1);
    this.p[0] = F[s.pr]; this.p[1] = F[s.pr + 1]; this.p[2] = F[s.pr + 2]; for (let i = 0; i < 4; i++) this.q[i] = F[s.pq + i];
    r.stamp = -1; s.vel(r); r.stamp = -1;
    const [x, y, z, w] = this.q;
    this.f = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)]; this.u = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]; this.l = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
    const d = (a) => r.vx * a[0] + r.vy * a[1] + r.vz * a[2]; this.vf = d(this.f); this.vl = d(this.l); this.vu = d(this.u); this.speed = Math.hypot(r.vx, r.vy, r.vz);
  }
  toLocal(x, y, z) { const dx = x - this.p[0], dy = y - this.p[1], dz = z - this.p[2], d = (a) => dx * a[0] + dy * a[1] + dz * a[2]; return [d(this.l), d(this.u), d(this.f)]; }

  pre(h, inp) {
    const s = this.sim, J = this.J, r = this.rec; this.refresh();
    const grounded = this.wheels.filter((w) => w.HasContact()).length; this.grounded = grounded; if (grounded) { this.air = 0; this.off = [this.p[0], this.p[2], this.p[1]]; } else if (this.speed > 2.5) this.air += h;
    const L = this.last || (this.last = [0, 0]), was = Math.hypot(L[0], L[1]); if (this.punch > 0 && inp.throttle > 0 && was > 9 && this.vf > 0 && Math.hypot(r.vx, r.vz) < was * 0.68) { r.vx = L[0] * 0.68; r.vz = L[1] * 0.68; s.v1.Set(r.vx, Math.min(r.vy, 2.5), r.vz); this.body.SetLinearVelocity(s.v1); this.refresh(); } // one loose slab never takes more than a third of the speed at once
    // --- driver ---
    let thr = inp.throttle || 0, brk = inp.brake || 0, fwd = thr, br = 0;
    if (brk > 0) { if (this.vf > 1.2) br = brk; else fwd = -brk * 0.75 * clamp((15 + this.vf) / 5, 0, 1); }
    if (thr > 0 && this.vf < -1.5) { br = 1; fwd = 0; }
    this.lean = thr > 0.5 && grounded >= 2 && this.vf > -1.5 && this.vf < 3 ? Math.min(1, (this.lean || 0) + h) : 0; // full throttle and no way forward: the wall in front gives way after half a second, see sweep()
    const spd = Math.abs(this.vf), slip = this.speed > 5 && this.vf > 2 ? Math.atan2(this.vl, this.vf) : 0; // + = sliding left, nose to the right
    // A key is on or off, hands are not: a press winds the wheel on, letting go lets it run back, the other way crosses over quickly.
    const ask = clamp(inp.steer || 0, -1, 1), wind = ask * this.hands < 0 ? 9 : Math.abs(ask) < Math.abs(this.hands) ? 5.6 : lerp(6, 3.6, clamp(spd / 38, 0, 1)); this.hands += clamp((ask - this.hands) * 16, -wind, wind) * h;
    // The handbrake breaks the back loose. The angle then follows the wheel, so a slide can be held, tightened, fed with throttle and caught.
    const { slide: S0 } = this, pull = !!inp.hand && this.vf > 6, into = ask * slip; this.slide = clamp(S0 + (pull && Math.abs(this.hands) > 0.12 ? 7 : S0 > 0 && !pull && thr > 0.4 && Math.abs(slip) > 0.14 && into > -0.02 ? (into > 0 ? -0.22 : -1.1) : -2.6) * h, 0, 1);
    let spin = 0; for (const i of [2, 3]) if (this.wheels[i].HasContact()) spin = Math.max(spin, (Math.abs(this.wheels[i].GetAngularVelocity()) * R - spd) / Math.max(spd, 5)); this.spin += (clamp((spin - 0.12) * 2.2, 0, 1) - this.spin) * (1 - Math.exp(-h * 9)); // spinning tyres hold the road sideways less, so too much throttle in a bend lets the tail out
    const loose = Math.round(Math.max(this.slide, this.spin * 0.55) * 8) / 8; if (loose !== this.loose) { this.loose = loose; for (const i of [2, 3]) this.lat(this.ws[i], lerp(GRIP[1], SLIDE, loose) * this.H.grip); }
    const hb = inp.hand ? (this.slide > 0.6 && thr > 0.4 && Math.abs(slip) > 0.3 ? 0.1 : 1) : 0; // once it is sideways, throttle beats the handbrake
    const maxS = clamp((44 / Math.max(spd * spd, 1) + 0.088) / 0.62, 0, 1); // enough lock for the grip there is, no more
    const tgt = clamp(this.hands * maxS * (1 - 0.45 * this.slide) - clamp(slip, -0.75, 0.75) * lerp(0.75, 1.3, this.slide), -1, 1); // caster: the front wheels follow the slide
    this.steer += clamp(tgt - this.steer, -9 * h, 9 * h); this.drift = this.slide > 0.3;
    if (br > 0 && spd > 6) { let lock = 0; for (const w of this.wheels) if (w.HasContact() && Math.abs(w.GetAngularVelocity()) * R < spd * 0.82) lock++; this.abs = clamp((this.abs ?? 1) + (lock ? -5 * lock : 20) * h, 0.5, 1); br *= this.abs; } else this.abs = 1;
    const g = this.gear(), best = this.fit(spd); if (g > 0 && ((fwd > 0 && g > best + 1) || (g < best && (spd / R) * GEARS[g - 1] * FINAL * 9.549 > 9000))) this.shift(best); // after a crash go straight down to the right gear; thrown forward by a blast, straight up to it
    this.ctl.SetDriverInput(fwd, this.steer, br, hb);
    // --- body forces ---
    let fx = 0, fy = 0, fz = 0; const add = (a, k) => { fx += a[0] * k; fy += a[1] * k; fz += a[2] * k; };
    const v2 = this.speed * this.speed; if (this.speed > 1) { const k = 0.42 * this.speed; fx -= r.vx * k; fy -= r.vy * k * 0.3; fz -= r.vz * k; }
    if (grounded) add(this.u, -2.4 * Math.min(v2, 5000));
    if (this.punch > 0) { this.punch -= h; if (inp.throttle > 0 && this.vf < 42) add(this.f, MASS * 19 * inp.throttle); } // foot down inside a building: the car keeps shoving
    this.boosting = !!inp.nitro && this.nitro > 0.01; if (this.boosting) { this.nitro = Math.max(0, this.nitro - h * 0.2 / this.H.tank); add(this.f, MASS * (grounded ? 17 : 13) * this.H.nitro); if (!grounded) fy += MASS * 2.2; else { s.v2.Set(this.l[0] * -5200, this.l[1] * -5200, this.l[2] * -5200); this.body.AddTorque(s.v2); } } else this.nitro = Math.min(1, this.nitro + h * (inp.nitro ? 0 : 0.11));
    s.v1.Set(fx, fy, fz); this.body.AddForce(s.v1);
    // --- yaw stability on the ground, full control in the air ---
    let wx = r.wx, wy = r.wy, wz = r.wz; const lw = (a) => wx * a[0] + wy * a[1] + wz * a[2]; let ch = false; const kick = (a, k) => { wx += a[0] * k; wy += a[1] * k; wz += a[2] * k; ch = true; };
    const vd = Math.atan2(r.vx, r.vz); if (this.speed > 4) { const d = vd - (this.vd ?? vd); this.path += (clamp(Math.atan2(Math.sin(d), Math.cos(d)) / h, -3, 3) - this.path) * (1 - Math.exp(-h * 14)); } else this.path = 0; this.vd = vd; // how fast the direction of travel itself is turning
    if (grounded >= 2 && spd + Math.abs(this.vl) > 7) {
      const yaw = lw(this.u), K = this.slide;
      if (K > 0.02) { // in a slide: turn the car until the angle between its nose and its path is the one the wheel asks for
        const goal = into < -0.02 ? 0 : this.hands * (pull ? 0.74 : 0.5), turn = this.path - (goal - slip) * (pull ? 3.1 : 3.6); kick(this.u, clamp((turn - yaw) * 10 * h, -16 * h, 16 * h) * Math.min(1, K * 1.6));
      }
      if (K < 0.98 && grounded >= 3) {
        const w = -this.hands * Math.min(1.35, 15.5 * this.H.grip / Math.max(spd, 9)), lim = 0.1 + 0.09 * this.spin * thr, off = Math.abs(slip) - lim; kick(this.u, (clamp((w - yaw) * 2.4, -7, 7) + (off > 0 ? Math.sign(slip) * off * 7.5 : 0)) * h * (1 - K));
      }
    }
    const ram = this.punch > 0; // it has just gone through a wall
    if (ram) { // rubble hits one corner at a time and would spin it round: hold the nose on the path, the wheel still steers
      const vh = Math.hypot(r.vx, r.vz), e = vh > 5 && this.vf > 0 ? vd - Math.atan2(this.f[0], this.f[2]) : 0; kick(this.u, (-this.hands * 0.9 - lw(this.u)) * (1 - Math.exp(-h * 9)) + clamp(Math.atan2(Math.sin(e), Math.cos(e)), -0.8, 0.8) * 16 * h);
    }
    if (grounded < 3 && (ram || this.air < 0.5) && this.u[1] > (ram ? -0.7 : -0.3)) { // keep the wheels under the car over kerbs, wrecks and rubble, and harder than that inside a building
      const g = (ram ? 70 : 26) * h, dmp = Math.exp(-h * (ram ? 6 : 3.2)), y = lw(this.u); let rx = wx - this.u[0] * y, ry = wy - this.u[1] * y, rz = wz - this.u[2] * y; wx = this.u[0] * y + rx * dmp - this.u[2] * g; wy = this.u[1] * y + ry * dmp; wz = this.u[2] * y + rz * dmp + this.u[0] * g; ch = true;
    }
    if (this.air > 0.3 && !ram) { // in the air the nose follows the flight path, so it lands on its wheels. S lifts the nose, A and D turn it, Space with A or D rolls it
      const nose = Math.asin(clamp(this.f[1], -1, 1)), way = clamp(Math.atan2(r.vy, Math.hypot(r.vx, r.vz)), -0.5, 0.3), roll = inp.hand ? ask : 0, yaw = inp.hand ? 0 : ask, lift = inp.brake || 0, upright = this.u[1] > 0.15;
      if (lift) kick(this.l, -lift * 4.2 * h); else if (upright) kick(this.l, clamp((nose - way * 0.8) * 7 - lw(this.l) * 2.2, -3.2, 3.2) * h);
      if (roll) kick(this.f, roll * 6 * h); else if (upright) kick(this.f, clamp(-this.l[1] * 7 - lw(this.f) * 2.2, -3.2, 3.2) * h);
      kick(this.u, -yaw * 3.6 * h); const lim = Math.exp(-h * 1.2); wx *= lim; wy *= lim; wz *= lim; ch = true;
    }
    if (ch) { s.v1.Set(wx, wy, wz); this.body.SetAngularVelocity(s.v1); }
    this.sweep(h); this.last[0] = r.vx; this.last[1] = r.vz;
  }
  gear() { return this.ctl.GetTransmission().GetCurrentGear(); }
  /** The lowest gear that does not over-rev at this speed (m/s). */
  fit(v) { const i = GEARS.findIndex((g) => (v / R) * g * FINAL * 9.549 < 6800); return i < 0 ? GEARS.length : i + 1; }
  shift(g) { this.ctl.GetTransmission().Set(g, 1); }
  /** Ask the world what the car is about to touch and break it if the car carries enough energy. */
  sweep(h) {
    const s = this.sim, r = this.rec, J = this.J, lean = this.lean > 0.55 ? 0.12 : 0; if (this.speed < 2 && !lean) return;
    const n = this.speed * h > 0.5 ? 2 : 1; let loss = 0;
    s.q1.Set(this.q[0], this.q[1], this.q[2], this.q[3]);
    for (let i = 1; i <= n; i++) {
      const t = (h * 1.35 * i) / n; s.r1.Set(r.cx + r.vx * t + this.f[0] * lean, r.cy + r.vy * t, r.cz + r.vz * t + this.f[2] * lean);
      const m = J.RMat44.prototype.sRotationTranslation(s.q1, s.r1); this.hits.length = 0;
      s.ps.GetNarrowPhaseQueryNoLock().CollideShape(this.shape, this.one, m, this.css, this.zero, this.col, this.bpF, this.olF, this.bF, this.sF);
      for (const k of this.hits) {
        const o = s.byIdx.get(k.i); if (!o || !o.st) continue; if (o.frozen) { s.thaw(o); continue; } if (!o.brk) continue;
        const dx = k.x - r.cx, dy = k.y - r.cy, dz = k.z - r.cz, vx = r.vx + r.wy * dz - r.wz * dy, vy = r.vy + r.wz * dx - r.wx * dz, vz = r.vz + r.wx * dy - r.wy * dx;
        let vn = vx * k.nx + vy * k.ny + vz * k.nz; const c = o.chunk >= 0 ? s.city.chunks[o.chunk] : null;
        if (c && c.k === K.SLAB && k.ny > 0.7) { if (vn < 7) continue; } else if (Math.abs(k.ny) < 0.75) vn = Math.max(vn, Math.hypot(vx, vz) * 0.6); // glancing hits still tear
        if (lean && dx * this.f[0] + dz * this.f[2] > 0.6 && c?.k !== K.SLAB) { vn = Math.max(vn, 9); this.lean = 0; } // any contact direction: the low nose likes to wedge itself under the edge of a wall
        if (vn < 0.6) continue;
        const T = c ? s.tough[o.chunk] : o.tough, E = 0.5 * MASS * vn * vn * (this.boosting ? 2.5 : 1.6) * this.H.ram * (s.powers.jug > 0 ? 7 : 1); if (E < T) continue;
        const b = { c: o.chunk, E, T, vn, px: k.x, py: k.y, pz: k.z, nx: k.nx, ny: k.ny, nz: k.nz, vx, vy, vz, by: r };
        if (c) { s.smash(o.chunk, b, Math.min(E - T, 9e5) * (s.powers.jug > 0 ? 0.12 : 0.36), 1.5 + Math.min(1.3, vn * 0.035)); } else {
          s.freeProp(o, b); const sp = Math.hypot(r.vx, r.vz); // at speed a tree or a post is flicked up over the bonnet instead of jamming under the car
          if (sp > 9 && !o.dead && !o.car) { const w = Math.min(1, sp / 30); s.v1.Set(r.vx * 1.18, 2.5 + 5.5 * w, r.vz * 1.18); o.body.SetLinearVelocity(s.v1); s.v1.Set(-r.vz / sp * 5 * w, 0, r.vx / sp * 5 * w); o.body.SetAngularVelocity(s.v1); }
        }
        loss += T * (s.powers.jug > 0 ? 0.02 : this.boosting ? 0.14 : 0.2); if (c && c.k !== K.GLASS && c.k !== K.FURN) { this.rams = (this.rams || 0) + 1; this.punch = 0.9; } if (T > 900) this.hit(o, vn * (T > 9000 ? 1 : 0.45), k.x, k.y, k.z, k.nx, k.ny, k.nz);
      }
    }
    if (loss > 0) { const e = 0.5 * MASS * this.speed * this.speed, f = Math.sqrt(Math.max(0.8, 1 - loss / Math.max(e, 1))); s.v1.Set(r.vx * f, r.vy, r.vz * f); this.body.SetLinearVelocity(s.v1); r.vx *= f; r.vz *= f; }
  }
  hit(o, vn, x, y, z, nx, ny, nz) {
    if (this.dents > 7) return; const m = o.st || o.kind === 2 ? 1 : Math.min(1, Math.sqrt((o.mass || 500) / 900)); const mag = vn * m; if (mag < 2.4) return;
    this.dents++; const L = this.toLocal(x, y, z), n = [-(nx * this.l[0] + ny * this.l[1] + nz * this.l[2]), -(nx * this.u[0] + ny * this.u[1] + nz * this.u[2]), -(nx * this.f[0] + ny * this.f[1] + nz * this.f[2])];
    this.sim.emit({ t: 'dent', x, y, z, l: L, n, m: mag, hard: o.st || o.kind === 0 ? 1 : 0 });
    const D = this.zone, dmg = this.sim.powers.jug > 0 ? 0 : mag * 0.011;
    if (L[2] > 1.1) D.hood -= dmg; else if (Math.abs(L[0]) > 0.6 && Math.abs(L[2]) < 1) D[L[0] > 0 ? 'doorL' : 'doorR'] -= dmg * 1.3;
  }
  detach(i, name, c, h, kick) {
    if (this.parts[i]) return; const s = this.sim, J = this.J, w = [0, 1, 2].map((k) => this.p[k] + this.l[k] * c[0] + this.u[k] * c[1] + this.f[k] * c[2]);
    s.v1.Set(h[0], h[1], h[2]); const st = new J.BoxShapeSettings(s.v1, 0.02), sh = st.Create().Get(); J.destroy(st); s.q1.Set(...this.q);
    const b = s.makeBody(sh, w[0], w[1], w[2], s.q1, true, L_PART, { mass: 32, friction: 0.5, ad: 0.3 }), r = s.reg(b, { kind: 6, st: false, brk: false, part: i, mass: 32, solid: [] });
    const v = this.rec, k = kick; s.v1.Set(v.vx * 0.85 + this.l[0] * k[0] + this.u[0] * k[1], v.vy + this.u[1] * k[1] + 2, v.vz * 0.85 + this.l[2] * k[0] + this.u[2] * k[1]); s.v2.Set(s.rng() * 6 - 3, s.rng() * 6 - 3, s.rng() * 6 - 3); s.bi.SetLinearAndAngularVelocity(r.id, s.v1, s.v2);
    s.moving.add(r); this.parts[i] = r; s.emit({ t: 'part', i, name, x: w[0], y: w[1], z: w[2] }); s.delayed.push({ at: s.tick + 45, fn: () => { if (!r.dead) s.bi.SetObjectLayer(r.id, L_DEBRIS); } });
  }
  post(dt, inp) {
    const s = this.sim; this.refresh(); this.dents = 0;
    if (this.zone.hood < 0) this.detach(0, 'hood', [0, 0.55, 1.8], [0.95, 0.06, 0.55], [0, 5]);
    if (this.zone.doorL < 0) this.detach(1, 'doorL', [0.98, 0.62, 0.16], [0.08, 0.42, 0.8], [4, 1]);
    if (this.zone.doorR < 0) this.detach(2, 'doorR', [-0.98, 0.62, 0.16], [0.08, 0.42, 0.8], [-4, 1]);
    if (this.p[1] < WATER_Y + 0.4) { if (!this.wet) { this.wet = s.tick; s.emit({ t: 'splash', x: this.p[0], y: WATER_Y, z: this.p[2], s: Math.min(1, this.speed / 30) }); } const r = this.rec; s.v1.Set(r.vx * 0.93, r.vy * 0.86 + 0.02, r.vz * 0.93); this.body.SetLinearVelocity(s.v1); if (s.tick - this.wet > 75) this.respawn(true); }
    const flipped = this.u[1] < 0.25 && this.speed < 2.5; this.stuck = flipped ? this.stuck + dt : 0; if (this.stuck > 1.6) { this.right(); this.stuck = 0; }
    if (inp.reset && !this.wasReset) this.respawn(false); this.wasReset = !!inp.reset;
    // air time bookkeeping
    if (this.air > this.airMax) this.airMax = this.air; if (this.grounded >= 2 && this.airMax > 0) { if (this.airMax > 0.75 && this.fly > 7) { const v = Math.round(this.airMax * 10) / 10; const pay = Math.round(v * 8000 + this.fly * 400); s.emit({ t: 'air', v, d: this.fly, pay }); s.addScore(pay); } this.airMax = this.fly = 0; } else if (!this.grounded && this.off) this.fly = Math.max(this.fly || 0, Math.hypot(this.p[0] - this.off[0], this.p[2] - this.off[1]));
    if (this.rams > 0) { if (this.speed > 14 && s.tick - (this.ramAt || 0) > 50) { this.ramAt = s.tick; s.emit({ t: 'ram', x: this.p[0], y: this.p[1] + 0.7, z: this.p[2], v: this.speed, n: this.rams }); } this.rams = 0; }
    // --- state for the renderer ---
    const S = this.state, J = this.J; S.set(this.p, 0); S.set(this.q, 3); S[7] = this.vf; S[8] = this.vl; S[9] = this.speed; S[10] = this.ctl.GetEngine().GetCurrentRPM(); S[11] = this.ctl.GetTransmission().GetCurrentGear(); S[12] = this.nitro; S[13] = this.boosting ? 1 : 0; S[14] = this.air; S[15] = this.steer;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], o = 16 + i * 6, on = w.HasContact(); S[o] = w.GetSuspensionLength(); S[o + 1] = w.GetRotationAngle(); S[o + 2] = w.GetSteerAngle(); S[o + 3] = on ? 1 : 0;
      const tv = on ? Math.abs(w.GetAngularVelocity() * R - this.vf) : 0, sl = on ? Math.abs(this.latSpeed(i)) : 0; S[o + 4] = Math.max(tv * 0.6, sl); S[o + 5] = on ? w.GetContactPosition().GetY() : 0;
    }
    S[40] = this.rec.vx; S[41] = this.rec.vy; S[42] = this.rec.vz; S[43] = this.grounded; S[44] = this.ctl.GetForwardInput(); S[45] = this.ctl.GetBrakeInput(); S[46] = inp.hand ? 1 : 0; S[47] = this.slide;
  }
  latSpeed(i) { const r = this.rec, w = WHEELS[i], x = this.p[0] + this.l[0] * w[0] + this.f[0] * w[1], z = this.p[2] + this.l[2] * w[0] + this.f[2] * w[1], dx = x - r.cx, dz = z - r.cz; const vx = r.vx + r.wy * dz, vz = r.vz - r.wy * dx; if (i > 1) return vx * this.l[0] + vz * this.l[2]; const a = -this.wheels[i].GetSteerAngle(), c = Math.cos(a), t = Math.sin(a); return vx * (this.l[0] * c + this.f[0] * -t) + vz * (this.l[2] * c + this.f[2] * -t); }
  place(x, y, z, yaw) { const s = this.sim; if (this.last) this.last[0] = this.last[1] = 0; s.r1.Set(x, y, z); s.q1.Set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)); s.v1.Set(0, 0, 0); s.bi.SetPositionAndRotation(this.rec.id, s.r1, s.q1, this.J.EActivation_Activate); s.bi.SetLinearAndAngularVelocity(this.rec.id, s.v1, s.v1); for (const w of this.wheels) w.SetAngularVelocity(0); this.ctl.GetEngine().SetCurrentRPM(1000); this.shift(1); this.refresh(); }
  right() { this.place(this.p[0], this.p[1] + 0.9, this.p[2], Math.atan2(this.f[0], this.f[2])); this.sim.emit({ t: 'respawn' }); }
  /** Put the car back on the closest clear street, facing along it. */
  respawn(water) {
    const s = this.sim, H = MAP.half, P = MAP.pitch, near = (v) => clamp(Math.round((v + H) / P), 0, MAP.n) * P - H; const m = !water && s.man?.on ? s.man.p : null, o = m || this.p; let x = clamp(o[0], -H, H), z = clamp(o[2], -H, H); /* on foot, the car is brought to the player */ const gx = near(x), gz = near(z); let yaw;
    if (Math.abs(x - gx) < Math.abs(z - gz)) { x = gx; yaw = this.f[2] > 0 ? 0 : Math.PI; if (water) yaw = z > 0 ? Math.PI : 0; } else { z = gz; yaw = this.f[0] > 0 ? Math.PI / 2 : -Math.PI / 2; if (water) yaw = x > 0 ? -Math.PI / 2 : Math.PI / 2; }
    if (m && Math.hypot(x - m[0], z - m[2]) < 3.4) { const dx = Math.sin(yaw), dz = Math.cos(yaw), k = (dx ? Math.abs(x + dx * 5) : Math.abs(z + dz * 5)) > H + 4 ? -5 : 5; x += dx * k; z += dz * k; }
    for (const r of [...s.moving]) { if (r.kind !== 3 && r.kind !== 5) continue; s.pose(r); if (Math.hypot(r.p[0] - x, r.p[2] - z) < 6) { if (r.kind === 3) s.vanish(r); else { s.v1.Set(0, 0, 0); s.r1.Set(r.p[0] + (r.p[0] > x ? 6 : -6), r.p[1] + 0.3, r.p[2]); s.q1.Set(...r.q); s.bi.SetPositionAndRotation(r.id, s.r1, s.q1, this.J.EActivation_Activate); } } }
    this.place(x, 0.12, z, yaw); this.punch = 0; this.wet = 0; this.air = this.airMax = 0; this.steer = this.hands = this.slide = 0; this.zone = { hood: 1, doorL: 1, doorR: 1 };
    for (let i = 0; i < 3; i++) if (this.parts[i]) { s.drop(this.parts[i]); this.parts[i] = null; }
    s.emit({ t: 'respawn', fix: 1 });
  }
}
