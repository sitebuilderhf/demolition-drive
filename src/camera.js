import * as THREE from 'three';
import { shared } from './render/engine.js'; import { QUAY_TREES } from './render/shore.js'; import { MAP, PROPS, QUAY, BASE_Y, WATER_Y } from './shared/defs.js';
// The view behind the car. Nothing is bolted to it: every quantity (heading, distance, height, lean, field of view) is a damped spring that is
// pulled by what the car does, so the car swings, squats and slides inside the frame and the view catches up. All springs run on real time, so slow
// motion never makes the camera sluggish. Obstacles are tested against plain boxes: the view rises over low things and moves in front of tall ones.
const V3 = THREE.Vector3, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, G = 9.81;
/** A spring that behaves the same at any frame rate. f: how many times a second it would swing, z: damping (1 = no overshoot). */
class Spring { constructor(f, z, x = 0) { this.f = f; this.z = z; this.x = x; this.v = 0; } to(g, dt, f = this.f, z = this.z) { const w = 6.2832 * f, k = w * w; this.v = (this.v + dt * k * (g - this.x)) / (1 + dt * 2 * z * w + dt * dt * k); this.x += this.v * dt; return this.x; } set(x) { this.x = x; this.v = 0; } }
const wall = MAP.island - 0.35, WALL_TOP = 1.05, TALL = Object.entries(PROPS).filter(([, d]) => d.h[1] > 0.7 && d.h[0] > 0.6).map(([k]) => k);

export class Chase {
  constructor(cam, city, props) {
    this.cam = cam; this.city = city; this.props = props; this.trunks = city.props.map((q, i) => (q.type === 'tree' ? i : -1)).filter((i) => i >= 0); this.dodge = new Spring(1.5, 1); this.big = city.props.map((p, i) => (TALL.includes(p.type) ? [i, PROPS[p.type].h] : null)).filter(Boolean);
    this.yaw = new Spring(1.25, 1); this.lead = new Spring(0.9, 1); this.dolly = new Spring(0.95, 0.8); this.side = new Spring(1.5, 0.75); this.y = new Spring(2, 0.95); this.aim = new Spring(2.8, 1); this.lean = new Spring(1.3, 0.85); this.fov = new Spring(0.9, 1, 55); this.kick = new Spring(1.3, 0.8);
    this.dip = new Spring(2.1, 0.45); this.nod = new Spring(2.4, 0.45); this.push = new Spring(1.9, 0.6); this.tip = new Spring(2.2, 0.4); // blows: landing, hits, gear changes
    this.lift = this.gnd = 0; this.left = -9; this.near = 1; this.cut = 0; this.rev = 0; this.turned = false; this.vs = new V3(); this.pv = new V3(); this.acc = 0; this.lat = 0; this.rate = 0; this.dir = null; this.air = 0; this.gear = 1; this.rough = 0; this.sus = [0, 0, 0, 0]; this.t = 0; this.shot = null; this.rest = 0; this.glanceAt = -99; this.inside = new Map(); this.hitAt = new Map(); this.p = new V3(); this.d = new V3(); this.o = new V3(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.q = new THREE.Quaternion();
  }
  // --- things the car runs into or that happen around it -------------------------------------
  /** Which standing building is this point in (m: margin)? */
  at(x, z, m = 0) { for (const b of this.city.buildings) if (Math.abs(x - b.x) < b.W / 2 + m && Math.abs(z - b.z) < b.D / 2 + m) return b; return null; }
  hit(m) { const k = clamp((m - 2) / 16, 0, 1); this.push.v += 5 * k; this.nod.v += 0.5 * k; this.tip.v += (Math.random() < 0.5 ? -1 : 1) * 0.7 * k; }
  /** The car has just gone through a wall at speed v. Returns true when the view stays outside for a beat to watch it. */
  ram(e, busy) {
    const b = this.at(e.x, e.z, 3.5); if (b) this.hitAt.set(b.id, this.t); if (!b || busy || this.shot || e.v < 14 || this.t < this.rest) return false; const c = this.cam.position; if (Math.abs(c.x - b.x) < b.W / 2 + 0.6 && Math.abs(c.z - b.z) < b.D / 2 + 0.6) return false; // already inside
    this.rest = this.t + 6; this.shot = { kind: 'wall', b, t: 0, len: 0.72, out: 0.5, p: c.clone(), hit: new V3(e.x, 2.1, e.z), turn: this.side.x > 0 ? 1 : -1, look: new V3(), fov: this.cam.fov }; return true;
  }
  /** A building starts to come down. When the player did it and is driving away from it, the view swings round to watch for about a second. */
  fall(e, car, busy) {
    const b = this.city.buildings[e.a]; if (!b || busy || this.shot || this.t - (this.hitAt.get(b.id) ?? -99) > 12 || this.t - this.glanceAt < 14) return false; const dx = b.x - car.pos.x, dz = b.z - car.pos.z, d = Math.hypot(dx, dz); if (d < 14 || d > 85) return false;
    const off = Math.abs(wrap(Math.atan2(dx, dz) - this.yaw.x)); if (off < 0.6) return false;
    if (!this.free(car.pos, 0.75)) { if (this.wait?.e !== e) this.wait = { e, t: this.t + 3.5 }; return false; } this.wait = null; this.glanceAt = this.t; // never blind the driver in front of a wall: frame() asks again until the road ahead is free
    this.shot = { kind: 'fall', b, t: 0, len: 1.05, in: 0.38, out: 0.42, turn: wrap(Math.atan2(dx, dz) - this.yaw.x) > 0 ? 1 : -1 }; return true;
  }
  /** Is the way ahead clear for this many seconds at the present speed? */
  free(p, s) { const lim = wall - 2; for (let i = 1; i <= 5; i++) { const x = p.x + this.pv.x * s * i / 5, z = p.z + this.pv.z * s * i / 5; if (Math.abs(x) > lim || Math.abs(z) > lim || this.at(x, z, 1)) return false; } return true; }
  // --- where the view may be ---------------------------------------------------------------------
  floor(x, z) {
    const m = Math.max(Math.abs(x), Math.abs(z)); let y = 0; if (m > MAP.island) { y = WATER_Y + 0.35; const s = Math.abs(z) > Math.abs(x) ? 0 : 1, a = s ? z : x, d = s ? x : z, [a0, a1] = QUAY.sides[s]; if (d > 0 && d < MAP.island + QUAY.w && a > a0 && a < a1) y = QUAY.y; } else y = BASE_Y;
    for (const r of this.city.ramps) { const dx = -Math.sin(r.dir), dz = -Math.cos(r.dir), t = ((x - r.x) * dx + (z - r.z) * dz) / r.len, s = Math.abs((x - r.x) * -dz + (z - r.z) * dx); if (t > -0.05 && t < 1.06 && s < r.w / 2 + 0.5) y = Math.max(y, r.h * Math.pow(clamp(t, 0, 1), r.kind === 'big' ? 1.6 : 1.35) + 0.1); } return y;
  }
  /** Part of the way from a to c at which a box is entered, or null. h: half sizes, s/n: sine and cosine of its yaw. */
  cross(a, c, x, z, hx, hz, s = 0, n = 1) {
    const ax = a.x - x, az = a.z - z, bx = c.x - a.x, bz = c.z - a.z, px = ax * n - az * s, pz = ax * s + az * n, qx = bx * n - bz * s, qz = bx * s + bz * n; let t0 = 0, t1 = 1; for (const [p, q, h] of [[px, qx, hx], [pz, qz, hz]]) { if (Math.abs(q) < 1e-6) { if (Math.abs(p) > h) return null; continue; } let u = (-h - p) / q, v = (h - p) / q; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) return null; } return [t0, t1];
  }
  /** Looks from the car to where the view wants to be. Gives back how much to rise and how far in to come. */
  clear(a, c, car, hp) {
    let rise = 0, near = 1; const D = Math.hypot(c.x - a.x, c.z - a.z), over = (t, top) => { const y = a.y + (c.y + rise - a.y) * t; if (y < top) rise += (top - y) / Math.max(t, 0.18); };
    if (a.y > -1) { // sea wall: it must not cover the end of the car that faces the lens (in the water there is nothing to clear, the view stays low)
      const ux = (c.x - a.x) / (D || 1), uz = (c.z - a.z) / (D || 1), q = Math.abs(ux * car.fwd.x + uz * car.fwd.z), l = Math.min(1 + 1.2 * q, D * 0.6), x0 = a.x + ux * l, z0 = a.z + uz * l, y0 = a.y - 0.4, L = D - l;
      for (const s of [-1, 1]) for (const [p, d, r, k] of [[x0, ux, z0, uz], [z0, uz, x0, ux]]) for (const w of [-0.55, 0.55]) { const m = (s * wall + w - p) / (Math.abs(d) < 1e-4 ? 1e-4 : d); if (m > 0 && m < L && Math.abs(r + k * m) < MAP.island) { const f = Math.max(m / L, 0.2), y = y0 + (c.y + rise - y0) * f; if (y < WALL_TOP + 0.08) rise += (WALL_TOP + 0.08 - y) / f; } }
      rise = Math.min(rise, 4.6);
    }
    for (const b of this.city.buildings) {
      if (hp && hp[b.id] < 0.45) continue; const w = b.W / 2, d = b.D / 2; if (Math.abs(a.x - b.x) > w + 16 || Math.abs(a.z - b.z) > d + 16) continue; const e = Math.max(Math.abs(a.x - b.x) - w, Math.abs(a.z - b.z) - d); if (e < 0.9) { this.inside.set(b.id, this.t); this.need = 1; } if (this.t - (this.inside.get(b.id) ?? -9) < 0.75) { if (Math.abs(c.x - b.x) < w + 0.5 && Math.abs(c.z - b.z) < d + 0.5) this.need = 1; this.left = this.t; continue; } // the car is in there: the cut-away takes over
      const g = Math.min(0.45, e * 0.5), t = this.cross(a, c, b.x, b.z, w + g, d + g); if (t && t[0] > 0) near = Math.min(near, t[0]);
    }
    const P = this.props?.cur; if (P) for (const [i, h] of this.big) { const o = i * 7, x = P[o], y = P[o + 1], z = P[o + 2]; if (Math.abs(x - a.x) > 16 || Math.abs(z - a.z) > 16 || y < -2) continue; const s = 2 * (P[o + 3] * P[o + 5] + P[o + 6] * P[o + 4]), n = 1 - 2 * (P[o + 3] * P[o + 3] + P[o + 4] * P[o + 4]), l = Math.hypot(s, n) || 1, up = Math.abs(1 - 2 * (P[o + 3] * P[o + 3] + P[o + 5] * P[o + 5])), top = y + mix(h[0], h[1], up); if (top < a.y + 0.35) continue; const t = this.cross(a, c, x, z, h[0] + 0.3, h[2] + 0.3, s / l, n / l); if (t && t[0] > 0.02) { over(Math.max(t[0], 0.12), top + 0.22); over(Math.min(1, t[1]), top + 0.22); } }
    return [Math.min(rise, 6.5), near];
  }
  /** A tree trunk between the car and the lens: how far to step aside (+ = left of the view) so the car stays in sight. */
  aside(a, c) {
    const P = this.props?.cur, dx = c.x - a.x, dz = c.z - a.z, L = Math.hypot(dx, dz) || 1; let best = 0; if (!P) return 0; const at = (x, z) => { const ex = x - a.x, ez = z - a.z, t = (ex * dx + ez * dz) / (L * L); if (t < 0.12 || t > 1.12) return; const s = (ex * dz - ez * dx) / L, r = 0.95; if (Math.abs(s) >= r) return; const go = (r - Math.abs(s)) * (s < 0 ? -1 : 1) / Math.max(t, 0.45); if (Math.abs(go) > Math.abs(best)) best = go; };
    for (const i of this.trunks) { const o = i * 7; if (Math.abs(P[o] - a.x) < 11 && Math.abs(P[o + 2] - a.z) < 11 && Math.abs(P[o + 3]) + Math.abs(P[o + 5]) < 0.12) at(P[o], P[o + 2]); } if (a.y < 0.6) for (const q of QUAY_TREES) if (Math.abs(q[0] - a.x) < 11 && Math.abs(q[2] - a.z) < 11) at(q[0], q[2]); return clamp(best, -2.4, 2.4);
  }
  // --- every frame --------------------------------------------------------------------------------
  /** raw: real seconds, dt: seconds of the game, S: state of the car, o: { wide, back, look, drag, hp, shake, snap, slow } */
  frame(raw, dt, car, S, o) {
    const cam = this.cam, p = car.pos, snap = o.snap, A = clamp((1.5 - cam.aspect) / 0.83, 0, 1), W = o.wide ? 1 : 0; this.t += raw; const T = this.t, v = Math.hypot(S[40], S[42]), vf = S[7];
    // what the car is doing: pull and brake, side load, turn rate of its path
    const k = snap ? 1 : 1 - Math.exp(-Math.max(dt, 1e-4) * 9); this.pv.set(S[40], S[41], S[42]); this.d.copy(this.pv).sub(this.vs); this.vs.addScaledVector(this.d, k); const fx = car.fwd.x, fz = car.fwd.z, fl = Math.hypot(fx, fz) || 1, fwd = Math.atan2(fx, fz); const ax = snap ? 0 : (this.d.x * fx + this.d.z * fz) / fl * 9 / G, ay = snap ? 0 : (this.d.x * fz - this.d.z * fx) / fl * 9 / G; // in g, side: + to the left
    this.acc += (clamp(ax, -2.2, 2.2) - this.acc) * (1 - Math.exp(-raw * 9)); this.lat += (clamp(ay, -2, 2) - this.lat) * (1 - Math.exp(-raw * 9)); const fly = S[14] > 0.16;
    // which way to look: along the path rather than along the nose, so a slide shows the flank
    this.rev = vf < -1.4 ? this.rev + dt : vf > 0.6 ? 0 : this.rev; this.idle = v < 0.5 ? (this.idle || 0) + dt : 0; if (this.idle > 1.1) this.rev = 0; const turned = this.rev > 0.75; let slip = v > 1.5 && vf > -0.5 ? wrap(Math.atan2(S[40], S[42]) - fwd) : 0; slip = clamp(slip, -1.1, 1.1) * clamp((v - 2) / 6, 0, 1); const want = fwd + (turned ? Math.PI : slip * 0.78);
    if (snap || this.dir === null) { this.yaw.set(want); this.dir = want; this.rate = 0; } const dw = wrap(want - this.dir); this.dir = want; if (dt > 0) this.rate += (clamp(dw / dt, -2.5, 2.5) * (turned ? 0 : 1) - this.rate) * (1 - Math.exp(-dt * 7)); const err = wrap(want - this.yaw.x); this.yaw.to(this.yaw.x + clamp(err, -1.7, 1.7), raw, fly ? 0.45 : Math.abs(err) > 1.2 ? 1.45 : mix(0.85, 1.3, clamp(v / 22, 0, 1)));
    const look = o.look, busy = o.drag || look.t > 0, yaw = this.yaw.x + look.x + (o.back ? Math.PI : 0), lead = this.lead.to(o.back || turned ? 0 : clamp(this.rate * 0.21, -0.17, 0.17) * mix(1, 0.62, A) * clamp(v / 9, 0, 1), raw);
    // how far, how high, how wide
    const D0 = W ? mix(11.5, 14, A) : mix(6.5, 7.9, A), H0 = W ? mix(5, 6.4, A) : mix(1.62, 2.75, A), boost = S[13] ? 1 : 0; let D = D0 + this.dolly.to(clamp(this.acc, -1.25, 1.35) * 0.5 + Math.min(v, 75) * 0.013 + boost * 0.35 + (fly ? 0.8 : 0), raw) + this.push.to(0, raw) * -0.35; const H = H0 + Math.min(v, 60) * 0.004 + (fly ? 0.25 : 0);
    const F = this.fov.to((W ? 52 : mix(51, 62, A)) + Math.min(v, 80) * mix(0.29, 0.2, A) + clamp(this.acc, -1, 1.2) * 1.6, raw) + this.kick.to(boost * mix(9, 6, A), raw, boost ? 2 : 0.7);
    // up and down: soft in the air, firm on the road
    const py = Math.max(p.y, WATER_Y + 0.5); if (snap) { this.y.set(py); this.aim.set(py); } if (this.air > 0.24 && !fly) { const f = clamp(this.fallV, 0, 16); this.dip.v -= f * 0.2; this.nod.v += f * 0.035; this.air = 0; } if (fly) { this.air = S[14]; this.fallV = Math.max(-S[41], 0); } else if (S[43] > 1) this.air = 0; this.y.to(py, raw, fly ? 0.8 : 2.1); this.y.x = clamp(this.y.x, py - 2, py + 2); this.aim.to(py, raw, fly ? 2 : 3.2); this.dip.to(0, raw); this.nod.to(0, raw); this.tip.to(0, raw);
    if (S[11] !== this.gear) { if (S[11] > this.gear && this.gear > 0 && S[44] > 0.5) { this.push.v += 0.55; this.nod.v += 0.05; } this.gear = S[11]; } // a nudge on every upshift
    // the place behind the car, then what stands in the way
    const el = clamp(look.y, -0.3, 1.1), dx = Math.sin(yaw), dz = Math.cos(yaw), sh = this.side.to(clamp(this.lat, -1.5, 1.5) * -0.2, raw), base = Math.max(this.y.x, -1.6), a = this.o.set(p.x, p.y + 0.95, p.z), c = this.p; const place = (D, up) => { const w = sh + this.dodge.x; return c.set(p.x - dx * D * Math.cos(el) + dz * w, base + H + D * Math.sin(el) * 0.92 + this.dip.x + up, p.z - dz * D * Math.cos(el) - dx * w); };
    this.need = 0; const st = this.dodge.x; this.dodge.x = 0; place(D, 0); const by = this.dodge.to.bind(this.dodge); this.dodge.x = st; by(v < 26 ? this.aside(a, c) * (1 - clamp((v - 14) / 12, 0, 1)) : 0, raw); place(D, 0); const [rise, near] = this.clear(a, c, car, o.hp); this.lift += (rise - this.lift) * (snap ? 1 : 1 - Math.exp(-raw * (rise > this.lift ? 11 : 2.2))); this.near += (near - this.near) * (snap ? 1 : 1 - Math.exp(-raw * (near < this.near ? (this.t - this.left < 1.6 ? 5 : 28) : 2.6))); const s = Math.max(0.24, this.near), up = this.lift + Math.max(0, 0.62 - s) * 3.4; D *= s; place(D, up); const gap = Math.max(0, this.floor(c.x, c.z) + 0.42 - c.y); this.gnd = gap > this.gnd ? gap : this.gnd + (gap - this.gnd) * (1 - Math.exp(-raw * 4)); c.y += this.gnd; /* ground and ramps hold the lens up, and let it down gently */ if (this.t - this.left < 1.6 && this.at(c.x, c.z, 0.4)) this.need = 1; if (this.shot && this.shot.kind === 'wall' && this.shot.t < this.shot.len) this.need = 0; this.cut += (this.need - this.cut) * (1 - Math.exp(-raw * (this.need ? 14 : 9))); shared.uCut.value = this.cut < 0.05 ? 0.009 : this.cut;
    // aim: the car keeps its place in the lower part of the frame whatever the lens does
    const ndc = mix(mix(-0.32, -0.3, A), -0.12, clamp(el * 1.1 + up * 0.12, 0, 1)), ty = this.aim.x + 0.62, dh = Math.hypot(c.x - p.x, c.z - p.z), pitch = Math.atan2(c.y - ty, dh) - Math.atan(-ndc * Math.tan(F * 0.00872665)); let fov = F, q = this.q.setFromEuler(this.e.set(-pitch + this.nod.x * -0.5, Math.atan2(p.x - c.x, p.z - c.z) + Math.PI + lead, 0)); cam.position.copy(c); cam.quaternion.copy(q);
    this.real = raw > 0 ? Math.max(raw, o.real || 0) : 0; if (this.wait && !this.shot) { const w = this.wait; if (this.t > w.t || busy) this.wait = null; else if (this.fall(w.e, car, busy || o.back)) this.slow?.(0.3, 1.1); }
    if (this.shot) fov = this.direct(raw, dt, car, S, F, A, busy || o.back);
    // lean into the bend, road noise, blows
    let j = 0; for (let i = 0; i < 4; i++) { const x = S[16 + i * 6]; j += Math.abs(x - this.sus[i]); this.sus[i] = x; } this.rough += (Math.min(j, 0.16) - this.rough) * (1 - Math.exp(-raw * 10)); const lean = this.lean.to(clamp(this.lat, -1.4, 1.4) * 0.017 * (o.back ? -1 : 1), raw), n = (i, f) => Math.sin(T * f * 6.283 + i * 7.1) * 0.6 + Math.sin(T * f * 11.7 + i * 3.3) * 0.4, tr = Math.min(1.1, o.shake), big = tr * tr * 0.75 + tr * 0.18, fine = o.slow ? 0 : (fly ? 0.25 : 1) * (clamp((v - 24) / 60, 0, 1) * 0.0016 + Math.min(this.rough, 0.1) * 0.03 + boost * 0.0014);
    cam.rotateX(n(1, 5) * big * 0.032 + n(5, 13) * fine); cam.rotateY(n(2, 4.6) * big * 0.03 + n(6, 11) * fine * 0.6); cam.rotateZ(lean + this.tip.x * 0.09 + n(3, 4) * big * 0.026); cam.position.y += n(4, 6) * big * 0.05 + n(7, 14) * fine * 1.6; cam.fov = clamp(fov, 30, 100); cam.updateProjectionMatrix();
  }
  /** Short shots laid over the chase view: outside while the car goes through a wall, and a look back at a building coming down. */
  direct(raw, dt, car, S, F, A, stop) {
    const s = this.shot, cam = this.cam, p = car.pos; s.t += this.real; if (stop && !s.off) { s.off = s.t; } let k, fov = F; const P = this.d, L = this.o;
    if (s.kind === 'wall') { // the view brakes in front of the wall, drifts aside a little and looks at the hole
      const go = 0.4 + 0.6 * Math.exp(-s.t * 9); if (s.was) { s.p.x += (p.x - s.was.x) * go; s.p.z += (p.z - s.was.z) * go; } s.was = (s.was || new V3()).copy(p); if (s.t < s.len && Math.hypot(s.p.x - p.x, s.p.z - p.z) > 11.5) s.t = s.len; const b = s.b, side = s.turn * raw * 1.5 * Math.exp(-s.t * 2), yw = this.yaw.x; s.p.x += Math.cos(yw) * side; s.p.z -= Math.sin(yw) * side; s.p.y += raw * 0.7 * Math.exp(-s.t * 2); const ex = Math.abs(s.p.x - b.x) - b.W / 2, ez = Math.abs(s.p.z - b.z) - b.D / 2; if (Math.max(ex, ez) < 2) { if (ex > ez) s.p.x = b.x + Math.sign(s.p.x - b.x) * (b.W / 2 + 2); else s.p.z = b.z + Math.sign(s.p.z - b.z) * (b.D / 2 + 2); }
      k = 1 - ease((s.t - s.len) / s.out); P.copy(s.p); L.set(p.x, p.y + 0.9, p.z).lerp(s.hit, 0.35); fov = F + 3 * ease(s.t / 0.25) * k; if (s.t > s.len + s.out) this.shot = null;
    } else { // in front of the car and a little to the side, the car near, the building behind it
      const b = s.b, ux = p.x - b.x, uz = p.z - b.z, l = Math.hypot(ux, uz) || 1, h = Math.atan2(ux / l, uz / l) + s.turn * 0.5, D = mix(7.2, 9, A); k = ease(s.t / s.in) * (1 - ease((s.t - s.len) / s.out)); const a = this.o.set(p.x, p.y + 1, p.z); P.set(p.x + Math.sin(h) * D, p.y + 1.9, p.z + Math.cos(h) * D); const [rise, near] = this.clear(a, P, car, null); P.set(p.x + Math.sin(h) * D * near, P.y + rise, p.z + Math.cos(h) * D * near); L.set(p.x, p.y + 1.2, p.z).sub(P).normalize(); this.vs2 = (this.vs2 || new V3()).set(b.x, Math.min(b.H * 0.35, l * 0.42), b.z).sub(P).normalize(); L.add(this.vs2).multiplyScalar(5).add(P); fov = mix(F, mix(66, 80, A), k); if (s.t > s.len + s.out) this.shot = null;
    }
    if (s.off) { const f = 1 - ease((s.t - s.off) / 0.2); k *= f; if (f <= 0) this.shot = null; }
    this.m = this.m || new THREE.Matrix4(); this.q2 = (this.q2 || new THREE.Quaternion()).setFromRotationMatrix(this.m.lookAt(P, L, cam.up));
    if (s.kind === 'fall') { // go round the car, not through it
      const a0 = Math.atan2(cam.position.x - p.x, cam.position.z - p.z), r0 = Math.hypot(cam.position.x - p.x, cam.position.z - p.z), y0 = cam.position.y, a1 = Math.atan2(P.x - p.x, P.z - p.z), r1 = Math.hypot(P.x - p.x, P.z - p.z); let d = wrap(a1 - a0); if (s.way === undefined) s.way = Math.sign(d) || 1; if (Math.sign(d) !== s.way && Math.abs(d) > 2.2) d += s.way * 6.2832; const an = a0 + d * k, r = mix(r0, r1, k); cam.position.set(p.x + Math.sin(an) * r, mix(y0, P.y, k), p.z + Math.cos(an) * r); this.m.lookAt(cam.position, L.clone().lerp(new V3(p.x, p.y + 1, p.z), 1 - k), cam.up); this.q2.setFromRotationMatrix(this.m); cam.quaternion.slerp(this.q2, Math.min(1, k * 3)); return fov;
    }
    cam.position.lerp(P, k); cam.quaternion.slerp(this.q2, k); return fov;
  }
}
