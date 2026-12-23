// How heavy a building coming down is for the physics: node test/fall.mjs "Harbor Lofts" [secs]. An air strike right on it, then the timing of every step.
import init from 'jolt-physics/wasm-compat-multithread';
import { Sim } from '../src/sim/sim.js';
const J = await init(), s = new Sim(J), b = s.city.buildings.find((x) => x.name === (process.argv[2] || 'Harbor Lofts')), S = s.structures[b.id], secs = +(process.argv[3] || 9);
for (let i = 0; i < 30; i++) s.step(1 / 60, {});
s.man.strikeAt = -1e9; s.man.queue.push({ t: 'strike', car: 1, s: 0, c: [b.x, 70, b.z], f: [b.x, 70, b.z], m: [b.x, 70, b.z], d: [0.02, -1, 0] });
const T = [], A = [], c0 = process.cpuUsage(); let out = 0, fell = 0; for (let i = 0; i < secs * 60; i++) { const t = performance.now(); s.step(1 / 60, {}); T.push(performance.now() - t); A.push(s.active); out = Math.max(out, s.outN); if (S.fallen && !fell) fell = i / 60; }
const q = [...T].sort((x, y) => x - y), st = [0, 0, 0, 0]; for (let c = b.first; c < b.first + b.count; c++) st[s.state[c]]++;
const cu = process.cpuUsage(c0); console.log('cpu per step', ((cu.user + cu.system) / 1000 / T.length).toFixed(1), b.name, 'fell at', fell.toFixed(1), 'stand/sect/loose/gone', st.join('/'), '| ms avg', (T.reduce((a, x) => a + x, 0) / T.length).toFixed(1), 'p50', q[q.length >> 1].toFixed(1), 'p95', q[Math.floor(q.length * 0.95)].toFixed(1), 'worst', q[q.length - 1].toFixed(1), 'at', (T.indexOf(q[q.length - 1]) / 60).toFixed(2), '| most active', Math.max(...A), 'lumps', s.nf ?? '-', 'out', out, 'tier', s.tier);
for (let i = 0; i < T.length; i += 60) console.log((i / 60).toFixed(0) + 's', 'avg', (T.slice(i, i + 60).reduce((a, x) => a + x, 0) / 60).toFixed(1), 'max', Math.max(...T.slice(i, i + 60)).toFixed(1), 'active', A[Math.min(A.length - 1, i + 30)]);
process.exit(0);
