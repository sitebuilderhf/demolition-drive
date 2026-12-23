import * as THREE from 'three';
// The sky is computed, not a photograph: scattered sunlight, a layer of volumetric clouds that drifts, thin high cloud, sun, moon and stars.
// Everything that lights the scene (sun colour, ambient, haze, reflections) is read back from the same model.
const RG = 6360, RT_ = 6460, BR = [5.802e-3, 13.558e-3, 33.1e-3], BO = [0.65e-3, 1.881e-3, 0.085e-3], E0 = 9.5, PI = Math.PI;
export const SKY_AZ = Math.atan2(-0.62, 0.8);

// el, az: sun; k: sun strength; cover/dens: cumulus; ci: high cloud; mie: haze in the air; haze: ground haze; amb: fill; night 0..1; g: grade (see post.js)
export const TIMES = {
  morning: { name: ['Morning', 'Утро'], el: 19, az: 3.05, k: 1, mie: 1.2, haze: 0.5, amb: 0.85, night: 0, g: { con: 1.18, sat: 1.1, lo: [0.99, 1.0, 1.01], hi: [1.05, 1.0, 0.94], exp: 0.82 } },
  day: { name: ['Afternoon', 'День'], el: 33, az: 1.3, k: 1, mie: 1.0, haze: 0.42, amb: 1.0, night: 0, g: { con: 1.18, sat: 1.12, lo: [0.99, 1.0, 1.008], hi: [1.055, 1.0, 0.94], exp: 0.88 } },
  golden: { name: ['Golden hour', 'Золотой час'], el: 15, az: 1.05, k: 1.15, mie: 1.5, haze: 0.55, amb: 0.95, tint: [1.0, 0.955, 1.0], night: 0, g: { con: 1.18, sat: 1.12, lo: [0.992, 0.998, 1.008], hi: [1.05, 1.0, 0.94], exp: 0.8 } },
  sunset: { name: ['Sunset', 'Закат'], el: 3.6, az: -0.4, k: 1.6, mie: 1.5, haze: 0.75, amb: 1.5, tint: [1.03, 0.93, 1.02], night: 0.6, g: { con: 1.2, sat: 1.2, lo: [0.96, 0.98, 1.07], hi: [1.06, 0.99, 0.94], exp: 0.78 } },
  night: { name: ['Night', 'Ночь'], el: 38, az: 0.9, k: 0.045, mie: 0.8, haze: 1.0, amb: 1.5, night: 1, g: { con: 1.18, sat: 1.12, lo: [0.9, 0.98, 1.16], hi: [1.04, 1.0, 0.95], exp: 0.8 } },
};
export const WEATHER = {
  clear: { name: ['Fair', 'Ясно'], cover: 0.5, dens: 1, ci: 0.6, sun: 1, haze: 1, amb: 1, rain: 0, sat: 1 },
  cloudy: { name: ['Broken cloud', 'Облачно'], cover: 0.7, dens: 1.2, ci: 0.7, sun: 0.92, haze: 1.2, amb: 1.1, rain: 0, sat: 1 },
  rain: { name: ['Rain', 'Дождь'], cover: 0.93, dens: 1.5, ci: 1, sun: 0.1, haze: 3.4, amb: 1.7, rain: 0.8, sat: 0.9 },
  storm: { name: ['Thunderstorm', 'Гроза'], cover: 1.0, dens: 2.6, ci: 1, sun: 0.04, haze: 3.8, amb: 1.5, rain: 1, sat: 0.86 },
  fog: { name: ['Fog', 'Туман'], cover: 0.75, dens: 1.2, ci: 1, sun: 0.4, haze: 13, amb: 1.4, rain: 0.12, sat: 0.92 },
};

const od = (h) => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
const top = (r, m) => -r * m + Math.sqrt(Math.max(0, r * r * (m * m - 1) + RT_ * RT_));
function sunT(r, m, mie) { // light left after passing through the air towards the sun
  const b = r * r * (m * m - 1) + RG * RG; if (m < 0 && b > 0) return [0, 0, 0]; const L = top(r, m), n = 16; let R = 0, M = 0, O = 0; for (let i = 0; i < n; i++) { const t = L * (i + 0.5) / n, h = Math.sqrt(r * r + t * t + 2 * r * t * m) - RG, d = od(h); R += d[0]; M += d[1]; O += d[2]; } const s = L / n; return BR.map((b0, i) => Math.exp(-(b0 * R + 4.44e-3 * mie * M + BO[i] * O) * s));
}
export function scatter(rd, sun, mie) {
  const r0 = RG + 0.2, mu = Math.max(rd[1], 0.004), L = top(r0, mu), n = 24, c = rd[0] * sun[0] + rd[1] * sun[1] + rd[2] * sun[2], g = 0.78, pR = 3 / (16 * PI) * (1 + c * c), pM = 3 / (8 * PI) * ((1 - g * g) * (1 + c * c)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * c, 1.5)); const tau = [0, 0, 0], o = [0, 0, 0]; let t0 = 0;
  for (let i = 0; i < n; i++) { const t1 = L * Math.pow((i + 1) / n, 2), ds = t1 - t0, t = (t0 + t1) / 2; t0 = t1; const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * mu), h = r - RG, d = od(h), ms = Math.max(-1, Math.min(1, (r0 * sun[1] + t * c) / r)), S = sunT(r, ms, mie); for (let k = 0; k < 3; k++) { const e = BR[k] * d[0] + 4.44e-3 * mie * d[1] + BO[k] * d[2], T = Math.exp(-tau[k] - e * ds / 2); o[k] += T * ds * (S[k] * (BR[k] * d[0] * pR + 3.996e-3 * mie * d[1] * pM) + (S[k] * 0.045 + 0.0012) * (BR[k] * d[0] + 3.996e-3 * mie * d[1])); tau[k] += e * ds; } }
  return o.map((v) => v * E0);
}
const ATM = `
const float RG = 6360.0, RT = 6460.0; const vec3 BR = vec3( 5.802e-3, 13.558e-3, 33.1e-3 ), BO = vec3( 0.65e-3, 1.881e-3, 0.085e-3 ); uniform vec3 sun; uniform float mie;
vec3 od( float h ) { return vec3( exp( -h / 8.0 ), exp( -h / 1.2 ), max( 0.0, 1.0 - abs( h - 25.0 ) / 15.0 ) ); } float topD( float r, float m ) { return -r * m + sqrt( max( 0.0, r * r * ( m * m - 1.0 ) + RT * RT ) ); }
vec3 sunT( float r, float m ) { if ( m < 0.0 && r * r * ( m * m - 1.0 ) + RG * RG > 0.0 ) return vec3( 0.0 ); float L = topD( r, m ); vec3 s = vec3( 0.0 ); for ( int i = 0; i < 12; i++ ) { float t = L * ( float( i ) + 0.5 ) / 12.0; s += od( sqrt( r * r + t * t + 2.0 * r * t * m ) - RG ); } s *= L / 12.0; return exp( -( BR * s.x + 4.44e-3 * mie * s.y + BO * s.z ) ); }
vec3 scatter( vec3 rd ) { float r0 = RG + 0.2, mu = max( rd.y, 0.004 ), L = topD( r0, mu ), c = dot( rd, sun ), g = 0.78, pR = 0.0596831 * ( 1.0 + c * c ), pM = 0.1193662 * ( ( 1.0 - g * g ) * ( 1.0 + c * c ) ) / ( ( 2.0 + g * g ) * pow( 1.0 + g * g - 2.0 * g * c, 1.5 ) ), t0 = 0.0; vec3 tau = vec3( 0.0 ), o = vec3( 0.0 );
  for ( int i = 0; i < 32; i++ ) { float t1 = L * pow( float( i + 1 ) / 32.0, 2.0 ), ds = t1 - t0, t = ( t0 + t1 ) * 0.5; t0 = t1; float r = sqrt( r0 * r0 + t * t + 2.0 * r0 * t * mu ); vec3 d = od( r - RG ), S = sunT( r, clamp( ( r0 * sun.y + t * c ) / r, -1.0, 1.0 ) ), sc = BR * d.x + 3.996e-3 * mie * d.y, e = BR * d.x + 4.44e-3 * mie * d.y + BO * d.z; o += exp( -tau - e * ds * 0.5 ) * ds * ( S * ( BR * d.x * pR + 3.996e-3 * mie * d.y * pM ) + ( S * 0.045 + 0.0012 ) * sc ); tau += e * ds; }
  return o * ${E0.toFixed(1)}; }
`;
const VS = 'in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const DIR = 'vec3 dirOf( vec2 uv ) { float e = uv.y * uv.y * 1.5707963, a = uv.x * 6.2831853; return vec3( cos( e ) * cos( a ), sin( e ), cos( e ) * sin( a ) ); }';
// lookup used by the dome and the environment map: xy = sky texture coordinates for a direction
const LOOK = 'vec2 skyUv( vec3 d ) { return vec2( atan( d.z, d.x ) * 0.15915494, sqrt( clamp( asin( clamp( d.y, 0.0, 1.0 ) ) * 0.63661977, 0.0, 1.0 ) ) ); }';
const CW = 4096, CH = 1024, TX = 24, TY = 10, DRIFT = 0.016;

export class Sky {
  constructor(engine) {
    this.e = engine; const R = (this.R = engine.renderer); this.sun = new THREE.Vector3(0, 1, 0); this.moon = 0; this.t = 0; this.wind = 0; this.tile = 0; this.time = 'day'; this.weather = 'clear'; this.flashK = 0;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.tri = new THREE.Mesh(g); this.tri.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.tri); this.cam = new THREE.OrthographicCamera();
    const M = (fs, u) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: VS, fragmentShader: 'precision highp float; precision highp int; precision highp sampler3D; in vec2 vUv; out vec4 o;\n' + fs, uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])) });
    const RT = (w, h, o = {}) => { const t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...o }); t.texture.wrapS = THREE.RepeatWrapping; return t; };
    // tiling noise volume: r puffy base, g fine erosion, b soft
    const N = 96, n3 = (this.n3 = new THREE.WebGL3DRenderTarget(N, N, N, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false })); n3.texture.minFilter = n3.texture.magFilter = THREE.LinearFilter; n3.texture.wrapS = n3.texture.wrapT = n3.texture.wrapR = THREE.RepeatWrapping;
    const nm = M(`uniform float z; vec3 h3( vec3 p ) { p = vec3( dot( p, vec3( 127.1, 311.7, 74.7 ) ), dot( p, vec3( 269.5, 183.3, 246.1 ) ), dot( p, vec3( 113.5, 271.9, 124.6 ) ) ); return fract( sin( p ) * 43758.5453 ); }
      float gn( vec3 p, float n ) { p *= n; vec3 i = floor( p ), f = fract( p ), u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ); float s = 0.0; for ( int k = 0; k < 8; k++ ) { vec3 c = vec3( k & 1, ( k >> 1 ) & 1, ( k >> 2 ) & 1 ), g = h3( mod( i + c, n ) + 7.0 ) * 2.0 - 1.0; vec3 w = mix( 1.0 - u, u, c ); s += w.x * w.y * w.z * dot( g, f - c ); } return s; }
      float wo( vec3 p, float n ) { p *= n; vec3 i = floor( p ), f = fract( p ); float d = 1.0; for ( int x = -1; x <= 1; x++ ) for ( int y = -1; y <= 1; y++ ) for ( int zz = -1; zz <= 1; zz++ ) { vec3 c = vec3( x, y, zz ), q = c + h3( mod( i + c, n ) ) - f; d = min( d, dot( q, q ) ); } return 1.0 - sqrt( d ); }
      void main() { vec3 p = vec3( vUv, z ); float a = 0.0, k = 0.55, n = 4.0; for ( int i = 0; i < 4; i++ ) { a += k * gn( p, n ); n *= 2.0; k *= 0.5; } a = clamp( a * 1.1 + 0.5, 0.0, 1.0 ); float w = wo( p, 4.0 ) * 0.62 + wo( p, 8.0 ) * 0.25 + wo( p, 16.0 ) * 0.13, f = wo( p, 8.0 ) * 0.55 + wo( p, 16.0 ) * 0.3 + wo( p, 24.0 ) * 0.15; o = vec4( clamp( mix( w - 0.1, 1.0, a * 0.62 ), 0.0, 1.0 ), f, a, 1.0 ); }`, { z: 0 });
    const old = R.getRenderTarget(); for (let i = 0; i < N; i++) { nm.uniforms.z.value = (i + 0.5) / N; this.tri.material = nm; R.setRenderTarget(n3, i); R.render(this.sc, this.cam); }
    this.atm = RT(384, 192); this.atmM = M(`${ATM}${DIR} uniform vec3 tint; uniform float gain, grey; uniform vec3 greyC; void main() { vec3 c = scatter( dirOf( vUv ) ) * gain * tint; o = vec4( mix( c, greyC * ( 0.75 + 0.4 * vUv.y ), grey ), 1.0 ); }`, { sun: this.sun, mie: 1, tint: new THREE.Vector3(1, 1, 1), gain: 1, grey: 0, greyC: new THREE.Vector3() });
    this.cl = [RT(CW, CH), RT(CW, CH), RT(CW, CH)];
    this.cloudM = M(`uniform sampler3D n3; uniform sampler2D tAtm; uniform vec3 sun, sunE, amb; uniform float cover, dens, ci, wind, over; ${DIR}
      float remap( float v, float a, float b ) { return clamp( ( v - a ) / ( b - a ), 0.0, 1.0 ); }
      const float R0 = 6361.35, H = 2.3;
      float D( vec3 p, bool fine ) { float h = ( length( p ) - R0 ) / H; if ( h < 0.0 || h > 1.0 ) return 0.0; vec3 q = p + vec3( wind, 0.0, wind * 0.45 ); q.y -= 6360.0; float w = texture( n3, vec3( q.xz * 0.021, 0.37 ) ).b, w2 = texture( n3, vec3( q.xz * 0.083, 0.71 ) ).b, cv = clamp( cover + ( w - 0.5 ) * 1.25 * ( 1.2 - cover ) + ( w2 - 0.5 ) * 0.7 * ( 1.15 - cover ), 0.0, 1.0 );
        float tall = mix( 0.3, 1.0, smoothstep( 0.4, 0.85, cv ) ), pr = smoothstep( 0.0, 0.05, h ) * ( 1.0 - smoothstep( tall * 0.35, tall, h ) ); float b = texture( n3, q * vec3( 0.14, 0.17, 0.14 ) ).r * mix( 0.55, 1.0, pr ) * step( 0.001, pr ), d = remap( b, 1.0 - cv * 0.86, 1.0 ) * smoothstep( 0.0, 0.25, pr ); if ( d <= 0.0 ) return 0.0;
        if ( fine ) { vec3 sw = q + 0.12 * ( texture( n3, q * 0.21 ).bgr - 0.5 ); float e = texture( n3, sw * 0.34 + vec3( 0.0, -wind * 0.25, 0.0 ) ).g, e2 = texture( n3, sw * 0.93 ).g, e3 = texture( n3, q * 2.3 ).g; e = smoothstep( 0.22, 0.78, 1.0 - ( e * 0.46 + e2 * 0.34 + e3 * 0.2 ) ); e = mix( 1.0 - e, e, smoothstep( 0.0, 0.18, h ) ); d = ( d - e * mix( 0.62, 0.4, over ) ) * 6.5; if ( d <= 0.0 ) return 0.0; d = 1.0 - exp( -d ); } return d * mix( 0.5, 1.15, smoothstep( 0.0, 0.7, h ) ); }
      float hg( float c, float g ) { return 0.0795775 * ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * c, 1.5 ); }
      void main() { vec3 rd = dirOf( vUv ); vec3 ro = vec3( 0.0, 6360.05, 0.0 ), sky = texture( tAtm, vUv ).rgb; float b = ro.y * rd.y, q = ro.y * ro.y, t0 = -b + sqrt( b * b - q + R0 * R0 ), t1 = -b + sqrt( b * b - q + ( R0 + H ) * ( R0 + H ) ); t1 = min( t1, t0 + 16.0 ); float c = dot( rd, sun );
        vec3 L = vec3( 0.0 ); float T = 1.0, tw = 0.0, ww = 0.0; const int N = 150; float ds = ( t1 - t0 ) / float( N ), j = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
        if ( t0 < 130.0 ) for ( int i = 0; i < N; i++ ) { float t = t0 + ds * ( float( i ) + j ); vec3 p = ro + rd * t; if ( D( p, false ) <= 0.0 ) continue; float d = D( p, true ); if ( d <= 0.001 ) continue; float sg = d * 26.0 * dens, od = 0.0, st = 0.05; vec3 lp = p; for ( int k = 0; k < 6; k++ ) { lp += sun * st; od += D( lp, k < 3 ) * st; st *= 1.8; } od *= 17.0 * dens; float h = clamp( ( length( p ) - R0 ) / H, 0.0, 1.0 );
          float ph = 0.0, a = 1.0, g = 1.0; for ( int k = 0; k < 3; k++ ) { ph += a * mix( hg( c, 0.82 * g ), hg( c, -0.18 * g ), 0.42 ) * exp( -od * a ); a *= 0.42; g *= 0.55; } float pw = mix( 1.0, 1.0 - exp( -sg * 0.32 ), 0.5 * ( 1.0 - max( c, 0.0 ) ) ); vec3 S = sunE * ph * pw * 2.6 + amb * ( 0.32 + 0.75 * h ) * 0.62; float dT = exp( -sg * ds ); L += T * ( 1.0 - dT ) * S; tw += t * T * ( 1.0 - dT ); ww += T * ( 1.0 - dT ); T *= dT; if ( T < 0.01 ) { T = 0.0; break; } }
        if ( ww > 0.0 ) { float far = 1.0 - exp( -pow( tw / ww * 0.014, 1.5 ) ); L = mix( L, sky * ( 1.0 - T ), far ); }
        float tc = -b + sqrt( b * b - q + 6368.5 * 6368.5 ); vec2 cp = ( ro + rd * tc ).xz + wind * 2.2; float w1 = texture( n3, vec3( cp * vec2( 0.012, 0.035 ), 0.2 ) ).b, w2 = texture( n3, vec3( cp * vec2( 0.05, 0.16 ) + w1 * 0.7, 0.6 ) ).b, cf = smoothstep( 0.5, 0.95, w1 * 0.75 + w2 * 0.42 ) * ci * smoothstep( 0.03, 0.3, rd.y ); vec3 cc = sunE * ( 0.055 + 0.6 * hg( c, 0.7 ) ) + amb * 0.35; cf *= 0.42; L += T * cc * cf; T *= 1.0 - cf; o = vec4( L, T ); }`,
      { n3: n3.texture, tAtm: this.atm.texture, sun: this.sun, sunE: new THREE.Vector3(), amb: new THREE.Vector3(), cover: 0.45, dens: 1, ci: 0.5, wind: 0, over: 0 });
    this.envRT = RT(512, 256); this.envRT.texture.mapping = THREE.EquirectangularReflectionMapping; this.envM = M(`${LOOK} uniform sampler2D tAtm, tCl; uniform vec3 gnd, sun, glow; void main() { float a = ( vUv.x - 0.5 ) * 6.2831853, e = ( vUv.y - 0.5 ) * 3.14159265; vec3 d = vec3( cos( e ) * cos( a ), sin( e ), cos( e ) * sin( a ) ); vec2 u = skyUv( d ); vec4 c = texture( tCl, u ); vec3 s = texture( tAtm, u ).rgb * c.a + c.rgb; s = min( s, vec3( 14.0 ) ); s = mix( vec3( dot( s, vec3( 0.3, 0.55, 0.15 ) ) ), s, 0.46 ); s = mix( gnd * ( 0.75 + 0.25 * d.y ), s, smoothstep( -0.03, 0.02, d.y ) ); o = vec4( s, 1.0 ); }`, { tAtm: this.atm.texture, tCl: null, gnd: new THREE.Vector3(), sun: this.sun, glow: new THREE.Vector3() });
    this.pmrem = new THREE.PMREMGenerator(R); R.setRenderTarget(old); this.dome();
  }
  pass(m, rt) { const R = this.R, o = R.getRenderTarget(), ac = R.autoClear; R.autoClear = false; this.tri.material = m; R.setRenderTarget(rt); R.render(this.sc, this.cam); R.setRenderTarget(o); R.autoClear = ac; }
  dome() {
    const S = this.e.shared, U = (this.dU = { ...S, tAtm: { value: this.atm.texture }, tA: { value: null }, tB: { value: null }, uMix: { value: 0 }, uDisc: { value: new THREE.Vector3() }, uMoon: { value: 0 }, uStars: { value: 0 }, uFlash: { value: 0 } });
    const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U, vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 ); gl_Position = p.xyww; }`,
      fragmentShader: this.e.AIR + LOOK + `uniform sampler2D tAtm, tA, tB; uniform float uMix, uMoon, uStars, uFlash, uTime; uniform vec3 uDisc; varying vec3 vD;
      float h31( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
      float n3( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); float s = 0.0; for ( int k = 0; k < 8; k++ ) { vec3 c = vec3( k & 1, ( k >> 1 ) & 1, ( k >> 2 ) & 1 ), w = mix( 1.0 - f, f, c ); s += w.x * w.y * w.z * h31( i + c ); } return s; }
      void main(){ vec3 d = normalize( vD ); vec2 u = skyUv( d ); vec3 c = texture2D( tAtm, u ).rgb; vec4 cl = mix( texture2D( tA, u ), texture2D( tB, u ), uMix ); float cs = dot( d, uSun );
        if ( uStars > 0.0 && d.y > 0.0 ) { vec3 q = d * 190.0, i = floor( q ), f = fract( q ) - 0.5; float r = h31( i ); vec3 of = vec3( h31( i + 3.1 ), h31( i + 7.7 ), h31( i + 11.3 ) ) * 0.6 - 0.3; float st = step( 0.985, r ) * smoothstep( 0.12, 0.0, length( f - of ) ) * ( 0.4 + 6.0 * pow( h31( i + 1.7 ), 8.0 ) ) * ( 0.75 + 0.25 * sin( uTime * 3.0 + r * 900.0 ) ); float band = exp( -pow( dot( d, normalize( vec3( 0.45, 0.5, -0.74 ) ) ) * 3.6, 2.0 ) ), mw = band * smoothstep( 0.3, 0.85, n3( d * 5.0 ) * 0.6 + n3( d * 17.0 ) * 0.4 ); c += uStars * smoothstep( 0.0, 0.2, d.y ) * ( st * mix( vec3( 0.7, 0.8, 1.0 ), vec3( 1.0, 0.85, 0.65 ), h31( i + 5.0 ) ) * 0.5 + mw * vec3( 0.016, 0.018, 0.026 ) ); }
        if ( uMoon > 0.5 ) { float md = smoothstep( 0.99984, 0.99988, cs ); c = mix( c, vec3( 1.5, 1.45, 1.3 ) * ( 0.7 + 0.45 * n3( d * 320.0 ) ), md ) + vec3( 0.05, 0.06, 0.09 ) * pow( max( cs, 0.0 ), 260.0 ) + vec3( 0.016, 0.02, 0.03 ) * pow( max( cs, 0.0 ), 20.0 ); }
        else c += uDisc * ( smoothstep( 0.999955, 0.999975, cs ) * 420.0 + 1.1 * pow( max( cs, 0.0 ), 1400.0 ) + 0.10 * pow( max( cs, 0.0 ), 90.0 ) );
        c = c * cl.a + cl.rgb * ( 1.0 + uFlash * 9.0 ) + uFlash * vec3( 0.5, 0.55, 0.75 ) * ( 1.0 - cl.a );
        float h = exp( -max( d.y, 0.0 ) * 26.0 ) * clamp( uHaze * 0.5, 0.0, 0.93 ); h = max( h, 1.0 - exp( -max( uHaze - 4.0, 0.0 ) * 0.28 * exp( -max( d.y, 0.0 ) * 2.2 ) ) ); c = mix( c, airlight( d ), h ); gl_FragColor = vec4( c, 1.0 ); }` });
    const m = (this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), mat)); m.frustumCulled = false; m.renderOrder = 5; this.e.scene.add(m);
  }
  /** Change the time of day and weather; every light in the scene follows. */
  set(time = this.time, weather = this.weather) {
    this.time = time; this.weather = weather; const T = TIMES[time], W = WEATHER[weather], el = T.el * PI / 180, az = SKY_AZ + T.az, S = this.e.shared, s = this.sun.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)), v = s.toArray(), night = T.night === 1, mie = T.mie; S.uSun.value.copy(s);
    const st = sunT(RG + 0.2, s.y, mie), mx = Math.max(...st), kS = night ? T.k : T.k, sunE = st.map((x) => x * E0 * kS); if (night) { sunE[0] *= 0.72; sunE[1] *= 0.86; sunE[2] *= 1.25; }
    const gain = (night ? T.k * 0.95 : 1.9 * T.amb), tint = T.tint || (night ? [1.12, 1.0, 0.84] : [1.0, 0.945, 1.03]), sky = (d) => scatter(d, v, mie).map((x, i) => x * gain * tint[i]);
    // average of the whole sky and of the horizon
    const A = [0, 0, 0], Hz = [0, 0, 0]; let w = 0; for (let i = 0; i < 6; i++) for (let j = 0; j < 12; j++) { const e = (i + 0.5) / 6 * PI / 2, a = j / 12 * 6.2832 + 0.2, c = sky([Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)]), k = Math.cos(e) * Math.sin(e); w += k; c.forEach((x, q) => (A[q] += Math.min(x, 6) * k)); } A.forEach((_, q) => (A[q] /= w)); for (let j = 0; j < 12; j++) { const a = az + PI * (0.35 + 1.3 * j / 11), c = sky([Math.cos(a) * 0.998, 0.05, Math.sin(a) * 0.998]); c.forEach((x, q) => (Hz[q] += x / 12)); }
    const sunLum = 0.3 * sunE[0] + 0.6 * sunE[1] + 0.1 * sunE[2], over = Math.max(0, Math.min(1, (W.cover - 0.72) / 0.21)) * (weather === 'fog' ? 0.6 : 1); // under full cloud the sky is grey and lit from above
    const lumA = 0.3 * A[0] + 0.6 * A[1] + 0.1 * A[2], dk = weather === 'storm' && !night ? 0.5 : 0.85, G = [0.97, 1, 1.06].map((x) => x * (lumA * 0.7 + sunLum * Math.max(s.y, 0.08) * 0.075) * dk ).map((x, i) => x + (night ? lumA * [6.4, 5.8, 5.2][i] * dk : 0)), mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), amb = mix(A, G, over).map((x) => x * W.amb), hz = mix(Hz, G.map((x) => x * 0.74), over);
    const u = this.atmM.uniforms; u.mie.value = mie; u.tint.value.set(...tint); u.gain.value = gain; u.grey.value = over; u.greyC.value.set(...G.map((x) => x * (night ? 2.1 : 1))); const c = this.cloudM.uniforms; c.sunE.value.set(...sunE.map((x) => x * (night ? 1.6 : 1) * (1 - 0.8 * over))); c.amb.value.set(...mix(A, G, over)).multiplyScalar(night ? 1 + 2.2 * over : weather === 'storm' ? 0.62 : 1); c.cover.value = W.cover; c.dens.value = W.dens; c.ci.value = W.ci; c.over.value = over;
    const E = this.e, csm = E.csm, li = sunE.map((x) => x * W.sun); csm.lightDirection.copy(s).negate(); csm.lights.forEach((l) => { l.intensity = 1; l.color.setRGB(...li); }); S.uSunCol.value.setRGB(...li.map((x) => x / 5.4)); { const g = 0.3 * hz[0] + 0.6 * hz[1] + 0.1 * hz[2]; S.uFogCol.value.setRGB(...hz.map((x, i) => (g + (x - g) * 0.55) * [0.97, 0.965, 1.04][i])); } { const g = 0.3 * amb[0] + 0.55 * amb[1] + 0.15 * amb[2]; S.uAmb.value.setRGB(...amb.map((x) => (g + (x - g) * 0.42) * (night ? 2.2 : 1.25))); } S.uHaze.value = T.haze * W.haze; S.uNight.value = Math.max(T.night, weather === 'storm' ? 0.55 : weather === 'rain' ? 0.3 : 0); S.uRain.value = W.rain; S.uShCl.value = W.sun > 0.5 ? (weather === 'cloudy' ? 0.8 : 0.5) : 0;
    this.dU.uDisc.value.set(...li); this.dU.uMoon.value = night ? 1 : 0; this.dU.uStars.value = night ? 1 : 0; const gm = this.envM.uniforms.gnd.value.set(...li.map((x, i) => [0.2, 0.185, 0.165][i] * (x * Math.max(s.y, 0) / PI * 0.8 + amb[i])));
    this.pass(this.atmM, this.atm); this.fill(); E.scene.environmentIntensity = this.fill0 = W.amb * (night ? 2.1 : 1); const old = this.env, ec = this.envM.uniforms; ec.tCl.value = this.cl[0].texture; this.pass(this.envM, this.envRT); this.env = this.pmrem.fromEquirectangular(this.envRT.texture); E.scene.environment = this.env.texture; old?.dispose();
    const g = T.g; this.grade = { ...g, sat: g.sat * W.sat, max: night ? 1.75 : 2.6, sunLum, over }; this.version = (this.version || 0) + 1; this.e.onMood?.(this);
  }
  fill() { const c = this.cloudM.uniforms; c.wind.value = this.wind; this.cl[0].scissorTest = false; this.pass(this.cloudM, this.cl[0]); this.wind += DRIFT; this.tile = 0; this.t = 0; this.same = true; this.dU.tA.value = this.dU.tB.value = this.cl[0].texture; }
  /** One tile of the next cloud picture per frame, blended in slowly, so moving clouds cost almost nothing. */
  step(dt) {
    this.acc = (this.acc || 0) + dt; const n = TX * TY; if (this.acc >= 1 / 62 && this.tile < n) { this.acc = 0; const t = this.cl[2], w = Math.ceil(CW / TX), h = Math.ceil(CH / TY), i = this.tile++; this.cloudM.uniforms.wind.value = this.wind; t.scissorTest = true; t.scissor.set((i % TX) * w, Math.floor(i / TX) * h, w, h); this.pass(this.cloudM, t); }
    this.t += dt; const P = 4.5; if (this.t >= P && this.tile >= n) { this.t = 0; const [a, b, c] = this.cl; this.cl = this.same ? [a, c, b] : [b, c, a]; this.same = false; this.dU.tA.value = this.cl[0].texture; this.dU.tB.value = this.cl[1].texture; this.wind += DRIFT; this.tile = 0; } this.dU.uMix.value = Math.min(1, this.t / P);
    this.flashK *= Math.exp(-dt * 7); this.dU.uFlash.value = this.flashK;
  }
}
