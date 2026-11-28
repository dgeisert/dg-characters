// MB: a mesh builder that bakes primitives into one flat-shaded, vertex-coloured triangle soup. Everything
// low-poly in the game (props, furniture, vehicles, landmarks, animals, people) is built with it. It lives in its own
// module so src/animals.js and people.js can use it without importing all of models.js; models.js
// re-exports it, so `import { MB } from './models.js'` keeps working everywhere.
import * as THREE from './three.js';

const _c = new THREE.Color();
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();

// the primitives' triangles before they're placed, by shape and size: building a BoxGeometry (or a cylinder, an
// icosahedron) and un-indexing it every time costs more than the rest of add(); the same shape again is a copy
const TPL = new Map();
function tpl(t, a, b, c, d, e, make) {
  const k = t + a + ',' + b + ',' + c + ',' + d + ',' + e;
  let arr = TPL.get(k);
  if (!arr) { if (TPL.size > 6000) TPL.clear(); arr = t === 'b' ? boxTris(a, b, c) : make().toNonIndexed().attributes.position.array; TPL.set(k, arr); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr.slice(), 3));
  return g;
}

// new THREE.BoxGeometry(w, h, d).toNonIndexed()'s positions, value for value (the same planes in the same order, the
// same arithmetic), without building the indexed geometry first: walls and slabs are mostly boxes of their own size
function boxTris(width, height, depth) {
  const out = new Float32Array(108); let o = 0;
  const plane = (u, v, w, udir, vdir, W, H, D) => { // BoxGeometry's buildPlane with one segment each way
    const wh = W / 2, hh = H / 2, dh = D / 2, vs = [];
    for (let iy = 0; iy < 2; iy++) { const y = iy * (H / 1) - hh; for (let ix = 0; ix < 2; ix++) { const x = ix * (W / 1) - wh, p = [0, 0, 0]; p[u] = x * udir; p[v] = y * vdir; p[w] = dh; vs.push(p); } }
    for (const q of [vs[0], vs[2], vs[1], vs[2], vs[3], vs[1]]) { out[o++] = q[0]; out[o++] = q[1]; out[o++] = q[2]; }
  };
  plane(2, 1, 0, -1, -1, depth, height, width); plane(2, 1, 0, 1, -1, depth, height, -width);
  plane(0, 2, 1, 1, 1, width, depth, height); plane(0, 2, 1, 1, -1, width, depth, -height);
  plane(0, 1, 2, 1, -1, width, height, depth); plane(0, 1, 2, -1, -1, width, height, -depth);
  return out;
}

export class MB {
  constructor() { this.pos = []; this.nrm = []; this.col = []; }
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    tmpM.compose(tmpP.set(x, y, z), tmpQ.setFromEuler(tmpE.set(rx, ry, rz)), tmpS.set(sx, sy, sz));
    g.applyMatrix4(tmpM);
    g.computeVertexNormals();
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    _c.set(color);
    const shade = Array.isArray(color) ? null : null;
    for (let i = 0; i < p.length; i += 3) {
      this.pos.push(p[i], p[i + 1], p[i + 2]); this.nrm.push(n[i], n[i + 1], n[i + 2]);
      this.col.push(_c.r, _c.g, _c.b);
    }
    return this;
  }
  box(w, h, d, color, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) { return this.add(tpl('b', w, h, d, 0, 0, () => new THREE.BoxGeometry(w, h, d)), color, x, y + h / 2, z, rx, ry, rz); }
  // box centred at y (not base)
  boxc(w, h, d, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(tpl('b', w, h, d, 0, 0, () => new THREE.BoxGeometry(w, h, d)), color, x, y, z, rx, ry, rz); }
  cyl(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 6, rx = 0, ry = 0, rz = 0) { return this.add(tpl('c', rt, rb, h, seg, 0, () => new THREE.CylinderGeometry(rt, rb, h, seg)), color, x, y + h / 2, z, rx, ry, rz); }
  cylc(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 6, rx = 0, ry = 0, rz = 0) { return this.add(tpl('c', rt, rb, h, seg, 0, () => new THREE.CylinderGeometry(rt, rb, h, seg)), color, x, y, z, rx, ry, rz); }
  blob(r, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, detail = 0) { return this.add(tpl('i', r, detail, 0, 0, 0, () => new THREE.IcosahedronGeometry(r, detail)), color, x, y, z, 0, 0, 0, sx, sy, sz); }
  cone(r, h, color, x = 0, y = 0, z = 0, seg = 6) { return this.add(tpl('o', r, h, seg, 0, 0, () => new THREE.ConeGeometry(r, h, seg)), color, x, y + h / 2, z); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// Build so that no two primitives share a face plane (no z-fighting): after each primitive is added, its face planes
// are compared with those of the primitives before it (same facing, within 2 mm, boxes overlapping); if any clash,
// the new primitive is slid by a millimetre or few (the first of a set of small offsets that clears every clash).
// Invisible at the game's scale (a pixel is ~8 cm from above, a few cm close up in first person).
const NUDGES = [[0, 0, 0]];
for (const s of [1, 2, 3, 4, 5, 6, 7, 8].map((k) => k * 0.0025)) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) NUDGES.push([x * s, y * s, z * s]);
const NUDGE_MAX = 0.0201; // the biggest step a nudge takes along any axis (8 × 2.5 mm), and a hair
export function nudged(m, fn) {
  if (m._nudge) return fn(); // already de-conflicting (a piece built inside another's builder)
  autoNudge(m);
  try { return fn(); } finally { delete m.add; delete m._nudge; }
}
// the same, for good: every primitive this builder takes from now on (the interiors' wall and shell builders)
// (builders that share `shared` — an object, {} to start — keep clear of each other's primitives too)
export function autoNudge(m, shared = null) {
  if (m._nudge) return m;
  const st = shared || {}; st.grid = st.grid || new Map(); st.big = st.big || [];
  const add = m.add, CELL = 2, grid = st.grid, big = st.big; // primitives by space: { planes: [[nx, ny, nz, d]], min, max }
  const cells = (min, max, fn, cap = 64) => { const i0 = Math.floor(min[0] / CELL), i1 = Math.floor(max[0] / CELL), k0 = Math.floor(min[2] / CELL), k1 = Math.floor(max[2] / CELL); if ((i1 - i0 + 1) * (k1 - k0 + 1) > cap) return false; for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) fn(i + ',' + k); return true; };
  m._nudge = true;
  m.add = function (...a) {
    const s = this.pos.length;
    const r = add.apply(this, a);
    // its face planes, each with the rectangle its faces cover in the plane ([nx, ny, nz, d, u0, u1, v0, v1, ux, uy, uz, vx, vy, vz])
    const P = this.pos, planes = [], min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let v = s; v < P.length; v += 9) {
      const ax = P[v], ay = P[v + 1], az = P[v + 2], ux = P[v + 3] - ax, uy = P[v + 4] - ay, uz = P[v + 5] - az, wx = P[v + 6] - ax, wy = P[v + 7] - ay, wz = P[v + 8] - az;
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const L = Math.hypot(nx, ny, nz); if (L < 1e-9) continue;
      nx /= L; ny /= L; nz /= L; const d = nx * ax + ny * ay + nz * az;
      let q = planes.find((q) => q[0] * nx + q[1] * ny + q[2] * nz > 0.99999 && Math.abs(q[3] - d) < 1e-5);
      if (!q) {
        if (planes.length >= 400) continue;
        // a basis in the plane
        let bx = 0, by = 1, bz = 0; if (Math.abs(ny) > 0.9) { bx = 1; by = 0; }
        let px = by * nz - bz * ny, py = bz * nx - bx * nz, pz = bx * ny - by * nx; const pl = Math.hypot(px, py, pz); px /= pl; py /= pl; pz /= pl;
        const qx = ny * pz - nz * py, qy = nz * px - nx * pz, qz = nx * py - ny * px;
        q = [nx, ny, nz, d, Infinity, -Infinity, Infinity, -Infinity, px, py, pz, qx, qy, qz, ax, ay, az]; planes.push(q); // …and a point on it
      }
      // (the rectangle measured from the plane's own point: in world coordinates, thousands of metres out, two bases a
      // thousandth of a radian apart would put the same face metres apart)
      for (let t = 0; t < 9; t += 3) { const X = P[v + t] - q[14], Y = P[v + t + 1] - q[15], Z = P[v + t + 2] - q[16], a = X * q[8] + Y * q[9] + Z * q[10], b = X * q[11] + Y * q[12] + Z * q[13]; q[4] = Math.min(q[4], a); q[5] = Math.max(q[5], a); q[6] = Math.min(q[6], b); q[7] = Math.max(q[7], b); }
    }
    for (let v = s; v < P.length; v += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[v + k]); max[k] = Math.max(max[k], P[v + k]); }
    if (!planes.length) return r;
    // the primitives already there that this one could touch
    // (a long primitive looks along every cell it crosses; one bigger than that looks at everything)
    const near = new Set(big); if (!cells([min[0] - 0.02, 0, min[2] - 0.02], [max[0] + 0.02, 0, max[2] + 0.02], (k) => { const l = grid.get(k); if (l) for (const q of l) near.add(q); }, 6000)) for (const l of grid.values()) for (const q of l) near.add(q);
    // the pairs of faces that could meet under some nudge, found once: every nudge is within NUDGE_MAX of none, so a
    // primitive whose box stays apart by more than that, or a pair of planes further apart than that, can't clash under
    // any of them. The nudge search below then only re-checks these (it tries up to 217 offsets).
    const cand = [];
    for (const q of near) {
      let apart = false; for (let k = 0; k < 3; k++) if (min[k] - NUDGE_MAX > q.max[k] + 0.002 || max[k] + NUDGE_MAX < q.min[k] - 0.002) { apart = true; break; }
      if (apart) continue;
      const pairs = [];
      for (const a of planes) for (const b of q.planes) {
        const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; if (dot < 0.9995) continue;
        const g = b[0] * (a[14] - b[14]) + b[1] * (a[15] - b[15]) + b[2] * (a[16] - b[16]);
        const gu = b[0] * a[8] + b[1] * a[9] + b[2] * a[10], gv = b[0] * a[11] + b[1] * a[12] + b[2] * a[13];
        const g0 = g + Math.min(a[4] * gu, a[5] * gu) + Math.min(a[6] * gv, a[7] * gv), g1 = g + Math.max(a[4] * gu, a[5] * gu) + Math.max(a[6] * gv, a[7] * gv);
        if (g0 >= 0.002 + NUDGE_MAX * 1.75 || g1 <= -0.002 - NUDGE_MAX * 1.75) continue; // (a nudge moves a plane by at most |o| ≤ √3 · NUDGE_MAX)
        pairs.push(a, b, gu, gv);
      }
      if (pairs.length) cand.push(q, pairs);
    }
    // how many of this primitive's faces would lie on another's (stopping at `stop`)
    const clash = (o, stop = 1) => { let n = 0; for (let c = 0; c < cand.length; c += 2) {
      const q = cand[c], pairs = cand[c + 1];
      let apart = false; for (let k = 0; k < 3; k++) if (min[k] + o[k] > q.max[k] + 0.002 || max[k] + o[k] < q.min[k] - 0.002) { apart = true; break; }
      if (apart) continue;
      for (let i = 0; i < pairs.length; i += 4) {
        const a = pairs[i], b = pairs[i + 1], gu = pairs[i + 2], gv = pairs[i + 3];
        // how far apart: a's point (moved by o) measured from b's plane through b's point (offsets compared as numbers in the
        // thousands go wrong when two normals differ in the sixth decimal)
        const g = b[0] * (a[14] + o[0] - b[14]) + b[1] * (a[15] + o[1] - b[15]) + b[2] * (a[16] + o[2] - b[16]);
        // how far a's face is from b's plane over all of it (not quite parallel, a few metres at a few thousandths of a
        // radian can cross it)
        const g0 = g + Math.min(a[4] * gu, a[5] * gu) + Math.min(a[6] * gv, a[7] * gv), g1 = g + Math.max(a[4] * gu, a[5] * gu) + Math.max(a[6] * gv, a[7] * gv);
        if (g0 >= 0.002 || g1 <= -0.002) continue;
        if (b.length < 8) { if (++n >= stop) return n; continue; } // a plane without its extent: assume they meet
        // do the faces' rectangles overlap (by more than a millimetre each way), measured in b's basis?
        const rx = a[14] + o[0] - b[14], ry = a[15] + o[1] - b[15], rz = a[16] + o[2] - b[16], du = rx * b[8] + ry * b[9] + rz * b[10], dv = rx * b[11] + ry * b[12] + rz * b[13];
        const same = a[8] * b[8] + a[9] * b[9] + a[10] * b[10] > 0.999; // the same basis (it's the same plane family)
        if (!same || (a[4] + du < b[5] - 0.001 && a[5] + du > b[4] + 0.001 && a[6] + dv < b[7] - 0.001 && a[7] + dv > b[6] + 0.001)) { if (++n >= stop) return n; }
      }
    } return n; };
    let off = NUDGES[0];
    if (cand.length) {
      off = null; for (const o of NUDGES) if (!clash(o)) { off = o; break; }
      // nowhere quite clear: the offset that leaves the fewest faces touching (not simply none, which could be the most)
      if (!off) { let best = Infinity; for (const o of NUDGES) { const c = clash(o, best); if (c < best) { best = c; off = o; } } st.stuck = (st.stuck || 0) + 1; if (globalThis.__stuck) globalThis.__stuck.push({ min: [...min], max: [...max], best, label: this.zLabel, n: near.size }); }
    }
    if (off[0] || off[1] || off[2]) for (let v = s; v < P.length; v += 3) { P[v] += off[0]; P[v + 1] += off[1]; P[v + 2] += off[2]; }
    for (let k = 0; k < 3; k++) { min[k] += off[k]; max[k] += off[k]; }
    const q = { planes: planes.map((p) => [p[0], p[1], p[2], p[3] + p[0] * off[0] + p[1] * off[1] + p[2] * off[2], p[4], p[5], p[6], p[7], p[8], p[9], p[10], p[11], p[12], p[13], p[14] + off[0], p[15] + off[1], p[16] + off[2]]), min, max };
    if (!cells(min, max, (k) => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(q); })) big.push(q);
    return r;
  };
  return m;
}
