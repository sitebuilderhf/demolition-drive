import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { Sky } from './sky.js';
import { LIGHT } from './lights.js'; import { Cull } from './cull.js';

// ---- sun and air ------------------------------------------------------------------------------
import { shared, SUN, NOISE } from './shared.js'; export { shared, SUN, NOISE };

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


/** One sun, three shadow maps. The stock code lights a surface once for every map and carries the coordinates of all three from the vertices to the pixels.
 * Here a pixel works out the coordinates of the one map it needs (two where they meet), and is lit once, or not at all if it is turned away from the sun or lies in shadow.
 * Lights that are out, such as the flash of an explosion, are skipped as well. Call it after CSM has put its own text in place. */
function oneSun() {
  const C = THREE.ShaderChunk, put = (k, a, b) => { const s = C[k].replace(a, b); if (s === C[k]) console.warn('three.js shader text has changed:', k); C[k] = s; }, V = 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', at = (i, p = '') => `( directionalShadowMatrix[ ${i} ] * vec4( vFogW + vShN * ( directionalLightShadows[ ${i} ].shadowNormalBias${p} ), 1.0 ) )`;
  put('shadowmap_pars_vertex', V, 'varying vec3 vShN;'); put('shadowmap_pars_fragment', V, `varying vec3 vShN; uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
#ifndef SUN_FROM
#define SUN_FROM 0.0
#endif
`);
  put('shadowmap_vertex', /#pragma unroll_loop_start\s+for \( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i \+\+ \) \{[\s\S]*?#pragma unroll_loop_end/, 'vShN = shadowWorldNormal;');
  put('lights_fragment_begin', 'RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,'); // the first one in the text: point lights
  const map = (i) => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, directionalLightShadows[ ${i} ].shadowIntensity, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, ${at(i, ' + sunP')} )`;
  put('lights_fragment_begin', /#if defined\( USE_SHADOWMAP \) && defined\( CSM_FADE \)[\s\S]*?#elif defined \(USE_SHADOWMAP\)/, `#if defined( USE_SHADOWMAP ) && defined( CSM_FADE )
    getDirectionalLightInfo( directionalLights[ 0 ], directLight ); float sunD = max( dot( geometryNormal, directLight.direction ), dot( geometryClearcoatNormal, directLight.direction ) ), sunK = 0.0;
    if ( sunD > SUN_FROM ) { float sunP = sunD < 0.0 ? 0.3 : 0.0; sunK = 1.0; // just round the edge from the sun: ask a point a little further out
      if ( receiveShadow ) { float e0 = CSM_cascades[ 0 ].y, e1 = CSM_cascades[ 1 ].y, m0 = 0.25 * e0 * e0, m1 = 0.25 * e1 * e1, k0 = clamp( ( e0 - linearDepth ) / m0 + 0.5, 0.0, 1.0 ), k2 = clamp( ( linearDepth - e1 ) / m1 + 0.5, 0.0, 1.0 ), k1 = ( 1.0 - k0 ) * ( 1.0 - k2 ); sunK = 0.0;
        if ( k0 > 0.0 ) sunK += k0 * ${map(0)};
        if ( k1 > 0.0 ) sunK += k1 * ${map(1)};
        if ( k2 > 0.0 ) sunK += k2 * mix( 1.0, ${map(2)}, clamp( ( 1.125 - linearDepth ) * 4.0, 0.0, 1.0 ) ); }
      if ( sunK > 0.0 && sunD > 0.0 ) { directLight.color *= sunK; RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); } }
  #elif defined (USE_SHADOWMAP)`);
  C.lights_fragment_begin = C.lights_fragment_begin.split('vDirectionalShadowCoord[ i ]').join(at('i'));
}

export async function image(url) { const r = await fetch(url).then((x) => x.blob()); return createImageBitmap(r, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }

export class Engine {
  constructor(canvas) {
    const R = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }));
    R.toneMapping = THREE.NoToneMapping; R.outputColorSpace = THREE.LinearSRGBColorSpace; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.info.autoReset = false; R.debug.checkShaderErrors = import.meta.env.DEV || location.hash.includes('check'); // the check stalls the frame in which a new material first appears
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0xffffff, 1, 2);
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.12, 4200);
    this.csm = new CSM({ parent: this.scene, camera: this.camera, cascades: 3, maxFar: 330, mode: 'custom', customSplitsCallback: (n, near, far, out) => { out.push(0.075, 0.27, 1); }, shadowMapSize: 2048, lightDirection: SUN.clone().negate(), lightIntensity: 5.4, lightNear: 1, lightFar: 900, lightMargin: 160, shadowBias: -0.0002 }); oneSun();
    this.shared = shared; this.AIR = AIR; this.csm.fade = true; this.csm.lights.forEach((l, i) => { l.shadow.normalBias = [0.04, 0.08, 0.2][i]; l.shadow.radius = 1.6; });
    this.time = 0; this.cull = new Cull(this);
  }
  /** Give a material the sun cascades, shared air and any extra shader edits. */
  setup(mat, key, edit) {
    this.csm.setupMaterial(mat); const base = mat.onBeforeCompile;
    mat.onBeforeCompile = (s, r) => { base(s, r);
      // everything out in the rain turns darker and shinier, most of all what faces the sky
      if (!/^(ground|water|glass|grass|litter|paper|car|fleet)/.test(key) && !mat.flatShading && s.fragmentShader.includes('#include <roughnessmap_fragment>') && !/uniform[^;]*uRain/.test(s.fragmentShader)) s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uRain;\nvoid main() {').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( uRain > 0.0 ) { float wr = uRain * clamp( 0.45 + 0.75 * inverseTransformDirection( normalize( vNormal ), viewMatrix ).y, 0.12, 1.0 ); roughnessFactor = mix( roughnessFactor, 0.14 + roughnessFactor * 0.3, wr * 0.85 ); diffuseColor.rgb *= 1.0 - 0.34 * wr; }'); for (const k of ['uSun', 'uSunCol', 'uFogCol', 'uTime', 'uAmb', 'uHaze', 'uNight', 'uShCl', 'uWind', 'uRain', 'tLamp', 'tGrid', 'uBeam', 'uTailK', 'uHeadP', 'uHeadD', 'uHeadK', 'tVN']) s.uniforms[k] = shared[k];
      if (s.fragmentShader.includes('#include <lights_fragment_end>')) {
        const own = /^car/.test(key), man = /^(man|gun)/.test(key), rim = own || man || /^fleet/.test(key), gloss = rim || /^(ground|prop|scan|ramp|street)/.test(key), wrap = /^(tleaf|grass|litter|life|man)/.test(key) ? '0.35' : '0.0';
        s.fragmentShader = (rim ? '#define SUN_FROM -0.45\n' : '') + s.fragmentShader.replace('void main() {', LIGHT + 'void main() {').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          { float cS = cloudShade( vFogW ); reflectedLight.directDiffuse *= cS; reflectedLight.directSpecular *= cS;
          #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect *= cS;
          #endif
          vec3 wN = inverseTransformDirection( geometryNormal, viewMatrix ), wV = normalize( cameraPosition - vFogW ), lL = lampLight( vFogW, wN, ${wrap} )${own ? '' : ' + headLight( vFogW, wN )'};
          ${man ? 'reflectedLight.indirectDiffuse *= 2.1; reflectedLight.indirectDiffuse += material.diffuseColor * uSunCol * 0.09 * ( 0.6 - 0.4 * wN.y );' : ''}
          ${rim ? `float nv = dot( wN, wV ), rm = pow( 1.0 - clamp( nv + 1.5 * fwidth( nv ), 0.0, 1.0 ), 3.5 ); reflectedLight.directSpecular += rm * ( sunK * uSunCol * ${man ? '2.1' : '0.9'} * smoothstep( -0.3, 0.8, -dot( wV, uSun ) ) * clamp( dot( wN, uSun ) + 0.45, 0.0, 1.0 ) * cS + uAmb * ${man ? '0.3' : '0.12'} + lL * 0.12 );` : ''}
          ${gloss ? `if ( uNight > 0.0 ) { ${/^fleet/.test(key) ? `
#ifdef USE_CLEARCOAT
reflectedLight.directSpecular += lL * material.specularColorBlended * 0.3;
#else
` : ''}reflectedLight.directSpecular += lampGloss( vFogW, wN, wV, ${/^ground/.test(key) ? 'max( material.roughness, 0.34 * ripK )' : 'material.roughness'}, material.specularColorBlended )${/^ground/.test(key) ? ' * mix( 0.4, 1.0, wet * wet )' : ''};${/^fleet/.test(key) ? '\n#endif' : ''}
          #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect += lampGloss( vFogW, inverseTransformDirection( geometryClearcoatNormal, viewMatrix ), wV, material.clearcoatRoughness, vec3( 0.04 ) );
          #endif
          }` : 'reflectedLight.directSpecular += lL * 0.05 * ( 1.0 - material.roughness );'}
          reflectedLight.directDiffuse += ${/^(tleaf|grass)/.test(key) ? 'mix( vec3( dot( material.diffuseContribution, vec3( 0.32, 0.58, 0.1 ) ) ), material.diffuseContribution, 0.5 ) * vec3( 0.86, 0.8, 0.7 )' : 'material.diffuseContribution'} * lL; }`);
      }
      s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', THREE.ShaderChunk.fog_fragment.replace('FOGA', mat.blending === THREE.AdditiveBlending ? '0.0' : mat.premultipliedAlpha && mat.transparent ? 'gl_FragColor.a' : '1.0')); if (edit) edit(s); };
    mat.customProgramCacheKey = () => key + (mat.transparent ? 't' : ''); return mat;
  }
  sky(time, weather) { this.air = new Sky(this); this.air.set(time, weather); }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.csm.updateFrustums(); }
  update(dt) { shared.uTime.value += dt; shared.uWind.value += dt * 0.0045; this.air.step(dt); shared.uCamP.value.copy(this.camera.position); this.camera.updateMatrixWorld(); this.csm.update();
    // far shadows change little from frame to frame: the middle map is drawn every 2nd frame and the far one every 4th, in between, or at once when the view swings round
    const e = this.camera.matrixWorld.elements, n = (this.fr = (this.fr || 0) + 1); this.csm.lights.forEach((l, i) => { if (!i) return; const s = l.shadow, h = (l.userData.seen ||= [9, 9, 9, 1e9, 0, 0]), turn = h[0] * e[8] + h[1] * e[9] + h[2] * e[10], move = Math.hypot(h[3] - e[12], h[4] - e[13], h[5] - e[14]); s.autoUpdate = false; if ((i === 1 ? n % 2 === 0 : n % 4 === 1) || turn < 0.9994 || turn > 1.1 || move > i * 1.5) { s.needsUpdate = true; h[0] = e[8]; h[1] = e[9]; h[2] = e[10]; h[3] = e[12]; h[4] = e[13]; h[5] = e[14]; } }); this.cull.frame(); }
}
