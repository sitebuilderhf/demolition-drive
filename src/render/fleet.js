import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import fleetURL from '../assets/fleet/fleet.bin?url';
import { NOISE, shared } from './engine.js';
import { REFLECT } from './reflect.js';
import { PROPS } from '../shared/defs.js';

// Real street paint is mostly white, black and grey, with a few colours that stand out.
const PAINT = [[[0.62, 0.62, 0.6], 16], [[0.012, 0.012, 0.014], 15], [[0.33, 0.34, 0.355], 13], [[0.12, 0.125, 0.135], 11], [[0.028, 0.03, 0.034], 5], [[0.3, 0.012, 0.01], 9], [[0.11, 0.008, 0.012], 4], [[0.01, 0.035, 0.13], 8], [[0.02, 0.12, 0.32], 6], [[0.012, 0.06, 0.05], 5], [[0.03, 0.07, 0.03], 2], [[0.33, 0.27, 0.18], 4], [[0.5, 0.17, 0.012], 3], [[0.55, 0.36, 0.02], 2], [[0.13, 0.25, 0.27], 3]];
const LOD = [24, 72];

/** Every parked and driving vehicle: 27 models, three detail levels each, in two draw calls. */
export class Fleet {
  constructor(engine) { this.e = engine; this.v = new THREE.Vector3(); this.c = new THREE.Vector4(); }
  async load() {
    const buf = await fetch(fleetURL).then((r) => r.arrayBuffer()), dv = new DataView(buf), hl = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))), base = 8 + hl, at = ([o, n]) => new Uint8Array(buf, base + o, n); this.H = H; await MeshoptDecoder.ready;
    const big = H.tex.filter((t) => t[2]), small = H.tex.filter((t) => !t[2]), R = this.e.renderer; let nb = 0, ns = 0; this.map = H.tex.map((t) => (t[2] ? 100 + nb++ : ns++));
    const arr = (S, n, srgb) => { const t = new THREE.DataArrayTexture(new Uint8Array(S * S * 4 * Math.max(1, n)), S, S, Math.max(1, n)); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; return t; };
    const A = arr(1024, big.length, true), B = arr(512, small.length, true), N = arr(512, H.tex.length, false), bm = (u8) => createImageBitmap(new Blob([u8], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    await Promise.all(H.tex.map(async ([a, b, g], i) => { const [p, q] = await Promise.all([bm(at(a)), bm(at(b))]), S = g ? 1024 : 512, px = (im, w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); im.close(); return x.getImageData(0, 0, w, h).data; }; const k = this.map[i]; (g ? A : B).image.data.set(px(p, S, S), (g ? k - 100 : k) * S * S * 4); const n = px(q, 512, 1024), o = N.image.data, off = i * 1048576; for (let j = 0; j < 262144; j++) { const s = j * 4, t = s + 1048576; o[off + s] = n[s]; o[off + s + 1] = n[s + 1]; o[off + s + 2] = n[t]; o[off + s + 3] = n[t + 1]; } }));
    for (const t of [A, B, N]) { t.needsUpdate = true; R.initTexture(t); }
    const T = new Float32Array(H.table.length * 8); H.table.forEach(([l, kind, r, m, cr, cg, cb], i) => T.set([l < 0 ? -1 : this.map[l], kind, r, m, cr, cg, cb, l], i * 8)); const tab = new THREE.DataTexture(T, 2, H.table.length, THREE.RGBAFormat, THREE.FloatType); tab.needsUpdate = true; this.u = { tBig: { value: A }, tSm: { value: B }, tNr: { value: N }, tTab: { value: tab } };
    const dec = (p, first) => { if (!p.i) return null; const V = new Uint8Array(p.n * 16), I = new Uint8Array(p.i * 4); MeshoptDecoder.decodeVertexBuffer(V, p.n, 16, at(p.v)); MeshoptDecoder.decodeIndexBuffer(I, p.i, 4, at(p.x)); const d = new DataView(V.buffer), P = new Float32Array(p.n * 3), Q = new Int8Array(p.n * 4), U = new Float32Array(p.n * 2), X = new Uint16Array(p.n * 2); for (let i = 0; i < p.n; i++) { const o = i * 16; for (let k = 0; k < 3; k++) { P[i * 3 + k] = d.getInt16(o + k * 2, true) / 32767 * 7; Q[i * 4 + k] = d.getInt8(o + 8 + k); } U[i * 2] = d.getInt16(o + 12, true) / 32767 * 8; U[i * 2 + 1] = d.getInt16(o + 14, true) / 32767 * 8; X[i * 2] = V[o + 6] + first; X[i * 2 + 1] = V[o + 7]; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Q, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('aux', new THREE.BufferAttribute(X, 2)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I.buffer), 1)); return g; };
    this.geo = H.cars.map((c) => c.lods.map((l) => l.map((p) => dec(p, c.first)))); return this;
  }
  material(glass) {
    const m = glass ? new THREE.MeshPhysicalMaterial({ roughness: 0.03, transparent: true, premultipliedAlpha: true, depthWrite: false }) : new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.035 });
    return this.e.setup(m, 'fleet' + (glass ? 'g' : ''), (s) => {
      Object.assign(s.uniforms, this.u, REFLECT.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aux; uniform highp sampler2D tTab; flat varying vec4 vT0; flat varying vec3 vT1; varying vec3 vL; varying vec2 vUvF; varying float vAo; flat varying vec4 vPaint; ${NOISE}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vT0 = texelFetch( tTab, ivec2( 0, int( aux.x + 0.5 ) ), 0 ); vT1 = texelFetch( tTab, ivec2( 1, int( aux.x + 0.5 ) ), 0 ).rgb; vL = position; vUvF = uv; vAo = aux.y / 255.0; vPaint = getBatchingColor( getIndirectIndex( gl_DrawID ) );
        float cr = vPaint.a; if ( cr > 0.0 ) { vec3 q = position * 1.4 + vPaint.rgb * 40.0, q2 = position * 5.2 + 9.0; vec3 d = vec3( vn( q.yz ), vn( q.zx + 7.0 ), vn( q.xy + 13.0 ) ) - 0.5, e = vec3( vn( q2.yz ), vn( q2.zx ), vn( q2.xy ) ) - 0.5; float up = smoothstep( -0.5, 0.1, position.y ); transformed += ( d * vec3( 0.36, 0.28, 0.44 ) + e * 0.17 ) * cr * ( 0.25 + 0.75 * up ); transformed.y -= 0.16 * cr * smoothstep( 0.1, 0.7, position.y ); transformed.z *= 1.0 - 0.07 * cr; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nflat varying vec4 vT0; flat varying vec3 vT1; varying vec3 vL; varying vec2 vUvF; varying float vAo; flat varying vec4 vPaint; uniform highp sampler2DArray tBig, tSm, tNr; ${NOISE}`).replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${REFLECT.glsl}`)
        .replace('#include <color_fragment>', `float kd = floor( vT0.y + 0.5 ), cr = vPaint.a; vec4 nr = vec4( 0.5, 0.5, 1.0, 1.0 ); vec3 alb = vT1; vec2 gx = dFdx( vUvF ), gy = dFdy( vUvF );
          if ( vT0.x > -0.5 ) { alb *= vT0.x > 99.5 ? textureGrad( tBig, vec3( vUvF, vT0.x - 100.0 ), gx, gy ).rgb : textureGrad( tSm, vec3( vUvF, vT0.x ), gx, gy ).rgb; }
          bool paint = kd == 1.0 || kd == 4.0; if ( kd == 1.0 ) alb = vPaint.rgb; if ( kd == 2.0 ) alb = vec3( 0.01, 0.013, 0.014 );
          float low = smoothstep( 0.25, -0.62, vL.y ), grime = smoothstep( 0.32, 0.8, fbm( vL.xz * 2.3 + vL.y * 1.7 + vPaint.rg * 50.0 ) ) * low * 0.42 + 0.34 * cr * smoothstep( 0.35, 0.65, fbm( vL.zy * 5.0 + vL.x * 3.0 ) ); if ( kd == 3.0 || kd == 2.0 ) grime *= 0.4;
          diffuseColor.rgb = mix( alb, vec3( 0.2, 0.18, 0.155 ), grime ); if ( paint ) { float sc = smoothstep( 0.15, 0.6, cr * ( 0.3 + vn( vL.yz * vec2( 55.0, 5.0 ) + vL.x * 9.0 ) ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.165, 0.17 ), sc * 0.7 ); }`)
        .replace('#include <normal_fragment_maps>', `if ( vT0.x > -0.5 && kd != 3.0 ) { nr = textureGrad( tNr, vec3( vUvF, vT0W ), gx, gy ); vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition ), q1p = cross( q1, normal ), q0p = cross( normal, q0 ), Tn = q1p * gx.x + q0p * gy.x, Bn = q1p * gx.y + q0p * gy.y; float dt = max( dot( Tn, Tn ), dot( Bn, Bn ) ), sl = dt == 0.0 ? 0.0 : inversesqrt( dt ); vec3 mn = vec3( nr.xy * 2.0 - 1.0, 0.0 ); mn.z = sqrt( max( 0.05, 1.0 - dot( mn.xy, mn.xy ) ) ); mn.y = -mn.y; normal = normalize( mat3( Tn * sl, Bn * sl, normal ) * mn ); }
          if ( cr > 0.02 ) normal = normalize( mix( normal, normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) ), min( 0.75, cr * 1.6 ) ) );
          roughnessFactor = clamp( mix( vT0.z * nr.b, 0.9, grime ), 0.03, 1.0 ); metalnessFactor = vT0.w * nr.a * ( 1.0 - grime ); float fl = 0.0; if ( kd == 1.0 ) { roughnessFactor = mix( 0.42, 0.9, grime ); metalnessFactor = 0.35 * ( 1.0 - grime ); vec3 fp = floor( vL * 700.0 ); fl = ( fract( sin( dot( fp, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ) - 0.5 ) * smoothstep( 3.4, 1.4, length( vViewPosition ) ); normal = normalize( normal + 0.03 * fl ); } if ( kd == 4.0 ) roughnessFactor = mix( max( 0.3, roughnessFactor ), 0.9, grime );`)
        .replace('#include <clearcoat_normal_fragment_begin>', '#ifdef USE_CLEARCOAT\nvec3 clearcoatNormal = normal;\n#endif').replace('#include <clearcoat_normal_fragment_maps>', '')
        .replace('#include <emissivemap_fragment>', 'if ( kd == 3.0 && cr < 0.35 ) totalEmissiveRadiance += alb * alb * ( 0.5 + 9.0 * uNight );')
        .replace('#include <aomap_fragment>', `float aoI = mix( 1.0, paint ? smoothstep( 0.0, 0.72, vAo ) : vAo, 0.95 ); reflectedLight.indirectDiffuse *= paint ? aoI : aoI * aoI; reflectedLight.indirectSpecular *= smoothstep( 0.0, 0.75, aoI );\n#ifdef USE_CLEARCOAT\nclearcoatSpecularIndirect *= smoothstep( 0.05, 0.7, aoI );\n#endif`);
      s.fragmentShader = s.fragmentShader.replace(/vT0W/g, 'vLay').replace('flat varying vec3 vT1;', 'flat varying vec3 vT1; flat varying float vLay;'); s.vertexShader = s.vertexShader.replace('flat varying vec3 vT1;', 'flat varying vec3 vT1; flat varying float vLay;').replace('vL = position;', 'vL = position; vLay = texelFetch( tTab, ivec2( 1, int( aux.x + 0.5 ) ), 0 ).a;');
      if (glass) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', REFLECT.maps).replace('#include <opaque_fragment>', `float fr = 0.045 + 0.955 * pow( 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ), 5.0 ), ck = smoothstep( 0.12, 0.3, cr ) * step( 0.8, max( vn( vL.xz * 34.0 ), vn( vL.yx * 37.0 ) ) ); gl_FragColor = vec4( ( reflectedLight.indirectSpecular + reflectedLight.directSpecular ) * 1.25 + ck * 0.3 + grime * 0.05, clamp( 0.46 + fr * 0.54 + ck * 0.5 + grime * 0.5, 0.0, 0.97 ) );`).replace('#include <premultiplied_alpha_fragment>', '');
      else s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\nmaterial.clearcoat = ( paint ? 1.0 : kd == 3.0 ? 0.9 : kd == 2.0 ? 1.0 : 0.0 ) * ( 1.0 - min( 1.0, grime * 1.6 ) );`).replace('#include <lights_fragment_maps>', REFLECT.maps);
    });
  }
  /** list: [{ type, index }] ; one row per vehicle in the city. */
  build(list, r) {
    const by = {}; this.H.cars.forEach((c, i) => (by[c.type] ||= []).push(i)); const roll = (a, w) => { let t = r() * a.reduce((s, x) => s + w(x), 0); for (const x of a) { t -= w(x); if (t <= 0) return x; } return a[0]; };
    this.list = list; const n = list.length; let v = [0, 0], ix = [0, 0]; for (const c of this.geo) for (const l of c) l.forEach((g, k) => { if (g) { v[k] += g.attributes.position.count; ix[k] += g.index.count; } });
    const mk = (k) => { const m = new THREE.BatchedMesh(n, v[k], ix[k], this.material(k === 1)); m.frustumCulled = false; m.castShadow = k === 0; m.receiveShadow = true; m.sortObjects = false; if (k) m.renderOrder = 11; this.e.scene.add(m); return m; }; this.m = [mk(0), mk(1)];
    this.gid = this.geo.map((c) => c.map((l) => l.map((g, k) => (g ? this.m[k].addGeometry(g) : -1)))); this.geo = null;
    this.car = list.map(({ type }, j) => { const c = roll(by[type], (i) => this.H.cars[i].w), col = roll(PAINT, (p) => p[1])[0], id = [this.m[0].addInstance(this.gid[c][2][0]), this.m[1].addInstance(this.gid[c][0][1] < 0 ? 0 : this.gid[c][0][1])]; const o = { c, col, id, h: PROPS[type].h, lod: 2, x: 0, y: 0, z: 0, crush: 0 }; this.m[1].setVisibleAt(id[1], false); return o; }); this.car.forEach((o, j) => this.crush(j, 0)); return this;
  }
  char(j) { const o = this.car[j]; o.was ||= o.col; o.col = [0.016, 0.014, 0.013]; this.crush(j, 1); }
  clean(j) { const o = this.car[j]; if (o.was) { o.col = o.was; o.was = null; } this.crush(j, 0); }
  crush(j, k) { const o = this.car[j]; o.crush = k; this.c.set(o.col[0], o.col[1], o.col[2], k); for (let a = 0; a < 2; a++) this.m[a].setColorAt(o.id[a], this.c); }
  setMatrixAt(j, M) { const o = this.car[j], e = M.elements; o.x = e[12]; o.y = e[13]; o.z = e[14]; (o.m ||= new Float32Array(16)).set(e); this.m[0].setMatrixAt(o.id[0], M); this.m[1].setMatrixAt(o.id[1], M); }
  /** The vehicles nearest the camera, as world-to-ground matrices, for the shadow under each one. */
  near(cam, M, H, k, max) {
    const p = cam.position, f = this.fw ||= new THREE.Vector3(); cam.getWorldDirection(f); const L = []; for (const o of this.car) { if (!o.m) continue; const x = o.x - p.x, z = o.z - p.z, y = o.y - p.y, d = x * x + y * y + z * z; if (d < 8100 && (x * f.x + y * f.y + z * f.z > -4)) { o.d = d; L.push(o); } }
    L.sort((a, b) => a.d - b.d); for (const o of L) { if (k >= max) break; const m = o.m, q = M[k].elements, h = o.h; for (let c = 0; c < 3; c++) { q[c * 4] = m[c]; q[c * 4 + 1] = m[4 + c]; q[c * 4 + 2] = m[8 + c]; q[c * 4 + 3] = 0; } q[12] = -(m[0] * o.x + m[1] * o.y + m[2] * o.z); q[13] = -(m[4] * o.x + m[5] * o.y + m[6] * o.z) + h[1]; q[14] = -(m[8] * o.x + m[9] * o.y + m[10] * o.z); q[15] = 1; H[k++].set(h[0] - 0.06, h[2] - 0.12, h[2] * 0.62, 0); } return k;
  }
  /** Pick a detail level for each vehicle from how far away it is. */
  frame(cam) { const p = cam.position, z = 62 / Math.max(30, cam.fov); for (const o of this.car) { const d = Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) / z, l = d < LOD[0] + (o.lod === 0 ? 2 : 0) ? 0 : d < LOD[1] + (o.lod <= 1 ? 4 : 0) ? 1 : 2; if (l === o.lod) continue; o.lod = l; const g = this.gid[o.c][l]; this.m[0].setGeometryIdAt(o.id[0], g[0]); if (g[1] >= 0) this.m[1].setGeometryIdAt(o.id[1], g[1]); this.m[1].setVisibleAt(o.id[1], g[1] >= 0); } }
}
