import * as THREE from 'three';
import { TIMES, WEATHER } from './render/sky.js';
// Menu settings (time of day, weather, picture quality) and the photo mode.
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
export const QUALITY = {
  low: { name: 'Low', px: 0.92e6, shadow: 1024, ao: 0, ssr: 0, mb: 0, samples: 0, rays: 0 }, medium: { name: 'Medium', px: 1.5e6, shadow: 2048, ao: 1, ssr: 0, mb: 1, samples: 2, rays: 1 },
  high: { name: 'High', px: 2.3e6, shadow: 2048, ao: 1, ssr: 1, mb: 1, samples: 4, rays: 1 }, ultra: { name: 'Ultra', px: 4.2e6, shadow: 4096, ao: 1, ssr: 1, mb: 1, samples: 4, rays: 1 },
};
const css = `#opts{display:grid;gap:9px;margin:26px 0 0;max-width:620px}#opts fieldset{display:flex;flex-wrap:wrap;gap:5px 6px;align-items:center;border:0;margin:0;padding:0}#opts legend{float:left;width:104px;font:600 17px/1.2 var(--f);padding:0}#opts button{border:0;border-radius:5px;padding:7px 10px;background:rgba(255,255,255,.1);color:var(--ink);font:600 14px/1.1 var(--f);cursor:pointer}#opts button:hover{background:rgba(255,255,255,.2)}#opts button[aria-pressed=true]{background:var(--ink);color:#160803}#opts button:focus-visible{outline:2px solid #fff;outline-offset:2px}#menu .in{max-width:640px;max-height:100vh;box-sizing:border-box;overflow:auto;scrollbar-width:thin;padding:24px 4px}#menu #lead{max-width:430px}#menu #keys{grid-template-columns:1fr 1fr;gap:7px 22px}#menu #keys div{grid-template-columns:78px 1fr}#menu #keys dd{font-size:14px}@media (max-width:760px){#menu #keys{grid-template-columns:1fr}}
#photo{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);display:none;padding:9px 16px;border-radius:7px;background:rgba(9,11,14,.66);color:var(--ink);font-size:15px;white-space:nowrap;transition:opacity .5s}.photo #photo{display:block}.photo #hud{opacity:0}`;
export class Options {
  /** g: { engine, post, Q, resize, sky, canvas, step, tip } */
  constructor(g) {
    this.g = g; document.head.append(Object.assign(document.createElement('style'), { textContent: css })); const box = (this.box = document.createElement('div')); box.id = 'opts'; const keys = document.getElementById('keys'); keys.before(box); this.q = QUALITY[load('dd.quality', 'high')] ? load('dd.quality', 'high') : 'high';
    this.row('Time', TIMES, (o) => o.name[0], () => g.sky.time, (k) => g.sky.set(k, g.sky.weather)); this.row('Weather', WEATHER, (o) => o.name[0], () => g.sky.weather, (k) => g.sky.set(g.sky.time, k)); this.row('Picture', QUALITY, (o) => o.name, () => this.q, (k) => this.quality(k));
    if (this.q !== 'high') this.quality(this.q); const p = (this.bar = document.createElement('div')); p.id = 'photo'; p.textContent = 'W A S D fly, Q E down and up, drag to look, wheel to zoom, Shift faster, Enter saves the picture, O returns to the game'; document.body.append(p); this.photo = { on: false, p: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 60 }; this.K = new Set(); this.listen();
  }
  row(title, set, name, get, put) { const f = document.createElement('fieldset'), l = document.createElement('legend'); l.textContent = title; f.append(l); const all = Object.keys(set).map((k) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name(set[k]); b.onclick = () => { put(k); this.show(); }; f.append(b); return [k, b]; }); (this.rows ||= []).push(() => all.forEach(([k, b]) => b.setAttribute('aria-pressed', get() === k))); this.rows.at(-1)(); this.box.append(f); }
  show() { this.rows.forEach((f) => f()); }
  quality(k) {
    this.q = k; save('dd.quality', k); const { engine: E, post, Q, resize } = this.g, q = QUALITY[k]; for (const n of ['ao', 'ssr', 'mb', 'samples', 'rays']) post.quality[n] = q[n]; Q.px = q.px; Q.s = 1; Q.bad = Q.good = Q.ups = 0;
    for (const l of E.csm.lights) if (l.shadow.mapSize.x !== q.shadow) { l.shadow.mapSize.set(q.shadow, q.shadow); l.shadow.map?.dispose(); l.shadow.map = null; } resize();
  }
  /** Freezes the city and lets the camera fly. */
  open() { const c = this.g.engine.camera, P = this.photo, d = c.getWorldDirection(new THREE.Vector3()); P.on = true; P.p.copy(c.position); P.yaw = Math.atan2(d.x, d.z); P.pitch = Math.asin(d.y); P.fov = c.fov; this.K.clear(); document.body.classList.add('photo'); this.bar.style.opacity = 1; }
  close() { this.photo.on = false; document.body.classList.remove('photo'); this.g.engine.camera.rotation.z = 0; }
  fly(dt) { const P = this.photo, k = (c) => (this.K.has(c) ? 1 : 0), v = 9 * (k('ShiftLeft') || k('ShiftRight') ? 4 : 1) * dt, c = this.g.engine.camera, d = new THREE.Vector3(Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), Math.cos(P.yaw) * Math.cos(P.pitch)); P.p.addScaledVector(d, (k('KeyW') - k('KeyS')) * v); P.p.x += -Math.cos(P.yaw) * (k('KeyD') - k('KeyA')) * v; P.p.z += Math.sin(P.yaw) * (k('KeyD') - k('KeyA')) * v; P.p.y = Math.max(0.25, Math.min(220, P.p.y + (k('KeyE') - k('KeyQ')) * v)); P.p.x = Math.max(-420, Math.min(420, P.p.x)); P.p.z = Math.max(-420, Math.min(420, P.p.z)); c.position.copy(P.p); c.fov = P.fov; c.lookAt(d.add(P.p)); c.updateProjectionMatrix(); }
  shoot() { this.g.step(0); this.g.canvas.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `demolition-drive-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); this.shots = (this.shots || 0) + 1; }, 'image/png'); }
  listen() {
    const P = this.photo, K = this.K, cv = this.g.canvas; let drag = null; addEventListener('keydown', (e) => { if (!P.on || e.metaKey || e.ctrlKey) return; e.preventDefault(); this.bar.style.opacity = 0; if (e.code === 'Enter' && !e.repeat) this.shoot(); K.add(e.code); }); addEventListener('keyup', (e) => K.delete(e.code)); addEventListener('blur', () => K.clear());
    cv.addEventListener('pointerdown', (e) => { if (P.on) drag = [e.clientX, e.clientY]; }); addEventListener('pointerup', () => (drag = null)); addEventListener('pointermove', (e) => { if (!P.on || !drag) return; const k = 0.0032 * P.fov / 60; P.yaw += (e.clientX - drag[0]) * k; P.pitch = Math.max(-1.5, Math.min(1.5, P.pitch + (e.clientY - drag[1]) * k)); drag = [e.clientX, e.clientY]; }); addEventListener('wheel', (e) => { if (P.on) P.fov = Math.max(12, Math.min(95, P.fov + Math.sign(e.deltaY) * 3)); }, { passive: true });
  }
}
