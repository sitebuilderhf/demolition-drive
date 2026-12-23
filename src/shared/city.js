import { mulberry, fractureRect, polyArea, polyCentroid, resetRegions, EDGE_JOINT as J, EDGE_FINISH as F } from './util.js';
import { K, M, KDENS, AX, BASE_Y, MAP, blockCenter, BLOCK_HALF, PROPS } from './defs.js';

/* ------------------------------------------------------------------ *
 *  The city is generated twice from one seed: once in the physics
 *  worker (shapes + structure) and once on the page (meshes).
 * ------------------------------------------------------------------ */

class Builder {
  constructor(city, cfg) {
    this.city = city; this.cfg = cfg; this.rng = mulberry(cfg.seed);
    this.id = city.buildings.length;
    this.first = city.chunks.length;
    this.supports = [];
    const c = cfg;
    this.W = c.nx * c.bx; this.D = c.nz * c.bz;
    this.ts = c.ts || 0.28;
    this.y = [BASE_Y];
    for (let k = 1; k <= c.floors; k++) this.y.push(BASE_Y + c.h0 + (k - 1) * c.h);
  }
  add(kind, level, orient, o, poly, w, t, opt = {}) {
    const A = AX[orient];
    const [cu, cv] = polyCentroid(poly.p);
    const x = o[0] + A.U[0] * cu + A.V[0] * cv + A.W[0] * w;
    const y = o[1] + A.U[1] * cu + A.V[1] * cv + A.W[1] * w;
    const z = o[2] + A.U[2] * cu + A.V[2] * cv + A.W[2] * w;
    const p = poly.p.map(([u, v]) => [u - cu, v - cv]);
    let mu = 0, mv = 0;
    for (const [u, v] of p) { mu = Math.max(mu, Math.abs(u)); mv = Math.max(mv, Math.abs(v)); }
    const area = polyArea(poly.p);
    const ch = {
      id: this.city.chunks.length, b: this.id, k: kind, level, orient, x, y, z, t, p, e: poly.e, area,
      hx: Math.abs(A.U[0]) * mu + Math.abs(A.V[0]) * mv + Math.abs(A.W[0]) * t / 2,
      hy: Math.abs(A.U[1]) * mu + Math.abs(A.V[1]) * mv + Math.abs(A.W[1]) * t / 2,
      hz: Math.abs(A.U[2]) * mu + Math.abs(A.V[2]) * mv + Math.abs(A.W[2]) * t / 2,
      cu, cv, mf: opt.mf ?? M.PLASTER, mb: opt.mb ?? opt.mf ?? M.PLASTER, ms: opt.ms ?? M.RUBBLE,
      mr: opt.mr ?? opt.mf ?? M.PLASTER,
      tint: opt.tint || [1, 1, 1], tintB: opt.tintB || [1, 1, 1], det: opt.det || null, furn: opt.furn ?? -1, rebar: opt.rebar || 0,
      mass: area * t * KDENS[kind] * (opt.md || 1),
    };
    this.city.chunks.push(ch);
    return ch;
  }
  box(kind, level, x, y, z, sx, sy, sz, opt) {
    // axis aligned block drawn as a wall-type prism (U=x, V=y, W=z)
    return this.add(kind, level, 0, [x, y, z], { p: [[-sx / 2, -sy / 2], [sx / 2, -sy / 2], [sx / 2, sy / 2], [-sx / 2, sy / 2]], e: [F, F, F, F] }, 0, sz, opt);
  }
  support(s, x, z, A, chunks) { this.supports.push({ s, x, z, A, ch: chunks.map((c) => c.id) }); }

  slabs() {
    const c = this.cfg, r = this.rng, x0 = c.x - this.W / 2, z0 = c.z - this.D / 2;
    for (let k = 1; k <= c.floors; k++) {
      const roof = k === c.floors;
      for (let i = 0; i < c.nx; i++) for (let j = 0; j < c.nz; j++) {
        if (c.atrium && c.atrium(k, i, j)) continue;
        const o = [x0 + i * c.bx, this.y[k] - this.ts / 2, z0 + (j + 1) * c.bz];
        const hor = (i + j + k) % 2 === 0, low = k <= 2 && !c.fewCols; // two slabs per bay, four on the lower floors you drive through
        const pcs = fractureRect(0, 0, c.bx, c.bz, [J, J, J, J], 1, r, hor || low ? 2 : 1, !hor || low ? 2 : 1);
        pcs.forEach((p, n) => {
          const ch = this.add(K.SLAB, k, 4, o, p, 0, this.ts, {
            mf: roof ? M.ROOF : (c.floorMat ?? M.CARPET), mb: roof || !c.ceil ? M.CONCRETE : M.CEILING, ms: M.RUBBLE,
            tint: roof ? (c.roofTint || [1, 1, 1]) : (c.floorTint || [1, 1, 1]), rebar: 1,
          });
          if (c.lights && n === 0) ch.det = [{ u: 0, v: 0, w: -this.ts / 2 - 0.02, hu: 0.6, hv: 0.15, hw: 0.025, m: M.FLAT, c: [1, 0.95, 0.85], em: 3.2 }];
        });
      }
    }
  }
  columns() {
    const c = this.cfg, r = this.rng, cs = c.col || 0.46, x0 = c.x - this.W / 2, z0 = c.z - this.D / 2, ins = cs / 2 + 0.04;
    for (let s = 0; s < c.floors; s++) {
      const H = this.y[s + 1] - this.ts - this.y[s];
      for (let i = 0; i <= c.nx; i++) for (let j = 0; j <= c.nz; j++) {
        const inner = i > 0 && i < c.nx && j > 0 && j < c.nz;
        if (inner && (i + j) % 2 === 1 && c.nx > 2 && c.nz > 2) continue; // staggered interior columns
        let x = x0 + i * c.bx, z = z0 + j * c.bz;
        if (i === 0) x += ins; if (i === c.nx) x -= ins; if (j === 0) z += ins; if (j === c.nz) z -= ins;
        const pcs = fractureRect(-cs / 2, 0, cs / 2, H, [J, F, J, F], 1, r, 1, s === 0 || (s === 1 && !c.fewCols) ? 2 : 1);
        const ids = pcs.map((p) => this.add(K.COL, s, 0, [x, this.y[s], z], p, 0, cs, { mf: c.colMat ?? M.CONCRETE, mr: c.colMat ?? M.CONCRETE, ms: M.RUBBLE, rebar: 2, tint: c.colTint }));
        this.support(s, x, z, 1, ids);
      }
    }
  }
  side(n) {
    const c = this.cfg, W = this.W / 2, D = this.D / 2;
    return [
      { o: [c.x - W, c.z + D], nb: c.nx, bay: c.bx }, { o: [c.x + W, c.z + D], nb: c.nz, bay: c.bz },
      { o: [c.x + W, c.z - D], nb: c.nx, bay: c.bx }, { o: [c.x - W, c.z - D], nb: c.nz, bay: c.bz },
    ][n];
  }
  // one facade bay: rectangle minus a row of openings, broken into convex pieces
  panel(s, sd, b, spec) {
    const c = this.cfg, r = this.rng, S = this.side(sd), A = AX[sd];
    const yb = s === 0 ? this.y[0] : this.y[s] - this.ts, yt = spec.top ?? (this.y[s + 1] - this.ts);
    const h = yt - yb, w = S.bay, t = spec.t, ext = (sd % 2 === 0) ? t + 0.02 : 0;
    const uA = b === 0 ? -ext : 0, uB = b === S.nb - 1 ? w + ext : w;
    const o = [S.o[0] + A.U[0] * b * w, yb, S.o[1] + A.U[2] * b * w];
    const W = t / 2 + 0.02, level = spec.level ?? s, tint = spec.tint || c.tint || [1, 1, 1];
    const opt = { mf: spec.mf ?? c.wall, mb: spec.mb ?? M.PLASTER, ms: spec.ms ?? M.RUBBLE, mr: spec.mr ?? spec.mf ?? c.wall, tint, tintB: c.intTint };
    const holes = (spec.holes || []).slice().sort((a, z) => a.u0 - z.u0);
    const made = [], cut = spec.cut || 1.5;
    const region = (u0, v0, u1, v1, e, name, rc) => {
      if (u1 - u0 < 0.03 || v1 - v0 < 0.03) return [];
      return fractureRect(u0, v0, u1, v1, e, rc || cut, r).map((p) => { const ch = this.add(K.WALL, level, sd, o, p, W, t, opt); ch.det = []; ch.rn = name; made.push([ch, p]); return ch; });
    };
    if (!holes.length) region(uA, 0, uB, h, [J, J, J, J], 'full');
    else {
      const v0 = holes[0].v0, v1 = holes[0].v1;
      region(uA, 0, uB, v0, [J, J, F, J], 'below', spec.cutBelow);
      let u = uA;
      holes.forEach((H, i) => { const pc = region(u, v0, H.u0, v1, [J, F, J, i ? F : J], 'pier'); if (spec.pier && pc.length) this.support(s, o[0] + A.U[0] * (u + H.u0) / 2, o[2] + A.U[2] * (u + H.u0) / 2, spec.pier, pc); u = H.u1; });
      const pc = region(u, v0, uB, v1, [J, J, J, F], 'pier');
      if (spec.pier && pc.length) this.support(s, o[0] + A.U[0] * (u + uB) / 2, o[2] + A.U[2] * (u + uB) / 2, spec.pier, pc);
      region(uA, v1, uB, h, [F, J, J, J], 'above', spec.cutAbove);
    }
    const at = (name, uu, vv) => { // piece of a region under a point
      let best = null, bd = 1e9;
      for (const [ch, p] of made) if (!name || ch.rn === name) { const d = Math.hypot(ch.cu - uu, (ch.cv - vv) * 0.6); if (d < bd) { bd = d; best = ch; } }
      return best;
    };
    const outer = t / 2;
    const det = (ch, u0, v0, u1, v1, w0, w1, m, col, em) => { if (ch) ch.det.push({ u: (u0 + u1) / 2 - ch.cu, v: (v0 + v1) / 2 - ch.cv, w: (w0 + w1) / 2, hu: (u1 - u0) / 2, hv: (v1 - v0) / 2, hw: (w1 - w0) / 2, m, c: col || [1, 1, 1], em: em || 0 }); };
    // continuous horizontal mouldings, split exactly where the cracks run
    for (const B of spec.bands || []) for (const [ch, p] of made) {
      if (B.rn && ch.rn !== B.rn) continue;
      const vm = B.at ?? (B.v0 + B.v1) / 2; let lo = 1e9, hi = -1e9;
      for (let i = 0; i < p.p.length; i++) {
        const a = p.p[i], q = p.p[(i + 1) % p.p.length];
        if ((a[1] - vm) * (q[1] - vm) <= 0 && Math.abs(a[1] - q[1]) > 1e-6) { const u = a[0] + (q[0] - a[0]) * (vm - a[1]) / (q[1] - a[1]); lo = Math.min(lo, u); hi = Math.max(hi, u); }
      }
      if (hi - lo > 0.02) det(ch, lo - (B.over && b === 0 && Math.abs(lo - uA) < 0.01 ? B.d : 0), B.v0, hi + (B.over && b === S.nb - 1 && Math.abs(hi - uB) < 0.01 ? B.d : 0), B.v1, outer - 0.02, outer + B.d, B.m, B.c);
    }
    for (const H of holes) {
      const fr = spec.frame || { m: M.FLAT, c: [0.06, 0.06, 0.07], w: 0.06 }, fw = fr.w, wi = outer - (spec.inset ?? 0.14);
      const top = at('above', (H.u0 + H.u1) / 2, H.v1) || at('pier', H.u0, H.v1) || at(null, (H.u0 + H.u1) / 2, H.v1);
      const fd = 0.05;
      det(top, H.u0, H.v0, H.u0 + fw, H.v1, wi - fd, wi + fd, fr.m, fr.c); det(top, H.u1 - fw, H.v0, H.u1, H.v1, wi - fd, wi + fd, fr.m, fr.c);
      det(top, H.u0 + fw, H.v1 - fw, H.u1 - fw, H.v1, wi - fd, wi + fd, fr.m, fr.c); det(top, H.u0 + fw, H.v0, H.u1 - fw, H.v0 + fw, wi - fd, wi + fd, fr.m, fr.c);
      const nu = H.nu || 1, nv = H.nv || 1;
      for (let i = 1; i < nu; i++) { const u = H.u0 + (H.u1 - H.u0) * i / nu; det(top, u - fw / 2, H.v0, u + fw / 2, H.v1, wi - fd, wi + fd, fr.m, fr.c); }
      for (let i = 1; i < nv; i++) { const v = H.v0 + (H.v1 - H.v0) * i / nv; det(top, H.u0, v - fw / 2, H.u1, v + fw / 2, wi - fd, wi + fd, fr.m, fr.c); }
      if (H.sill) det(at('below', (H.u0 + H.u1) / 2, H.v0) || top, H.u0 - 0.1, H.v0 - 0.1, H.u1 + 0.1, H.v0, outer - 0.16, outer + 0.09, H.sill.m, H.sill.c);
      if (H.head) det(top, H.u0 - 0.12, H.v1, H.u1 + 0.12, H.v1 + 0.24, outer - 0.02, outer + 0.05, H.head.m, H.head.c);
      if (H.ac && r.chance(H.ac)) { const u = (H.u0 + H.u1) / 2; det(at('below', u, H.v0) || top, u - 0.33, H.v0 + 0.02, u + 0.33, H.v0 + 0.44, outer - 0.1, outer + 0.38, M.METAL, [0.75, 0.74, 0.7]); }
      if (H.awning) { const cc = H.awning; det(top, H.u0 - 0.1, H.v1 + 0.19, H.u1 + 0.1, H.v1 + 0.21, outer, outer + 1.16, M.FLAT, cc); if (top) top.det[top.det.length - 1].sw = -0.36; det(top, H.u0 - 0.1, H.v1 - 0.21, H.u1 + 0.1, H.v1 - 0.01, outer + 1.145, outer + 1.16, M.FLAT, cc); for (const u of [H.u0 - 0.1, H.u1 + 0.075]) det(top, u, H.v1 - 0.035, u + 0.025, H.v1 - 0.01, outer, outer + 1.15, M.FLAT, [0.12, 0.12, 0.13]); }
      if (H.blind && r.chance(H.blind)) { const d = r.range(0.25, 0.8) * (H.v1 - H.v0); det(top, H.u0 + fw, H.v1 - d, H.u1 - fw, H.v1 - fw, wi - 0.12, wi - 0.1, M.FLAT, r.pick([[0.62, 0.58, 0.5], [0.72, 0.7, 0.66], [0.35, 0.33, 0.3], [0.5, 0.42, 0.34]])); }
      if (!H.open) {
        // panes: large openings get several so they shatter one by one
        const np = H.panes || 1;
        for (let i = 0; i < np; i++) {
          const a = H.u0 + (H.u1 - H.u0) * i / np, q = H.u0 + (H.u1 - H.u0) * (i + 1) / np;
          const g = this.add(K.GLASS, level, sd, o, { p: [[a, H.v0], [q, H.v0], [q, H.v1], [a, H.v1]], e: [F, F, F, F] }, W + wi, 0.03, { mf: M.FLAT, tint: spec.glass || c.glass || [0.5, 0.6, 0.62] });
          g.lit = r.chance(0.16) ? 1 : 0;
        }
      }
    }
    return { at, det, made, o, h, w, outer };
  }
  parapet(ht, spec) {
    const c = this.cfg;
    for (let sd = 0; sd < 4; sd++) for (let b = 0; b < this.side(sd).nb; b++) this.panel(c.floors, sd, b, { ...spec, top: this.y[c.floors] + ht, level: c.floors, holes: [], cut: spec.cut || 2.6 });
  }
  interiors(dens) {
    const c = this.cfg, r = this.rng, x0 = c.x - this.W / 2, z0 = c.z - this.D / 2, th = 0.11;
    for (let s = 0; s < c.floors; s++) {
      const H = this.y[s + 1] - this.ts - this.y[s];
      const wall = (orient, o, L) => {
        if (L < 1.2) return;
        const dw = 1.1, du = r.range(0.35, Math.max(0.36, L - dw - 0.35)), op = { mf: M.PLASTER, tint: c.intTint, tintB: c.intTint, ms: M.PLASTER };
        const e = [J, J, J, J];
        if (L > 2.4 && r.chance(0.6)) {
          for (const [a, b] of [[0, du], [du + dw, L]]) for (const p of fractureRect(a, 0, b, H, e, 2.4, r)) this.add(K.PART, s, orient, o, p, 0, th, op);
          this.add(K.PART, s, orient, o, { p: [[du, 2.15], [du + dw, 2.15], [du + dw, H], [du, H]], e: [F, J, J, J] }, 0, th, op);
        } else for (const p of fractureRect(0, 0, L, H, e, 2.4, r)) this.add(K.PART, s, orient, o, p, 0, th, op);
      };
      const g = 0.27;
      for (let i = 1; i < c.nx; i++) for (let j = 0; j < c.nz; j++) if (r.chance(dens)) wall(3, [x0 + i * c.bx, this.y[s], z0 + j * c.bz + g], c.bz - 2 * g);
      for (let j = 1; j < c.nz; j++) for (let i = 0; i < c.nx; i++) if (r.chance(dens)) wall(0, [x0 + i * c.bx + g, this.y[s], z0 + j * c.bz], c.bx - 2 * g);
    }
  }
  furnish(dens, sets) {
    const c = this.cfg, r = this.rng, x0 = c.x - this.W / 2, z0 = c.z - this.D / 2;
    // id: [width, height, depth]
    const SZ = { 0: [1.5, 1.15, 0.8], 1: [1.0, 1.95, 0.42], 2: [2.0, 0.8, 0.9], 3: [1.3, 0.78, 1.3], 4: [0.9, 1.25, 0.5], 5: [1.6, 0.75, 2.0], 7: [2.4, 1.6, 0.6] };
    for (let s = 0; s < c.floors; s++) for (let i = 0; i < c.nx; i++) for (let j = 0; j < c.nz; j++) {
      if (!r.chance(dens) || (c.atrium && s > 0 && c.atrium(s, i, j))) continue;
      const f = r.pick(s === 0 && c.retail ? [7, 7, 1] : sets), z = SZ[f], rot = r.chance(0.5);
      const sx = rot ? z[2] : z[0], sz = rot ? z[0] : z[2];
      const x = x0 + (i + 0.5) * c.bx + r.range(-0.5, 0.5), zz = z0 + (j + 0.5) * c.bz + r.range(-0.5, 0.5);
      const ch = this.box(K.FURN, s, x, this.y[s] + z[1] / 2, zz, sx, z[1], sz, { md: 0.6 / Math.max(0.5, sx * sz * z[1]) });
      ch.furn = f; ch.rot = rot ? 1 : 0; ch.fc = r.int(0, 5);
    }
  }
  rooftop(items) {
    const c = this.cfg, r = this.rng, L = c.floors, y = this.y[L];
    const put = (kind, sx, sy, sz, x, z, opt) => { const ch = this.box(K.ROOFTOP, L, x, y + sy / 2, z, sx, sy, sz, { mf: M.METAL, mr: M.METAL, ...opt }); ch.roof = kind; return ch; };
    for (let n = 0; n < items; n++) put('ac', 1.7, 1.25, 1.3, c.x + r.range(-0.36, 0.36) * this.W, c.z + r.range(-0.36, 0.36) * this.D, { md: 0.5 });
    if (c.bulkhead) put('bulk', 3.2, 2.7, 2.6, c.x + this.W * 0.12, c.z - this.D * 0.1, { mf: c.wall, mr: c.wall, tint: c.tint, md: 0.35 });
    if (c.tank) put('tank', 2.5, 4.2, 2.5, c.x - this.W * 0.24, c.z + this.D * 0.2, { mf: M.WOOD, mr: M.WOOD, md: 0.3 });
    if (c.mast) { put('mast', 0.5, 11, 0.5, c.x, c.z, { md: 1 }); }
  }
  finish(info) {
    const c = this.cfg;
    this.city.buildings.push({ id: this.id, name: c.name, style: c.style, first: this.first, count: this.city.chunks.length - this.first, floors: c.floors, y: this.y, ts: this.ts, x: c.x, z: c.z, W: this.W, D: this.D, H: this.y[c.floors], supports: this.supports, sf: c.sf || 1.45, value: info.value, nx: c.nx, nz: c.nz, bx: c.bx, bz: c.bz, wall: c.wall, tint: c.tint, front: c.front });
  }
}

const eachBay = (B, fn) => { for (let s = 0; s < B.cfg.floors; s++) for (let sd = 0; sd < 4; sd++) { const nb = B.side(sd).nb; for (let b = 0; b < nb; b++) fn(s, sd, b, nb, B.side(sd).bay); } };
const STONE = { m: M.CONCRETE, c: [1.05, 1.0, 0.92] };

function brick(city, cfg) {
  const B = new Builder(city, { style: 'brick', h0: 4.1, h: 3.35, bx: 4.3, bz: 4.3, ts: 0.28, floorMat: M.WOOD, bulkhead: 1, sf: 1.42, col: 0.42, ...cfg });
  const c = B.cfg, r = B.rng; B.slabs(); B.columns();
  const aw = r.pick([[0.34, 0.05, 0.05], [0.05, 0.16, 0.1], [0.06, 0.1, 0.22], [0.3, 0.27, 0.22]]);
  const two = c.win === 2;
  eachBay(B, (s, sd, b, nb, w) => {
    const fl = s === 0 ? 0 : B.ts;
    if (s === 0 && c.retail) {
      const door = b === (nb >> 1);
      B.panel(s, sd, b, { t: 0.32, pier: 0.4, mf: M.STONE, tint: c.baseTint || [0.55, 0.53, 0.5], cut: 1.7, holes: [{ u0: 0.55, u1: w - 0.55, v0: door ? 0.02 : 0.5, v1: 3.05, nu: 3, panes: 3, nv: 1, awning: r.chance(0.6) ? aw : null }], bands: [{ rn: 'above', v0: 3.4, v1: 3.75, d: 0.1, m: M.CONCRETE, c: [0.9, 0.87, 0.8], over: 1 }] });
      return;
    }
    const v0 = fl + (s === 0 ? 1.1 : 0.85), v1 = v0 + 1.75, fr = { m: M.FLAT, c: c.frame || [0.75, 0.73, 0.68], w: 0.07 };
    const mk = (a, q) => ({ u0: a, u1: q, v0, v1, nu: 1, nv: 2, sill: STONE, head: STONE, ac: 0.12, blind: 0.6 });
    const holes = two ? [mk(w * 0.13, w * 0.13 + 1.1), mk(w * 0.87 - 1.1, w * 0.87)] : [mk(w / 2 - 0.8, w / 2 + 0.8)];
    B.panel(s, sd, b, { t: 0.32, pier: 0.4, frame: fr, holes, cut: s < 2 ? 1.7 : 2.4, cutAbove: s < 2 ? 2.2 : 9, bands: s === 0 ? [{ rn: 'above', v0: 3.45, v1: 3.7, d: 0.08, m: M.CONCRETE, c: [0.95, 0.9, 0.82], over: 1 }] : [] });
  });
  B.parapet(0.95, { t: 0.32, bands: [{ v0: 0.5, v1: 0.72, d: 0.16, m: M.CONCRETE, c: [0.95, 0.9, 0.82], over: 1 }, { v0: 0.72, v1: 0.95, d: 0.32, m: M.CONCRETE, c: [1, 0.95, 0.87], over: 1 }, { v0: 1.13, v1: 1.27, d: 0.05, m: M.CONCRETE, c: [0.95, 0.9, 0.82], over: 1 }] });
  B.interiors(0.3); B.furnish(0.62, [2, 3, 4, 5, 1]); B.rooftop(2);
  B.finish({ value: 420000 * c.floors });
}
function stucco(city, cfg) {
  const B = new Builder(city, { style: 'stucco', h0: 3.9, h: 3.2, bx: 4.6, bz: 4.4, wall: M.STUCCO, floorMat: M.TILE, sf: 1.45, col: 0.42, ...cfg });
  const c = B.cfg, r = B.rng; B.slabs(); B.columns();
  eachBay(B, (s, sd, b, nb, w) => {
    const fl = s === 0 ? 0 : B.ts, bal = s > 0 && sd % 2 === 0 && b % 2 === 1;
    const v0 = bal ? fl + 0.04 : fl + 0.9, v1 = fl + 2.45;
    const P = B.panel(s, sd, b, { t: 0.3, pier: 0.35, cut: s < 2 ? 1.7 : 2.4, cutAbove: s < 2 ? 2.3 : 9, frame: { m: M.FLAT, c: [0.1, 0.1, 0.11], w: 0.06 }, holes: [{ u0: bal ? 0.9 : 1.2, u1: bal ? w - 0.9 : w - 1.2, v0, v1, nu: 2, panes: 2, blind: 0.5, sill: bal ? null : { m: M.CONCRETE, c: [1, 1, 1] }, ac: bal ? 0 : 0.2 }] });
    if (bal) {
      const A = AX[sd], d = 1.25, u0 = 0.5, u1 = w - 0.5;
      const ch = B.add(K.ROOFTOP, s, sd, P.o, { p: [[u0, fl - 0.17], [u1, fl - 0.17], [u1, fl], [u0, fl]], e: [F, F, F, F] }, 0.33 + d / 2, d, { mf: M.CONCRETE, mr: M.CONCRETE, md: 2 });
      ch.det = []; const hu = (u1 - u0) / 2, bar = (u, v, w0, a, bb, cc) => ch.det.push({ u, v, w: w0, hu: a, hv: bb, hw: cc, m: M.FLAT, c: [0.07, 0.07, 0.08], em: 0 });
      bar(0, 1.12, d / 2 - 0.04, hu, 0.025, 0.025); for (const e of [-1, 1]) bar(e * (hu - 0.03), 1.12, 0, 0.025, 0.025, d / 2 - 0.04);
      const n = 13; for (let i = 0; i <= n; i++) bar(-hu + 0.03 + (2 * hu - 0.06) * i / n, 0.6, d / 2 - 0.04, 0.011, 0.52, 0.011);
      for (const e of [-1, 1]) for (let i = 1; i < 5; i++) bar(e * (hu - 0.03), 0.6, -d / 2 + d * i / 5, 0.011, 0.52, 0.011);
    }
  });
  B.parapet(0.8, { t: 0.3, bands: [{ v0: 0.9, v1: 1.1, d: 0.14, m: M.CONCRETE, c: [1, 1, 1], over: 1 }] });
  B.interiors(0.34); B.furnish(0.7, [2, 3, 4, 5, 1]); B.rooftop(3);
  B.finish({ value: 460000 * c.floors });
}
function office(city, cfg) {
  const B = new Builder(city, { style: 'office', h0: 4.8, h: 3.7, bx: 5.4, bz: 5.4, wall: M.PANEL, floorMat: M.CARPET, ceil: 1, lights: 1, sf: 1.5, col: 0.55, slabCut: 2.7, fewCols: 1, mast: 0, ...cfg });
  const c = B.cfg, r = B.rng; B.slabs(); B.columns();
  eachBay(B, (s, sd, b, nb, w) => {
    const fl = s === 0 ? 0 : B.ts;
    if (s === 0) { const door = b === (nb >> 1); B.panel(s, sd, b, { t: 0.3, pier: 0.3, mf: M.STONE, tint: [0.42, 0.42, 0.44], cut: 2, holes: [{ u0: 0.42, u1: w - 0.42, v0: door ? 0.02 : 0.32, v1: 3.6, nu: 3, panes: 3 }] }); return; }
    B.panel(s, sd, b, { t: 0.28, pier: 0.2, cut: s < 2 ? 2 : 2.8, cutAbove: 9, inset: 0.2, frame: { m: M.FLAT, c: [0.08, 0.085, 0.09], w: 0.055 }, holes: [{ u0: 0.34, u1: w - 0.34, v0: fl + 0.75, v1: fl + 2.75, nu: 4, panes: 2, blind: 0.3 }], bands: [{ rn: 'below', v0: 0.05, v1: 0.11, d: 0.03, m: M.PANEL, c: [0.7, 0.7, 0.7] }] });
  });
  B.parapet(1.0, { t: 0.28 });
  B.interiors(0.16); B.furnish(0.8, [0, 0, 0, 4, 1]); B.rooftop(4);
  B.finish({ value: 900000 * c.floors });
}
function tower(city, cfg) {
  const B = new Builder(city, { style: 'tower', h0: 5.6, h: 3.8, bx: 5.6, bz: 5.6, wall: M.METAL, floorMat: M.CARPET, ceil: 1, lights: 1, sf: 1.5, col: 0.62, ts: 0.32, slabCut: 2.9, fewCols: 1, mast: 1, bulkhead: 1, ...cfg });
  const c = B.cfg, r = B.rng; B.slabs(); B.columns();
  const dk = c.metal || [0.16, 0.17, 0.19];
  eachBay(B, (s, sd, b, nb, w) => {
    if (s === 0) { const door = b === (nb >> 1); B.panel(s, sd, b, { t: 0.22, mf: M.STONE, tint: [0.3, 0.3, 0.32], ms: M.RUBBLE, cut: 2.4, holes: [{ u0: 0.3, u1: w - 0.3, v0: door ? 0.02 : 0.2, v1: 4.5, nu: 3, nv: 2, panes: 3 }] }); return; }
    const mu = { m: M.METAL, c: dk, w: 0.07 };
    const P = B.panel(s, sd, b, { t: 0.16, mf: M.METAL, mb: M.PLASTER, ms: M.METAL, tint: dk, cut: 3.2, inset: 0.03, frame: mu, holes: [{ u0: 0, u1: w, v0: 0.95, v1: c.h, nu: 4, panes: 2 }] });
    const host = P.at('below', w / 2, 0.4); // vertical fins run the full storey
    for (const u of [0, w / 2]) P.det(host, u - 0.05, 0, u + 0.05, c.h, P.outer, P.outer + 0.26, M.METAL, c.fin || [0.62, 0.63, 0.65]);
  });
  B.parapet(1.5, { t: 0.18, mf: M.METAL, mb: M.METAL, ms: M.METAL, tint: dk, cut: 3 });
  B.interiors(0.08); B.furnish(0.7, [0, 0, 0, 2, 4]); B.rooftop(5);
  B.finish({ value: 1900000 * c.floors });
}
function shop(city, cfg) {
  const B = new Builder(city, { style: 'shop', h0: 4.2, h: 3.4, bx: 4.6, bz: 4.6, floorMat: M.WOOD, retail: 1, sf: 1.35, col: 0.36, ...cfg });
  const c = B.cfg, r = B.rng; B.slabs(); B.columns();
  const aw = c.awn || r.pick([[0.42, 0.05, 0.04], [0.04, 0.2, 0.12], [0.5, 0.32, 0.06], [0.05, 0.12, 0.3]]);
  eachBay(B, (s, sd, b, nb, w) => {
    const fl = s === 0 ? 0 : B.ts;
    if (s === 0) { const front = sd === (c.front ?? 0), door = front && b === (nb >> 1); B.panel(s, sd, b, front ? { t: 0.3, pier: 0.4, cut: 1.7, holes: [{ u0: 0.4, u1: w - 0.4, v0: door ? 0.02 : 0.45, v1: 2.95, nu: 3, panes: 3, awning: aw }], bands: [{ rn: 'above', v0: 3.45, v1: 3.95, d: 0.07, m: M.FLAT, c: aw.map((v) => v * 0.7) }] } : { t: 0.3, pier: 0.4, cut: 1.7, holes: r.chance(0.5) ? [{ u0: w / 2 - 0.7, u1: w / 2 + 0.7, v0: 1.3, v1: 2.8, nv: 2, sill: STONE }] : [] }); return; }
    B.panel(s, sd, b, { t: 0.3, pier: 0.4, cut: 1.7, holes: [{ u0: w / 2 - 0.85, u1: w / 2 + 0.85, v0: fl + 0.85, v1: fl + 2.4, nu: 2, sill: STONE, head: STONE, blind: 0.5, ac: 0.2 }] });
  });
  B.parapet(0.9, { t: 0.3, bands: [{ v0: 0.98, v1: 1.18, d: 0.18, m: M.CONCRETE, c: [0.95, 0.92, 0.86], over: 1 }] });
  B.interiors(0.2); B.furnish(0.9, [2, 3, 4, 1]); B.rooftop(2);
  B.finish({ value: 300000 * c.floors });
}
function warehouse(city, cfg) {
  const B = new Builder(city, { style: 'warehouse', floors: 1, h0: 7.2, h: 4, bx: 6, bz: 6, ts: 0.2, wall: M.METAL, floorMat: M.CONCRETE, sf: 1.4, col: 0.34, colMat: M.METAL, colTint: [0.45, 0.16, 0.1], slabCut: 3, ...cfg });
  const c = B.cfg, r = B.rng; B.slabs(); B.columns();
  eachBay(B, (s, sd, b, nb, w) => {
    const door = sd % 2 === 0 && b % 2 === 0;
    B.panel(s, sd, b, { t: 0.14, pier: 0.15, mf: M.METAL, mb: M.METAL, ms: M.METAL, cut: 2.4, holes: door ? [{ u0: 0.8, u1: w - 0.8, v0: 0.02, v1: 4.6, open: 1 }] : [{ u0: 0.7, u1: w - 0.7, v0: 4.6, v1: 5.9, nu: 5, panes: 2 }] });
  });
  B.parapet(0.5, { t: 0.14, mf: M.METAL, mb: M.METAL, ms: M.METAL });
  B.furnish(0.55, [7, 1]); B.rooftop(4);
  B.finish({ value: 700000 });
}
const MAKE = { brick, stucco, office, tower, shop, warehouse };

export function generateCity(seed = 11) {
  resetRegions();
  const rng = mulberry(seed);
  const city = { chunks: [], buildings: [], props: [], ramps: [], blocks: [], parks: [], lots: [] };
  const X = (i) => blockCenter(i), inner = BLOCK_HALF - MAP.walk;
  let sd = seed * 101;
  const put = (type, i, j, dx, dz, o) => MAKE[type](city, { seed: ++sd, x: X(i) + dx, z: X(j) + dz, ...o });
  const red = { wall: M.BRICK_RED }, brown = { wall: M.BRICK_BROWN }, pale = { wall: M.BRICK_PALE };

  // ---- row 0 (north edge) -------------------------------------------------
  put('shop', 0, 0, 13, 13, { name: 'Corner Mart', nx: 3, nz: 3, floors: 1, ...pale, front: 0 });
  city.lots.push({ x: X(0), z: X(0), kind: 'gas' });
  put('brick', 1, 0, -11, 11, { name: 'Harbor Lofts', nx: 5, nz: 5, floors: 5, win: 2, retail: 1, tank: 1, ...red });
  put('shop', 1, 0, 14, -12, { name: 'Mill Row', nx: 3, nz: 4, floors: 2, ...brown, front: 1 });
  put('tower', 2, 0, 0, 0, { name: 'Meridian Tower', nx: 4, nz: 4, floors: 14, glass: [0.42, 0.56, 0.62] });
  put('stucco', 3, 0, -12, 10, { name: 'Palm Court', nx: 4, nz: 5, floors: 6, tint: [1.0, 0.86, 0.7] });
  put('brick', 3, 0, 13, -9, { name: 'Foundry 9', nx: 4, nz: 5, floors: 4, win: 1, ...brown, retail: 1 });
  // ---- row 1 ---------------------------------------------------------------
  put('stucco', 0, 1, -10, 0, { name: 'Bayview Flats', nx: 4, nz: 7, floors: 5, tint: [0.96, 0.95, 0.92] });
  put('shop', 0, 1, 15, 10, { name: 'Kessler & Sons', nx: 3, nz: 4, floors: 2, ...red, front: 1 });
  put('office', 1, 1, 3, -4, { name: 'Civic Exchange', nx: 5, nz: 4, floors: 8 });
  put('brick', 2, 1, -12, -11, { name: 'The Archer', nx: 4, nz: 4, floors: 6, win: 2, retail: 1, tank: 1, ...brown });
  put('brick', 2, 1, 12, 12, { name: 'Union Hall', nx: 5, nz: 4, floors: 4, win: 1, retail: 1, ...red });
  put('shop', 2, 1, 13, -14, { name: 'Night Owl Diner', nx: 4, nz: 3, floors: 1, ...pale, front: 0 });
  put('office', 3, 1, -8, 0, { name: 'Northline Offices', nx: 4, nz: 5, floors: 6 });
  city.lots.push({ x: X(3) + 16, z: X(1), kind: 'parking' });
  // ---- row 2 ---------------------------------------------------------------
  put('warehouse', 0, 2, -8, -12, { name: 'Pier 4 Storage', nx: 5, nz: 3, tint: [0.62, 0.68, 0.72] });
  put('warehouse', 0, 2, 4, 13, { name: 'Dockside Freight', nx: 5, nz: 3, tint: [0.75, 0.42, 0.3] });
  put('tower', 1, 2, 2, 0, { name: 'Kepler Tower', nx: 4, nz: 4, floors: 16, glass: [0.36, 0.44, 0.5], metal: [0.3, 0.27, 0.23], fin: [0.75, 0.66, 0.5] });
  city.parks.push({ x: X(2), z: X(2) });
  put('stucco', 3, 2, 11, -9, { name: 'Seabright', nx: 5, nz: 5, floors: 7, tint: [0.86, 0.93, 0.95] });
  put('shop', 3, 2, -13, 14, { name: 'Tide Records', nx: 4, nz: 3, floors: 2, ...red, front: 3 });
  // ---- row 3 (south edge) ----------------------------------------------------
  city.lots.push({ x: X(0), z: X(3), kind: 'yard' });
  put('brick', 1, 3, 11, -9, { name: 'Calder Building', nx: 5, nz: 5, floors: 5, win: 1, retail: 1, ...pale });
  put('shop', 1, 3, -12, 13, { name: 'Second Street', nx: 4, nz: 4, floors: 2, ...brown, front: 2 });
  put('office', 2, 3, 4, 2, { name: 'Port Authority', nx: 6, nz: 4, floors: 5 });
  put('warehouse', 3, 3, 0, -10, { name: 'Cold Store', nx: 6, nz: 4, tint: [0.85, 0.86, 0.84] });
  city.lots.push({ x: X(3), z: X(3) + 16, kind: 'containers' });

  // ---- stunt ramps: x,z = foot of the ramp, dir = heading (radians, 0 = -z), curved take-off ----
  city.ramps.push(
    { x: X(2) + 27, z: X(2), dir: Math.PI / 2, len: 38, w: 8, h: 10.5, kind: 'big' },     // park -> Kepler Tower, 4th floor
    { x: X(0) - 22, z: X(3) + 6, dir: -Math.PI / 2, len: 34, w: 8, h: 8.5, kind: 'big' },  // yard -> Calder Building
    { x: 3.6, z: -52, dir: 0, len: 9, w: 4.4, h: 1.9, kind: 'kick' },
    { x: -3.6, z: 60, dir: Math.PI, len: 9, w: 4.4, h: 1.9, kind: 'kick' },
    { x: -78, z: 3.6, dir: -Math.PI / 2, len: 9, w: 4.4, h: 1.9, kind: 'kick' },
    { x: 82, z: -3.6, dir: Math.PI / 2, len: 9, w: 4.4, h: 1.9, kind: 'kick' },
    { x: 0, z: -146, dir: 0, len: 15, w: 9, h: 4.6, kind: 'big' },                          // off the end of the avenue, into the bay
  );
  for (const r of city.ramps.filter((q) => q.kind === 'kick')) city.ramps.push({ ...r, x: r.x - Math.sin(r.dir) * 2 * r.len, z: r.z - Math.cos(r.dir) * 2 * r.len, dir: r.dir + Math.PI }); // street ramps work from both sides
  placeProps(city, mulberry(seed + 5), X, inner);
  placeTraffic(city, mulberry(seed + 23), X);
  return city;
}

function placeProps(city, r, X, inner) {
  const P = city.props;
  const free = (x, z, m) => {
    for (const b of city.buildings) if (Math.abs(x - b.x) < b.W / 2 + m && Math.abs(z - b.z) < b.D / 2 + m) return false;
    for (const q of city.ramps) { const dx = -Math.sin(q.dir), dz = -Math.cos(q.dir), a = (x - q.x) * dx + (z - q.z) * dz, b = Math.abs((x - q.x) * dz - (z - q.z) * dx); if (a > -14 && a < q.len + 16 && b < q.w / 2 + m) return false; }
    return true;
  };
  const add = (type, x, z, yaw = 0, y = null, o = {}) => { const h = PROPS[type].h[1]; P.push({ type, x, y: (y ?? BASE_Y) + h, z, yaw, seed: r.int(0, 1e6), ...o }); };
  const R = MAP.road / 2, N = MAP.n;
  const cars = ['sedan', 'sedan', 'sedan', 'suv', 'suv', 'van'];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const cx = X(i), cz = X(j), e = BLOCK_HALF - 1.0;
    for (let sd = 0; sd < 4; sd++) {
      const A = AX[sd], ux = A.U[0], uz = A.U[2], wx = A.W[0], wz = A.W[2];
      const at = (u, w) => [cx + ux * u + wx * w, cz + uz * u + wz * w];
      for (const u of [-20, 0, 20]) { const [x, z] = at(u, e); if (free(x, z, 1)) add('lamp', x, z, Math.atan2(wx, wz)); }
      for (const u of [-25, -13.5, -7, 7, 13.5, 25]) if (r.chance(0.55)) { const [x, z] = at(u + r.range(-0.6, 0.6), e - 0.35); if (free(x, z, 1.7)) add('tree', x, z, r.range(0, 6.28)); }
      if (r.chance(0.7)) { const [x, z] = at(r.pick([-17, 10, 16]), e + 0.05); if (free(x, z, 1)) add('hydrant', x, z, Math.atan2(wx, wz)); }
      if (r.chance(0.6)) { const [x, z] = at(r.range(-10, 10), e - 1.1); if (free(x, z, 1)) add('bench', x, z, Math.atan2(wx, wz)); }
      if (r.chance(0.7)) { const [x, z] = at(r.pick([-22.5, 22.5, 4]), e - 0.6); if (free(x, z, 1)) add('bin', x, z, 0); }
      // parked cars along the kerb
      for (const u of [-18.5, -12, -5.5, 5.5, 12, 18.5]) if (r.chance(0.36)) {
        const [x, z] = at(u, BLOCK_HALF + 1.35); const type = r.pick(cars);
        if (free(x, z, 2) && Math.abs(x) < MAP.half + 6 && Math.abs(z) < MAP.half + 6) add(type, x, z, Math.atan2(ux, uz) + (r.chance(0.5) ? Math.PI : 0) + r.range(-0.03, 0.03), 0);
      }
    }
    for (const [a, b] of [[-1, 1], [1, -1]]) { const x = cx + a * (e - 0.4), z = cz + b * (e - 0.4); if (free(x, z, 1)) add('signal', x, z, Math.atan2(-a, 0)); }
  }
  // gas station
  const G = [X(0) - 9, X(0) - 6];
  for (const dx of [-5, 0, 5]) add('pump', G[0] + dx, G[1], 0);
  add('tanker', G[0] - 1, G[1] - 9.5, Math.PI / 2 + 0.05);
  add('sedan', G[0] + 5, G[1] + 3, Math.PI / 2, BASE_Y); add('suv', G[0] - 4.5, G[1] + 3.1, -Math.PI / 2, BASE_Y);
  for (let i = 0; i < 6; i++) add('barrel', X(0) + 4 + (i % 3) * 0.75, X(0) - 18 + (i / 3 | 0) * 0.75, r.range(0, 6));
  // parking lot
  for (let i = 0; i < 6; i++) for (const s of [0, 1]) if (r.chance(0.72)) add(r.pick(cars), X(3) + 11.5 + s * 9.5, X(1) - 17 + i * 6.4, Math.PI / 2 + s * Math.PI + r.range(-0.05, 0.05), BASE_Y);
  // stunt yard: barrels, crates, cones
  const Y = [X(0), X(3)];
  for (let k = 0; k < 3; k++) { const bx = Y[0] - 14 + k * 13, bz = Y[1] - 15; for (let y = 0; y < 3; y++) for (let i = 0; i < 4 - y; i++) for (let q = 0; q < 2; q++) add('crate', bx + (i + y / 2) * 1.04, bz + q * 1.04, 0, BASE_Y + y * 1.005); }
  for (let i = 0; i < 10; i++) add('barrel', Y[0] + 17 + (i % 5) * 0.72, Y[1] - 8 + (i / 5 | 0) * 0.72, r.range(0, 6));
  for (let i = 0; i < 7; i++) add('cone', Y[0] - 20 + i * 4, Y[1] + 14, 0);
  add('truck', Y[0] + 14, Y[1] + 19, Math.PI / 2, BASE_Y);
  // containers, stacked
  const Q = [X(3), X(3) + 16];
  for (let i = 0; i < 6; i++) { add('container', Q[0] - 17 + i * 3.0, Q[1], 0, BASE_Y); if (i % 2 === 0 || i === 3) add('container', Q[0] - 17 + i * 3.0, Q[1] + 0.1, 0.03, BASE_Y + 2.62); }
  for (let i = 0; i < 8; i++) add('barrel', Q[0] + 6 + (i % 4) * 0.75, Q[1] + 2 + (i / 4 | 0) * 0.75, 0);
  add('truck', Q[0] + 15, Q[1] - 2, 0.1, BASE_Y);
  // street traffic, stopped
  add('bus', -4.0, 22, 0, 0); add('bus', 74 + 4, -30, 0.02, 0); add('tanker', -74 + 4.2, 40, 0.02, 0);
  add('truck', 4.2, 95, Math.PI, 0); add('van', 30, -4, Math.PI / 2, 0); add('sedan', -30, 3.8, Math.PI / 2, 0); add('sedan', -52, 78, Math.PI / 2, 0); add('suv', 70.2, 62, 0, 0);
  for (let i = 0; i < 5; i++) add('barrier', -6 + i * 3, MAP.half + 4.5, 0.05 * (i - 2), 0);
  for (let i = 0; i < 4; i++) add('cone', 6.4, -44 - i * 3, 0, 0);
  // park furniture and trees
  const K2 = city.parks[0];
  for (let i = 0; i < 26; i++) { const x = K2.x + r.range(-23, 23), z = K2.z + r.range(-23, 23); if (free(x, z, 2.5) && P.every((q) => q.type !== 'tree' || Math.hypot(q.x - x, q.z - z) > 4.2)) add('tree', x, z, r.range(0, 6.28)); }
  for (let i = 0; i < 4; i++) add('bench', K2.x - 16 + i * 10, K2.z + (i % 2 ? 9 : -9), i % 2 ? Math.PI : 0);
  // the promenade between the outer road and the sea wall: lamps along the kerb, trees between them, benches that look at the water, a few parked cars. Its own dice, so nothing else in the city moves
  const d = mulberry(4711), E0 = MAP.half + R, put = (type, x, z, yaw, m = 1.2, y = BASE_Y) => { if (free(x, z, m)) P.push({ type, x, y: y + PROPS[type].h[1], z, yaw, seed: d.int(0, 1e6) }); };
  for (let sd = 0; sd < 4; sd++) {
    const A = AX[sd], ux = A.U[0], uz = A.U[2], wx = A.W[0], wz = A.W[2], out = Math.atan2(wx, wz), at = (u, w) => [ux * u + wx * w, uz * u + wz * w];
    for (let k = -7; k <= 7; k++) put('lamp', ...at(k * 20.5, E0 + 1.2), out + Math.PI);
    for (let k = -7; k < 7; k++) { const u = (k + 0.5) * 20.5; if (k % 2 === 0) put('tree', ...at(u, E0 + 3.4), d.range(0, 6.28), 2.4); for (const o of [-2.1, 2.1]) if (d.chance(0.8)) put('bench', ...at(u + o, E0 + 10.6), out); if (d.chance(0.7)) put('bin', ...at(u + 4.2, E0 + 10.7), 0); }
    for (let k = 0; k < 4; k++) { const c = X(k) + d.range(-16, 16); if (d.chance(0.75)) put(d.pick(cars), ...at(c, E0 - 1.35), Math.atan2(ux, uz) + (d.chance(0.5) ? Math.PI : 0) + d.range(-0.03, 0.03), 2, 0); }
    const c = E0 + 6.4, [x, z] = at(c, c); put('lamp', x, z, out + Math.PI * 0.75); for (const o of [-1, 1]) { const [bx, bz] = at(c + o * 2.4, c - o * 2.4); put('bench', bx, bz, out + Math.PI * 0.25); } // the four corners
  }
}

/** Cars that drive: each circles one block, keeping right. A loop is only used when nothing is parked or built across it. */
export const LOOP = { half: MAP.pitch / 2 - 3.55, corner: 6 };
/** Point and heading at distance s along the rounded square round a block centre (x, z), driven with the block on the right. */
export function loopAt(x, z, s) {
  const H = LOOP.half, c = LOOP.corner, a = 2 * (H - c), b = Math.PI / 2 * c, side = a + b, L = side * 4; s = ((s % L) + L) % L; const k = Math.floor(s / side), u = s - k * side;
  let px, pz, yaw; if (u < a) { px = -(H - c) + u; pz = -H; yaw = Math.PI / 2; } else { const t = (u - a) / c; px = H - c + Math.sin(t) * c; pz = -H + c - Math.cos(t) * c; yaw = Math.PI / 2 - t; }
  for (let i = 0; i < k; i++) [px, pz] = [-pz, px]; yaw -= k * Math.PI / 2; return [x + px, z + pz, yaw, L];
}
function placeTraffic(city, r, X) {
  const L = loopAt(0, 0, 0)[3], P = city.props, solid = P.filter((p) => !['lamp', 'signal'].includes(p.type));
  const near = (x, z) => solid.some((p) => { const h = PROPS[p.type].h, c = Math.cos(p.yaw), s = Math.sin(p.yaw), dx = x - p.x, dz = z - p.z; return Math.abs(dx * c - dz * s) < h[0] + 1.25 && Math.abs(dx * s + dz * c) < h[2] + 1.25; })
    || city.ramps.some((q) => { const dx = -Math.sin(q.dir), dz = -Math.cos(q.dir), a = (x - q.x) * dx + (z - q.z) * dz, b = Math.abs((x - q.x) * dz - (z - q.z) * dx); return a > -5 && a < q.len + 5 && b < q.w / 2 + 1.4; });
  const loops = []; for (let i = 0; i < MAP.n; i++) for (let j = 0; j < MAP.n; j++) { let ok = true; for (let s = 0; ok && s < L; s += 1) { const [x, z] = loopAt(X(i), X(j), s); if (near(x, z)) ok = false; } if (ok) loops.push([X(i), X(j)]); }
  city.loops = loops; const types = ['sedan', 'sedan', 'suv', 'sedan', 'van'];
  loops.forEach(([x, z]) => { for (let k = 0, n = loops.length > 6 ? 2 : 3; k < n; k++) { const s = L * (k + r.range(0.1, 0.6)) / n, type = r.pick(types), [px, pz, yaw] = loopAt(x, z, s); P.push({ type, x: px, y: PROPS[type].h[1], z: pz, yaw, seed: r.int(0, 1e6), drive: { x, z, s, v: r.range(8.5, 12.5) } }); } });
}
