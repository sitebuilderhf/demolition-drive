// Packs CC0 photo scans (2K, polyhaven.com) for the material library. Per layer: NN_name.a.webp = colour x baked shade,
// NN_name.m.webp = four grey maps in one picture (normal x | normal y / roughness | height), so no detail is lost to colour subsampling.
// node tools/assets.mjs SCANS [layer...]   reads SCANS/<id>.{d,n,r,a,h}.jpg
import sharp from 'sharp';
const [,, SRC, ...only] = process.argv, OUT = 'src/assets/mat';
const L = [ // file, scan, saturation, target mean (sRGB), roughness bias, contrast, size
  ['00_brick_red', 'brick_wall_006', 0.72, [126, 85, 73], 0.05, 1.05, 2048], ['01_brick_brown', 'factory_brick', 0.9, [140, 110, 90], 0.05, 1.05, 2048], ['02_brick_pale', 'white_sandstone_blocks_02', 0.72, [186, 172, 148], 0.08, 1, 2048],
  ['03_panel', 'concrete_wall_008', 0.18, [184, 181, 174], 0, 1.35, 2048], ['04_concrete', 'concrete_layers_02', 0.3, [150, 147, 140], 0.03, 1.15, 2048], ['05_rubble', 'concrete_debris', 0.55, [148, 139, 128], 0.08, 1.1, 2048],
  ['06_plaster', 'painted_plaster_wall', 0.35, [210, 205, 196], 0, 1.2, 1024], ['07_wood', 'wood_floor', 0.9, [150, 108, 72], 0, 1.1, 1024], ['08_carpet', 'dirty_carpet', 0.1, [108, 110, 116], 0.1, 1, 1024],
  ['09_tile', 'floor_tiles_06', 0.5, [176, 170, 162], -0.15, 1, 1024], ['10_ceiling', 'white_stucco', 0.3, [216, 214, 208], 0.05, 1, 1024], ['11_roof', 'worn_asphalt', 0.35, [112, 108, 102], 0.08, 1, 2048],
  ['12_stone', 'granite_tile_04', 0.3, [182, 178, 171], -0.14, 1.1, 2048], ['13_metal', 'corrugated_iron_03', 0.25, [168, 171, 174], -0.2, 1.1, 1024], ['14_stucco', 'beige_wall_002', 0.35, [214, 208, 198], 0.1, 1.2, 2048], ['15_flat', 'plastered_wall', 0, [238, 238, 238], -0.2, 0.8, 1024],
  ['16_asphalt', 'asphalt_pit_lane', 0.12, [88, 88, 90], 0, 1.35, 2048], ['17_walk', 'concrete_pavement', 0.35, [160, 154, 145], 0, 1.15, 2048], ['18_grass', 'leafy_grass', 0.9, [100, 108, 60], 0.1, 1.1, 2048], ['19_paver', 'brick_pavement_03', 0.5, [142, 136, 128], -0.08, 1.05, 2048], ['20_road', 'asphalt_02', 0.15, [92, 92, 94], 0.05, 1.1, 2048],
  ['22_grime', 'dirty_concrete', 0.6, [150, 145, 136], 0, 1.1, 2048],
];
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v), todo = L.filter((l) => !only.length || only.includes(l[0])); let bytes = 0;
async function one([name, id, sat, mean, rb, con, S]) {
  const N = S * S, f = (k) => `${SRC}/${id}.${k}.jpg`, raw = (k, c) => { let s = sharp(f(k)).flip().resize(S, S, { kernel: 'lanczos3' }).toColourspace(c === 1 ? 'b-w' : 'srgb').removeAlpha(); return s.raw().toBuffer(); }; // flipped: v runs up the wall
  const [d, n, r, a, h] = await Promise.all([raw('d', 3), raw('n', 3), raw('r', 1), raw('a', 1), raw('h', 1)]);
  const px = new Float32Array(N * 3), m = [0, 0, 0]; for (let i = 0; i < N; i++) { const o = i * 3, l = d[o] * 0.3 + d[o + 1] * 0.59 + d[o + 2] * 0.11, ao = 0.5 + 0.5 * a[i] / 255; for (let k = 0; k < 3; k++) { const v = (l + (d[o + k] - l) * sat) * ao; px[o + k] = v; m[k] += v / N; } }
  const A = Buffer.alloc(N * 3); for (let i = 0; i < N * 3; i++) { const t = mean[i % 3]; A[i] = clamp(t + (px[i] * t / m[i % 3] - t) * con); }
  // height: take out slow swells (they would make parallax swim), then stretch what is left to the full range
  const wide = await sharp(await sharp(h, { raw: { width: S, height: S, channels: 1 } }).resize(64, 64).blur(3).toColourspace('b-w').raw().toBuffer(), { raw: { width: 64, height: 64, channels: 1 } }).resize(S, S, { kernel: 'cubic' }).toColourspace('b-w').raw().toBuffer();
  const H = new Float32Array(N), hist = new Uint32Array(1024); for (let i = 0; i < N; i++) { H[i] = h[i] - wide[i]; hist[Math.max(0, Math.min(1023, Math.round((H[i] + 256) * 2)))]++; } const pc = (q) => { let s = 0; for (let i = 0; i < 1024; i++) if ((s += hist[i]) >= q * N) return i / 2 - 256; }, lo = pc(0.004), hi = Math.max(lo + 2, pc(0.99));
  const M = Buffer.alloc(N * 4); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, p = y * 2 * S + x; M[p] = n[i * 3]; M[p + S] = n[i * 3 + 1]; M[p + 2 * N] = Math.max(8, clamp(r[i] + rb * 255)); M[p + 2 * N + S] = clamp((H[i] - lo) / (hi - lo) * 255); }
  const q = S > 1024 ? 66 : 74, w1 = await sharp(A, { raw: { width: S, height: S, channels: 3 } }).webp({ quality: q, smartSubsample: true, effort: 5 }).toFile(`${OUT}/${name}.a.webp`), w2 = await sharp(M, { raw: { width: S * 2, height: S * 2, channels: 1 } }).webp({ quality: q - 8, effort: 5 }).toFile(`${OUT}/${name}.m.webp`); bytes += w1.size + w2.size; console.log(name, (w1.size / 1e6).toFixed(2), (w2.size / 1e6).toFixed(2), 'height', lo, hi);
}
await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) await one(todo.shift()); })); console.log((bytes / 1e6).toFixed(1), 'MB');
