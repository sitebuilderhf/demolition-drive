import * as THREE from 'three';
import { MAP, BASE_Y, WATER_Y, blockCenter, BLOCK_HALF } from '../shared/defs.js';
import { mulberry } from '../shared/util.js';
import { shared, NOISE, AIR, SUN } from './engine.js';
import { CUT } from './buildings.js'; import { REFLECT } from './reflect.js';
import { Shore } from './shore.js'; import { PANO, HUE } from './skyline.js';

const I = MAP.island;
export class World {
  constructor(engine, city, tex) { this.e = engine; this.city = city; this.tex = tex; this.decals(); this.ground(); this.water(); this.ramps(); this.seawall(); this.distance(); }

  // ---- marks that stay on the ground: tyre rubber and scorching (red), settled dust (green) ----
  decals() {
    const S = 4096, rt = (this.decalRT = new THREE.WebGLRenderTarget(S, S, { format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }));
    const cam = (this.dCam = new THREE.OrthographicCamera(-I, I, I, -I, 0, 10)); cam.position.set(0, 5, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    this.dMax = 512; const g = (this.dGeo = new THREE.BufferGeometry()); this.dPos = new Float32Array(this.dMax * 12); this.dUv = new Float32Array(this.dMax * 8); this.dC = new Float32Array(this.dMax * 16); const ix = []; for (let i = 0; i < this.dMax; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.dPos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(this.dUv, 2)); g.setAttribute('c', new THREE.BufferAttribute(this.dC, 4)); g.setIndex(ix);
    const m = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'attribute vec4 c; varying vec4 vC; varying vec2 vU; varying vec2 vW; void main(){ vC=c; vU=uv; vW=position.xz; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: `${NOISE} varying vec4 vC; varying vec2 vU, vW; void main(){ float a; if ( vC.z > 0.5 ) { float r = length( vU ); a = smoothstep( 1.0, 0.0, r + 0.55 * ( fbm( vW * vC.w ) - 0.5 ) ); a *= a; } else { a = smoothstep( 1.0, 0.72, abs( vU.x ) ) * ( 0.65 + 0.35 * step( 0.5, fract( vU.x * 2.5 ) ) ) * ( 0.7 + 0.5 * vn( vW * 7.0 ) ); } gl_FragColor = vec4( vC.x * a, vC.y * a, 0.0, 1.0 ); }` });
    this.dMesh = new THREE.Mesh(g, m); this.dMesh.frustumCulled = false; this.dScene = new THREE.Scene(); this.dScene.add(this.dMesh); this.dN = 0;
    this.clearDecals();
  }
  clearDecals() { const R = this.e.renderer, o = R.getRenderTarget(), c = R.getClearColor(new THREE.Color()), a = R.getClearAlpha(); R.setRenderTarget(this.decalRT); R.setClearColor(0, 1); R.clear(true, false, false); R.setRenderTarget(o); R.setClearColor(c, a); }
  quad(p, u, c) { if (this.dN >= this.dMax) return; const i = this.dN++; for (let k = 0; k < 4; k++) { this.dPos[i * 12 + k * 3] = p[k][0]; this.dPos[i * 12 + k * 3 + 1] = 0; this.dPos[i * 12 + k * 3 + 2] = p[k][1]; this.dUv[i * 8 + k * 2] = u[k][0]; this.dUv[i * 8 + k * 2 + 1] = u[k][1]; this.dC.set(c, i * 16 + k * 4); } }
  skid(x0, z0, x1, z1, w, s) { const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 0.02) return; const nx = -dz / L * w, nz = dx / L * w; this.quad([[x0 - nx, z0 - nz], [x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz]], [[-1, 0], [1, 0], [1, 1], [-1, 1]], [s, 0, 0, 0]); }
  blob(x, z, r, dark, dust, f = 1) { this.quad([[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]], [[-1, -1], [1, -1], [1, 1], [-1, 1]], [dark, dust, 1, f]); }
  flushDecals() {
    if (!this.dN) return; const g = this.dGeo; g.setDrawRange(0, this.dN * 6); for (const k of ['position', 'uv', 'c']) g.attributes[k].needsUpdate = true; this.dN = 0;
    const R = this.e.renderer, o = R.getRenderTarget(), ac = R.autoClear; R.autoClear = false; R.setRenderTarget(this.decalRT); R.render(this.dScene, this.dCam); R.setRenderTarget(o); R.autoClear = ac;
  }

  // ---- streets, kerbs, pavements, park ----
  ground() {
    const P = [], N = [], ix = []; const q = (a, b, c, d) => { const n = P.length / 3, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m); for (const p of [a, b, c, d]) { P.push(...p); N.push(m[0] / l, m[1] / l, m[2] / l); } ix.push(n, n + 1, n + 2, n, n + 2, n + 3); };
    const slab = (x0, z0, x1, z1, y0, y1, a) => { q([x0 + a, y1, z1 - a], [x1 - a, y1, z1 - a], [x1 - a, y1, z0 + a], [x0 + a, y1, z0 + a]); q([x0 - a, y0, z1 + a], [x1 + a, y0, z1 + a], [x1 - a, y1, z1 - a], [x0 + a, y1, z1 - a]); q([x1 + a, y0, z0 - a], [x0 - a, y0, z0 - a], [x0 + a, y1, z0 + a], [x1 - a, y1, z0 + a]); q([x1 + a, y0, z1 + a], [x1 + a, y0, z0 - a], [x1 - a, y1, z0 + a], [x1 - a, y1, z1 - a]); q([x0 - a, y0, z0 - a], [x0 - a, y0, z1 + a], [x0 + a, y1, z1 - a], [x0 + a, y1, z0 + a]); };
    const cells = 8; for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) { const a = -I + 2 * I * i / cells, b = -I + 2 * I * (i + 1) / cells, c = -I + 2 * I * j / cells, d = -I + 2 * I * (j + 1) / cells; q([a, 0, d], [b, 0, d], [b, 0, c], [a, 0, c]); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = blockCenter(i), z = blockCenter(j), h = BLOCK_HALF; slab(x - h, z - h, x + h, z + h, 0, BASE_Y, 0.1); }
    const o = MAP.half + MAP.road / 2; slab(-I, o, I, I, 0, BASE_Y, 0.1); slab(-I, -I, I, -o, 0, BASE_Y, 0.1); slab(-I, -o + 0.3, -o, o - 0.3, 0, BASE_Y, 0.1); slab(o, -o + 0.3, I, o - 0.3, 0, BASE_Y, 0.1);
    for (const [a, b] of [[[-I, I], [I, I]], [[I, I], [I, -I]], [[I, -I], [-I, -I]], [[-I, -I], [-I, I]]]) q([a[0], -6, a[1]], [b[0], -6, b[1]], [b[0], BASE_Y, b[1]], [a[0], BASE_Y, a[1]]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(ix);
    const kinds = new Float32Array(16); for (const [i, j, k] of [[0, 0, 2], [3, 1, 2], [0, 3, 2], [3, 3, 2], [0, 2, 2], [2, 2, 1]]) kinds[i * 4 + j] = k;
    const m = new THREE.MeshStandardMaterial({ roughness: 1 }), U = { tA: { value: this.tex.a }, tN: { value: this.tex.n }, tH: { value: this.tex.h }, tDecal: { value: this.decalRT.texture }, uKind: { value: kinds } };
    this.e.setup(m, 'ground', (s) => {
      Object.assign(s.uniforms, U, REFLECT.u);
      s.fragmentShader = s.fragmentShader.replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${REFLECT.glsl}`).replace('#include <lights_fragment_maps>', REFLECT.maps).replace('#include <common>', `#include <common>
        uniform mediump sampler2DArray tA, tN, tH; uniform sampler2D tDecal; uniform float uKind[16], uRain; ${NOISE}
        vec2 gN; vec4 L( float l, vec2 u ) { gN = texture( tN, vec3( u, l ) ).xy * 2.0 - 1.0; return texture( tA, vec3( u, l ) ); }
        vec4 L2( float l, vec2 u, float k ) { if ( k < 0.02 ) return L( l, u ); if ( k > 0.98 ) return L( l, u + vec2( 0.37, 0.61 ) ); vec4 a = L( l, u ); vec2 n = gN; vec4 b = L( l, u + vec2( 0.37, 0.61 ) ); gN = mix( n, gN, k ); return mix( a, b, k ); } // two shifted copies, so the eye finds no repeat
        vec4 slab( float l, vec2 p, float s, float k ) { vec2 c = floor( p / s ), h = vec2( h21( c + 3.0 ), h21( c + 41.0 ) ), u = p * k; vec2 dx = dFdx( u ), dy = dFdy( u ); float t = floor( h.x * 4.0 ); vec2 r = t < 1.0 ? vec2( 1, 0 ) : t < 2.0 ? vec2( 0, 1 ) : t < 3.0 ? vec2( -1, 0 ) : vec2( 0, -1 ); mat2 R = mat2( r.x, r.y, -r.y, r.x ); vec3 q = vec3( R * u + h * 7.0, l ); gN = transpose( R ) * ( textureGrad( tN, q, R * dx, R * dy ).xy * 2.0 - 1.0 ); return textureGrad( tA, q, R * dx, R * dy ); } // every slab is cut from its own place in the scan
        float band( float x, float c, float w ) { float a = fwidth( x ) * 0.75 + 0.004; return smoothstep( w + a, w - a, abs( x - c ) ); }
        vec3 gV; vec2 gS; float gPk, gSh = 1.0; vec2 dig( float l, vec2 p, float k, float dp ) { // relief: walk the view ray into the height map; the sun ray back out gives the small shadows
          if ( gPk <= 0.0 ) return p; vec2 gx = dFdx( p ) * k, gy = dFdy( p ) * k, P = gV.xz / max( gV.y, 0.2 ) * dp * gPk, u = p; float n = mix( 14.0, 6.0, smoothstep( 0.2, 0.8, gV.y ) ), st = 1.0 / n, z = 1.0, h = textureGrad( tH, vec3( u * k, l ), gx, gy ).r, ph = h;
          for ( int i = 0; i < 14; i++ ) { if ( h >= z ) break; z -= st; u -= P * st; ph = h; h = textureGrad( tH, vec3( u * k, l ), gx, gy ).r; } if ( z < 1.0 ) { float a = h - z, b = z + st - ph; u += P * st * clamp( a / max( a + b, 1e-4 ), 0.0, 1.0 ); }
          float h0 = textureGrad( tH, vec3( u * k, l ), gx, gy ).r + 0.04, oc = 0.0; vec2 Q = gS * dp; for ( int i = 1; i < 5; i++ ) { float t = float( i ) * 0.25 * ( 1.0 - h0 ); oc = max( oc, textureGrad( tH, vec3( ( u + Q * t ) * k, l ), gx, gy ).r - h0 - t ); } gSh = 1.0 - gPk * 0.8 * smoothstep( 0.0, 0.25, oc ); return u; }`)
        .replace('#include <map_fragment>', `
          vec3 W = vFogW; vec2 p = W.xz; float H2 = ${MAP.half.toFixed(1)}, PTC = 74.0; vec2 rc = mod( p + H2 + PTC * 0.5, PTC ) - PTC * 0.5; vec2 ar = abs( rc ); bool up = W.y > 0.02; gV = normalize( cameraPosition - W ); gS = uSun.xz / max( uSun.y, 0.15 ); float dist = length( cameraPosition - W ); gPk = 1.0 - smoothstep( 14.0, 26.0, dist ); float cl = 1.0 - smoothstep( 3.0, 10.0, dist );
          float mac = fbm( p * 0.055 ), mid = fbm( p * 0.6 + 9.0 ), hgt = 0.5; vec3 col; vec2 nn; float rough; float wet = 0.0; vec4 t;
          if ( !up ) {
            float k2 = smoothstep( 0.4, 0.6, vn( p * 0.31 ) ), cr = smoothstep( 0.52, 0.6, fbm( p * 0.13 + 31.0 ) + 0.12 * ( mid - 0.5 ) ), old = smoothstep( 0.55, 0.63, fbm( p * 0.09 + 77.0 ) + 0.1 * ( mid - 0.5 ) );
            t = L2( 16.0, p * 0.5, k2 ); nn = gN; if ( old > 0.0 ) { vec4 o = L2( 11.0, p * 0.5, k2 ); t = mix( t, vec4( o.rgb * 0.62, o.a ), old ); nn = mix( nn, gN, old ); } if ( cr > 0.0 ) { vec2 pc = dig( 20.0, p, 0.3333, 0.014 * cr ); vec4 c = L( 20.0, pc * 0.3333 ); t = mix( t, c, cr ); nn = mix( nn, gN * 1.3, cr ); } // sound surface, stripped surface, cracked surface
            if ( cl > 0.0 ) { vec4 d = L( 16.0, p * 2.3 + 0.3 ); t.rgb *= mix( 1.0, clamp( dot( d.rgb, vec3( 3.5 ) ), 0.5, 1.7 ), 0.4 * cl ); nn += gN * 0.6 * cl; }
            col = t.rgb * vec3( 0.7, 0.71, 0.735 ) * ( 0.68 + 0.55 * mac ); rough = clamp( t.a, 0.7, 1.0 ); hgt = texture( tH, vec3( p * 0.5, 16.0 ) ).r;
            { vec2 g = vec2( 9.0, 6.5 ), c = floor( p / g ), f = p - c * g; float h1 = h21( c + 5.0 ), h2 = h21( c + 19.0 ), h3 = h21( c + 33.0 ); vec2 hs = vec2( 0.7 + 2.2 * h2, 0.6 + 1.6 * h3 ), dd = abs( f - g * 0.5 - vec2( h3 - 0.5, h2 - 0.5 ) * 1.2 ) - hs; float sd = max( dd.x, dd.y ) + 0.05 * ( vn( p * 5.0 ) - 0.5 ), on = step( 0.74, h1 ), aa = fwidth( sd ) + 0.006; float inr = on * smoothstep( aa, -aa, sd ), seam = on * smoothstep( 0.035 + aa, 0.02, abs( sd ) ); if ( inr > 0.0 ) { vec4 b = L( 16.0, p.yx * 0.5 + 0.4 ); col = mix( col, b.rgb * ( h2 > 0.5 ? 0.42 : 0.86 ), inr * 0.85 ); nn = mix( nn, gN.yx * 1.2, inr * 0.85 ); } col = mix( col, vec3( 0.012 ), seam * 0.85 ); rough = mix( rough, 0.62, seam * 0.8 ); } // squares cut out and filled again, sealed round the edge
            { float v = vn( p * 0.23 + 1.4 * vn( p * 0.31 + 9.0 ) + 0.09 * vn( p * 3.0 ) + 0.03 * vn( p * 11.0 ) ), w = fwidth( v ), sn = smoothstep( 0.0045 + w, 0.003, abs( v - 0.5 ) ) * smoothstep( 0.5, 0.62, vn( p * 0.07 + 50.0 ) ); col = mix( col, vec3( 0.013 ), sn * 0.85 ); rough = mix( rough, 0.62, sn * 0.8 ); nn *= 1.0 - 0.7 * sn; } // bitumen poured along old cracks
            float oil = smoothstep( 0.74, 0.92, vn( p * 0.9 + 21.0 ) + 0.1 * ( mid - 0.5 ) ); col *= 1.0 - 0.5 * oil; rough = mix( rough, 0.5, oil * 0.6 );
            vec2 q = ar.x < ar.y ? rc : rc.yx; vec2 aq = abs( q ); // q.x across the road, q.y along it
            bool cross2 = ar.x < 7.6 && ar.y < 7.6; float wear = smoothstep( 0.3, 0.62, fbm( p * 2.6 ) * 0.6 + mid * 0.35 + 0.3 * ( hgt - 0.35 ) ) * ( 1.0 - 0.7 * cr * smoothstep( 0.45, 0.2, dot( t.rgb, vec3( 3.0 ) ) ) );
            col *= 1.0 - 0.16 * ( band( aq.x, 1.4, 0.35 ) + band( aq.x, 3.0, 0.35 ) ) * ( cross2 ? 0.0 : 1.0 );
            float white = 0.0, yel = 0.0;
            if ( !cross2 ) {
              if ( aq.y > 12.4 ) { yel = band( aq.x, 0.17, 0.055 ); white = band( aq.x, 5.05, 0.05 ) * step( 0.35, fract( q.y / 6.4 ) ); }
              white = max( white, step( 8.3, aq.y ) * step( aq.y, 11.0 ) * step( aq.x, 7.0 ) * smoothstep( 0.0, 0.06, 0.25 - abs( fract( q.x / 1.0 ) - 0.5 ) ) );
              float side = ( ar.x < ar.y ? 1.0 : -1.0 ) * sign( q.y ) * q.x; white = max( white, step( 0.3, side ) * step( side, 6.9 ) * band( aq.y, 12.0, 0.2 ) );
            }
            col = mix( col, vec3( 0.62, 0.61, 0.57 ), white * wear * 0.85 ); col = mix( col, vec3( 0.62, 0.38, 0.055 ), yel * wear * 0.9 ); rough = mix( rough, 0.6, max( white, yel ) * wear );
            vec2 mh = abs( fract( ( p + vec2( 1.9, 11.0 ) ) / vec2( 74.0, 37.0 ) + 0.5 ) - 0.5 ) * vec2( 74.0, 37.0 ); float md = length( mh ); if ( md < 0.36 ) { col = vec3( 0.07 ) * ( 0.7 + 0.6 * step( 0.5, fract( atan( mh.y, mh.x ) * 4.0 ) ) * step( 0.1, fract( md * 9.0 ) ) ); rough = 0.45; }
            wet = smoothstep( 0.55, 0.69, 0.09 * ( 0.5 - hgt ) + fbm( p * 0.16 + 3.7 ) + 0.10 * smoothstep( 5.0, 7.4, aq.x ) + 0.04 * mid + 0.16 * uRain ); wet = max( wet, max( 0.55 * uRain, 0.62 * uNight * smoothstep( 0.25, 0.7, fbm( p * 0.09 + 8.0 ) ) ) );
          } else {
            ivec2 bi = ivec2( clamp( floor( ( p + H2 ) / PTC ), 0.0, 3.0 ) ); vec2 bl = p - ( -H2 + PTC * ( vec2( bi ) + 0.5 ) ); float e = ${BLOCK_HALF.toFixed(1)} - max( abs( bl.x ), abs( bl.y ) ); bool edge = max( abs( p.x ), abs( p.y ) ) > H2 + 7.0; float kind = edge ? 3.0 : uKind[ bi.x * 4 + bi.y ];
            bool lawn = kind > 0.5 && kind < 1.5, inner = !edge && e > ${MAP.walk.toFixed(1)};
            if ( edge || ( inner && kind < 0.5 ) ) { // squares: a different paving on every block
              float pick = edge ? 0.9 : h21( vec2( bi ) + 3.0 ); if ( pick < 0.4 ) { vec2 pd = dig( 19.0, p, 0.4, 0.012 ); t = L( 19.0, pd * 0.4 ); col = t.rgb * vec3( 0.86, 0.84, 0.81 ); } else if ( pick < 0.7 ) { t = L( 12.0, p * 0.5 ); col = t.rgb * vec3( 0.74, 0.73, 0.72 ); } else { vec2 pd = dig( 17.0, p, 0.5556, 0.01 ); t = L( 17.0, pd * 0.5556 ); col = t.rgb * vec3( 0.74, 0.72, 0.69 ); } nn = gN; rough = t.a; col *= 0.72 + 0.5 * mac; vec3 g = texture( tA, vec3( p * 0.09, 22.0 ) ).rgb; col *= clamp( 0.45 + dot( g, vec3( 0.62 ) ), 0.55, 1.15 );
              if ( edge ) { float d = ${I.toFixed(1)} - max( abs( p.x ), abs( p.y ) ); if ( d < 0.7 ) { t = L( 4.0, p * 0.5 ); col = t.rgb * 0.8; nn = gN; } } }
            else if ( inner && lawn ) { float path = min( abs( abs( bl.x ) - 9.0 ), abs( bl.y - 3.0 * sin( bl.x * 0.13 ) ) ), gr = smoothstep( 1.25, 1.55, path + 0.5 * ( mid - 0.5 ) ); vec2 pg = dig( 18.0, p, 0.5, 0.03 ); float k = smoothstep( 0.35, 0.65, vn( p * 0.4 ) ); vec4 g = L2( 18.0, pg * 0.5, k ); vec2 gn = gN; vec4 r = L2( 5.0, p * 0.5, k ); float dry = smoothstep( 0.5, 0.75, fbm( p * 0.12 + 4.0 ) ); col = mix( r.rgb * 0.95, g.rgb * mix( vec3( 0.6, 0.78, 0.45 ), vec3( 1.1, 0.98, 0.7 ), mac * 0.6 + dry * 0.4 ), gr ); nn = mix( gN, gn, gr ); rough = 0.95; }
            else if ( inner ) { float k = smoothstep( 0.4, 0.6, vn( p * 0.31 ) ); t = L2( 11.0, p * 0.5, k ); nn = gN; col = t.rgb * vec3( 0.55, 0.55, 0.565 ) * ( 0.7 + 0.6 * mac ); rough = t.a; float oil = smoothstep( 0.62, 0.8, fbm( p * 0.9 + 70.0 ) ); col *= 1.0 - 0.5 * oil;
              if ( bi.x == 3 && bi.y == 1 && bl.x > 5.0 ) { float ln = band( abs( bl.x - 16.2 ), 4.7, 2.3 ) * band( fract( ( bl.y + 20.2 ) / 6.4 * 2.0 ) * 3.2, 1.6, 0.05 ); col = mix( col, vec3( 0.55 ), ln * 0.7 * smoothstep( 0.2, 0.5, mid ) ); } }
            else { // poured pavement: 1.5 m bays, each with its own tone, brushed edges and hairline cracks
              t = slab( 22.0, p, 1.5, 0.3333 ); nn = gN; rough = t.a; float th = h21( floor( p / 1.5 ) ); vec2 f = fract( p / 1.5 ) * 1.5 - 0.75, jt = 0.75 - abs( f ); float jd = min( jt.x, jt.y ), aw = fwidth( p.x ) + fwidth( p.y ); col = mix( vec3( 0.31 ), t.rgb, 0.66 ) * vec3( 0.8, 0.785, 0.76 ) * ( 0.72 + 0.4 * th + 0.22 * mac ); col *= mix( 1.0, 1.1, smoothstep( 0.09, 0.07, jd ) * smoothstep( 0.02, 0.03, jd ) ); float jn = smoothstep( 0.006, 0.014 + aw, jd ); col *= mix( mix( 0.3, 0.75, clamp( aw * 20.0, 0.0, 1.0 ) ), 1.0, jn );
              nn += ( jt.x < jt.y ? vec2( sign( f.x ), 0.0 ) : vec2( 0.0, sign( f.y ) ) ) * smoothstep( 0.03, 0.008, jd ) * 0.7 * gPk; float v = vn( p * 1.3 + 2.0 * vn( p * 0.6 ) + 0.3 * vn( p * 7.0 ) + 0.09 * vn( p * 27.0 ) ), ck = smoothstep( fwidth( v ) + 0.005, 0.0, abs( v - 0.5 ) ) * step( 0.86, h21( floor( p / 1.5 ) + 9.0 ) ); col *= 1.0 - 0.65 * ck; col = mix( col, vec3( 0.05, 0.075, 0.024 ), ( 1.0 - jn ) * smoothstep( 0.5, 0.75, vn( p * 0.8 + 13.0 ) ) * 0.6 ); }
            if ( !edge && e < 0.28 ) { t = L( 12.0, p * 0.5 + 0.13 ); col = mix( vec3( dot( t.rgb, vec3( 0.33 ) ) ), t.rgb, 0.4 ) * 0.92; nn = gN * 0.6; rough = 0.72; float cj = abs( fract( ( abs( bl.x ) > abs( bl.y ) ? p.y : p.x ) / 2.0 ) - 0.5 ); col *= smoothstep( 0.0, 0.01, 0.497 - cj ) * 0.5 + 0.5; col *= 1.0 - 0.5 * smoothstep( 0.55, 0.8, vn( p * vec2( 3.0, 3.0 ) ) ); } // granite kerb with tyre scuffs
            float gum = smoothstep( 0.78, 0.84, vn( p * 5.0 ) ) * 0.15; col *= 1.0 - gum; col *= 0.82 + 0.36 * mid;
            wet = 0.55 * smoothstep( 0.6, 0.74, fbm( p * 0.16 + 3.7 ) ) * ( kind > 0.5 && kind < 1.5 ? 0.0 : 1.0 ); wet = max( wet, 0.5 * uRain * ( kind > 0.5 && kind < 1.5 ? 0.3 : 1.0 ) );
          }
          vec2 dk = texture2D( tDecal, vec2( p.x, -p.y ) / ${(2 * I).toFixed(1)} + 0.5 ).rg; float du = clamp( dk.g * 1.35 * ( 0.5 + mid ), 0.0, 0.94 );
          col *= mix( 1.0, 0.22, min( 1.0, dk.r ) ); col = mix( col, vec3( 0.37, 0.345, 0.31 ) * ( 0.8 + 0.4 * mid ), du ); wet *= 1.0 - du;
          col *= mix( 1.0, 0.52, wet ); rough = mix( rough, 0.94, du ); rough = mix( rough, 0.035, wet * wet ); diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( rough, 0.03, 1.0 );')
        .replace('#include <emissivemap_fragment>', `if ( uNight > 0.0 && wet > 0.05 ) { // coloured lights of the street mirrored in the damp road
            vec3 rv = reflect( normalize( vFogW - cameraPosition ), normalize( vec3( nn.x * 0.11, 1.0, nn.y * 0.11 ) ) ); vec2 rs = rv.xz / max( rv.y, 0.06 ); vec3 rl = texture2D( tLamp, ( p + rs * 1.2 ) / 340.0 + 0.5 ).rgb + texture2D( tLamp, ( p + rs * 2.6 ) / 340.0 + 0.5 ).rgb + 0.7 * texture2D( tLamp, ( p + rs * 4.4 ) / 340.0 + 0.5 ).rgb; float rf = 0.03 + 0.97 * pow( 1.0 - clamp( rv.y, 0.0, 1.0 ), 5.0 ); totalEmissiveRadiance += rl * uNight * wet * rf * 0.34; }`)
        .replace('#include <normal_fragment_maps>', `if ( vFogW.y > -0.05 ) { vec2 nm = nn * ( 1.0 - 0.97 * wet ); vec3 wn = normalize( vec3( nm.x, 0.85, nm.y ) ); vec3 gn = inverseTransformDirection( normal, viewMatrix ); if ( gn.y > 0.8 ) normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz ); }`)
        .replace('#include <aomap_fragment>', `gSh = mix( gSh, 1.0, wet ); reflectedLight.directDiffuse *= gSh; reflectedLight.directSpecular *= gSh;
            { vec3 cv = vFogW - cameraPosition; float cl = length( cv ), el = -cv.y / cl; reflectedLight.indirectSpecular *= mix( vec3( 1.0 ), mix( vec3( 0.36, 0.35, 0.34 ), vec3( 1.0 ), smoothstep( 0.03, 0.34, el ) ), wet * ( 1.0 - uNight ) * ( 1.0 - uCubeK * ( 1.0 - smoothstep( 16.0, 40.0, length( vFogW - uCubeP ) ) ) ) ); } // where the live street mirror does not reach, a puddle still shows trees and fronts near the horizon, not open sky`);
    });
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.e.scene.add(mesh); this.groundMesh = mesh;
  }

  water() {
    const g = new THREE.CircleGeometry(4000, 64).rotateX(-Math.PI / 2), m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.008, 0.07, 0.075), roughness: 0.06, metalness: 0 }), ISL = I.toFixed(1);
    this.e.setup(m, 'water', (s) => { s.uniforms.tPano = PANO;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}${HUE}\nuniform sampler2D tPano; uniform float uTime; float wv( vec2 p, float far ) { float t = uTime; vec2 q = p + 1.6 * vec2( vn( p * 0.07 + t * 0.05 ), vn( p * 0.07 - t * 0.04 + 7.0 ) ); float h = vn( q * vec2( 0.3, 0.42 ) + vec2( t * 0.5, t * 0.3 ) ) * 0.5 + vn( q.yx * vec2( 0.8, 1.1 ) - vec2( t * 0.6, -t * 0.45 ) ) * 0.26; if ( far < 260.0 ) h += vn( q * 2.6 + vec2( t * 1.1, t ) ) * 0.1; if ( far < 70.0 ) h += vn( q.yx * 6.5 - vec2( t * 1.7, t * 1.3 ) ) * 0.03; return h; }`)
        .replace('#include <normal_fragment_maps>', `vec3 wn; { vec2 p = vFogW.xz; float d = length( vViewPosition ), a = 1.0 / ( 1.0 + d * 0.009 ), e = 0.1 + d * 0.0022, h0 = wv( p, d ); wn = normalize( vec3( ( h0 - wv( p + vec2( e, 0.0 ), d ) ) / e * a * 0.62, 1.0, ( h0 - wv( p + vec2( 0.0, e ), d ) ) / e * a * 0.62 ) ); normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz ); roughnessFactor = mix( 0.075, 0.27, 1.0 - a );
          float sh = max( abs( p.x ), abs( p.y ) ) - ${ISL}, big = fbm( p * 0.011 + 3.0 ); 
          diffuseColor.rgb = mix( vec3( 0.008, 0.026, 0.032 ), vec3( 0.014, 0.042, 0.046 ), smoothstep( 0.3, 0.7, big ) ); bool q = ( p.y > 0.0 && p.x > -118.0 && p.x < 140.0 && p.y > abs( p.x ) - 7.0 ) || ( p.x > 0.0 && p.y > -78.0 && p.y < 108.0 ); float edge = sh - ( q ? 7.0 : 0.0 ), foam = smoothstep( 0.9, 0.2, edge + h0 * 1.4 ) * 0.35; diffuseColor.rgb += 0.62 * foam; roughnessFactor = mix( roughnessFactor, 0.9, clamp( foam, 0.0, 1.0 ) ); }`)
        // towers mirrored in the water: looked up by compass direction, so it costs two texture reads. After dark their lights run down it in streaks
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          { vec3 v = normalize( vFogW - cameraPosition ), nn = normalize( wn * vec3( 1.7, 1.0, 1.7 ) ), rf = reflect( v, nn ); rf.y = abs( rf.y ); vec2 h = normalize( rf.xz + 1e-5 ), q = vFogW.xz + h * 600.0; vec4 T = texture2D( tPano, vec2( ( atan( q.y, q.x ) + 3.14159 ) / 6.28318, 0.5 ) ); q = vFogW.xz + h * T.y; T = texture2D( tPano, vec2( ( atan( q.y, q.x ) + 3.14159 ) / 6.28318, 0.5 ) );
            float e = rf.y / max( length( rf.xz ), 0.02 ), top = T.x * length( q ) / max( T.y, 1.0 ), cover = smoothstep( top + 0.05, top - 0.03, e ), F = 0.02 + 0.98 * pow( 1.0 - max( dot( -v, wn ), 0.0 ), 5.0 ); vec3 day = T.z * ( uSunCol * 0.62 * ( 0.35 + 0.65 * max( dot( -h, normalize( uSun.xz ) ), 0.0 ) ) + uAmb * 0.6 ); day = mix( day, airlight( vec3( h.x, 0.05, h.y ) ), 1.0 - exp( -uHaze * T.y * 0.0011 ) );
            vec3 nig = vec3( 1.0, 0.6, 0.3 ) * 0.16 * step( 0.02, T.x ) + ( T.w > 0.5 ? hueC( T.w - 1.0 ) * 1.5 * smoothstep( 0.5, 1.0, e / max( top, 0.01 ) ) : vec3( 0.0 ) ); reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, F * ( day + nig * uNight ), cover * 0.86 );
            float sp = pow( max( dot( normalize( uSun - v ), normalize( wn * vec3( 2.2, 1.0, 2.2 ) ) ), 0.0 ), 900.0 ); reflectedLight.directSpecular += uSunCol * sp * 26.0 * smoothstep( 0.35, 0.75, vn( vFogW.xz * 3.0 + uTime * 1.5 ) ); }`);
    });
    const w = new THREE.Mesh(g, m); w.position.y = WATER_Y; w.updateMatrix(); w.matrixAutoUpdate = false; w.receiveShadow = false; this.e.scene.add(w);
  }

  ramps() {
    const P = [], N = [], C = [], ix = [], box = (a, b, w, col) => { // beam between two points
      const d = new THREE.Vector3().subVectors(b, a), L = d.length(); d.divideScalar(L); const s = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), t = new THREE.Vector3().crossVectors(s, d);
      for (const [n, q] of [[s, t], [t, s.clone().negate()], [s.clone().negate(), t.clone().negate()], [t.clone().negate(), s]]) { const k = P.length / 3; for (const [e, z] of [[a, -1], [b, -1], [b, 1], [a, 1]]) { P.push(e.x + n.x * w + q.x * w * z, e.y + n.y * w + q.y * w * z, e.z + n.z * w + q.z * w * z); N.push(n.x, n.y, n.z); C.push(...col, 0); } ix.push(k, k + 2, k + 1, k, k + 3, k + 2); }
    };
    const steel = [0.42, 0.11, 0.045], V = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const r of this.city.ramps) {
      const big = r.kind === 'big', n = big ? 24 : 10, dx = -Math.sin(r.dir), dz = -Math.cos(r.dir), sx = -dz, sz = dx, w = r.w / 2, ex = big ? 1.6 : 1.35, base = Math.abs(r.x) % 74 > 7.5 && big && Math.abs(r.z) < MAP.half ? BASE_Y : 0, Y = (t) => base + r.h * Math.pow(t, ex), M2 = big ? 12 : 6;
      const Yp = (t) => { const f = t * M2, i = Math.min(M2 - 1, Math.floor(f)); return Y(i / M2) + (Y((i + 1) / M2) - Y(i / M2)) * (f - i); }, at = (t, s, y) => V(r.x + dx * r.len * t + sx * w * s, y, r.z + dz * r.len * t + sz * w * s);
      for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, y0 = Yp(a) + 0.004, y1 = Yp(b) + 0.004, nn = V(-dx * (y1 - y0), r.len / n, -dz * (y1 - y0)).normalize(), k = P.length / 3; for (const [t, s, y] of [[a, -1, y0], [a, 1, y0], [b, 1, y1], [b, -1, y1]]) { const p = at(t, s, y); P.push(p.x, p.y, p.z); N.push(nn.x, nn.y, nn.z); C.push(t * r.len, s * w, w, 1); } ix.push(k, k + 1, k + 2, k, k + 2, k + 3); const k2 = P.length / 3; for (const [t, s, y] of [[a, -1, y0], [a, 1, y0], [b, 1, y1], [b, -1, y1]]) { const p = at(t, s, y - 0.12); P.push(p.x, p.y, p.z); N.push(-nn.x, -nn.y, -nn.z); C.push(0.1, 0.09, 0.08, 0); } ix.push(k2, k2 + 2, k2 + 1, k2, k2 + 3, k2 + 2); }
      for (const s of [-1, 1]) for (let i = 0; i < n; i++) box(at(i / n, s, Yp(i / n) - 0.1), at((i + 1) / n, s, Yp((i + 1) / n) - 0.1), 0.11, steel);
      for (let i = 1; i <= n; i += big ? 1 : 3) box(at(i / n, -1, Yp(i / n) - 0.16), at(i / n, 1, Yp(i / n) - 0.16), 0.06, steel);
      if (big) { const L = []; for (let t = 0.45; t <= 1.0; t += 0.27) if (Yp(t) - 0.4 >= 1) L.push(t); for (const t of L) { for (const s of [-1, 1]) box(at(t, s * (w - 0.3) / w, base), at(t, s * (w - 0.3) / w, Yp(t) - 0.2), 0.14, steel); const h = Yp(t) - 0.3, m = Math.max(1, Math.round(h / 3)); for (let i = 0; i < m; i++) { box(at(t, -0.92, base + h * i / m), at(t, 0.92, base + h * (i + 1) / m), 0.045, steel); box(at(t, 0.92, base + h * i / m), at(t, -0.92, base + h * (i + 1) / m), 0.045, steel); } } for (let i = 0; i + 1 < L.length; i++) for (const s of [-0.92, 0.92]) { box(at(L[i], s, base + 0.3), at(L[i + 1], s, Yp(L[i + 1]) - 0.5), 0.055, steel); box(at(L[i], s, Yp(L[i]) - 0.4), at(L[i + 1], s, base + 0.3), 0.055, steel); } }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 4)); g.setIndex(ix);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide }), U = { tA: { value: this.tex.a }, tN: { value: this.tex.n }, uCar: shared.uCar, uCut: shared.uCut };
    this.e.setup(m, 'ramp', (s) => {
      Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aC; varying vec4 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = aC;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform mediump sampler2DArray tA, tN; varying vec4 vC; ${NOISE}${CUT}`).replace('#include <map_fragment>', `if ( cutaway( vFogW ) ) discard; float rr = 0.55; if ( vC.w > 0.5 ) { vec3 wd = texture( tA, vec3( vC.yx * vec2( 0.42, 0.42 ), 7.0 ) ).rgb; float pl = abs( fract( vC.x / 0.24 ) - 0.5 ); diffuseColor.rgb = wd * vec3( 0.9, 0.86, 0.8 ) * ( 0.7 + 0.5 * h21( vec2( floor( vC.x / 0.24 ), 3.0 ) ) ) * smoothstep( 0.0, 0.05, 0.49 - pl ); float ed = vC.z - abs( vC.y ); if ( ed < 0.45 ) { float st = step( 0.5, fract( ( vC.x + ed ) / 1.1 ) ); diffuseColor.rgb = mix( vec3( 0.03 ), vec3( 0.85, 0.52, 0.03 ), st ) * ( 0.7 + 0.4 * fbm( vC.xy * 3.0 ) ); } rr = 0.75; } else { diffuseColor.rgb = vC.rgb * ( 0.6 + 0.8 * fbm( vFogW.xy * 2.0 + vFogW.zz ) ); }`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rr;');
    });
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.e.scene.add(mesh);
  }

  // ---- parapet round the island: keeps slides on the map, ramps still clear it ----
  seawall() {
    const P = [], N = [], U = [], ix = [], q = (a, b, c, d, n, u) => { const k = P.length / 3; for (const p of [a, b, c, d]) P.push(...p); for (let i = 0; i < 4; i++) N.push(...n); U.push(...u.flat()); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    const w1 = I + 0.05, w0 = I - 0.75, h = 1.05, prof = [[w0 - 0.1, 0.1], [w0, 0.3], [w0, h - 0.22], [w0 - 0.1, h - 0.16], [w0 - 0.1, h], [w1 + 0.1, h], [w1 + 0.1, h - 0.16], [w1, h - 0.22], [w1, -6]];
    const S = 48; for (const [fx, fz, sx, sz] of [[0, 1, 1, 0], [1, 0, 0, -1], [0, -1, -1, 0], [-1, 0, 0, 1]]) { let v = 0; for (let j = 0; j + 1 < prof.length; j++) { const [a, ya] = prof[j], [b, yb] = prof[j + 1], L = Math.hypot(b - a, yb - ya), no = -(yb - ya) / L, ny = (b - a) / L, n = [fx * no, ny, fz * no]; for (let i = 0; i < S; i++) { const e0 = i / S * 2 - 1, e1 = (i + 1) / S * 2 - 1, pt = (r, y, e) => [fx * r + sx * r * e, y, fz * r + sz * r * e]; q(pt(a, ya, e0), pt(a, ya, e1), pt(b, yb, e1), pt(b, yb, e0), n, [[e0 * I, v], [e1 * I, v], [e1 * I, v + L], [e0 * I, v + L]]); } v += L; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aU', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(ix);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), T = { tA: { value: this.tex.a } };
    this.e.setup(m, 'seawall', (s) => { Object.assign(s.uniforms, T); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aU; varying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = aU;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform mediump sampler2DArray tA; varying vec2 vQ; ${NOISE}`).replace('#include <map_fragment>', `float jn = abs( fract( vQ.x / 6.0 ) - 0.5 ) * 6.0; diffuseColor.rgb = texture( tA, vec3( vQ * 0.5, 4.0 ) ).rgb * vec3( 1.04, 1.0, 0.93 ) * ( 0.7 + 0.45 * fbm( vQ * vec2( 0.7, 0.25 ) ) ) * smoothstep( 0.0, 0.05, 2.985 - jn + 0.03 ) * mix( 0.35, 1.0, smoothstep( -3.3, -1.6, vFogW.y ) );`); });
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.e.scene.add(mesh);
  }

  // ---- everything across the water, the quay, the marina and the boats: see shore.js and skyline.js ----
  distance() { this.shore = new Shore(this.e); }
}
