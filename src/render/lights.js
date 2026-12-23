import * as THREE from 'three';
import { PROPS } from '../shared/defs.js';
import { shared, NOISE } from './shared.js';
// Light after dark. Every lit material asks the same few questions here: which four street lamps are nearest to this point (a small table, one
// row per 4 m of the city), which lamps a mirror ray from this point would find, what the headlights reach, and how red the road is behind the car.
export const SPAN = 340, CELL = 4, GN = SPAN / CELL, RAYS = 64, FAN = 0.95; // FAN: tangent of half the headlight fan

export const LIGHT = `${NOISE}uniform float uShCl, uWind, uNight; uniform sampler2D tLamp; uniform highp sampler2D tGrid; uniform vec3 uHeadP, uHeadD; uniform float uHeadK, uTailK; uniform vec4 uBeam[ ${RAYS / 4} ];
float cloudShade( vec3 w ) { if ( uShCl <= 0.0 ) return 1.0; vec2 p = ( ( w.xz - uSun.xz / max( uSun.y, 0.2 ) * w.y ) * 0.0062 + vec2( uWind, uWind * 0.45 ) ) * 16.0, i = floor( p ), f = p - i; vec4 g = texelFetch( tVN, ( ivec2( i ) & 255 ) + ivec2( 0, 256 ), 0 ); vec2 m = mix( g.xz, g.yw, f.x ); return 1.0 - 0.62 * uShCl * smoothstep( 0.25, 0.75, mix( m.x, m.y, f.y ) ); }
vec3 lampTint( float w ) { return w > 0.0 ? vec3( 1.0, 0.75, 0.47 ) * w : vec3( 0.84, 0.94, 1.0 ) * -w; }
vec4 lampAt( vec2 p, int i ) { ivec2 c = ivec2( clamp( floor( ( p + ${(SPAN / 2).toFixed(1)} ) / ${CELL.toFixed(1)} ), 0.0, ${(GN - 1).toFixed(1)} ) ); return texelFetch( tGrid, ivec2( c.x * 4 + i, c.y ), 0 ); }
vec3 lampLight( vec3 w, vec3 n, float wrap ) { // light from the lamps overhead and out of the shop fronts
  if ( uNight <= 0.0 || w.y > 12.0 ) return vec3( 0.0 ); vec3 o = texture2D( tLamp, w.xz / ${SPAN.toFixed(1)} + 0.5 ).rgb * smoothstep( 5.5, 2.2, w.y ) * ( 0.35 + 0.65 * max( n.y, 0.0 ) );
  for ( int i = 0; i < 4; i++ ) { vec4 L = lampAt( w.xz, i ); if ( L.w == 0.0 ) break; vec3 l = L.xyz - w; float d2 = dot( l, l ), f = 1.0 - d2 / 440.0; if ( f <= 0.0 ) break; l *= inversesqrt( d2 ); if ( l.y < 0.4 ) continue; o += lampTint( L.w ) * max( ( dot( n, l ) + wrap ) / ( 1.0 + wrap ), 0.0 ) * smoothstep( 0.4, 0.88, l.y ) * f * f / max( d2, 3.0 ); }
  return o * uNight; }
vec3 glint( vec3 l, vec3 n, vec3 v, float a, vec3 f0 ) { // highlight of a small lamp; l is not normalised
  float d = length( l ); l /= d; float nl = dot( n, l ); if ( nl <= 0.0 ) return vec3( 0.0 ); a = min( 1.0, a + 0.16 / d ); vec3 h = normalize( l + v ); float nh = max( dot( n, h ), 0.0 ), nv = max( dot( n, v ), 0.03 ), q = nh * nh * ( a * a - 1.0 ) + 1.0;
  return ( f0 + ( 1.0 - f0 ) * pow( 1.0 - max( dot( v, h ), 0.0 ), 5.0 ) ) * min( a * a / ( q * q ) * 0.5 / mix( 2.0 * nl * nv, nl + nv, a ) * nl / ( d * d ), 40.0 ); }
vec3 lampGloss( vec3 w, vec3 n, vec3 v, float rough, vec3 f0 ) { // street lamps mirrored in paint and wet asphalt: look where the mirror ray crosses lamp height
  if ( uNight <= 0.0 || w.y > 12.0 ) return vec3( 0.0 ); vec3 r = reflect( -v, n ), o = vec3( 0.0 ); if ( r.y < 0.0 ) return o; vec2 q = r.xz * ( 7.0 - w.y ) / max( r.y, 0.08 ); q *= min( 1.0, 80.0 / max( length( q ), 0.01 ) ) * ( 1.0 - 0.75 * rough * rough );
  for ( int i = 0; i < 4; i++ ) { vec4 L = lampAt( w.xz + q, i ); if ( L.w == 0.0 ) break; vec3 l = L.xyz - w; vec2 e = L.xz - w.xz - q; float ed = dot( e, e ); if ( ed > 262.0 ) break; if ( l.y > 0.0 ) o += lampTint( L.w ) * glint( l, n, v, rough * rough, f0 ) * smoothstep( 0.0, 0.12, l.y * inversesqrt( dot( l, l ) ) ) * smoothstep( 262.0, 50.0, ed ); }
  return o * uNight; }
float beamEnd( float t ) { float x = clamp( ( t / ${FAN.toFixed(2)} * 0.5 + 0.5 ) * ${RAYS.toFixed(1)} - 0.5, 0.0, ${(RAYS - 1).toFixed(1)} ); int i = int( x ), j = min( i + 1, ${RAYS - 1} ); return mix( uBeam[ i >> 2 ][ i & 3 ], uBeam[ j >> 2 ][ j & 3 ], fract( x ) ); }
float beamShape( vec3 l, out float z ) { // l: from the lamps to the point. Two lobes that join, level cut-off, and nothing behind whatever stands in the way
  z = dot( l, uHeadD ); if ( z < 0.6 || z > 90.0 ) return 0.0; vec2 s = normalize( uHeadD.xz ); float x = l.x * -s.y + l.z * s.x, e = ( l.y - uHeadD.y * z ) / z; if ( abs( x ) > 1.5 + 0.6 * z || e > 0.7 ) return 0.0; float wd = 0.42 + 0.3 * z, q = ( abs( x ) - 0.72 * smoothstep( 7.0, 1.5, z ) ) / wd, end = z - beamEnd( x / z ); if ( end > 0.9 ) return 0.0;
  float hq = x / ( 0.5 + 0.11 * z ), hot = exp( -hq * hq ); return ( exp( -q * q * 1.5 ) + 0.9 * hot * smoothstep( 6.0, 16.0, z ) ) * smoothstep( 0.6, 5.5, z ) / ( 1.0 + pow( z / 25.0, 2.4 ) ) * mix( 0.09 * smoothstep( 0.7, 0.25, e ), 1.0, smoothstep( 0.022, -0.012, e ) ) * smoothstep( 0.9, -0.3, end ); }
vec3 beamLight( vec3 w, vec3 n ) { // what the headlights throw
  vec3 o = vec3( 0.0 ); if ( uHeadK > 0.0 ) { vec3 l = w - uHeadP; float z, b = beamShape( l, z ); if ( b > 0.0 ) o = vec3( 1.0, 0.95, 0.85 ) * b * uHeadK * 3.6 * ( 0.42 * max( n.y, 0.0 ) + 1.15 * max( 0.0, -dot( n, normalize( l ) ) ) ); }
  return o; }
vec3 headLight( vec3 w, vec3 n ) {
  vec3 o = beamLight( w, n );
  if ( uTailK > 0.0 ) { vec3 l = w - uHeadP + uHeadD * 4.35; float z = -dot( l, uHeadD ); if ( z > -0.6 && z < 12.0 ) { vec2 s = normalize( uHeadD.xz ); float x = l.x * -s.y + l.z * s.x, q = ( abs( x ) - 0.5 ) / ( 0.75 + 0.42 * z ); o += vec3( 1.0, 0.035, 0.016 ) * uTailK * exp( -q * q ) * smoothstep( -0.6, 0.5, z ) / ( 1.0 + z * z * 0.24 ) * smoothstep( 1.1, 0.15, l.y / ( z + 0.9 ) ) * ( 0.4 * max( n.y, 0.0 ) + 0.9 * max( 0.0, -dot( n, normalize( l ) ) ) + 0.05 ); } }
  return o; }
`;

/** The table of lamps: for each cell the four nearest that are still standing; negative strength marks white light. */
export class LampTable {
  constructor(lamps) { this.L = lamps; this.a = new Uint16Array(GN * 4 * GN * 4); this.tex = new THREE.DataTexture(this.a, GN * 4, GN, THREE.RGBAFormat, THREE.HalfFloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.fill(); }
  fill() {
    const A = this.a, H = THREE.DataUtils.toHalfFloat, on = this.L.filter((l) => l.on), R2 = 19 * 19; A.fill(0); for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const x = (i + 0.5) * CELL - SPAN / 2, z = (j + 0.5) * CELL - SPAN / 2, B = []; for (const l of on) { const d = (l.x - x) ** 2 + (l.z - z) ** 2; if (d < R2) B.push([d, l]); } B.sort((a, b) => a[0] - b[0]); for (let k = 0; k < 4 && k < B.length; k++) { const l = B[k][1]; A.set([H(l.x), H(l.y), H(l.z), H(l.I)], ((j * GN * 4) + i * 4 + k) * 4); } } this.tex.needsUpdate = true;
  }
}

/** How far each headlight ray gets before a wall or a vehicle stops it, so parked cars throw shadows down the road. */
export class Beam {
  constructor(city) { this.city = city; this.v = Array.from({ length: RAYS / 4 }, () => new THREE.Vector4(99, 99, 99, 99)); this.d = new Float32Array(RAYS); this.box = []; this.car = []; city.props.forEach((p, i) => { const D = PROPS[p.type]; if (D.car || p.type === 'container') this.car.push([i, D.h]); else if (p.type === 'tree') this.car.push([i, [0.3, 3, 0.3]]); else if (['barrel', 'crate', 'bin'].includes(p.type)) this.car.push([i, D.h]); }); }
  /** cur: where every prop is now (7 numbers each); down: numbers of the buildings that are gone. */
  step(px, pz, py, dx, dz, cur, down) {
    const k = 1 / (Math.hypot(dx, dz) || 1), fx = dx * k, fz = dz * k, rx = -fz, rz = fx, N = this.box; N.length = 0;
    for (const b of this.city.buildings) { if (down?.has(b.id)) continue; const x = b.x - px, z = b.z - pz, r = Math.hypot(b.W, b.D) / 2; if (Math.abs(x) > 85 + r || Math.abs(z) > 85 + r || x * fx + z * fz < -r) continue; N.push(x, z, 1, 0, b.W / 2, b.D / 2); }
    for (const [i, h] of this.car) { const o = i * 7, x = cur[o] - px, z = cur[o + 2] - pz; if (Math.abs(x) > 80 || Math.abs(z) > 80 || x * fx + z * fz < -3) continue; const y = cur[o + 1]; if (y + h[1] < py - 0.05 || y - h[1] > py) continue; const a = cur[o + 4], w = cur[o + 6], c = 1 - 2 * a * a, s = 2 * a * w; N.push(x, z, c, s, h[0], h[2]); } // c, s: which way its nose points
    for (let r = 0; r < RAYS; r++) { const t = ((r + 0.5) / RAYS * 2 - 1) * FAN, ux = fx + rx * t, uz = fz + rz * t; let best = 99; for (let i = 0; i < N.length; i += 6) { const x = N[i], z = N[i + 1], c = N[i + 2], s = N[i + 3], ox = -(x * c - z * s), oz = -(x * s + z * c), vx = ux * c - uz * s, vz = ux * s + uz * c, a = N[i + 4], b = N[i + 5]; let t0 = 0, t1 = best; if (Math.abs(vx) < 1e-6) { if (Math.abs(ox) > a) continue; } else { const p = (-a - ox) / vx, q = (a - ox) / vx; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); } if (Math.abs(vz) < 1e-6) { if (Math.abs(oz) > b) continue; } else { const p = (-b - oz) / vz, q = (b - oz) / vz; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); } if (t0 < t1 && t0 > 0.05) best = t0; } this.d[r] = best; }
    const D = this.d; for (let r = 0; r < RAYS; r++) this.v[r >> 2].setComponent(r & 3, D[r]);
  }
}

const onRoad = (a) => { const q = Math.abs((((a + 148 + 37) % 74) + 74) % 74 - 37); return q < 5; };
/** Lamps of vehicles: a star at each lens that is turned towards the eye, and what they throw on the road. The player's car and everything standing in a lane. */
export class CarLamps {
  constructor(engine, fleet) {
    this.e = engine; this.F = fleet; this.cars = fleet ? fleet.car.filter((o) => o.m && (onRoad(o.x) || onRoad(o.z)) && Math.max(Math.abs(o.x), Math.abs(o.z)) < 156) : []; for (const o of this.cars) { o.lane = true; fleet.light(o, true); }
    const n = (this.n = (this.cars.length + 1) * 4), quad = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(quad, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.P = new Float32Array(n * 4); this.D = new Float32Array(n * 4); const at = (a) => new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', (this.aP = at(this.P))); g.setAttribute('aD', (this.aD = at(this.D))); g.instanceCount = n;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared, vertexShader: `uniform float uHaze; attribute vec4 aP, aD; varying vec2 vU; varying float vK, vR; void main() { vU = position.xy; vec3 v = cameraPosition - aP.xyz; float d = length( v ); vR = step( aD.w, 0.0 ); vK = aP.w * pow( max( dot( v / d, aD.xyz ), 0.0 ), vR > 0.5 ? 1.0 : 2.5 ) / ( 1.0 + 0.0009 * d * d ); vec4 q = viewMatrix * vec4( aP.xyz, 1.0 ); q.xy += position.xy * ( vR > 0.5 ? 0.42 : 0.9 ) * ( 1.0 + 0.022 * d ) * ( 0.8 + 0.06 * min( uHaze, 8.0 ) ); q.z += 0.25; gl_Position = vK > 0.002 ? projectionMatrix * q : vec4( 2.0, 2.0, 2.0, 1.0 ); }`,
      fragmentShader: 'varying vec2 vU; varying float vK, vR; void main() { float r = length( vU ), a = max( 0.0, 1.0 - r ), ray = pow( max( 0.0, 1.0 - abs( vU.y ) * 14.0 ), 2.0 ) * pow( max( 0.0, 1.0 - abs( vU.x ) ), 2.0 ); vec3 c = vR > 0.5 ? vec3( 1.0, 0.05, 0.02 ) * ( a * a * a * 0.8 + pow( a, 14.0 ) * 3.0 ) : vec3( 1.0, 0.93, 0.8 ) * ( pow( a, 4.0 ) * 0.7 + pow( a, 26.0 ) * 26.0 + ray * 0.25 ); gl_FragColor = vec4( c * vK, 1.0 ); }' });
    this.star = new THREE.Mesh(g, m); this.star.frustumCulled = false; this.star.renderOrder = 16; engine.scene.add(this.star);
    if (this.cars.length) { // light on the road in front of and behind vehicles that wait in the lanes
      const k = this.cars.length, h = new THREE.InstancedBufferGeometry(); h.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); h.setIndex([0, 2, 1, 0, 3, 2]); this.R = new Float32Array(k * 4); h.setAttribute('aR', (this.aR = at(this.R))); this.L = new Float32Array(k); h.setAttribute('aL', (this.aL = new THREE.InstancedBufferAttribute(this.L, 1).setUsage(THREE.DynamicDrawUsage))); h.instanceCount = k;
      const q = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: THREE.AdditiveBlending, uniforms: shared, vertexShader: 'attribute vec4 aR; attribute float aL; varying vec2 vU; varying float vK, vL; void main() { vec2 p = position.xz * vec2( 6.5, 15.0 ) + vec2( 0.0, 9.0 ); vU = p; vL = aL; vK = aR.w; vec3 w = vec3( aR.x + p.x * cos( aR.z ) + p.y * sin( aR.z ), 0.03, aR.y - p.x * sin( aR.z ) + p.y * cos( aR.z ) ); gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 ); }',
        fragmentShader: 'varying vec2 vU; varying float vK, vL; void main() { float z = max( 0.0, abs( vU.y ) - vL ), x = abs( vU.x ), e = smoothstep( 6.5, 4.5, x ); vec3 c; if ( vU.y > 0.0 ) { float q = ( x - 0.6 * smoothstep( 7.0, 1.0, z ) ) / ( 0.5 + 0.24 * z ); c = vec3( 1.0, 0.94, 0.82 ) * 0.13 * exp( -q * q * 1.4 ) * smoothstep( 0.2, 4.0, z ) * smoothstep( 22.0, 9.0, z ); } else { float q = ( x - 0.45 ) / ( 0.7 + 0.4 * z ); c = vec3( 1.0, 0.03, 0.012 ) * 0.07 * exp( -q * q ) * smoothstep( 0.0, 0.6, z ) / ( 1.0 + z * z * 0.35 ); } gl_FragColor = vec4( c * e * vK, 1.0 ); }' });
      this.pool = new THREE.Mesh(h, q); this.pool.frustumCulled = false; this.pool.renderOrder = 3; engine.scene.add(this.pool); }
    this.v = new THREE.Vector3(); this.f = new THREE.Vector3();
  }
  put(i, x, y, z, k, dx, dy, dz, front) { this.P.set([x, y, z, k], i * 4); this.D.set([dx, dy, dz, front ? 1 : -1], i * 4); }
  /** root: the player's car; head, tail: how bright its lamps are; night: how bright everyone else's are. */
  step(root, eye, head, tail, night) {
    this.star.visible = head + tail + night > 0.01; if (this.pool) this.pool.visible = night > 0.05; if (!this.star.visible) return; root.updateWorldMatrix(false, false); const E = root.matrixWorld.elements; let i = 0;
    for (const s of [1, -1]) for (const q of [1, -1]) { const l = s > 0 ? eye[0] : eye[1], x = l[0] * q, y = l[1], z = l[2]; this.put(i++, E[12] + E[0] * x + E[4] * y + E[8] * z, E[13] + E[1] * x + E[5] * y + E[9] * z, E[14] + E[2] * x + E[6] * y + E[10] * z, s > 0 ? head : tail, E[8] * s, E[9] * s, E[10] * s, s > 0); }
    for (const [j, o] of this.cars.entries()) { const m = o.m, h = o.h, ok = o.crush < 0.3 && m[5] > 0.5 ? night : 0; if ((ok > 0) !== !!o.glow) this.F.light(o, ok > 0); for (const s of [1, -1]) for (const q of [1, -1]) { const l = s > 0 ? o.eye[0] : o.eye[1], x = l[0] * q, y = l[1], z = l[2]; this.put(i++, m[12] + m[0] * x + m[4] * y + m[8] * z, m[13] + m[1] * x + m[5] * y + m[9] * z, m[14] + m[2] * x + m[6] * y + m[10] * z, ok * (s > 0 ? 0.55 : 0.5), m[8] * s, m[9] * s, m[10] * s, s > 0); } this.R.set([o.x, o.z, Math.atan2(m[8], m[10]), ok * (Math.abs(o.y - h[1]) < 0.5 ? 1 : 0)], j * 4); this.L[j] = h[2]; }
    this.aP.needsUpdate = this.aD.needsUpdate = true; if (this.pool) this.aR.needsUpdate = this.aL.needsUpdate = true;
  }
}

/** Light that hangs in damp air: a cone under every street lamp and the beams in front of the car. Drawn with the smoke, at half size. */
export class LitAir {
  constructor(glow) {
    const U = (this.u = { ...shared, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uInvP: { value: null }, uCamM: { value: null } }), head = `uniform sampler2D tDepth; uniform vec2 uRes; uniform mat4 uInvP, uCamM; uniform float uHaze, uRain; uniform vec3 uSun; float ign() { return fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ); }
      vec3 ray( out float D ) { vec2 u = gl_FragCoord.xy / uRes; float z = texelFetch( tDepth, ivec2( gl_FragCoord.xy ), 0 ).r; vec4 q = uInvP * vec4( u * 2.0 - 1.0, 1.0, 1.0 ); vec3 v = q.xyz / -q.z; D = z > 4000.0 ? 1e4 : z * length( v ); return normalize( mat3( uCamM ) * v ); }
      bool ball( vec3 rd, vec3 c, float R, inout float t0, inout float t1 ) { vec3 o = cameraPosition - c; float b = dot( o, rd ), h = b * b - dot( o, o ) + R * R; if ( h <= 0.0 ) return false; h = sqrt( h ); t0 = max( t0, -b - h ); t1 = min( t1, -b + h ); return t1 > t0; }`;
    const o = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: U }, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aP', glow.geometry.attributes.aP); g.instanceCount = glow.geometry.instanceCount;
    this.cones = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...o, vertexShader: `attribute vec4 aP; varying vec3 vC; varying float vW; void main() { vC = aP.xyz - vec3( 0.0, 3.5, 0.0 ); vec4 m = viewMatrix * vec4( vC, 1.0 ); float d = length( m.xyz ), R = 6.4; vW = aP.w * smoothstep( 100.0, 70.0, d ); m.xy += position.xy * R * 1.05 * d / sqrt( max( d * d - R * R, 0.5 ) ); gl_Position = aP.w == 0.0 || d > 100.0 || m.z > R ? vec4( 2.0, 2.0, 2.0, 1.0 ) : d < R * 1.5 ? vec4( position.xy, 0.0, 1.0 ) : projectionMatrix * m; }`,
      fragmentShader: `${head} uniform float uNight; varying vec3 vC; varying float vW; void main() { float D, t0 = 0.0, t1; vec3 rd = ray( D ); t1 = D; if ( !ball( rd, vC, 6.4, t0, t1 ) ) discard; vec3 lp = vC + vec3( 0.0, 3.5, 0.0 ), lo = lp - cameraPosition; float tm = dot( lo, rd ), h = sqrt( max( dot( lo, lo ) - tm * tm, 0.0 ) + 0.7 ), a0 = atan( ( t0 - tm ) / h ), a1 = atan( ( t1 - tm ) / h ), j = ign(), s = 0.0; for ( int i = 0; i < 6; i++ ) { vec3 p = cameraPosition + rd * ( tm + h * tan( mix( a0, a1, ( float( i ) + j ) / 6.0 ) ) ), l = lp - p; vec3 c = p - vC; s += smoothstep( 0.35, 0.85, l.y * inversesqrt( dot( l, l ) ) ) * smoothstep( 41.0, 9.0, dot( c, c ) ); } s *= ( a1 - a0 ) / ( 6.0 * h );
        vec3 c = vW > 0.0 ? vec3( 1.0, 0.75, 0.47 ) * 78.0 : vec3( 0.84, 0.94, 1.0 ) * 66.0; gl_FragColor = vec4( c * abs( vW ) * s * uNight * ( 0.0005 * uHaze + 0.0016 * uRain ), 0.0 ); }` }));
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.beam = new THREE.Mesh(q, new THREE.ShaderMaterial({ ...o, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: `${head} ${LIGHT} void main() { float D, t0 = 0.0, t1; vec3 rd = ray( D ); t1 = min( D, 60.0 ); if ( !ball( rd, uHeadP + uHeadD * 15.0, 15.6, t0, t1 ) ) discard; float dt = ( t1 - t0 ) / 10.0, j = ign(), s = 0.0; for ( int i = 0; i < 10; i++ ) { vec3 l = cameraPosition + rd * ( t0 + ( float( i ) + j ) * dt ) - uHeadP; float z, b = beamShape( l, z ); s += b / ( 1.0 + 0.10 * z ) * smoothstep( 30.0, 16.0, z ); } gl_FragColor = vec4( vec3( 1.0, 0.95, 0.86 ) * s * dt * uHeadK * ( 0.0022 * uHaze + 0.006 * uRain ), 0.0 ); }` }));
    this.scene = new THREE.Scene(); for (const m of [this.cones, this.beam]) { m.frustumCulled = false; this.scene.add(m); }
  }
  get on() { this.cones.visible = shared.uNight.value > 0.02; this.beam.visible = shared.uHeadK.value > 0.02; return this.cones.visible || this.beam.visible; }
  /** depth: how far the scene is, in metres; rt: where this will be drawn. */
  aim(depth, rt, cam) { this.u.tDepth.value = depth; this.u.uRes.value.set(rt.width, rt.height); this.u.uInvP.value = cam.projectionMatrixInverse; this.u.uCamM.value = cam.matrixWorld; }
}
