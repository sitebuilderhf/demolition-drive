// Physics runs here, off the main thread, at a fixed 60 steps per simulated second.
if (typeof SharedArrayBuffer === 'undefined') globalThis.SharedArrayBuffer = new WebAssembly.Memory({ initial: 0, maximum: 0, shared: true }).buffer.constructor; // the SIMD build only needs the type to exist
import init from 'jolt-physics/wasm-compat-multithread';
import { Sim } from './sim.js';

let sim, input = {}, scale = 1, paused = true, acc = 0, last = 0, load = 0; const DT = 1 / 60;
function tick() {
  const t0 = performance.now(); sim.step(DT, input); const n = sim.outN, ids = sim.outIds.slice(0, n), xf = sim.outXf.slice(0, n * 7), gone = Int32Array.from(sim.gone); sim.gone.length = 0;
  const ms = performance.now() - t0; load += (ms - load) * 0.1;
  postMessage({ t: 'tick', tick: sim.tick, n, ids, xf, gone, car: sim.car.state.slice(), man: sim.man.state.slice(), gren: sim.man.nout ? sim.man.out.slice(0, sim.man.nout * 6) : null, events: sim.events.slice(), score: sim.score, active: sim.active, ms: load, hp: sim.tick % 12 === 0 ? sim.powers.hp.slice() : null, leveled: sim.structures.reduce((a, s) => a + (s.fallen ? 1 : 0), 0) }, [ids.buffer, xf.buffer, gone.buffer]);
}
function loop() {
  const now = performance.now(), d = Math.min(0.1, (now - last) / 1000); last = now; if (!paused) { acc += d * scale; let k = 0; while (acc >= DT && k < 3) { tick(); acc -= DT; k++; } if (k === 3) acc = Math.min(acc, DT); }
  setTimeout(loop, acc > DT * 0.7 && !paused ? 0 : 2);
}
onmessage = async ({ data: m }) => {
  if (m.t === 'init') {
    const J = await init(); postMessage({ t: 'progress', v: 0.4 }); sim = new Sim(J, m.seed); for (let i = 0; i < 20; i++) sim.step(DT, {}); sim.gone.length = 0; sim.score = 0; last = performance.now(); loop(); postMessage({ t: 'ready', pieces: sim.NC }); tick();
  } else if (m.t === 'input') input = m.input; else if (m.t === 'fire' || m.t === 'use' || m.t === 'det' || m.t === 'strike' || m.t === 'meteors') sim.man.queue.push(m); else if (m.t === 'hop') sim.powers.hop(); else if (m.t === 'horn') sim.powers.horn(); else if (m.t === 'give') sim.powers.give(m.k, m.v); else if (m.t === 'car') sim.car.profile(m.id); else if (m.t === 'world') sim.powers.world(m.mods); else if (m.t === 'scale') scale = m.v; else if (m.t === 'pause') { paused = m.v; last = performance.now(); acc = 0; }
  else if (m.t === 'test') { // used by the automated checks
    if (m.place) sim.car.place(...m.place); if (m.vel) { sim.v1.Set(...m.vel); sim.bi.SetLinearVelocity(sim.car.rec.id, sim.v1); for (const w of sim.car.wheels) w.SetAngularVelocity(Math.hypot(...m.vel) / 0.384); } if (m.steps) for (let i = 0; i < m.steps; i++) { sim.step(DT, m.input || input); const n = sim.outN; const ids = sim.outIds.slice(0, n), xf = sim.outXf.slice(0, n * 7), gone = Int32Array.from(sim.gone); sim.gone.length = 0; postMessage({ t: 'tick', tick: sim.tick, n, ids, xf, gone, car: sim.car.state.slice(), events: sim.events.slice(), score: sim.score, active: sim.active, ms: load, leveled: 0 }); } postMessage({ t: 'tested', id: m.id });
  }
};
