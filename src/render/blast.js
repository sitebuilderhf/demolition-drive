import * as THREE from 'three';
import { mulberry } from '../shared/util.js';
import { METEOR, BOMB, NUKE, ROUNDS, STUCK } from '../shared/arms.js';
// What the heavier physics looks like: shock waves, vortexes, quakes, meteors, the Big one, blocks hitting the ground, smoke behind every round.
const r = mulberry(21), R = (a, b) => a + (b - a) * r(), DUST = [0.6, 0.56, 0.5], TAU = 6.2832;

export class Blast {
  constructor(fx) {
    this.fx = fx; this.shells = []; this.vort = []; this.shakes = []; this.was = new Map(); const g = new THREE.SphereGeometry(1, 48, 24);
    for (let i = 0; i < 8; i++) { // bubbles: a bright rim that thins out as it grows, or a dark core with a coloured rim for a vortex
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uC: { value: new THREE.Color() }, uA: { value: 0 }, uK: { value: 0 }, uP: { value: 5 }, uT: { value: 0 } },
        vertexShader: 'varying vec3 vN, vV, vP; void main() { vP = position; vec4 m = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = -m.xyz; gl_Position = projectionMatrix * m; }',
        fragmentShader: 'uniform vec3 uC; uniform float uA, uK, uP, uT; varying vec3 vN, vV, vP; void main() { float c = abs( dot( normalize( vN ), normalize( vV ) ) ), rim = pow( 1.0 - c, uP ) * smoothstep( 0.0, 0.12, c ), sw = 0.75 + 0.25 * sin( atan( vP.z, vP.x ) * 5.0 + vP.y * 9.0 - uT * 16.0 ); gl_FragColor = vec4( uC * uA * ( rim + uK * 0.05 * sw ) * mix( 1.0, sw, uK ), uK * uA * smoothstep( 0.1, 0.8, c ) * 0.85 ); }' });
      const h = new THREE.Mesh(g, m); h.visible = false; h.frustumCulled = false; h.renderOrder = 21; h.userData.t = 9; fx.e.scene.add(h); this.shells.push(h);
    }
  }
  shell(x, y, z, o) { const h = this.shells.reduce((a, b) => (a.userData.t / (a.userData.T || 1) > b.userData.t / (b.userData.T || 1) ? a : b)); h.userData = { t: 0, T: o.T, r0: o.r0, r1: o.r1, a: o.a, k: o.k || 0 }; h.position.set(x, y, z); h.scale.setScalar(o.r0); const u = h.material.uniforms; u.uC.value.setRGB(...o.c); u.uP.value = o.p || 5; u.uK.value = o.k ? 1 : 0; h.visible = true; return h; }
  /** Dust rolling outwards along the ground from a circle of radius r0. */
  ring(x, z, r0, v, n, s, c = DUST, o = {}) { for (let i = 0; i < n; i++) { const a = (i + r()) / n * TAU, k = v * R(0.8, 1.15); this.fx.dust(x + Math.cos(a) * r0, R(0.3, 1), z + Math.sin(a) * r0, R(0.7, 1.3) * s, c, { vx: Math.cos(a) * k, vy: R(0, 1), vz: Math.sin(a) * k, drag: 1.5, grow: R(1.2, 2.2) * s, life: R(1.6, 3.6), alpha: 0.5, ...o }); } }
  on(e) {
    const fx = this.fx, f = fx.near(e.x, e.z), far = f > 140 ? 0.4 : 1;
    switch (e.t) {
      case 'wave': this.shell(e.x, e.y, e.z, { T: e.w / 130, r0: 2, r1: e.w, a: 0.5 + e.r * 0.05, c: [1, 0.93, 0.82], p: 4 }); if (e.y < 6 && e.r > 5) this.ring(e.x, e.z, e.r * 0.8, e.r * 4.5, Math.round(26 * far), e.r * 0.13); break;
      case 'slam': this.ring(e.x, e.z, 7, e.r * 0.75, Math.round(44 * far * e.s), 1.2 + e.s * 1.6, DUST, { life: R(3, 6), alpha: 0.6 }); for (let i = 0; i < 30 * e.s * far; i++) { const a = r() * TAU; fx.chips.add(e.x + Math.cos(a) * 6, 0.4, e.z + Math.sin(a) * 6, Math.cos(a) * R(4, 14), R(3, 11), Math.sin(a) * R(4, 14), R(0.05, 0.22), R(6, 12), [0.5, 0.49, 0.47]); } fx.shake = Math.max(fx.shake, 1.1 * e.s * Math.max(0, 1 - f / 120)); break;
      case 'ram': for (let i = 0; i < 9; i++) fx.dust(e.x + R(-1, 1), e.y + R(-0.4, 0.8), e.z + R(-1, 1), R(0.7, 1.5), DUST, { vx: R(-6, 6), vy: R(0, 4), vz: R(-6, 6), alpha: 0.5 }); for (let i = 0; i < 16; i++) fx.sparks.add(e.x, e.y, e.z, R(-9, 9), R(1, 8), R(-9, 9), R(0.2, 0.6)); fx.shake = Math.max(fx.shake, Math.min(0.55, e.v * 0.012)); break;
      case 'hop': this.ring(e.x, e.z, 0.9, 6, 16, 0.5, DUST, { life: 0.9, alpha: 0.4 }); fx.shake = Math.max(fx.shake, 0.12); break;
      case 'crash': for (let i = 0; i < 24; i++) fx.sparks.add(e.x, e.y + 0.4, e.z, R(-7, 7), R(1, 8), R(-7, 7), R(0.2, 0.8)); for (let i = 0; i < 14 * far; i++) fx.shards.add(e.x + R(-1, 1), e.y + 0.8, e.z + R(-1, 1), R(-5, 5), R(1, 5), R(-5, 5), R(0.02, 0.06), R(5, 10), [1, 1, 1]); break;
      case 'vortex': this.vort.push({ x: e.x, y: e.y, z: e.z, t: e.s, T: e.s, h: this.shell(e.x, e.y, e.z, { T: e.s, r0: 0.4, r1: 3.4, a: 1, c: [1.5, 0.9, 5], p: 2.2, k: 1 }) }); break;
      case 'quake': for (let i = 0; i < 4; i++) fx.later.push({ t: i * 0.38, fn: () => { this.ring(e.x, e.z, 2 + i, e.r * 0.62, 34, 1.1, [0.52, 0.48, 0.4], { life: R(2, 3.6), alpha: 0.5 }); this.shell(e.x, 0.2, e.z, { T: 0.7, r0: 2, r1: e.r, a: 0.45, c: [0.45, 1, 0.62], p: 6 }); } }); this.shakes.push({ x: e.x, z: e.z, t: e.s, k: 0.8, R: e.r * 2.4 }); break;
      case 'meteors': fx.marks = [...(fx.marks || []), { x: e.x, y: Math.max(0, e.y), z: e.z, t: 3 }]; break;
      case 'boom': if (e.w === NUKE) this.mushroom(e); else if (e.w === METEOR) this.ring(e.x, e.z, 1.5, 15, 18, 0.9, [0.3, 0.26, 0.23]); break;
    }
  }
  /** The Big one: a flash that whites out the street, a fireball climbing on its stem and a cap that rolls over. */
  mushroom(e) {
    const fx = this.fx, { x, y, z } = e, L = fx.flash.reduce((a, b) => (a.t < b.t ? a : b)); L.position.set(x, y + 9, z); L.t = 0; L.k = 5200; L.f = 2.2; fx.shake = Math.max(fx.shake, 2.2 * Math.max(0.3, 1 - fx.near(x, z) / 260)); this.shakes.push({ x, z, t: 2.4, k: 0.7, R: 260 });
    this.shell(x, y, z, { T: 0.5, r0: 3, r1: 26, a: 7, c: [1, 0.75, 0.42], p: 1.2 }); for (let i = 0; i < 3; i++) fx.later.push({ t: 0.12 + i * 0.22, fn: () => this.ring(x, z, 6 + i * 4, 44 - i * 8, 46, 2.6, DUST, { life: R(4, 7), alpha: 0.6 }) });
    const hot = (px, py, pz, vx, vy, vz, s, life) => fx.puffs.add({ x: px, y: py, z: pz, vx, vy, vz, drag: 0.9, rise: 1.2, grow: s * 0.5, size: s, life, alpha: 1, c: [1, 1, 1], fire: 1, fade: 0.7 }), soot = (px, py, pz, vx, vy, vz, s, life) => { const g = R(0.07, 0.16); fx.puffs.add({ x: px, y: py, z: pz, vx, vy, vz, drag: 0.55, rise: 0.7, grow: s * 0.35, size: s, life, alpha: 0.8, c: [g * 1.15, g, g * 0.9] }); };
    for (let k = 0; k < 16; k++) fx.later.push({ t: 0.1 + k * 0.11, fn: () => { const h = y + 3 + k * 1.75; for (let i = 0; i < 4; i++) soot(x + R(-2, 2), h * R(0.5, 1), z + R(-2, 2), R(-1, 1), R(3, 6), R(-1, 1), R(2, 3.4), R(7, 12)); if (k < 10) for (let i = 0; i < 4; i++) hot(x + R(-2, 2), h, z + R(-2, 2), R(-2, 2), R(6, 10), R(-2, 2), R(2, 3.6), R(0.8, 1.6)); if (k > 5) for (let i = 0; i < 9; i++) { const a = r() * TAU, s = R(5, 11); soot(x + Math.cos(a) * 3, h + R(0, 4), z + Math.sin(a) * 3, Math.cos(a) * s, R(0, 3.5), Math.sin(a) * s, R(2.6, 4.6), R(8, 13)); if (k < 12 && i < 4) hot(x + Math.cos(a) * 3, h + R(0, 3), z + Math.sin(a) * 3, Math.cos(a) * s * 0.8, R(0, 3), Math.sin(a) * s * 0.8, R(2, 3.4), R(0.8, 1.7)); } } });
  }
  /** Every frame. live: rounds in the air, man: the player when the jet pack is burning. */
  step(live, dt, man) {
    const fx = this.fx, cam = fx.e.camera.position, was = this.was, now = new Map();
    for (const [id, x, y, z, , , , w] of live || []) { if (w >= STUCK) continue; const big = w === METEOR, fat = big ? 7 : w === BOMB ? 3.5 : w === NUKE ? 3 : w === 1 || w === 4 ? 1.8 : 1, t = ROUNDS[w]?.tint, c = t ? [0.3 + t[0] * 0.6, 0.3 + t[1] * 0.6, 0.3 + t[2] * 0.6] : [0.74, 0.74, 0.76], p = was.get(id) || [x, y, z], dx = x - p[0], dy = y - p[1], dz = z - p[2], l = Math.hypot(dx, dy, dz), n = Math.min(14, Math.ceil(l / (big ? 1.1 : 0.6)));
      if (l < 30) for (let i = 0; i < n; i++) { const u = (i + r()) / n, X = p[0] + dx * u, Y = p[1] + dy * u, Z = p[2] + dz * u; if (big) { fx.puffs.add({ x: X, y: Y, z: Z, vx: R(-1, 1), vy: R(-1, 1), vz: R(-1, 1), drag: 1, grow: -0.6, size: R(0.7, 1.3), life: R(0.25, 0.6), alpha: 1, c: [1, 1, 1], fire: 1, fade: 0.6 }); if (i % 3 === 0) { const g = R(0.05, 0.1); fx.puffs.add({ x: X, y: Y, z: Z, vx: R(-0.5, 0.5), vy: R(0, 1), vz: R(-0.5, 0.5), drag: 0.6, grow: 1, size: R(0.7, 1.1), life: R(1.6, 3), alpha: 0.6, c: [g, g, g] }); } } else fx.dust(X, Y, Z, R(0.05, 0.09) * fat, c, { vx: R(-0.25, 0.25), vy: R(-0.1, 0.35), vz: R(-0.25, 0.25), drag: 1, grow: R(0.16, 0.3) * Math.sqrt(fat), life: R(0.9, 1.7), alpha: 0.36, rise: 0.08 }); if (w === 4 && i % 2) fx.puffs.add({ x: X, y: Y, z: Z, vx: 0, vy: 0, vz: 0, drag: 1, grow: 0, size: R(0.1, 0.2), life: R(0.05, 0.12), alpha: 1, c: [1, 1, 1], fire: 1, fade: 0.5 }); }
      if (l > 0.01) for (let i = 0; i < (big ? 4 : 1); i++) fx.sparks.add(x, y, z, dx * 14 + R(-1, 1), dy * 14 + R(-1, 1), dz * 14 + R(-1, 1), big ? 0.3 : 0.06); now.set(id, [x, y, z]); }
    this.was = now; if (!dt) return;
    for (const h of this.shells) { const q = h.userData, u = h.material.uniforms; q.t += dt; if (q.t >= q.T || q.T === undefined) { h.visible = false; continue; } const k = q.t / q.T; h.scale.setScalar(q.k ? (q.r0 + (q.r1 - q.r0) * Math.min(1, k * 1.6)) * (1 + 0.05 * Math.sin(q.t * 40)) * (k > 0.93 ? (1 - k) / 0.07 + 0.05 : 1) : q.r0 + (q.r1 - q.r0) * k); u.uA.value = q.k ? Math.min(1, k * 6) : q.a * (1 - k) * (1 - k); u.uT.value = q.t; }
    for (const v of this.vort) { v.t -= dt; const k = 1 - v.t / v.T, n = dt * 95; for (let i = 0; i < n || r() < n % 1 && i < 1; i++) { const a = r() * TAU, d = R(5, 15), s = d * R(1.4, 2.2), cx = Math.cos(a), cz = Math.sin(a); fx.dust(v.x + cx * d, Math.max(0.3, v.y + R(-4, 6)), v.z + cz * d, R(0.3, 0.7), [0.42, 0.36, 0.62], { vx: -cx * s - cz * s * 0.8, vy: R(-1, 2), vz: -cz * s + cx * s * 0.8, drag: 0.2, grow: -0.1, life: R(0.45, 0.8), alpha: 0.55 }); if (i % 2) fx.sparks.add(v.x + cx * 4, v.y + R(-2, 2), v.z + cz * 4, -cz * 15 - cx * 4, R(-2, 2), cx * 15 - cz * 4, R(0.15, 0.4)); } fx.shake = Math.max(fx.shake, 0.3 * k * Math.max(0, 1 - fx.near(v.x, v.z) / 70)); } this.vort = this.vort.filter((v) => v.t > 0);
    for (const q of this.shakes) { q.t -= dt; fx.shake = Math.max(fx.shake, q.k * Math.min(1, q.t) * Math.max(0, 1 - Math.hypot(q.x - cam.x, q.z - cam.z) / q.R)); } this.shakes = this.shakes.filter((q) => q.t > 0);
    if (man) for (let i = 0; i < 4; i++) { const s = i % 2 ? 0.13 : -0.13, y = man.yaw || 0, bx = man.pos.x - Math.sin(y) * 0.24 + Math.cos(y) * s, bz = man.pos.z - Math.cos(y) * 0.24 - Math.sin(y) * s; fx.puffs.add({ x: bx, y: man.pos.y + 0.95, z: bz, vx: R(-0.4, 0.4), vy: R(-13, -8), vz: R(-0.4, 0.4), drag: 2, grow: 0.7, size: R(0.06, 0.12), life: R(0.07, 0.15), alpha: 1, c: [1, 1, 1], fire: 1, fade: 0.5 }); if (i === 0) fx.dust(bx, man.pos.y + 0.4, bz, R(0.12, 0.22), [0.7, 0.7, 0.72], { vy: -4, vx: R(-1, 1), vz: R(-1, 1), life: R(0.6, 1.2), alpha: 0.22 }); }
  }
  reset() { this.vort.length = this.shakes.length = 0; this.was.clear(); for (const h of this.shells) { h.visible = false; h.userData = { t: 9 }; } }
}
