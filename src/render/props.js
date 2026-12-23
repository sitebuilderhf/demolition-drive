import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PROPS, PROP_NAMES } from '../shared/defs.js';
import { mulberry } from '../shared/util.js';
import { THINGS } from './shapes.js';
import { Grove } from './trees.js'; import { QUAY_TREES } from './shore.js'; import { Fleet } from './fleet.js';
import { shared, NOISE } from './engine.js';
import { CUT } from './buildings.js';
const GLB = import.meta.glob('../assets/props/*.glb', { eager: true, query: '?url', import: 'default' });
const SCAN = { hydrant: ['fire_hydrant', 0], barrel: ['barrel_03', 0], barrier: ['concrete_road_barrier', 0], bin: ['metal_trash_can', 0], crate: ['wooden_crate_01', 0], bench: ['painted_wooden_bench', 0] };
const PAINT = [[0.55, 0.56, 0.58], [0.03, 0.03, 0.035], [0.62, 0.62, 0.6], [0.28, 0.29, 0.31], [0.32, 0.02, 0.018], [0.03, 0.07, 0.2], [0.05, 0.11, 0.09], [0.4, 0.33, 0.22], [0.12, 0.13, 0.15], [0.55, 0.22, 0.03]], BOX = [[0.42, 0.07, 0.04], [0.05, 0.16, 0.3], [0.08, 0.24, 0.14], [0.5, 0.26, 0.04], [0.36, 0.36, 0.35]];

export class Props {
  constructor(engine, city) { this.e = engine; this.city = city; this.n = city.props.length; const n = this.n; this.cur = new Float32Array(n * 7); this.prev = new Float32Array(n * 7); this.stamp = new Int32Array(n).fill(-1); this.last = []; this.crush = new Float32Array(n); this.slot = new Array(n); this.sets = []; this.M = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1); }
  shapeMat(k, extra) {
    const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: k === 'carp' ? 1 : 0, clearcoatRoughness: 0.06 });
    this.e.setup(m, 'prop' + k, (s) => {
      s.uniforms.uCar = shared.uCar; s.uniforms.uCut = shared.uCut;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 aM; attribute vec4 aI; varying vec3 vM; varying vec4 vI; varying vec3 vL; ${NOISE}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvM = aM; vI = aI; vL = position; if ( aI.w > 0.0 ) { vec3 q = position * 1.5 + aI.xyz * 40.0, q2 = position * 5.2 + 9.0; vec3 d = vec3( vn( q.yz ), vn( q.zx + 7.0 ), vn( q.xy + 13.0 ) ) - 0.5, e = vec3( vn( q2.yz ), vn( q2.zx ), vn( q2.xy ) ) - 0.5; float up = smoothstep( -0.5, 0.1, position.y ); transformed += ( d * vec3( 0.34, 0.26, 0.42 ) + e * 0.15 ) * aI.w * ( 0.25 + 0.75 * up ); transformed.y -= 0.14 * aI.w * smoothstep( 0.1, 0.7, position.y ); transformed.z *= 1.0 - 0.07 * aI.w; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vM; varying vec4 vI; varying vec3 vL; ${NOISE}${CUT}`)
        .replace('#include <color_fragment>', `${k === 'carp' ? '' : 'if ( cutaway( vFogW ) ) discard;'} float kd = floor( vM.z + 0.5 ); diffuseColor.rgb = kd == 1.0 ? vI.rgb * vColor.rgb : vColor.rgb; if ( kd == 2.0 ) diffuseColor.rgb = vec3( 0.012, 0.016, 0.018 ); float dst = smoothstep( 0.35, 0.8, fbm( vL.xz * 2.0 + vL.yy ) ) * 0.25 * smoothstep( 0.4, -0.7, vL.y ) + 0.3 * vI.w; if ( kd != 3.0 ) diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.26, 0.24, 0.21 ), dst );`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( vM.x, 0.9, dst );').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vM.y * ( 1.0 - dst );')
        .replace('#include <normal_fragment_maps>', `if ( vI.w > 0.02 ) normal = normalize( mix( normal, normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) ), min( 0.75, vI.w * 1.6 ) ) );`)
        .replace('#include <emissivemap_fragment>', 'if ( kd == 3.0 ) totalEmissiveRadiance += vColor.rgb * ( 0.9 + 9.0 * uNight ) * ( 1.0 - step( 0.35, vI.w ) );')
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${k === 'carp' ? 'material.clearcoat *= kd == 1.0 ? 1.0 - dst : 0.0;' : ''}`);
    });
    return m;
  }
  add(type, geo, mat, list, cast = true) {
    const m = new THREE.InstancedMesh(geo, mat, list.length); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; m.matrixAutoUpdate = false; this.e.scene.add(m); const set = { m, list }; this.sets.push(set); return set;
  }
  async build() {
    const r = mulberry(5), by = {}; this.city.props.forEach((p, i) => { (by[p.type] ||= []).push(i); const o = i * 7; this.cur.set([p.x, p.y, p.z, 0, Math.sin(p.yaw / 2), 0, Math.cos(p.yaw / 2)], o); }); this.prev.set(this.cur); this.rest = this.cur.slice();
    const plain = this.shapeMat('plain'), tint = (geo, list, fn) => { const a = new Float32Array(list.length * 4); list.forEach((i, k) => a.set([...fn(i, k), 0], k * 4)); geo.setAttribute('aI', new THREE.InstancedBufferAttribute(a, 4)); };
    { const list = []; this.city.props.forEach((p, i) => { if (PROPS[p.type].car) list.push({ type: p.type, index: i }); }); const F = (this.fleet = await new Fleet(this.e).load()).build(list, mulberry(77)); this.fslot = new Int32Array(this.n).fill(-1); const set = { m: { setMatrixAt: (j, M) => F.setMatrixAt(j, M), instanceMatrix: {}, geometry: { attributes: {} } }, list: list.map((l) => l.index) }; this.sets.push(set); set.list.forEach((i, j) => { this.slot[i] = [[set, j]]; this.fslot[i] = j; }); }
    for (const t of Object.keys(THINGS)) if (by[t]) { const g = THINGS[t]().geometry(); tint(g, by[t], () => (t === 'container' ? r.pick(BOX) : [1, 1, 1])); this.reg(t, this.add(t, g, plain, by[t]), by[t]); }
    if (by.tree) { const L = by.tree, G = (this.grove = await new Grove(this.e).load()).build([...L.map((i) => this.city.props[i].seed), ...QUAY_TREES.map((q) => q[3])]), set = { m: { setMatrixAt: (j, M) => G.setMatrixAt(j, M), instanceMatrix: {}, geometry: { attributes: {} } }, list: L }; this.sets.push(set); L.forEach((i, j) => { this.slot[i] = [[set, j]]; }); QUAY_TREES.forEach(([x, y, z, s], k) => G.setMatrixAt(L.length + k, this.M.makeRotationY(s % 63 / 10).setPosition(x, y + PROPS.tree.h[1], z))); }
    const gl = new GLTFLoader(); await Promise.all(Object.entries(SCAN).map(async ([t, [file, prim]]) => {
      if (!by[t]) return; const g = await gl.loadAsync(GLB[`../assets/props/${file}.glb`]), ms = []; g.scene.updateMatrixWorld(true); g.scene.traverse((o) => { if (o.isMesh) ms.push(o); }); const src = ms[prim], geo = src.geometry.clone();
      const f = new THREE.BufferGeometry(); f.setIndex(geo.index); for (const [n, k] of [['position', 3], ['normal', 3], ['uv', 2]]) { const a = geo.attributes[n]; if (!a) continue; const o = new Float32Array(a.count * k); for (let i = 0; i < a.count; i++) { o[i * k] = a.getX(i); o[i * k + 1] = a.getY(i); if (k > 2) o[i * k + 2] = a.getZ(i); } f.setAttribute(n, new THREE.BufferAttribute(o, k)); } f.applyMatrix4(src.matrixWorld);
      f.computeBoundingBox(); const b = f.boundingBox, h = PROPS[t].h; let sx = b.max.x - b.min.x, sz = b.max.z - b.min.z; if ((sx < sz) !== (h[0] < h[2]) && Math.abs(h[0] - h[2]) > 0.05) { f.rotateY(Math.PI / 2); f.computeBoundingBox(); sx = b.max.x - b.min.x; sz = b.max.z - b.min.z; } const c = b.getCenter(new THREE.Vector3()), S = [2 * h[0] / sx, 2 * h[1] / (b.max.y - b.min.y), 2 * h[2] / sz]; f.translate(-c.x, -c.y, -c.z); f.scale(...S); f.computeBoundingSphere();
      const mat = new THREE.MeshStandardMaterial(); const sm = src.material; for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) mat[k] = sm[k]; mat.roughness = 1; mat.metalness = sm.metalnessMap ? 1 : 0; mat.color.setScalar(1.35); if (t === 'barrel') mat.color.setRGB(1.5, 0.75, 0.6); if (mat.map) mat.map.anisotropy = 4; this.e.setup(mat, 'scan'); this.reg(t, this.add(t, f, mat, by[t]), by[t]);
    }));
    for (const s of this.sets) { s.list.forEach((i, j) => s.m.setMatrixAt(j, this.mat(i, 1))); s.m.instanceMatrix.needsUpdate = true; }
    for (const s of this.sets) if (s.m.isInstancedMesh) { const h = PROPS[this.city.props[s.list[0]].type].h; this.e.cull.add(s.m, { small: Math.max(...h) < 1.1, big: h[0] * h[1] * h[2] > 2 }); }
  }
  reg(t, set, list) { list.forEach((i, j) => { this.slot[i] = [[set, j]]; }); }
  mat(i, a) { const o = i * 7, A = this.prev, B = this.cur; this.p.set(A[o] + (B[o] - A[o]) * a, A[o + 1] + (B[o + 1] - A[o + 1]) * a, A[o + 2] + (B[o + 2] - A[o + 2]) * a); this.q.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]); this.q2.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]); this.q.slerp(this.q2, a); return this.M.compose(this.p, this.q, this.s); }
  tick(t, ids, xf, n, NC) {
    for (const i of this.last) if (this.stamp[i] !== t) { const o = i * 7; for (let k = 0; k < 7; k++) this.prev[o + k] = this.cur[o + k]; this.settle(i); }
    const now = []; for (let j = 0; j < n; j++) { const i = ids[j] - NC; if (i < 0 || i >= this.n) continue; const o = i * 7; for (let k = 0; k < 7; k++) { this.prev[o + k] = this.cur[o + k]; this.cur[o + k] = xf[j * 7 + k]; } this.stamp[i] = t; now.push(i); } this.last = now;
  }
  settle(i) { const M = this.mat(i, 1); for (const [s, j] of this.slot[i] || []) { s.m.setMatrixAt(j, M); s.m.instanceMatrix.needsUpdate = true; } }
  frame(a) { for (const i of this.last) { const M = this.mat(i, a); for (const [s, j] of this.slot[i] || []) { s.m.setMatrixAt(j, M); s.m.instanceMatrix.needsUpdate = true; } } }
  /** Crumple whichever vehicle is closest to an impact. */
  bash(x, y, z, k) { let best = -1, bd = 14; for (const i of this.last) { if (!PROPS[this.city.props[i].type].car) continue; const o = i * 7, d = (this.cur[o] - x) ** 2 + (this.cur[o + 1] - y) ** 2 + (this.cur[o + 2] - z) ** 2; if (d < bd) { bd = d; best = i; } } if (best >= 0) this.dent(best, k); }
  dent(i, k) { this.crush[i] = Math.min(1, this.crush[i] + k); if (this.fslot[i] >= 0) { this.fleet.crush(this.fslot[i], this.crush[i]); return; } for (const [s, j] of this.slot[i] || []) { const a = s.m.geometry.attributes.aI; if (a) { if (s.m.poke) s.m.poke(a, j, 3, this.crush[i]); else a.array[j * 4 + 3] = this.crush[i]; a.needsUpdate = true; } } }
  /** Burnt out: black paint, crumpled shell. Returns where it is, so flames can follow it. */
  char(i) { this.crush[i] = 1; if (this.fslot[i] >= 0) this.fleet.char(this.fslot[i]); const o = i * 7, c = this.cur; return () => [c[o], c[o + 1], c[o + 2]]; }
  reset() { for (let i = 0; i < this.n; i++) if (this.fslot[i] >= 0) this.fleet.clean(this.fslot[i]); this.cur.set(this.rest); this.prev.set(this.rest); this.last = []; this.stamp.fill(-1); this.crush.fill(0); for (let i = 0; i < this.n; i++) { this.settle(i); this.dent(i, 0); } }
}
