import * as THREE from 'three';
import { BASE_Y, MAP } from '../shared/defs.js';
import { shared } from './shared.js';
import { LIGHT, SPAN } from './lights.js';
const SH = ['uSun', 'uSunCol', 'uFogCol', 'uAmb', 'uShCl', 'uWind', 'uNight', 'tLamp', 'tGrid', 'uBeam', 'uTailK', 'uHeadP', 'uHeadD', 'uHeadK', 'uRain', 'uTime', 'tVN']; export const FALL_U = Object.fromEntries(SH.map((k) => [k, shared[k]]));
// Rain. Drops fall at a real speed and are seen from a moving car: what counts is their speed relative to the camera, so at a standstill they come
// down almost straight and at 150 km/h they fly at the windscreen from one point ahead. Every pixel looks through seven shells of drops around
// that direction; each shell has a real distance, so drops pass in front of and behind things, stay out of buildings, and light up under lamps.
const H2 = MAP.half.toFixed(1);
export const GROUND_Y = `float groundY( vec2 p ) { vec2 r = abs( mod( p + ${H2} + 37.0, 74.0 ) - 37.0 ); return min( r.x, r.y ) < 6.9 && max( abs( p.x ), abs( p.y ) ) < ${H2} + 7.0 ? 0.0 : ${BASE_Y.toFixed(3)}; }`;

/** Rings that spread from drops on standing water; gives the tilt of the surface. Needs h21 from NOISE. */
export const RIPPLE = `vec2 ripple( vec2 p, float t, float k ) { vec2 o = vec2( 0.0 ); for ( int i = 0; i < 3; i++ ) { float fi = float( i ), s = 0.26 + 0.12 * fi; vec2 q = p / s + fi * vec2( 5.3, 9.1 ), c = floor( q ), f = q - c - 0.5; float h = h21( c + fi * 31.0 ), u = t / ( 0.5 + 0.35 * h ) + h * 19.0, n = floor( u ), a = u - n; if ( h21( c + n * 0.73 + 3.0 ) > k ) continue; f -= ( vec2( h21( c + n * 1.31 ), h21( c + n * 2.17 + 7.0 ) ) - 0.5 ) * 0.34; float d = length( f ), e = d - a * 0.42, w = 0.05 + 0.035 * a; o += f / max( d, 1e-3 ) * ( e / w ) * exp( -1.5 * e * e / ( w * w ) ) * ( 1.0 - a ) * ( 1.0 - a ) * smoothstep( 0.5, 0.38, d ); } return o; }`;

export const FALL = `uniform vec3 uSun, uSunCol, uFogCol, uAmb; ${LIGHT.replace(/texture2D/g, 'texture')}
uniform sampler2D tC, tD, tRoof; uniform mat4 iP, iV; uniform vec3 eye, ax, ux, wx; uniform float ph, len, uRain, uTime, pxa, uFlash;
float h2( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
void main() { vec3 c = texture( tC, vUv ).rgb; float d = texture( tD, vUv ).r; vec4 q = iP * vec4( vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 ); vec3 v = q.xyz / q.w; float D = d >= 1.0 ? 1e4 : length( v ); vec3 rd = normalize( ( iV * vec4( normalize( v ), 0.0 ) ).xyz );
  { // sheets of rain drifting down the street
    float f = min( D, 260.0 ), s = 0.0; for ( int i = 1; i <= 3; i++ ) { vec3 p = eye + rd * ( 24.0 * float( i * i ) ); if ( 24.0 * float( i * i ) > f ) break; s += smoothstep( 0.42, 0.8, vn( vec2( p.x * 0.7 + p.z * 0.7, 0.0 ) * 0.05 + vec2( uTime * 0.5, uTime * 0.13 + float( i ) * 7.0 ) ) ) * 0.33; }
    c = mix( c, uFogCol * 1.05, s * uRain * 0.2 * smoothstep( 0.5, -0.05, rd.y ) ); }
  float co = dot( rd, ax ), si = sqrt( max( 1.0 - co * co, 1e-5 ) ), an = atan( dot( rd, ux ), dot( rd, wx ) ) / 6.2831853; float R = 1.05; vec3 lit = uFogCol * 1.35 + uAmb * 0.1 + uSunCol * 0.2 + uFlash * vec3( 1.6, 1.8, 2.4 );
  for ( int i = 0; i < 7; i++ ) { float s = R / si, along = R * co / si, fi = float( i ); if ( s < D && s < 120.0 ) {
      float w = 0.058 * sqrt( R ), n = floor( 6.2831853 * R / w ), x = an * n + fi * 0.37, col = floor( x ); col = mod( col, n ); float h = h2( vec2( col, fi * 3.1 + 1.0 ) ), Lc = len * ( 1.7 + 1.2 * h ) + 0.12, y = ( along - ph * ( 0.88 + 0.24 * h ) ) / Lc + h * 91.0, row = floor( y ), g = h2( vec2( col + 17.0 * fi, mod( row, 511.0 ) ) );
      if ( g < 0.35 + 0.6 * uRain ) { float jx = ( h2( vec2( row * 1.3 + fi, col ) ) - 0.5 ) * 0.7, dx = abs( fract( x ) - 0.5 - jx ) * w, px = s * pxa, tw = 0.0010 + 0.0011 * g, ww = max( tw, px * 0.6 ), a = smoothstep( ww + px * 0.45, max( 0.0, ww - px * 0.45 ), dx ) * tw / ww;
        float fy = fract( y ) * Lc / len, el = smoothstep( 0.0, 0.35, fy ) * smoothstep( 1.0, 0.45, fy ); a *= el * ( 0.2 + 1.3 * g * g );
        if ( a > 0.002 ) { vec3 p = eye + rd * s; float roof = texture( tRoof, p.xz / ${SPAN.toFixed(1)} + 0.5 ).r; if ( p.y > roof && p.y > 0.0 ) { vec3 L = lit; if ( uNight > 0.0 ) { for ( int k = 0; k < 4; k++ ) { vec4 M = lampAt( p.xz, k ); if ( M.w == 0.0 ) break; vec3 l = M.xyz - p; float d2 = dot( l, l ); L += lampTint( M.w ) * uNight * smoothstep( 0.1, 0.7, l.y * inversesqrt( d2 ) ) * 0.3 / ( 2.5 + d2 ); } } if ( uHeadK > 0.0 ) { float z, b = beamShape( p - uHeadP, z ); L += vec3( 1.0, 0.95, 0.86 ) * b * uHeadK * 1.1; }
            c = mix( c, L, min( 0.42, a * 0.36 * min( 1.0, 0.2 / len ) * smoothstep( 0.45, 1.3, s ) ) ); } } } } R *= 1.86; }
  o = vec4( c, 1.0 ); }`;

const V = () => new THREE.Vector3(), T1 = V(), T2 = V();
/** Where the drops come from as the camera sees it: their own fall minus the camera's movement, with gusts. */
export class Fall {
  constructor() { this.ax = V().set(0, -1, 0); this.ux = V().set(1, 0, 0); this.wx = V().set(0, 0, 1); this.cv = V(); this.last = V(); this.n = 0; this.t = 0; this.ph = 0; this.len = 0.17; }
  step(dt, cam) {
    const v = T1.subVectors(cam.position, this.last); this.last.copy(cam.position); if (dt <= 0) return; this.t += dt; v.divideScalar(dt); if (this.n++ < 2 || v.lengthSq() > 14400) v.copy(this.cv); this.cv.lerp(v, 1 - Math.exp(-dt * 8)); // a jump of the camera is not movement
    const g = Math.sin(this.t * 0.53) + 0.6 * Math.sin(this.t * 1.31 + 1), r = T2.set(2.2 + 1.3 * g, -8.6, 1.1 + 0.7 * g).sub(this.cv), s = Math.max(1, r.length()), a = this.ax.copy(r).divideScalar(s); this.ux.addScaledVector(a, -this.ux.dot(a)); if (this.ux.lengthSq() < 1e-4) this.ux.set(a.y, a.z, a.x).addScaledVector(a, -(a.y * a.x + a.z * a.y + a.x * a.z)); this.ux.normalize(); this.wx.crossVectors(a, this.ux); this.ph += s * dt; if (this.ph > 2e4) this.ph -= 2e4; this.len = 0.18 * Math.pow(s / 9, 0.62);
  }
}

/** Roof heights seen from above, so it stays dry indoors. */
export class Roofs {
  constructor(city) { this.city = city; const N = (this.N = 340); this.a = new Float32Array(N * N); this.tex = new THREE.DataTexture(this.a, N, N, THREE.RedFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.n = -1; }
  /** down: numbers of the buildings that are gone. */
  step(down) { const k = down ? down.size : 0; if (k === this.n) return; this.n = k; const N = this.N, A = this.a; A.fill(0); for (const b of this.city.buildings) { if (down?.has(b.id)) continue; const x0 = Math.round(b.x - b.W / 2 + SPAN / 2), x1 = Math.round(b.x + b.W / 2 + SPAN / 2), z0 = Math.round(b.z - b.D / 2 + SPAN / 2), z1 = Math.round(b.z + b.D / 2 + SPAN / 2); for (let z = Math.max(0, z0); z < Math.min(N, z1); z++) for (let x = Math.max(0, x0); x < Math.min(N, x1); x++) A[z * N + x] = Math.max(A[z * N + x], b.H); } this.tex.needsUpdate = true; }
}

/** Little crowns where drops land: on the road, on pavements, and on whatever of the player's car faces the sky. */
export class Splashes {
  constructor(engine, roofs) {
    this.e = engine; const n = 2600, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) a[i] = Math.random(); g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    this.u = { ...shared, tRoof: { value: roofs.tex }, uAt: { value: new THREE.Vector3() }, uFlash: { value: 0 }, uCarM: { value: new THREE.Matrix4() }, uOnCar: { value: 0 } };
    const VS = (own) => `uniform float uTime, uRain; uniform vec3 uAt; uniform mat4 uCarM; uniform float uOnCar; uniform highp sampler2D tRoof; attribute vec4 aR; ${own ? 'attribute vec3 aAt, aUp;' : ''} varying vec2 vU; varying float vF, vS; varying vec3 vP; ${GROUND_Y}
      float hh( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      void main() { float T = 0.16 + 0.12 * aR.w, t = uTime / T + aR.z * 57.0, cy = floor( t ); vF = fract( t ); vS = aR.w; vU = position.xy; ${own ? 'vec3 p = ( uCarM * vec4( aAt, 1.0 ) ).xyz; float ok = uOnCar * step( hh( vec2( cy, aR.x * 97.0 ) ), 0.55 * uRain );'
      : `vec2 h = vec2( hh( vec2( aR.x * 311.0, cy ) ), hh( vec2( aR.y * 177.0, cy + 3.0 ) ) ); float ra = 15.0 * sqrt( h.x ) + 0.6, an = h.y * 6.2831853; vec2 q = uAt.xz + ra * vec2( cos( an ), sin( an ) ); vec3 p = vec3( q.x, groundY( q ) + 0.004, q.y ); float ok = step( aR.x, uRain ) * step( texture2D( tRoof, q / ${SPAN.toFixed(1)} + 0.5 ).r, 0.5 ) * step( max( abs( q.x ), abs( q.y ) ), 168.0 );`}
        vP = p; vec4 m = viewMatrix * vec4( p, 1.0 ); float s = ( 0.020 + 0.034 * aR.w ) * ( 0.55 + 0.75 * vF ) * ${own ? '0.75' : '1.0'}; m.xy += vec2( position.x * s * 1.25, position.y * s * 1.7 * ( 1.0 - 0.45 * vF ) ); m.z += 0.03; gl_Position = ok > 0.5 ? projectionMatrix * m : vec4( 2.0, 2.0, 2.0, 1.0 ); }`;
    const FS = `uniform vec3 uSun, uSunCol, uFogCol, uAmb; uniform float uFlash; ${LIGHT} varying vec2 vU; varying float vF, vS; varying vec3 vP;
      void main() { vec2 u = vU; float y = u.y, a = 0.0; for ( int i = 0; i < 4; i++ ) { float h = fract( vS * 7.3 + float( i ) * 0.618 ), k = ( float( i ) - 1.5 ) * 0.5 + ( h - 0.5 ) * 0.5, tp = ( 0.25 + 0.7 * h ) * sin( 3.0 * min( 1.0, vF * 1.05 ) ), x = k * ( 0.35 + 1.1 * vF ); vec2 b = ( u - vec2( x, tp ) ) / vec2( 0.075, 0.11 ); a += exp( -dot( b, b ) ) + 0.35 * smoothstep( 0.07, 0.0, abs( u.x - x * ( 0.35 + 0.65 * y / max( tp, 0.05 ) ) ) ) * step( y, tp ); } a += smoothstep( 0.11, 0.0, abs( y - 0.05 ) ) * smoothstep( 0.35 + 0.65 * vF, 0.1, abs( u.x ) ) * 0.8; a = min( a, 1.0 ) * ( 1.0 - vF * vF ) * ( 0.35 + 0.65 * vS );
        vec3 L = uAmb * 0.3 + uFogCol * 0.9 + uFlash * vec3( 1.2, 1.4, 1.9 ) + lampLight( vP, vec3( 0.0, 1.0, 0.0 ), 0.6 ) * 0.9 + headLight( vP, vec3( 0.0, 1.0, 0.0 ) ) * 0.7; gl_FragColor = vec4( L, a * 0.34 ); }`;
    const M = (own) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.u, vertexShader: VS(own), fragmentShader: FS }); this.M = M; this.a = a; this.ground = new THREE.Mesh(g, M(false)); this.ground.frustumCulled = false; this.ground.renderOrder = 17; this.ground.visible = false; engine.scene.add(this.ground); this.own = null; this.id = null;
  }
  /** Pick places on the upper surfaces of the car now being driven. */
  car(sk) {
    if (this.id === sk) return; this.id = sk; if (this.own) { this.e.scene.remove(this.own); this.own.geometry.dispose(); } const P = [], I = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3(); sk.root.updateMatrixWorld(true); I.copy(sk.root.matrixWorld).invert();
    sk.root.traverse((o) => { if (!o.isMesh || !o.geometry.attributes.normal || !o.geometry.index) return; const a = o.geometry.attributes.position, b = o.geometry.attributes.normal, x = o.geometry.index.array, M = new THREE.Matrix4().multiplyMatrices(I, o.matrixWorld); const st = 3 * Math.max(1, Math.floor(x.length / 60000)); for (let i = 0; i + 2 < x.length; i += st) { n.fromBufferAttribute(b, x[i]).transformDirection(M); if (n.y < 0.62) continue; const w = [0, 1, 2].map((k) => v.fromBufferAttribute(a, x[i + k]).applyMatrix4(M).toArray()), ar = Math.abs((w[1][0] - w[0][0]) * (w[2][2] - w[0][2]) - (w[2][0] - w[0][0]) * (w[1][2] - w[0][2])); if (ar > 1e-5 && w[0][1] > 0.6) P.push([ar, w]); } });
    if (!P.length) { this.own = null; return; } let s = 0; for (const p of P) p[0] = s += p[0]; const N = 260, at = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const t = (i + Math.random()) / N * s; let lo = 0, hi = P.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (P[m][0] < t) lo = m + 1; else hi = m; } const [a, b, c] = P[lo][1]; let u = Math.random(), w = Math.random(); if (u + w > 1) { u = 1 - u; w = 1 - w; } for (let k = 0; k < 3; k++) at[i * 3 + k] = a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * w; }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', this.ground.geometry.attributes.position); g.index = this.ground.geometry.index; g.setAttribute('aR', new THREE.InstancedBufferAttribute(this.a.slice(0, N * 4), 4)); g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 3)); g.instanceCount = N; this.own = new THREE.Mesh(g, this.M(true)); this.own.frustumCulled = false; this.own.renderOrder = 17; this.own.visible = false; this.e.scene.add(this.own);
  }
  step(on, sk, root, cam, flash) { this.ground.visible = on; if (on && sk) this.car(sk); if (this.own) this.own.visible = on; if (!on) return; const f = cam.matrixWorld.elements; this.u.uAt.value.set(cam.position.x - f[8] * 9, 0, cam.position.z - f[10] * 9); this.u.uFlash.value = flash; this.u.uCarM.value.copy(root.matrixWorld); this.u.uOnCar.value = 1; }
}
