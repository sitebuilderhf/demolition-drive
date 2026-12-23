// node test/quay.mjs: the stone quay outside the sea wall holds a car, and driving off its edge ends in the water and back on the street.
import init from 'jolt-physics/wasm-compat-multithread';
import { Sim } from '../src/sim/sim.js'; import { MAP, QUAY } from '../src/shared/defs.js';
const s = new Sim(await init()), c = s.car, run = (sec, inp, cb) => { for (let i = 0; i < sec * 60; i++) { s.step(1 / 60, inp); cb && cb(i); } }, d = MAP.island + 3.5; let bad = 0; const ok = (n, v, m) => { if (!v) bad++; console.log(v ? 'ok ' : 'BAD', n, m); };
for (const [n, x, z, yaw] of [['south', 40, d, Math.PI / 2], ['east', d, 20, 0]]) {
  c.place(x, QUAY.y + 0.6, z, yaw); run(2, {}); ok(n + ' rests', Math.abs(c.p[1] - QUAY.y) < 0.4 && c.u[1] > 0.95, c.p.map((v) => v.toFixed(1)).join(' '));
  c.place(x, QUAY.y + 0.2, z, n === 'south' ? 0 : Math.PI / 2); let low = 9; run(6, { throttle: 0.6 }, () => (low = Math.min(low, c.p[1]))); ok(n + ' off the edge and back', low < -2.4 && Math.abs(c.p[0]) < MAP.island && Math.abs(c.p[2]) < MAP.island, `low ${low.toFixed(1)}, now ${c.p.map((v) => v.toFixed(1)).join(' ')}`);
}
console.log(bad ? 'FAILED ' + bad : 'all ok'); process.exit(bad ? 1 : 0);
