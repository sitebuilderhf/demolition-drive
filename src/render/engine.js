import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { Sky, SKY_AZ } from './sky.js';

// ---- sun and air ------------------------------------------------------------------------------
export const SUN = new THREE.Vector3(Math.cos(SKY_AZ) * 0.84, 0.54, Math.sin(SKY_AZ) * 0.84).normalize(); // moved by sky.js
const white = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); white.needsUpdate = true;
export const shared = { uTime: { value: 0 }, uSun: { value: SUN }, uSunCol: { value: new THREE.Color(1.0, 0.84, 0.64) }, uFogCol: { value: new THREE.Color(0.52, 0.62, 0.74) }, uCar: { value: new THREE.Vector3() }, uCut: { value: 0 }, uCamP: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Color(0.42, 0.5, 0.62) }, uHaze: { value: 1 }, uNight: { value: 0 }, uRain: { value: 0 }, uShCl: { value: 0 }, uWind: { value: 0 }, tLamp: { value: white }, uHeadP: { value: new THREE.Vector3() }, uHeadD: { value: new THREE.Vector3(0, 0, 1) }, uHeadK: { value: 0 }, uFire: { value: new THREE.Vector4(0, -99, 0, 0) } };

// One air model for everything: distance haze that thins with height and glows towards the sun.
// Soft shadows without grain: a 5x5 tent on a fixed grid (9 hardware taps). The stock filter turns its taps by a per-pixel noise, which draws a mesh on sunlit cars.
{ const k = 'shadowmap_pars_fragment', c = THREE.ShaderChunk[k], a = c.indexOf('float phi = interleavedGradientNoise'), b = c.indexOf(') * 0.2;', a);
  if (a > 0 && b > a) THREE.ShaderChunk[k] = c.slice(0, a) + `vec2 uvT = shadowCoord.xy * shadowMapSize, bT = floor( uvT + 0.5 ), stT = uvT + 0.5 - bT; bT = ( bT - 0.5 ) * texelSize;
    vec3 uw = vec3( 4.0 - 3.0 * stT.x, 7.0, 1.0 + 3.0 * stT.x ), vw = vec3( 4.0 - 3.0 * stT.y, 7.0, 1.0 + 3.0 * stT.y );
    vec3 uT = vec3( ( 3.0 - 2.0 * stT.x ) / uw.x - 2.0, ( 3.0 + stT.x ) / uw.y, stT.x / uw.z + 2.0 ) * texelSize.x, vT = vec3( ( 3.0 - 2.0 * stT.y ) / vw.x - 2.0, ( 3.0 + stT.y ) / vw.y, stT.y / vw.z + 2.0 ) * texelSize.y;
    #define SHT( i, j ) uw[ i ] * vw[ j ] * texture( shadowMap, vec3( bT + vec2( uT[ i ], vT[ j ] ), shadowCoord.z ) )
    shadow = ( SHT( 0, 0 ) + SHT( 1, 0 ) + SHT( 2, 0 ) + SHT( 0, 1 ) + SHT( 1, 1 ) + SHT( 2, 1 ) + SHT( 0, 2 ) + SHT( 1, 2 ) + SHT( 2, 2 ) ) / 144.0;` + c.slice(b + 8); }
THREE.ShaderChunk.fog_pars_vertex = `varying vec3 vFogW;`;
THREE.ShaderChunk.fog_vertex = `vec4 fogP = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
fogP = instanceMatrix * fogP;
#endif
#ifdef USE_BATCHING
fogP = batchingMatrix * fogP;
#endif
vFogW = ( modelMatrix * fogP ).xyz;`;
export const AIR = `
uniform vec3 uSun, uSunCol, uFogCol, uAmb; uniform float uHaze;
vec3 airlight( vec3 rd ) { float s = max( dot( rd, uSun ), 0.0 ); return uFogCol * ( 0.92 + 0.25 * rd.y ) + uSunCol * ( 0.10 * pow( s, 4.0 ) + 0.42 * pow( s, 22.0 ) ); }
float haze( vec3 ro, vec3 p ) { vec3 d = p - ro; float L = length( d ), k = 0.02, a = 0.00034; float h = abs( d.y ) > 0.01 ? ( exp( -k * max( ro.y, 0.0 ) ) - exp( -k * max( p.y, 0.0 ) ) ) / ( k * d.y ) : exp( -k * max( ro.y, 0.0 ) ); return 1.0 - exp( uHaze * ( -a * L * max( h, 0.0 ) - pow( L * 0.00026, 2.0 ) ) ); }
`;
THREE.ShaderChunk.fog_pars_fragment = `varying vec3 vFogW;\n` + AIR;
THREE.ShaderChunk.fog_fragment = `{ vec3 rd = normalize( vFogW - cameraPosition ); gl_FragColor.rgb = mix( gl_FragColor.rgb, airlight( rd ) * FOGA, haze( cameraPosition, vFogW ) ); }`;

export const NOISE = `
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float fbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 4; i++ ) { s += a * vn( p ); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// Shadows of passing clouds, and street lamps after dark (a map of lamp pools seen from above), for every lit material.
const LIGHT = `
uniform float uShCl, uWind, uNight; uniform sampler2D tLamp; uniform vec3 uHeadP, uHeadD; uniform float uHeadK;
float csH( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); } float csN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( csH( i ), csH( i + vec2( 1, 0 ) ), f.x ), mix( csH( i + vec2( 0, 1 ) ), csH( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float cloudShade( vec3 w ) { if ( uShCl <= 0.0 ) return 1.0; vec2 p = ( w.xz - uSun.xz / max( uSun.y, 0.2 ) * w.y ) * 0.0062 + vec2( uWind, uWind * 0.45 ); return 1.0 - 0.62 * uShCl * smoothstep( 0.52, 0.72, csN( p ) * 0.68 + csN( p * 2.7 ) * 0.32 ); }
vec3 lampLight( vec3 w, vec3 n ) { if ( uNight <= 0.0 ) return vec3( 0.0 ); vec3 q = texture2D( tLamp, w.xz / 340.0 + 0.5 ).rgb; return q * uNight * smoothstep( 9.5, 5.0, w.y ) * ( 0.3 + 0.7 * max( n.y, 0.0 ) ) * ( 1.0 + 0.05 * w.y ); }
vec3 headLight( vec3 w, vec3 n ) { if ( uHeadK <= 0.0 ) return vec3( 0.0 ); vec3 l = w - uHeadP; float d = length( l ); l /= d; float a = dot( l, uHeadD ), up = l.y - uHeadD.y; return vec3( 1.0, 0.93, 0.8 ) * uHeadK * ( smoothstep( 0.8, 0.985, a ) * 2.6 + pow( max( a, 0.0 ), 60.0 ) * 5.0 ) * mix( 1.0, 0.16, smoothstep( 0.0, 0.05, up ) ) * ( 0.25 + 0.75 * max( 0.0, dot( n, -l ) ) ) / ( 1.0 + d * d * 0.009 ) * smoothstep( 0.2, 1.2, d ); }
`;
export async function image(url) { const r = await fetch(url).then((x) => x.blob()); return createImageBitmap(r, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }

export class Engine {
  constructor(canvas) {
    const R = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }));
    R.toneMapping = THREE.NoToneMapping; R.outputColorSpace = THREE.LinearSRGBColorSpace; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.info.autoReset = false; R.debug.checkShaderErrors = import.meta.env.DEV || location.hash.includes('check'); // the check stalls the frame in which a new material first appears
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0xffffff, 1, 2);
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.12, 4200);
    this.csm = new CSM({ parent: this.scene, camera: this.camera, cascades: 3, maxFar: 330, mode: 'custom', customSplitsCallback: (n, near, far, out) => { out.push(0.075, 0.27, 1); }, shadowMapSize: 2048, lightDirection: SUN.clone().negate(), lightIntensity: 5.4, lightNear: 1, lightFar: 900, lightMargin: 160, shadowBias: -0.0002 });
    this.shared = shared; this.AIR = AIR; this.csm.fade = true; this.csm.lights.forEach((l, i) => { l.shadow.normalBias = [0.04, 0.08, 0.2][i]; l.shadow.radius = 1.6; });
    this.time = 0;
  }
  /** Give a material the sun cascades, shared air and any extra shader edits. */
  setup(mat, key, edit) {
    this.csm.setupMaterial(mat); const base = mat.onBeforeCompile;
    mat.onBeforeCompile = (s, r) => { base(s, r);
      // everything out in the rain turns darker and shinier, most of all what faces the sky
      if (!/^(ground|water|glass|grass|litter|paper)/.test(key) && !mat.flatShading && s.fragmentShader.includes('#include <roughnessmap_fragment>') && !/uniform[^;]*uRain/.test(s.fragmentShader)) s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uRain;\nvoid main() {').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( uRain > 0.0 ) { float wr = uRain * clamp( 0.45 + 0.75 * inverseTransformDirection( normalize( vNormal ), viewMatrix ).y, 0.12, 1.0 ); roughnessFactor = mix( roughnessFactor, 0.14 + roughnessFactor * 0.3, wr * 0.85 ); diffuseColor.rgb *= 1.0 - 0.34 * wr; }'); for (const k of ['uSun', 'uSunCol', 'uFogCol', 'uTime', 'uAmb', 'uHaze', 'uNight', 'uShCl', 'uWind', 'uRain', 'tLamp', 'uHeadP', 'uHeadD', 'uHeadK']) s.uniforms[k] = shared[k]; if (s.fragmentShader.includes('#include <lights_fragment_end>')) s.fragmentShader = s.fragmentShader.replace('void main() {', LIGHT + 'void main() {').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n{ float cS = cloudShade( vFogW ); reflectedLight.directDiffuse *= cS; reflectedLight.directSpecular *= cS; vec3 wN = inverseTransformDirection( geometryNormal, viewMatrix ), lL = lampLight( vFogW, wN ) + headLight( vFogW, wN )${/^car/.test(key) ? ' * 0.0' : ''}; ${/^(man|gun)/.test(key) ? 'reflectedLight.indirectDiffuse *= 2.1; reflectedLight.indirectDiffuse += material.diffuseColor * uSunCol * 0.09 * ( 0.6 - 0.4 * wN.y ); ' : ''}${/^(car|fleet|man|gun)/.test(key) ? `vec3 vR = normalize( vFogW - cameraPosition ); float rm = pow( 1.0 - max( dot( wN, -vR ), 0.0 ), 3.5 ); if ( uNight > 0.0 ) { vec3 mr = reflect( vR, wN ); vec2 ms = mr.xz / max( abs( mr.y ), 0.08 ); vec3 ml = texture2D( tLamp, ( vFogW.xz + ms * ( mr.y > 0.0 ? 2.4 : vFogW.y ) ) / 340.0 + 0.5 ).rgb + 0.6 * texture2D( tLamp, ( vFogW.xz + ms * ( mr.y > 0.0 ? 5.0 : vFogW.y ) ) / 340.0 + 0.5 ).rgb; reflectedLight.directSpecular += ml * uNight * ( 0.012 + 0.3 * rm ) * ( 1.0 - 0.8 * material.roughness ); lL *= 0.55; } reflectedLight.directSpecular += rm * ( uSunCol * ${/^(man|gun)/.test(key) ? '2.1' : '0.9'} * smoothstep( -0.3, 0.8, dot( vR, uSun ) ) * clamp( dot( wN, uSun ) + 0.45, 0.0, 1.0 ) * cS + uAmb * ${/^(man|gun)/.test(key) ? '0.3' : '0.12'} + lL * 0.25 );` : ''} reflectedLight.directDiffuse += material.diffuseColor * lL; reflectedLight.directSpecular += lL * 0.05 * ( 1.0 - material.roughness ); }`); s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', THREE.ShaderChunk.fog_fragment.replace('FOGA', mat.blending === THREE.AdditiveBlending ? '0.0' : mat.premultipliedAlpha && mat.transparent ? 'gl_FragColor.a' : '1.0')); if (edit) edit(s); };
    mat.customProgramCacheKey = () => key + (mat.transparent ? 't' : ''); return mat;
  }
  sky(time, weather) { this.air = new Sky(this); this.air.set(time, weather); }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.csm.updateFrustums(); }
  update(dt) { shared.uTime.value += dt; shared.uWind.value += dt * 0.0045; this.air.step(dt); shared.uCamP.value.copy(this.camera.position); this.camera.updateMatrixWorld(); this.csm.update();
    // far shadows change little from frame to frame: the middle map is drawn every 2nd frame and the far one every 3rd, or at once when the view swings round
    const e = this.camera.matrixWorld.elements, n = (this.fr = (this.fr || 0) + 1); this.csm.lights.forEach((l, i) => { if (!i) return; const s = l.shadow, h = (l.userData.seen ||= [9, 9, 9, 1e9, 0, 0]), turn = h[0] * e[8] + h[1] * e[9] + h[2] * e[10], move = Math.hypot(h[3] - e[12], h[4] - e[13], h[5] - e[14]); s.autoUpdate = false; if (n % (i + 1) === 0 || turn < 0.9994 || turn > 1.1 || move > i * 1.5) { s.needsUpdate = true; h[0] = e[8]; h[1] = e[9]; h[2] = e[10]; h[3] = e[12]; h[4] = e[13]; h[5] = e[14]; } }); }
}
