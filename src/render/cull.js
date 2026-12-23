import * as THREE from 'three';
// Lamps, benches, trees and bicycles stand about in dozens, one mesh per kind. Every frame the copies are put in such an order that each pass can draw
// just the first few of them: what the near shadow map needs, then what the lens sees, then what the middle and the far shadow maps need on top.
// Copies that nobody would see are not sent to the video card at all.
const F = new THREE.Frustum(), M = new THREE.Matrix4(), O = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export const NOWHERE = 5;
export class Cull {
  constructor(e) { this.e = e; this.sets = []; this.b = new Float32Array(9); this.X = new THREE.Vector3(); this.Y = new THREE.Vector3(); this.c = new Int32Array(6); this.p = new Int32Array(6); }
  /** Where the lens and the three shadow maps look in this frame. */
  aim() {
    const c = this.e.camera, C = this.e.csm, b = this.b; M.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); F.setFromProjectionMatrix(M); M.lookAt(O, C.lightDirection, UP); this.X.setFromMatrixColumn(M, 0); this.Y.setFromMatrixColumn(M, 1);
    C.lights.forEach((l, i) => { b[i * 3] = l.position.dot(this.X); b[i * 3 + 1] = l.position.dot(this.Y); b[i * 3 + 2] = l.shadow.camera.right; });
  }
  /** Who needs a thing of radius r at this place? 0: the near shadow map, 1: the lens and the middle map, 2: only the lens, 3: only the middle map, 4: only the far map, 5: nobody. */
  where(x, y, z, r) {
    const b = this.b, X = this.X, Y = this.Y, u = x * X.x + y * X.y + z * X.z, v = x * Y.x + y * Y.y + z * Y.z, h = b[2] + r; if (Math.abs(u - b[0]) < h && Math.abs(v - b[1]) < h) return 0;
    const P = F.planes; let see = 1; for (let i = 0; i < 6; i++) { if (i === 4) continue; const p = P[i], n = p.normal; if (n.x * x + n.y * y + n.z * z + p.constant < -r) { see = 0; break; } }
    const g = b[5] + r; if (Math.abs(u - b[3]) < g && Math.abs(v - b[4]) < g) return see ? 1 : 3; if (see) return 2; const q = b[8] + r; return Math.abs(u - b[6]) < q && Math.abs(v - b[7]) < q ? 4 : NOWHERE;
  }
  /** Which shadow map is being drawn. */
  slice(cam) { const L = this.e.csm.lights; for (let i = 0; i < L.length; i++) if (L[i].shadow.camera === cam) return i; return 2; }
  /** Give a mesh the right number of copies in each pass. N: copies for the near map, the lens, the middle map, the far map. small: too small for the far map and for reflections. Reflections show other things only when they are close, or big. */
  hook(m, N, small, big) { m.onBeforeShadow = (R, o, cam, sc) => { const i = this.slice(sc); m.count = i === 0 ? N[0] : i === 1 ? N[2] : small ? 0 : N[3]; }; m.onBeforeRender = (R, s, cam) => { m.count = cam === this.e.camera ? N[1] : small ? 0 : N[big ? 2 : 0]; }; }
  /** A thing that never shows in reflections. */
  dull(m) { const n = m.isInstancedMesh ? m.count : 0, g = m.geometry; m.onBeforeRender = (R, s, cam) => { const own = cam === this.e.camera; if (n) m.count = own ? n : 0; else g.setDrawRange(0, own ? Infinity : 0); }; }
  /** Take over an instanced mesh whose copies are already placed. */
  add(m, { small = false, big = false } = {}) {
    const n = m.count, g = m.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); const s = g.boundingSphere, at = []; for (const [a, k] of [[m.instanceColor, 3], ...Object.values(g.attributes).filter((a) => a.isInstancedBufferAttribute).map((a) => [a, a.itemSize])]) if (a) at.push({ a, k, src: a.array.slice() });
    const S = { m, n, at, r: s.center.length() + s.radius, src: m.instanceMatrix.array.slice(0, n * 16), k: new Uint8Array(n).fill(9), N: [n, n, n, n], moved: 1 }; m.setMatrixAt = (j, X) => { X.toArray(S.src, j * 16); S.moved = 1; }; m.poke = (a, j, c, v) => { const t = at.find((q) => q.a === a); if (t) { t.src[j * t.k + c] = v; S.moved = 1; } }; this.hook(m, S.N, small, big); this.sets.push(S); return S;
  }
  frame() {
    this.aim(); const c = this.c, p = this.p;
    for (const S of this.sets) {
      const { n, src, k, m } = S; let same = !S.moved; c.fill(0); for (let j = 0, o = 12; j < n; j++, o += 16) { const q = this.where(src[o], src[o + 1], src[o + 2], S.r); if (q !== k[j]) { k[j] = q; same = false; } c[q]++; } if (same) continue; S.moved = 0;
      p[0] = 0; for (let i = 1; i < 6; i++) p[i] = p[i - 1] + c[i - 1]; S.N[0] = c[0]; S.N[1] = p[3]; S.N[2] = p[4]; S.N[3] = p[5]; const A = m.instanceMatrix.array;
      for (let j = 0; j < n; j++) { if (k[j] === NOWHERE) continue; const i = p[k[j]]++, o = j * 16, d = i * 16; for (let q = 0; q < 16; q++) A[d + q] = src[o + q]; for (const t of S.at) for (let q = 0; q < t.k; q++) t.a.array[i * t.k + q] = t.src[j * t.k + q]; }
      m.instanceMatrix.needsUpdate = true; for (const t of S.at) t.a.needsUpdate = true;
    }
  }
}
