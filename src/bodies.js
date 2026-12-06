// Style lab: bodies for the face-mesh cast, drawn to the posters and dressed for Havana, 1958 — built to real
// proportions (about 7½ heads tall) and to the same finish as the sculpted heads of facemesh.js.
//
// Anatomy. The torso is a loft through rounded sections (a width, a depth in front and behind, and a squareness at
// each height). Arms and legs are swept through stations along the bone — a width and a depth at each, so there is a
// deltoid, a forearm, a knee and a calf, and elbows and knees bend without a ball at the joint. Hands have a palm,
// four fingers and a thumb that curl into a pose (open, fist, grip). Feet are shaped, and shoes are built on them.
//
// Clothes. Cloth is either painted on the body (a bodice, a shirt front) with its edges finished in piping, or built
// standing off it: sleeves with hems and cuffs, collars and lapels, skirts falling in folds, trousers with turn-ups.
//   woman  a dress: neckline 'off' (a ruffle off the shoulders) | 'halter' (sweetheart bodice, straps round the neck)
//          | 'modest' (a round neck, short sleeves, a collar); skirt 'circle' (a full swing skirt and its petticoat)
//          | 'aline' | 'gown' (fitted to the knee, then flaring to the floor); apron, gloves, pearls, bangle
//   man    garment 'guayabera' (pleats, four pockets, worn out) | 'dinner' (a band's shawl-collared dinner jacket and
//          bow tie) | 'tunic' (a captain's whites: stand collar, gold buttons, shoulder boards)
//
// makeBody(kind, st, mat, C, o) → { group, neck: [x, y, z], tris } — neck is where the head goes (the face mesh's origin).
//   kind  'woman' | 'man'
//   C     colours: skin; dress / dress2 / shoes / collar / apron / glove (woman);
//         shirt / pleat / trousers / belt / shoe / toe / jacket / lapel / tie / stripe (man); gold
//   o     { build, pose: 'hip' | 'relaxed' | 'cigar', neckline, skirt, hem, flare, pearls, apron, gloves, collar,
//           garment, prop: 'trumpet' }
import * as THREE from './three.js';
import { Kit } from './kit.js';

// The body's shape: sliders, as the face has (facemesh.js SHAPES) — [key, label, group, min, max, default]. A build is
// a named setting of them; bodyShape(build, overrides) gives the full set.
export const BODY_SHAPES = [
  ['height', 'Height', 'Frame', 0.86, 1.14, 1], ['shoulders', 'Shoulders', 'Frame', 0.84, 1.24, 1], ['neck', 'Neck', 'Frame', 0.85, 1.3, 1],
  ['chest', 'Chest / bust', 'Torso', 0.8, 1.4, 1], ['waist', 'Waist', 'Torso', 0.85, 1.4, 1], ['belly', 'Belly', 'Torso', 0, 1.3, 0], ['hips', 'Hips', 'Torso', 0.88, 1.3, 1],
  ['arms', 'Arms', 'Limbs', 0.8, 1.4, 1], ['legs', 'Legs', 'Limbs', 0.82, 1.35, 1],
];
export const BUILDS = {
  slim: { shoulders: 0.94, chest: 0.9, hips: 0.96, arms: 0.9, legs: 0.94 },
  average: {},
  athletic: { shoulders: 1.1, chest: 1.08, waist: 0.96, arms: 1.16, legs: 1.08 },
  curvy: { shoulders: 1.04, chest: 1.2, belly: 0.15, hips: 1.15 },
  stocky: { shoulders: 1.08, chest: 1.1, waist: 1.08, belly: 0.45, arms: 1.12, legs: 1.1, neck: 1.1 },
  heavy: { shoulders: 1.14, chest: 1.25, belly: 1, hips: 1.18, arms: 1.15, legs: 1.12, neck: 1.15 },
  petite: { height: 0.92, shoulders: 0.9, chest: 0.88, hips: 0.94, arms: 0.88, legs: 0.9, neck: 0.92 },
  lanky: { height: 1.08, shoulders: 0.95, chest: 0.86, waist: 0.92, arms: 0.88, legs: 1.08, neck: 1.08 },
  muscular: { shoulders: 1.2, chest: 1.2, waist: 0.92, arms: 1.3, legs: 1.15, neck: 1.18 },
  pear: { shoulders: 0.96, chest: 0.94, belly: 0.15, hips: 1.26, legs: 1.1 },
  portly: { shoulders: 1.1, chest: 1.2, waist: 1.12, belly: 0.75, hips: 1.1, arms: 1.1, legs: 1.08, neck: 1.12 },
};
export function bodyShape(build, over) {
  const S = {}; for (const [k, , , , , d] of BODY_SHAPES) S[k] = d;
  Object.assign(S, typeof build === 'string' ? BUILDS[build] : build, over);
  for (const [k, , , mn, mx] of BODY_SHAPES) S[k] = Math.min(mx, Math.max(mn, S[k]));
  return S;
}

const sq = (x) => x * x;
const lerp = (a, b, t) => a + (b - a) * t;
const smoothT = (t) => t * t * (3 - 2 * t);
const sstep = (a, b, x) => smoothT(Math.min(1, Math.max(0, (x - a) / (b - a))));
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const mixP = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const tone = (h, f) => '#' + new THREE.Color(h).multiplyScalar(f).getHexString();
const INK = '#3a2418';
const mixHex = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
// a cloth pattern painted on: 'stripes' (across), 'pinstripe' (down), 'check' (gingham: where the bands cross, the
// colour; where one runs, half of it) — base and pat colours, at (x, y)
export function patternAt(kind, base, pat, x, y) {
  if (kind === 'stripes') return Math.floor(y / 0.034) % 2 ? pat : base;
  if (kind === 'pinstripe') return Math.abs(((x + 1) % 0.03) - 0.015) < 0.0028 ? pat : base;
  if (kind === 'check') { const a = Math.floor((x + 1) / 0.026) % 2, b = Math.floor(y / 0.026) % 2; return a && b ? pat : a || b ? mixHex(base, pat, 0.5) : base; }
  return base;
}
const ys = (a, b, step = 0.03) => { const n = Math.max(1, Math.round(Math.abs(a - b) / step)); return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n)); }; // heights from a down to b

// ---------------------------------------------------------------- the torso: a loft through sections
// a section: [y, half-width, depth in front, depth behind, squareness, z of its centre]
export function interp(R, y) {
  if (y >= R[0][0]) return R[0]; if (y <= R[R.length - 1][0]) return R[R.length - 1];
  if (R.smooth) return interpSmooth(R, y);
  for (let i = 1; i < R.length; i++) if (y >= R[i][0]) { const a = R[i - 1], b = R[i], t = smoothT((a[0] - y) / (a[0] - b[0])); return a.map((v, k) => lerp(v, b[k], t)); }
}
// ...and its sections from the chest down to the hips are eased into one another first (each a quarter of the way
// towards its neighbours: widths, and for a man the depth in front and behind too), so a waist pushed out past the chest
// by a race's proportions rounds into a barrel or a taper rather than standing out as a shelf
function smoothRows(R, depth) {
  const O = R.map((r) => r.slice()), K = depth ? [1, 2, 3] : [1];
  for (let i = 1; i < R.length - 1; i++) if (O[i][0] <= 1.335 && O[i - 1][0] <= 1.38) for (const k of K) R[i][k] = 0.25 * O[i - 1][k] + 0.5 * O[i][k] + 0.25 * O[i + 1][k];
  R.smooth = true;
}
// A figure asked to be smooth (S.smooth: the Hollow's stout line-up, whose sections go well past the sliders) is joined
// up the torso by a monotone cubic through its sections rather than a smoothstep between each pair: no flat shelf at
// every section, no terraces, and (monotone) no bulge that isn't in the sections themselves
function interpSmooth(R, y) {
  let i = 1; while (i < R.length - 1 && y < R[i][0]) i++;
  const a = R[i - 1], b = R[i], h = a[0] - b[0], t = (a[0] - y) / h, t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  const slope = (j, k) => (j < 0 || j >= R.length - 1 ? null : (R[j + 1][k] - R[j][k]) / (R[j][0] - R[j + 1][0]));
  const tan = (j, k) => { const d0 = slope(j - 1, k), d1 = slope(j, k); if (d0 === null) return d1; if (d1 === null) return d0; return d0 * d1 <= 0 ? 0 : 2 * d0 * d1 / (d0 + d1); };
  return a.map((v, k) => (k === 0 ? y : h00 * v + h10 * h * tan(i - 1, k) + h01 * b[k] + h11 * h * tan(i, k)));
}
// the surface point of a section at angle th (0 = front, towards +x); out pushes it off the surface
export function ringPt(r, th, out = 0) { const s = Math.sin(th), c = Math.cos(th), p = r[4]; const x = r[1] * Math.sign(s) * Math.pow(Math.abs(s), 2 / p), z = (c > 0 ? r[2] : r[3]) * Math.sign(c) * Math.pow(Math.abs(c), 2 / p), l = Math.hypot(x, z) || 1, f = 1 + out / l; return [x * f, r[0], r[5] + z * f]; }
// make the faces of a (more or less closed) shape point outwards, whichever way it was wound
export function orient(g) {
  const P = g.attributes.position, I = g.index.array, c = new THREE.Vector3(); for (let i = 0; i < P.count; i++) c.add(new THREE.Vector3().fromBufferAttribute(P, i)); c.multiplyScalar(1 / P.count);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(); let vol = 0;
  for (let i = 0; i < I.length; i += 3) { a.fromBufferAttribute(P, I[i]).sub(c); b.fromBufferAttribute(P, I[i + 1]).sub(c); d.fromBufferAttribute(P, I[i + 2]).sub(c); vol += a.dot(b.cross(d)); }
  if (vol < 0) for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
  return g;
}
// loft a list of sections top to bottom (interpolated to `rows` rows) into the kit, colour(x, y, z)
function loft(k, R, rows, n, colour) {
  const y0 = R[0][0], y1 = R[R.length - 1][0], pos = [], idx = [];
  for (let i = 0; i <= rows; i++) { const r = interp(R, lerp(y0, y1, i / rows)); for (let j = 0; j < n; j++) pos.push(...ringPt(r, j / n * Math.PI * 2)); }
  for (let i = 0; i < rows; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = (i + 1) * n + (j + 1) % n; idx.push(a, c, b, b, c, d); }
  const top = pos.length / 3; pos.push(0, y0, R[0][5]); for (let j = 0; j < n; j++) idx.push(top, j, (j + 1) % n);
  const bot = pos.length / 3; pos.push(0, y1, R[R.length - 1][5]); for (let j = 0; j < n; j++) idx.push(bot, rows * n + (j + 1) % n, rows * n + j);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  paint(k, orient(g), colour);
}
// Put a surface into the kit with its colour painted on: where a triangle straddles the edge between two colours (a
// neckline, a shirt tucked into a belt) it is cut into sixteen, so the edge is drawn four times finer than the mesh.
function paint(k, g, colour) {
  if (typeof colour !== 'function') return k.add(g, colour);
  const flat = !k.st.smooth; // a faceted style: every piece of a cut triangle keeps its triangle's own normal
  // an edge between two colours is cut at least twice (4 × finer than the mesh), then on until its pieces are smaller than minEdge
  const minEdge = k.st.detail === 0 || flat ? 0.022 : 0.008;
  g.computeVertexNormals();
  const P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index.array, c = new THREE.Color(), cache = new Map();
  const hexOf = (h) => { let v = cache.get(h); if (!v) { c.set(h); v = [c.r, c.g, c.b]; cache.set(h, v); } return v; };
  const vert = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], mid = (a, b) => a.map((v, q) => (v + b[q]) / 2);
  const emit = (a, b, d, depth) => {
    if (depth > 0) { const ca = colour(a[0], a[1], a[2]), cb = colour(b[0], b[1], b[2]), cd = colour(d[0], d[1], d[2]);
      const cm = colour((a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3); // (a band can pass between the corners)
      if ((ca !== cb || cb !== cd || cm !== ca) && (depth >= 4 || Math.max(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), Math.hypot(b[0] - d[0], b[1] - d[1], b[2] - d[2]), Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2])) > minEdge)) { const ab = mid(a, b), bd = mid(b, d), da = mid(d, a); emit(a, ab, da, depth - 1); emit(ab, b, bd, depth - 1); emit(da, bd, d, depth - 1); emit(ab, bd, da, depth - 1); return; } }
    const col = hexOf(colour((a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3));
    for (const v of [a, b, d]) { k.pos.push(v[0], v[1], v[2]); const l = Math.hypot(v[3], v[4], v[5]) || 1; k.nrm.push(v[3] / l, v[4] / l, v[5] / l); k.col.push(col[0], col[1], col[2]); }
  };
  const fn = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let i = 0; i < I.length; i += 3) {
    const a = vert(I[i]), b = vert(I[i + 1]), d = vert(I[i + 2]);
    if (flat) { e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); e2.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]); fn.crossVectors(e1, e2).normalize(); for (const v of [a, b, d]) { v[3] = fn.x; v[4] = fn.y; v[5] = fn.z; } }
    emit(a, b, d, 5);
  }
}
// the front (or the back) of the torso at a height and a distance off its middle
export const frontZ = (R, y, x = 0) => { const r = interp(R, y), u = Math.min(0.985, Math.abs(x) / r[1]); return r[5] + r[2] * Math.pow(1 - Math.pow(u, r[4]), 1 / r[4]); };
export const backZ = (R, y, x = 0) => { const r = interp(R, y), u = Math.min(0.985, Math.abs(x) / r[1]); return r[5] - r[3] * Math.pow(1 - Math.pow(u, r[4]), 1 / r[4]); };
const onFront = (R, x, y, lift = 0.003) => [x, y, frontZ(R, y, x) + lift];
const onBack = (R, x, y, lift = 0.003) => [x, y, backZ(R, y, x) - lift];

// ---------------------------------------------------------------- sweeps: limbs, sleeves, trouser legs, shoes, piping
// A tube through stations [[x, y, z], a, b, bb]: a is its half-width across, b its half-depth towards `fwd` (the
// front), bb the half-depth behind (b if left out). The path is a spline through the stations; the section turns with
// it. o: f (segments round), sub (rings between stations), p (squareness), cap0 / cap1: 'round' | 'flat' | 'none',
// hem0 / hem1: a colour to close an open end with (the shadow inside a sleeve), fwd, closed (a ring)
export function sweep(k, S, colour, o = {}) {
  const faceted = !k.st.smooth, sub = o.sub || k.st.sub || (faceted ? 1 : 4), n = o.n || Math.max(5, k.n(o.f || 1.2)), pw = o.p || 2, closed = !!o.closed;
  const st = S.map((s) => [s[0][0], s[0][1], s[0][2], s[1], s[2] === undefined ? s[1] : s[2], s[3] === undefined ? (s[2] === undefined ? s[1] : s[2]) : s[3]]), m = st.length;
  const at = (i) => (closed ? st[(i + m) % m] : st[Math.max(0, Math.min(m - 1, i))]);
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const rings = [], spans = closed ? m : m - 1;
  for (let i = 0; i < spans; i++) { const A = at(i - 1), B = at(i), C = at(i + 1), D = at(i + 2); for (let j = 0; j < sub; j++) { const t = j / sub; rings.push(B.map((_, q) => (q < 3 ? cr(A[q], B[q], C[q], D[q], t) : Math.max(1e-4, lerp(B[q], C[q], smoothT(t)))))); } }
  if (!closed) rings.push(st[m - 1].slice());
  const N = rings.length, P = rings.map((r) => new THREE.Vector3(r[0], r[1], r[2])), pos = [], idx = [];
  const tan = (i) => { const a = closed ? P[(i - 1 + N) % N] : P[Math.max(0, i - 1)], b = closed ? P[(i + 1) % N] : P[Math.min(N - 1, i + 1)]; return b.clone().sub(a).normalize(); };
  let v = V(o.fwd || [0, 0, 1]); const t0 = tan(0); if (Math.abs(v.dot(t0)) > 0.95) v = Math.abs(t0.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const T = [];
  for (let i = 0; i < N; i++) {
    const t = tan(i); T.push(t); v.addScaledVector(t, -v.dot(t)).normalize(); const u = v.clone().cross(t), r = rings[i];
    for (let j = 0; j < n; j++) { const th = j / n * Math.PI * 2, s = Math.sin(th), c = Math.cos(th), e = 2 / pw, su = Math.sign(s) * Math.pow(Math.abs(s), e) * r[3], cv = Math.sign(c) * Math.pow(Math.abs(c), e) * (c > 0 ? r[4] : r[5]); pos.push(P[i].x + u.x * su + v.x * cv, P[i].y + u.y * su + v.y * cv, P[i].z + u.z * su + v.z * cv); }
  }
  const R = closed ? N : N - 1;
  for (let i = 0; i < R; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n, c = ((i + 1) % N) * n + j, d = ((i + 1) % N) * n + (j + 1) % n; idx.push(a, c, b, b, c, d); }
  const cap = (i, kind, dir) => { if (kind === 'none') return; const r = rings[i], len = kind === 'flat' ? 0 : 0.55 * Math.min(r[3], r[4]), c = pos.length / 3, p = P[i].clone().addScaledVector(T[i], dir * len); pos.push(p.x, p.y, p.z); for (let j = 0; j < n; j++) dir < 0 ? idx.push(c, i * n + j, i * n + (j + 1) % n) : idx.push(c, i * n + (j + 1) % n, i * n + j); };
  if (!closed) { cap(0, o.cap0 || 'round', -1); cap(N - 1, o.cap1 || 'round', 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  paint(k, orient(g), colour); // (a colour function — a pattern, a two-tone shoe — has its edges cut finer than the mesh)
  // an open end closed a little way inside with a darker disc: the shadow up a sleeve or a trouser leg
  const hem = (i, col, dir) => { const pp = [], ii = [], c = P[i].clone().addScaledVector(T[i], -dir * 0.006); pp.push(c.x, c.y, c.z); for (let j = 0; j < n; j++) pp.push(pos[(i * n + j) * 3], pos[(i * n + j) * 3 + 1], pos[(i * n + j) * 3 + 2]); for (let j = 0; j < n; j++) { ii.push(0, 1 + j, 1 + (j + 1) % n); ii.push(0, 1 + (j + 1) % n, 1 + j); } const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); hg.setIndex(ii); k.add(hg, col); };
  if (o.hem0) hem(0, o.hem0, -1); if (o.hem1) hem(N - 1, o.hem1, 1);
}
// piping, a seam, a strap: a thin tube through points (w × t in section when flat)
// How the cloth's small parts are made: seams, piping and edges (pipes thinner than 6 mm) × seam, buttons and studs
// × button, pocket flaps and patches standing off the cloth × lift. 1 is the creator's; the game sets its own
// (rigparts.js TOON: soft, padded, toy-like cloth with chunky buttons and raised seams).
export const CLOTH = { seam: 1, button: 1, lift: 1 };
const seamR = (r) => (r < 0.006 ? r * CLOTH.seam : r);
export const pipe = (k, pts, r0, col, o = {}) => { const r = seamR(r0); return sweep(k, pts.map((p) => [p, r, o.t ? seamR(o.t) : r]), col, { n: o.n || (k.st.smooth ? 6 : 4), sub: o.sub || (k.st.smooth ? 2 : 1), closed: o.closed, fwd: o.fwd, cap0: 'round', cap1: 'round' }); };
// the edge of a garment round the torso — edge(x, z) → y — finished with a line of piping lying on the body
function edgePipe(k, R, edge, r, col, o = {}) {
  const pts = [], m = o.m || (k.st.smooth ? 40 : 16);
  for (let i = 0; i < m; i++) { const th = i / m * Math.PI * 2; let y = o.y0 || 1.3, p; for (let q = 0; q < 4; q++) { p = ringPt(interp(R, y), th, o.out === undefined ? r * 0.6 : o.out); y = edge(p[0], p[2]); } p = ringPt(interp(R, y), th, o.out === undefined ? r * 0.6 : o.out); pts.push(p); }
  pipe(k, pts, r, col, { closed: true, sub: 1, n: 5, t: o.t });
}

// ---------------------------------------------------------------- arms and hands
// HAND_POSES: what a hand can do. Each finger (index, middle, ring, little) bends at its three knuckles [base,
// middle, tip] towards the palm; `spread` fans them; the thumb is [along the fingers, out to the thumb side, out of
// the palm (the way its root points), then its bend at the two joints, across the fingers]. Every pose is built from the same pieces in the
// same order, so any two make morph targets of each other (sculptHand in rigparts.js): the rig blends between them.
//   open    relaxed, as a hand hangs        flat   straight, thumb alongside (a wave, a salute, a slap, a tray)
//   spread  fingers wide (hands up, ¡olé!) fist   closed, the thumb across     grip   round a handle 3 cm thick
//   point   the index out, the rest closed  cup    round a glass or a bottle    pinch  thumb to index (a cigar, a card)
//   vee     a cigar between two fingers     claw   half closed (grabbing, a pocket being picked, a wounded hand)
export const HAND_POSES = {
  open: { f: [[0.22, 0.32, 0.2], [0.26, 0.38, 0.22], [0.3, 0.42, 0.24], [0.34, 0.46, 0.26]], spread: 0.5, t: [0.7, 0.55, 0.35, 0.25, 0.2] },
  flat: { f: [[0.03, 0.05, 0.03], [0.03, 0.05, 0.03], [0.04, 0.06, 0.04], [0.05, 0.07, 0.04]], spread: 0.25, t: [0.92, 0.38, 0.04, 0.04, 0.04] },
  spread: { f: [[-0.08, 0.06, 0.04], [-0.08, 0.06, 0.04], [-0.06, 0.08, 0.05], [-0.04, 0.1, 0.06]], spread: 1.9, t: [0.78, 0.6, 0.1, 0.02, 0.0] },
  fist: { f: [[1.45, 1.75, 0.95], [1.5, 1.8, 0.95], [1.5, 1.8, 0.95], [1.45, 1.75, 0.95]], spread: 0, t: [0.72, 0.22, 0.55, 0.75, 0.45] },
  grip: { f: [[0.95, 1.45, 0.95], [1.0, 1.5, 1.0], [1.05, 1.5, 1.0], [1.1, 1.5, 0.95]], spread: 0, t: [0.78, 0.18, 0.55, 0.5, 0.3] },
  point: { f: [[0.02, 0.04, 0.02], [1.5, 1.8, 0.95], [1.5, 1.8, 0.95], [1.45, 1.75, 0.95]], spread: 0.1, t: [0.72, 0.22, 0.55, 0.75, 0.45] },
  cup: { f: [[0.55, 0.7, 0.45], [0.6, 0.75, 0.45], [0.65, 0.8, 0.5], [0.7, 0.85, 0.5]], spread: 0.35, t: [0.7, 0.35, 0.6, 0.25, 0.15] },
  pinch: { f: [[0.62, 0.62, 0.45], [0.6, 0.85, 0.6], [0.8, 1.1, 0.75], [0.95, 1.25, 0.8]], spread: 0.15, t: [0.72, 0.2, 0.62, 0.55, 0.35] },
  vee: { f: [[0.12, 0.18, 0.12], [0.12, 0.18, 0.12], [1.4, 1.7, 0.9], [1.35, 1.65, 0.9]], spread: 1.1, t: [0.72, 0.25, 0.5, 0.65, 0.4] },
  claw: { f: [[0.5, 1.0, 0.8], [0.5, 1.05, 0.85], [0.55, 1.1, 0.85], [0.6, 1.1, 0.85]], spread: 0.7, t: [0.62, 0.48, 0.55, 0.45, 0.4] },
};
export const HAND_POSE_IDS = Object.keys(HAND_POSES);
// where a held thing sits in each pose (along the fingers, towards the thumb side, out from the palm; × the hand's size)
export const HAND_GRIP = { open: [0.075, 0, 0.03], flat: [0.08, 0, 0.022], spread: [0.08, 0, 0.022], fist: [0.07, 0.004, 0.026], grip: [0.07, 0.004, 0.027],
  point: [0.07, 0, 0.026], cup: [0.066, 0.0, 0.042], pinch: [0.118, 0.022, 0.03], vee: [0.11, 0.0, 0.004], claw: [0.08, 0, 0.034] };
// hand(k, col, wr, d, palmN, hint, pose, s, mitt): wr the wrist, d along the fingers, palmN out of the palm, hint the
// thumb side. pose: a HAND_POSES key or { f, spread, t }. mitt: the four fingers as one (a tenth of the triangles).
// → { grip, between, D, N, W, at }
export function hand(k, col, wr, d, palmN, hint, pose = 'open', s = 1, mitt = false, wrist = null) {
  const D = V(d).normalize(), N = V(palmN); N.addScaledVector(D, -N.dot(D)).normalize();
  const W0 = D.clone().cross(N), ts = W0.dot(V(hint)) < 0 ? -1 : 1, W = W0.clone().multiplyScalar(ts), P = V(wr);
  const at = (a, b, c) => P.clone().addScaledVector(D, a * s).addScaledVector(W, b * s).addScaledVector(N, c * s), A = (v) => [v.x, v.y, v.z];
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(W0, D, N)), f = k.st.smooth ? 0.4 : 0.25;
  const H = typeof pose === 'object' ? pose : HAND_POSES[pose] || HAND_POSES.open;
  // the wrist and the palm as one swept body: it starts inside the forearm (so a bent wrist never opens a gap), as wide
  // across and as deep as the wrist, and swells into the palm — broad across the knuckles, fuller through the heel
  // wrist: [half-width across, half-depth] of the forearm's end, so the hand picks up exactly where the arm leaves off
  // (its sections are laid out as the forearm's are, the same count from the same side, so where they meet the crease runs clean)
  const sec = (a, w, th) => [A(at(a, -0.002, 0)), th * s, w * s, w * s], [ww, wd] = wrist ? [wrist[0] / s * 0.97, wrist[1] / s * 0.97] : [0.026, 0.019];
  // it starts a touch inside the forearm's end and grows past it, so the two meet in a crease at the wrist
  sweep(k, [sec(-0.02, ww * 0.5, wd * 0.5), sec(-0.009, ww, wd), sec(0.022, lerp(ww, 0.039, 0.6), 0.0205), sec(0.054, 0.0425, 0.019), sec(0.078, 0.0415, 0.0148), sec(0.09, 0.037, 0.0115)], col,
    { fwd: A(W), n: Math.max(5, k.n(1.1)), sub: k.st.smooth ? k.st.sub + 1 : 1, cap0: 'round', cap1: 'round' });
  // the ball of the thumb, rising off the palm towards the thumb's root
  const c1 = at(0.03, 0.022, 0.008); k.add(new THREE.SphereGeometry(1, k.n(0.7), k.n(0.5)), col, c1.x, c1.y, c1.z, 0, 0, 0, 0.02 * s, 0.032 * s, 0.016 * s, q);
  const Ls = [0.07, 0.078, 0.073, 0.057], SEG = [0.46, 0.31, 0.23], knuckles = [], tips = [];
  if (mitt) { const cu = H.f[1], a1 = cu[0], a2 = a1 + cu[1] + cu[2] * 0.5, b = at(0.086, -0.001, 0.001), d1 = D.clone().multiplyScalar(Math.cos(a1)).addScaledVector(N, Math.sin(a1)), d2 = D.clone().multiplyScalar(Math.cos(a2)).addScaledVector(N, Math.sin(a2)), m = b.clone().addScaledVector(d1, 0.04 * s), e = m.clone().addScaledVector(d2, 0.034 * s);
    sweep(k, [[A(b), 0.037 * s, 0.011 * s], [A(m), 0.036 * s, 0.0098 * s], [A(e), 0.028 * s, 0.008 * s]], col, { fwd: A(N), n: 6, sub: 2, p: 2.6 }); knuckles.push(m, m); tips.push(e, e); }
  else for (let i = 0; i < 4; i++) {
    const cu = H.f[i], b0 = at(0.072 - [0, 0, 0.004, 0.013][i], 0.0285 - i * 0.019, 0.001), b = at(0.09 - [0, 0, 0.004, 0.013][i], 0.0285 - i * 0.019, 0.0015), L = Ls[i] * s, fan = (1.5 - i) * 0.03 * H.spread;
    const side = W.clone().multiplyScalar(Math.sin(fan)), r = [0.0108, 0.0099, 0.0089, 0.0077].map((x) => x * s * (i === 3 ? 0.9 : 1));
    // one smooth tube through the knuckles (not a capsule per bone), so the joints bend without showing seams
    let p = b, ang = 0; const S = [[A(b0), r[0] * 1.18, r[0] * 1.12], [A(b), r[0] * 1.06, r[0] * 1.06]];
    for (let j = 0; j < 3; j++) {
      ang += cu[j];
      const dir = D.clone().multiplyScalar(Math.cos(ang)).addScaledVector(N, Math.sin(ang)).multiplyScalar(Math.cos(fan)).add(side).normalize();
      const e = p.clone().addScaledVector(dir, L * SEG[j]);
      S.push([A(e), r[j + 1], r[j + 1]]); if (j === 0) knuckles.push(e); p = e;
    }
    sweep(k, S, col, { fwd: A(W), n: k.n(0.8), sub: k.st.smooth ? 2 : 1, cap0: 'round', cap1: 'round' });
    tips.push(p);
  }
  // the thumb: a root off the side of the palm, then two joints that curl it towards the palm
  const [td, tw, tq, b1, b2] = H.t, tb = at(0.016, 0.03, 0.007);
  const t1 = D.clone().multiplyScalar(td).addScaledVector(W, tw).addScaledVector(N, tq).normalize();
  const into = W.clone().multiplyScalar(-0.9).addScaledVector(N, 0.3); // which way it curls: across the fingers
  const bend = (v, a) => { const o = into.clone().addScaledVector(v, -into.dot(v)).normalize(); return v.clone().multiplyScalar(Math.cos(a)).addScaledVector(o, Math.sin(a)).normalize(); };
  const t2 = bend(t1, b1), t3 = bend(t2, b2);
  const tm = tb.clone().addScaledVector(t1, 0.036 * s), tn = tm.clone().addScaledVector(t2, 0.03 * s), te = tn.clone().addScaledVector(t3, 0.026 * s);
  sweep(k, [[A(tb), 0.0135 * s, 0.0135 * s], [A(tm), 0.0118 * s, 0.0118 * s], [A(tn), 0.0103 * s, 0.0103 * s], [A(te), 0.0086 * s, 0.0086 * s]], col, { fwd: A(N), n: k.n(0.8), sub: k.st.smooth ? 2 : 1, cap0: 'round', cap1: 'round' });
  const g = HAND_GRIP[typeof pose === 'string' ? pose : 'grip'] || HAND_GRIP.grip;
  return { grip: at(g[0], g[1], g[2]), between: knuckles[0].clone().lerp(knuckles[1], 0.5), tips, thumb: te, D, N, W, at };
}

// an arm from the shoulder through elbow and wrist. r = [upper, elbow, wrist] radii; A: { skin, sleeve: 'none' | 'cap'
// | 'short' | 'long' | 'jacket', cloth, cuff (a colour), glove (a colour: an opera glove past the elbow), fem,
// hand: { pose, palm, thumb } } → the hand (see hand())
function arm(k, sh, el, wr, r, A) {
  const [ru, re, rw] = r, skin = A.skin, fem = A.fem, s = Math.sign(sh[0]) || 1, sl = A.sleeve || 'none', long = sl === 'long' || sl === 'jacket';
  const up = (t) => mixP(sh, el, t), lo = (t) => mixP(el, wr, t);
  const mu = fem ? 1 : 1.06;
  // the arm itself: the cap of the shoulder, the upper arm, the elbow, the swell of the forearm, a flat wrist
  const core = [[[sh[0] - s * ru * 0.35, sh[1] + ru * 0.2, sh[2]], ru * 0.9, ru * 0.95], [up(0.1), ru * 1.1, ru * 1.08], [up(0.45), ru * 0.98 * mu, ru * 1.0 * mu], [up(0.85), re * 1.04, re * 1.02],
    [el, re * 1.0, re * 1.0, re * 1.08], [lo(0.22), re * 1.06 * mu, re * 1.02], [lo(0.6), lerp(re, rw, 0.55) * 1.04, lerp(re, rw, 0.6)], [lo(0.95), rw * 1.08, rw * 0.84]];
  if (!long) sweep(k, core, A.glove ? (x, y, z) => (V([x, y, z]).sub(V(el)).dot(V(el).sub(V(sh)).normalize()) > -0.07 ? A.glove : skin) : skin, { f: 1.1 });
  if (A.glove) { const e = up(0.72); k.torus(lerp(ru, re, 0.72) * 1.08, 0.005, tone(A.glove, 0.9), e[0], e[1], e[2], Math.PI / 2, 0, 0, Math.PI * 2, 0.7); } // the glove's rolled top
  const c = A.cloth;
  if (sl === 'cap') sweep(k, [[[sh[0] - s * ru * 0.4, sh[1] + ru * 0.25, sh[2]], ru * 1.0, ru * 1.05], [up(0.08), ru * 1.22, ru * 1.2], [up(0.26), ru * 1.2, ru * 1.16]], c, { f: 1.1, hem1: tone(c, 0.7) });
  if (sl === 'short') { // a short sleeve: off the arm, a touch wider at its hem, a turned hem
    const e = A.len || 0.56, w0 = 1.13, w1 = 1.24;
    sweep(k, [[[sh[0] - s * ru * 0.4, sh[1] + ru * 0.25, sh[2]], ru * 1.0, ru * 1.05], [up(0.08), ru * w0, ru * w0], [up(e * 0.55), lerp(ru, re, e * 0.55) * w1, lerp(ru, re, e * 0.55) * w1], [up(e), lerp(ru, re, e) * (w1 + 0.08), lerp(ru, re, e) * (w1 + 0.06)]], c, { f: 1.1, hem1: tone(c, 0.68) });
    const rr = lerp(ru, re, e) * (w1 + 0.1); sweep(k, [[up(e - 0.1), rr * 0.99, rr * 0.98], [up(e + 0.005), rr * 1.02, rr]], A.cuff || c, { f: 1.1, sub: 1, cap0: 'none', cap1: 'none' });
  }
  if (sl === 'rolled') { // a long sleeve rolled to below the elbow
    const w = 1.14, rr = lerp(re, rw, 0.3 * 0.55) * 1.2;
    sweep(k, [[[sh[0] - s * ru * 0.4, sh[1] + ru * 0.25, sh[2]], ru * 1.0, ru * 1.05], [up(0.08), ru * (w + 0.04), ru * (w + 0.02)], [up(0.5), ru * w, ru * w], [up(0.88), re * (w + 0.06), re * (w + 0.04)], [el, re * (w + 0.08), re * (w + 0.04), re * (w + 0.14)], [lo(0.3), rr, rr * 0.96]], c, { f: 1.1, hem1: tone(c, 0.65) });
    sweep(k, [[lo(0.2), rr * 1.05, rr * 1.01], [lo(0.31), rr * 1.07, rr * 1.03]], tone(c, 0.9), { f: 1.1, sub: 1, cap0: 'none', cap1: 'none' });
  }
  if (long) { // a long sleeve: a shirt's, gathered into a cuff — or a jacket's, straight, the shirt cuff showing past it
    const j = sl === 'jacket', w = j ? 1.2 : 1.14, end = j ? 0.9 : 0.93;
    sweep(k, [[[sh[0] - s * ru * 0.4, sh[1] + ru * 0.25, sh[2]], ru * 1.0, ru * 1.05], [up(0.08), ru * (w - 0.02), ru * (w + 0.02)], [up(0.5), ru * w, ru * w], [up(0.88), re * (w + 0.06), re * (w + 0.04)],
      [el, re * (w + 0.08), re * (w + 0.04), re * (w + 0.14)], [lo(0.3), re * (w + 0.04), re * w], [lo(0.7), lerp(re, rw, 0.6) * (w + 0.1), lerp(re, rw, 0.6) * (w + 0.06)], [lo(end), rw * (j ? 1.55 : 1.4), rw * (j ? 1.4 : 1.2)]], c, { f: 1.1, hem1: tone(c, 0.65) });
    const cu = A.cuff || (j ? '#f6f2e6' : tone(c, 0.92));
    sweep(k, [[lo(end - 0.07), rw * 1.28, rw * 1.08], [lo(end + 0.045), rw * 1.26, rw * 1.04]], cu, { f: 1.1, sub: 1, cap0: 'none', cap1: 'flat' });
    if (A.rings) for (const t of A.rings) { const p = lo(t), rr = lerp(re, rw, t) * (w + 0.34); sweep(k, [[lo(t - 0.022), rr, rr * 0.96], [lo(t + 0.022), rr, rr * 0.96]], A.ringCol || '#e0b048', { f: 1.1, sub: 1, cap0: 'none', cap1: 'none' }); }
  }
  const d = V(wr).sub(V(el)).normalize(), H = A.hand || {};
  return hand(k, A.glove || skin, lo(0.97), [d.x, d.y, d.z], H.palm || [-s, 0, 0], H.thumb || [0, 0, 1], H.pose || 'open', fem ? 0.86 : 1);
}

// ---------------------------------------------------------------- legs, feet and shoes
// a bare leg: the thigh, the knee, a calf that swells behind the shin, a slim ankle
function bareLeg(k, skin, hip, knee, ank, r) {
  const [rh, rk, ra] = r, up = (t) => mixP(hip, knee, t), lo = (t) => mixP(knee, ank, t);
  sweep(k, [[hip, rh, rh * 0.96], [up(0.35), rh * 0.94, rh * 0.93], [up(0.8), rk * 1.14, rk * 1.12], [knee, rk * 1.02, rk * 1.08, rk * 0.96],
    [lo(0.28), rk * 1.04, rk * 0.8, rk * 1.3], [lo(0.68), ra * 1.16, ra * 1.02, ra * 1.26], [[ank[0], ank[1] + 0.02, ank[2]], ra * 0.95, ra * 1.04, ra * 1.1]], skin, { f: 1.2 });
}
// a court shoe built on the foot: the instep bare, the toe and the heel in leather, the heel as high as the ankle is
export function pump(k, skin, col, ank, o = {}) {
  const [x, ya, z] = ank, hi = Math.max(0, (ya - 0.06) / 0.04), ty = 0.016;
  const shoe = (px, py, pz) => (pz > z + 0.088 + (py - 0.03) * 0.5 || (pz < z + 0.004 && py < ya - 0.012) || py < 0.012 + Math.max(0, (z + 0.1 - pz)) * 0.0 ? col : skin);
  sweep(k, [[[x, ya + 0.025, z], 0.0275, 0.03, 0.032], [[x, ya - 0.03, z + 0.01], 0.029, 0.034, 0.04], [[x, lerp(0.034, ya - 0.04, 0.55), z + 0.062], 0.032, 0.024, 0.022],
    [[x, 0.024, z + 0.115], 0.036, 0.015, 0.014], [[x, ty, z + 0.155], 0.022, 0.01, 0.009], [[x, ty - 0.002, z + 0.17], 0.008, 0.006, 0.006]], shoe, { f: 1.1 });
  k.sphere(0.03, col, x, ya - 0.04, z - 0.012, 0.92, 1.0, 1.15, 0.8);                                         // the heel cup
  if (hi > 0.5) k.limb([x, ya - 0.055, z - 0.02], [x, 0.004, z - 0.03], 0.014, 0.0055, col, 0.5);               // a stiletto
  else k.cyl(0.024, 0.02, Math.max(0.02, ya - 0.05), tone(col, 0.8), x, Math.max(0.02, ya - 0.05) / 2, z - 0.016, 0, 0, 0, 0.7, 1, 1.1); // a low block heel
  if (o.strap) k.torus(0.032, 0.0045, col, x, ya + 0.012, z + 0.002, Math.PI / 2, 0, 0, Math.PI * 2, 0.6);
}
// a man's lace-up: a last-shaped upper on a welted sole and a heel; `toe` makes it a two-tone spectator
export function oxford(k, col, ank, o = {}) {
  const [x, , z] = ank, toe = o.toe, sole = o.sole || INK;
  const up = toe ? (px, py, pz) => (pz > z + 0.125 || pz < z - 0.035 || (pz > z + 0.03 && pz < z + 0.075 && py > 0.05) ? toe : col) : col;
  const S = [[-0.078, 0.05, 0.026, 0.026, 0.028], [-0.055, 0.052, 0.04, 0.046, 0.034], [-0.005, 0.05, 0.045, 0.058, 0.034], [0.05, 0.046, 0.047, 0.04, 0.03], [0.11, 0.04, 0.05, 0.026, 0.024], [0.165, 0.036, 0.046, 0.02, 0.02], [0.2, 0.032, 0.03, 0.014, 0.016]];
  sweep(k, S.map(([dz, y, a, b, bb]) => [[x, y, z + dz], a, b, bb]), up, { fwd: [0, 1, 0], f: 1.1, p: 2.3 });
  sweep(k, S.map(([dz, , a]) => [[x, 0.013, z + dz * 1.02], a * 1.07, 0.009, 0.009]), sole, { fwd: [0, 1, 0], f: 1.1, p: 2.6, sub: 2 });
  k.rbox(0.078, 0.026, 0.075, 0.008, sole, x, 0.013, z - 0.04);                                                // the heel
  for (let i = 0; i < 3; i++) k.box(0.03, 0.004, 0.006, o.lace || tone(col, 0.55), x, 0.089 - i * 0.012, z + 0.028 + i * 0.02, -0.5); // laces
}
// a bare foot for other folk (a look's `paws`): 'paw' — a cat's or a goblin's soft foot, four toes — or 'claw' — an owl's
// or a lizard's, three long toes; o.claw: the claws' colour, o.pad: the sole's
export function paw(k, col, ank, o = {}) {
  const [x, , z] = ank, claw = o.kind === 'claw', len = claw ? 1.12 : 0.92, n = claw ? 3 : 4, lo = k.st.detail === 0;
  const S = [[-0.06, 0.04, 0.03, 0.03, 0.032], [-0.03, 0.046, 0.042, 0.046, 0.04], [0.03, 0.044, 0.05, 0.05, 0.04], [0.09 * len, 0.036, claw ? 0.062 : 0.056, 0.034, 0.032], [0.135 * len, 0.03, claw ? 0.056 : 0.05, 0.024, 0.026]];
  sweep(k, S.map(([dz, y, a, b, bb]) => [[x, y, z + dz], a, b, bb]), col, { fwd: [0, 1, 0], f: 1.1, p: 2.2 });
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1) - 0.5) * 2, tx = x + u * (claw ? 0.046 : 0.04), tz = z + 0.145 * len - Math.abs(u) * 0.012;
    k.sphere(claw ? 0.019 : 0.021, col, tx, 0.024, tz, 0.85, 0.9, claw ? 1.9 : 1.45, lo ? 0.5 : 0.7, 0, u * 0.25, 0);
    if (o.claw && !lo) k.limb([tx + u * 0.006, 0.026, tz + 0.026], [tx + u * 0.012, 0.01, tz + 0.058], 0.0075, 0.001, o.claw, 0.5);
  }
}
// a trouser leg: cut full from the seat, straight to a turn-up that breaks on the shoe
function trouserLeg(k, col, hip, knee, ank, r, o = {}) {
  const [rh, rk] = r, up = (t) => mixP(hip, knee, t), lo = (t) => mixP(knee, ank, t), hemY = 0.072, tH = (ank[1] - hemY) / (knee[1] - ank[1]), hem = lo(1 + tH);
  sweep(k, [[hip, rh * 1.2, rh * 1.14], [up(0.4), rh * 1.13, rh * 1.1], [knee, rk * 1.52, rk * 1.5, rk * 1.42], [lo(0.5), rk * 1.44, rk * 1.44, rk * 1.4], [hem, rk * 1.42, rk * 1.56, rk * 1.4]], col, { f: 1.2, cap1: 'flat', p: 2.2 });
  if (o.turnup !== false) sweep(k, [[lo(1 + tH - 0.115), rk * 1.47, rk * 1.58, rk * 1.45], [[hem[0], hem[1] - 0.003, hem[2]], rk * 1.48, rk * 1.62, rk * 1.46]], col, { f: 1.2, sub: 1, cap0: 'none', cap1: 'flat', p: 2.2 });
  if (o.crease !== false) pipe(k, [[hip[0], hip[1] - 0.1, hip[2] + rh * 1.13], [knee[0], knee[1], knee[2] + rk * 1.5], [hem[0], hem[1] + 0.05, hem[2] + rk * 1.56]], 0.0035, tone(col, 0.93), { sub: 3, n: 4 }); // the crease
  if (o.stripe) { const s = Math.sign(hip[0]); pipe(k, [[hip[0] + s * rh * 1.16, hip[1] - 0.06, hip[2]], [knee[0] + s * rk * 1.5, knee[1], knee[2]], [hem[0] + s * rk * 1.42, hem[1] + 0.045, hem[2]]], 0.011, o.stripe, { t: 0.004, sub: 3, n: 4, fwd: [s, 0, 0] }); }
}

// ---------------------------------------------------------------- what is worn at the neck
// a collar lying round the neck: two leaves from the nape to the points at the front. o: w (how far it lies out over
// the shoulders), point: [x, y] where each leaf's point lands on the chest (or round: true for a Peter Pan collar)
export function collar(k, R, col, o = {}) {
  const cz = -0.014, rn = o.rn || 0.057, w = o.w || 0.046, f0 = o.open === undefined ? 0.38 : o.open, m = k.st.smooth ? 10 : 5, top = o.top || 1.458;
  for (const s of [-1, 1]) {
    const inner = [], mid = [], outer = [];
    for (let i = 0; i <= m; i++) {
      const t = i / m, ph = lerp(Math.PI, f0, t), sn = Math.sin(ph), cs = Math.cos(ph), fr = t * t;
      const ww = o.round ? w * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) ** 0.5 * (t > 0.86 ? Math.sqrt(Math.max(0.02, (1 - t) / 0.14)) : 1) : w * (0.85 + 0.25 * fr);
      const yi = top - 0.016 * fr, yo = 1.432 - 0.034 * cs * cs - (cs > 0 ? 0.022 * cs : 0) + 0.006;
      inner.push([s * sn * (rn + 0.004), yi, cz + cs * (rn + 0.004)]);
      mid.push([s * sn * (rn + ww * 0.45), lerp(yi, yo, 0.4) + 0.008, cz + cs * (rn + ww * 0.45)]);
      outer.push([s * sn * (rn + ww), yo, cz + cs * (rn + ww) + (cs > 0 ? 0.004 : 0)]);
    }
    if (o.point) { const [px, py] = o.point, a = inner[m], b = outer[m]; inner.push([s * 0.012, py + 0.035, frontZ(R, py + 0.035, 0.012) + 0.008]); mid.push(mixP(inner[m + 1], [s * px, py, frontZ(R, py, px) + 0.011], 0.5)); outer.push([s * px, py, frontZ(R, py, px) + 0.009]); mid[m + 1][2] += 0.004; void a; void b; }
    k.surf([inner, mid, outer], col);
    pipe(k, outer, 0.0032, tone(col, 0.9), { sub: 1, n: 4 });
  }
}
function bowTie(k, col, y, z) { for (const s of [-1, 1]) k.sphere(0.03, col, s * 0.03, y, z, 1, 0.62, 0.35, 0.6, 0, 0, s * 0.12); k.sphere(0.012 * CLOTH.button, tone(col, 1.25), 0, y, z + 0.006, 1, 1.1, 0.8, 0.5); }
// ---------------------------------------------------------------- necklaces
// A necklace lies on the body: its strand runs round the base of the neck at the height the torso's own sections put
// the skin (so it fits a thick neck or a thin one, and doesn't float off the chest or sink into it), dropping in
// front by its length. Beads are spaced evenly along the strand; chains are a fine pipe with a glint every few cm.
//   pearls  a single strand, at the collarbones          pearls2  two strands, the second longer
//   choker  pearls close round the neck                   chain    a fine gold chain
//   pendant a chain and a gold medallion                  cross    a chain and a small gold cross
//   locket  a chain and an oval locket                    beads    a long strand of coloured beads (santería's elekes)
//   cameo   a velvet ribbon round the neck with a cameo
export const NECKLACES = ['pearls', 'pearls2', 'choker', 'chain', 'pendant', 'cross', 'locket', 'beads', 'cameo'];
function strand(R, drop, out, yTop = 1.445, n = 96) {
  // the strand's path: round the base of the neck at yTop behind, down to yTop − drop in front, lying on the skin or
  // the cloth there (out off it). It hugs the neck (a little wider than it) and opens only as it drops down the chest
  // — the sides stay up at the base of the neck, so a necklace doesn't ride out to the shoulders
  const yb = yTop - 0.018, nr = interp(R, yb)[1], P = [];
  // (the back and sides lie down on the slope of the shoulders, the strand's height eased all the way round)
  for (let i = 0; i <= n; i++) {
    const th = i / n * Math.PI * 2, s = Math.sin(th), c = Math.cos(th), cf = (1 + c) / 2, y = yb - drop * Math.pow(cf, 2.2) + 0.012 * Math.pow(1 - cf, 2) * (yTop > 1.455 ? 0 : 1);
    const r = interp(R, y), x = s * Math.min(r[1] * 0.995, nr + 0.004 + 0.55 * drop * Math.pow(cf, 2)), u = Math.min(0.985, Math.abs(x) / r[1]);
    const d = (c > 0 ? r[2] : r[3]) * Math.pow(1 - Math.pow(u, r[4]), 1 / r[4]);       // how far in front of (or behind) the middle the surface is at x
    P.push([x * (1 + out / Math.max(0.02, Math.abs(x) + d)), y, r[5] + Math.sign(c || 1) * (d + out)]);
  }
  return P;
}
function along(P, step) { // points every `step` along a closed path
  const out = []; let acc = step / 2; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); while (acc <= l) { const t = acc / l; out.push(mixP(a, b, t)); acc += step; } acc -= l; } return out;
}
function necklace(k, R, kind, q, C = {}) {
  if (!kind) return;
  const gold = C.gold || '#e0b048', pearl = C.pearl || '#f6f0e4', smooth = k.st.smooth, f = q > 1 ? 0.5 : 0.4;
  const beads = (drop, r, col, yTop) => { for (const p of along(strand(R, drop, r * 0.85, yTop), r * 2.05)) k.sphere(r, typeof col === 'function' ? col() : col, p[0], p[1], p[2], 1, 1, 1, f); };
  const chain = (drop, yTop) => { const P = strand(R, drop, 0.002, yTop); pipe(k, P.filter((_, i) => i % 2 === 0), 0.0016, gold, { closed: true, sub: 1, n: smooth ? 4 : 3 }); if (q > 0) for (const p of along(P, 0.03)) k.sphere(0.0022, tone(gold, 1.2), p[0], p[1], p[2], 1, 1, 1, 0.3); return P[Math.floor(P.length / 2) * 0]; };
  const front = (drop, yTop = 1.445) => strand(R, drop, 0, yTop, 4)[0]; // the lowest point, at the front
  if (kind === 'pearls') beads(0.075, 0.0068, pearl);
  else if (kind === 'pearls2') { beads(0.06, 0.0064, pearl); beads(0.105, 0.0066, pearl); }
  else if (kind === 'choker') beads(0.004, 0.0058, pearl, 1.462);
  else if (kind === 'beads') { let i = 0; const cs = C.beads || ['#f6f2e6', '#3a6ab0']; beads(0.16, 0.0062, () => cs[Math.floor(i++ / 3) % cs.length]); }
  else if (kind === 'cameo') { const P = strand(R, 0.004, 0.002, 1.462); pipe(k, P.filter((_, i) => i % 2 === 0), 0.0035, C.ribbon || '#1a1418', { closed: true, sub: 1, n: 4, t: 0.0018 }); const p = P[0]; k.sphere(0.011 * CLOTH.button, '#e8d8c4', p[0], p[1] - 0.006, p[2] + 0.004, 1, 1.25, 0.45, 0.5); k.torus(0.0115, 0.0018, gold, p[0], p[1] - 0.006, p[2] + 0.004, 0, 0, 0, Math.PI * 2, 0.4); }
  else { // a chain, and what hangs from it
    const drop = kind === 'chain' ? 0.07 : 0.1; chain(drop); if (kind === 'chain') return;
    const p = front(drop), y = p[1] - 0.014, z = frontZ(R, y) + 0.005;
    if (kind === 'pendant') { k.cyl(0.011, 0.011, 0.003, gold, p[0], y, z, Math.PI / 2, 0, 0, 0.6); k.sphere(0.005 * CLOTH.button, tone(gold, 1.2), p[0], y, z + 0.002, 1, 1, 0.4, 0.4); }
    else if (kind === 'cross') { k.box(0.005, 0.026, 0.003, gold, p[0], y - 0.002, z); k.box(0.017, 0.005, 0.003, gold, p[0], y + 0.004, z); }
    else if (kind === 'locket') { k.sphere(0.01 * CLOTH.button, gold, p[0], y, z, 0.85, 1.1, 0.35, 0.5); }
  }
}

// ---------------------------------------------------------------- props
// a trumpet lying along z through p (the hand round its valves), bell to the front
function trumpet(K, p, C, dir = [0, 0, 1]) {
  const k = new Kit(K.st), [x, y, z] = [0, 0, 0], br = C.gold || '#e0b048', dk = tone(br, 0.8);
  k.lathe([[0.008, -0.2], [0.0085, 0.1], [0.012, 0.2], [0.022, 0.27], [0.045, 0.315], [0.064, 0.33]], br, x, y, z, { rx: Math.PI / 2, f: 1 });         // the leadpipe running out into the bell
  k.lathe([[0.062, 0.329], [0.03, 0.31], [0.001, 0.3]], tone(br, 0.6), x, y, z, { rx: Math.PI / 2, f: 1 });                                          // the dark of the bell's mouth
  k.lathe([[0.006, -0.2], [0.011, -0.215], [0.012, -0.225], [0.004, -0.226]], dk, x, y, z, { rx: Math.PI / 2, f: 0.6 });                              // the mouthpiece
  for (let i = 0; i < 3; i++) { k.cyl(0.011, 0.011, 0.085, dk, x, y - 0.012, z - 0.03 + i * 0.03, 0, 0, 0, 0.5); k.cyl(0.006, 0.006, 0.02, br, x, y + 0.04, z - 0.03 + i * 0.03, 0, 0, 0, 0.4); k.sphere(0.008 * CLOTH.button, '#f6f0e4', x, y + 0.052, z - 0.03 + i * 0.03, 1, 0.5, 1, 0.4); }
  const loop = []; for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + i / 10 * Math.PI; loop.push([x, y - 0.03 - 0.02 * Math.cos(a) * 0 - 0.022 + 0.022 * Math.sin(a) * -1, z + 0.09 + 0.05 * Math.cos(a)]); }
  pipe(k, [[x, y - 0.045, z - 0.14], [x, y - 0.045, z + 0.09], [x, y - 0.04, z + 0.13], [x, y - 0.022, z + 0.145], [x, y - 0.004, z + 0.13]], 0.007, br, { sub: 3, n: 6 });   // the tuning slide's return under the valves
  pipe(k, [[x, y - 0.045, z - 0.14], [x, y - 0.04, z - 0.165], [x, y - 0.022, z - 0.175], [x, y - 0.004, z - 0.165]], 0.007, br, { sub: 3, n: 6 });
  void loop;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(dir).normalize()), v = new THREE.Vector3();
  for (let i = 0; i < k.pos.length; i += 3) { v.set(k.pos[i], k.pos[i + 1], k.pos[i + 2]).applyQuaternion(q); K.pos.push(v.x + p[0], v.y + p[1], v.z + p[2]); v.set(k.nrm[i], k.nrm[i + 1], k.nrm[i + 2]).applyQuaternion(q); K.nrm.push(v.x, v.y, v.z); K.col.push(k.col[i], k.col[i + 1], k.col[i + 2]); }
}
function cigar(k, a, dir, len = 0.115) { const d = V(dir).normalize(), b = [a[0] + d.x * len, a[1] + d.y * len, a[2] + d.z * len], c = [a[0] - d.x * 0.03, a[1] - d.y * 0.03, a[2] - d.z * 0.03]; k.limb(c, b, 0.0088, 0.0092, '#6a3a20', 0.5); k.limb(mixP(c, b, 0.3), mixP(c, b, 0.38), 0.0096, 0.0096, '#e0b048', 0.5); k.sphere(0.0098 * CLOTH.button, '#e8603a', b[0] + d.x * 0.004, b[1] + d.y * 0.004, b[2] + d.z * 0.004, 1, 1, 1, 0.4); }

// ================================================================ the figures
// How much to build: st.detail 2 the lab and the creator (every seam), 1 the game's hero and cast, 0 the crowd
const detail = (k) => (k.st.detail === undefined ? 2 : k.st.detail);
const gridOf = (k) => (k.st.k === 'faceted' ? [10, 10] : [[14, 20], [22, 36], [40, 72]][detail(k)]); // [round the torso, rows up it]
const SLEEVELESS = new Set(['off', 'halter', 'strapless', 'vneck']);
export const NECKLINES = ['off', 'halter', 'strapless', 'vneck', 'square', 'boat', 'modest', 'blouse'];
export const SKIRTS = ['circle', 'aline', 'tiered', 'pencil', 'long', 'gown', 'slacks'];
export const GARMENTS = ['guayabera', 'shirt', 'polo', 'tshirt', 'singlet', 'suit', 'dinner', 'tunic'];
export const PATTERNS = { woman: ['', 'polka', 'stripes', 'check'], man: ['', 'stripes', 'pinstripe', 'check'] };
// the sleeves a neckline comes with, unless the outfit says otherwise
export const sleevesOf = (kind, o) => o.sleeves || (kind === 'woman' ? (SLEEVELESS.has(o.neckline || 'off') ? 'none' : (o.neckline === 'boat' ? 'cap' : 'short'))
  : ({ guayabera: 'short', shirt: 'short', polo: 'short', tshirt: 'short', singlet: 'none', suit: 'jacket', dinner: 'jacket', tunic: 'jacket' })[o.garment || 'guayabera']);

// the measurements a figure is built to: limb radii [top, joint, end], where the shoulders and hips are, the neck
export function figureDims(kind, S, o = {}) {
  const be = S.belly, w = S.shoulders;
  if (kind === 'woman') {
    const ar = [0.04 * S.arms * (1 + 0.25 * be), 0.031 * Math.pow(S.arms, 0.8) * (1 + 0.15 * be), 0.0225 * Math.pow(S.arms, 0.4)];
    const lr = [0.068 * lerp(1, S.hips, 0.7) * S.legs, 0.042 * S.legs * (1 + 0.12 * be), 0.03 * Math.pow(S.legs, 0.6) * (1 + 0.12 * be)];
    return { fem: true, ar, lr, sh: [0.142 * w, 1.35, -0.006], hipX: 0.075, neck: [0, 1.475, -0.012], j: 1, sleeves: sleevesOf(kind, o) };
  }
  const garment = o.garment || 'guayabera', jacketed = garment === 'dinner' || garment === 'tunic' || garment === 'suit', j = jacketed ? 1.045 : 1;
  const ar = [0.05 * S.arms * (1 + 0.08 * be), 0.04 * S.arms, 0.03 * Math.pow(S.arms, 0.5)], lr = [0.078 * S.legs * (1 + 0.1 * be), 0.052 * S.legs, 0.04 * Math.pow(S.legs, 0.5)];
  return { fem: false, ar, lr, sh: [0.176 * w * j - ar[0] * (jacketed ? 0.62 : 0.35), 1.362, -0.01], hipX: 0.09, neck: [0, 1.47, -0.012], j, jacketed, garment, sleeves: sleevesOf(kind, o) };
}

// a band round the torso at a height (a belt, a hem): follows the section there
export function ringAt(k, R, y, h, col, out = 0.004) { const r = interp(R, y); k.lathe([[r[1] + out * 0.6, y - h / 2], [r[1] + out, y], [r[1] + out * 0.6, y + h / 2]], col, 0, 0, r[5] + (r[2] - r[3]) / 2, { f: 2.2, sz: ((r[2] + r[3]) / 2 + out) / (r[1] + out) }); }
// a patch pocket on the front: its outline, a pointed flap, a button
function pocket(k, F0, x, y, pw, ph, col, line, btn, q, flap = true) {
  const F = (px, py, l) => F0(px, py, l * CLOTH.lift);
  const x0 = x - pw / 2, x1 = x + pw / 2, top = y + ph / 2, bot = y - ph / 2;
  if (q > 0) pipe(k, [F(x0, top, 0.004), F(x0, bot, 0.004), F(x, bot - 0.006, 0.004), F(x1, bot, 0.004), F(x1, top, 0.004)], 0.0028, line, { sub: 1, n: 4 });
  if (!flap) { if (q > 0) pipe(k, [F(x0, top, 0.004), F(x1, top, 0.004)], 0.0028, line, { sub: 1, n: 4 }); return; }
  k.surf([[F(x0 - 0.003, top + 0.004, 0.007), F(x, top + 0.004, 0.007), F(x1 + 0.003, top + 0.004, 0.007)], [F(x0 - 0.003, top - 0.018, 0.008), F(x, top - 0.03, 0.009), F(x1 + 0.003, top - 0.018, 0.008)]], col, false);
  if (q > 0) { pipe(k, [F(x0 - 0.003, top + 0.004, 0.008), F(x0 - 0.003, top - 0.018, 0.009), F(x, top - 0.03, 0.01), F(x1 + 0.003, top - 0.018, 0.009), F(x1 + 0.003, top + 0.004, 0.008)], 0.0028, line, { sub: 1, n: 4 }); const b = F(x, top - 0.017, 0.011); k.sphere(0.0058 * CLOTH.button, btn, b[0], b[1], b[2], 1, 1, 0.55, 0.45); }
}
// a necktie: the knot at the collar, the blade widening down the shirt front to a point
function necktie(k, R, col, y0, y1) {
  const Y = ys(y0 - 0.015, y1, 0.035), m = Y.length - 1;
  sweep(k, Y.map((y, i) => { const t = i / m; return [onFront(R, 0, y, 0.007), i === m ? 0.004 : lerp(0.014, 0.03, Math.min(1, t * 1.3)), 0.003]; }), col, { n: 6, sub: 1, fwd: [0, 0, 1] });
  k.sphere(0.017 * CLOTH.button, col, 0, y0, frontZ(R, y0) + 0.009, 1.1, 0.9, 0.6, 0.5);
}
// a half apron hanging from the waist to above the knee
function apron(k, R, col, y0, y1, r0, r1, sz, fac) {
  k.lathe([[r0 * 1.06, y0], [lerp(r0, r1, 0.35) * 1.06, lerp(y0, y1, 0.25)], [r1 * 1.04, lerp(y0, y1, 0.7)], [r1 * 1.05, y1 + 0.02], [r1 * 1.05, y1]], col, 0, 0, 0.006, { seg: fac ? 6 : 14, sz, phi0: -0.8, phiLen: 1.6 });
  ringAt(k, R, y0, 0.034, col, 0.007);
  for (const s of [-1, 1]) k.sphere(0.03, col, s * 0.032, y0, backZ(R, y0) - 0.02, 1, 0.6, 0.4, 0.6, 0, 0, s * 0.3);
}
// dots scattered on a surface: pts [x, y, z, nx, nz]
function dots(k, pts, r, col) { for (const [x, y, z, nx, nz] of pts) k.add(new THREE.CircleGeometry(r, 6), col, x, y, z, 0, Math.atan2(nx, nz), 0); }

// Everything that rides on the torso — the body, what is worn on it, a skirt — built standing (feet at y = 0) into
// kit k. Used by makeBody below and by the game's rig (rigparts.js), so the cast in the creator and
// the people in the street are the same figures. → the figure's measurements (figureDims) and R, its sections.
export function dressTorso(k, kind, C, o, S) {
  const D = figureDims(kind, S, o);
  D.R = kind === 'woman' ? womanTorso(k, C, o, S, D) : manTorso(k, C, o, S, D);
  return D;
}

// ---------------------------------------------------------------- the woman
function womanTorso(k, C, o, S, D) {
  const q = detail(k), fac = k.st.k === 'faceted', [n, rows] = gridOf(k);
  const w = S.shoulders, bu = S.chest, hp = S.hips, be = S.belly, wa = S.waist, nk = S.neck, skin = C.skin, dress = C.dress, top = C.top || dress, trimC = C.dress2 || tone(dress, 0.8), gold = C.gold || '#e0b048';
  // [y, half-width, front, back, squareness, z]
  const R = [
    [1.54, 0.038 * nk, 0.034 * nk, 0.04 * nk, 2, -0.022], [1.475, 0.042 * nk, 0.04 * nk, 0.042 * nk, 2, -0.012], [1.43, 0.046 * nk, 0.044 * nk, 0.045 * nk, 2, -0.012],             // the neck
    [1.415, 0.07 * w, 0.055, 0.055, 2.2, -0.012], [1.395, 0.125 * w, 0.065, 0.062, 2.4, -0.008], // the slope of the shoulders
    [1.37, 0.148 * w, 0.08, 0.07, 2.4, -0.004], [1.33, 0.142 * w, 0.095 * bu, 0.076, 2.3, 0],      // chest under the collarbones
    [1.27, 0.14 * w, 0.112 * bu, 0.08, 2.2, 0], [1.22, 0.134 * w, 0.108 * bu, 0.078, 2.2, 0],   // the bust
    [1.17, 0.124 * w * (1 + 0.1 * be) * lerp(1, wa, 0.5), 0.088 * (1 + 0.35 * be) * lerp(1, wa, 0.5), 0.072, 2.1, 0],                    // under the bust
    [1.09, 0.112 * w * (1 + 0.25 * be) * wa, 0.08 * (1 + 0.5 * be) * wa, 0.07 * wa, 2.1, 0],                      // the waist
    [1.0, 0.14 * hp * w, 0.085 * (1 + 0.4 * be), 0.088 * hp, 2.2, 0], [0.92, 0.165 * hp * w, 0.09, 0.1 * hp, 2.3, -0.005], // hips
    [0.85, 0.155 * hp * w, 0.085, 0.09, 2.4, -0.005],
  ];
  if (S.smooth) smoothRows(R, false);
  const nl = o.neckline || 'off', skirt = o.skirt || 'circle';
  // on the game's rig, under a skirt, the body stops at the hips: the crotch below is never seen (the skirt, its own
  // mesh, covers it standing and lies over the lap seated), and nor are the thighs (rigparts.js sculptLimb)
  if (o.rig && skirt !== 'slacks') R.pop();
  // where the dress ends on the body, as a height at each place round it
  const sweet = (x) => 1.292 + 0.036 * Math.exp(-sq((Math.abs(x) - 0.062) / 0.036)) - 0.04 * Math.exp(-sq(x / 0.024));
  const edge = nl === 'off' ? (x, z) => 1.338 - (z > 0 ? 0.014 * Math.exp(-sq(x / 0.05)) : 0)
    : nl === 'halter' ? (x, z) => lerp(1.215, sweet(x), sstep(-0.03, 0.03, z))                                 // a sweetheart front, a low back
    : nl === 'strapless' ? (x, z) => lerp(1.275, sweet(x), sstep(-0.03, 0.03, z))
    : nl === 'vneck' ? (x, z) => (z > 0 ? 1.435 - 0.15 * Math.max(0, 1 - Math.abs(x) / 0.07) : 1.425)
    : nl === 'square' ? (x, z) => (z > 0 ? (Math.abs(x) < 0.078 * w ? 1.348 : 1.44) : 1.42)                // a square neck, straps to the shoulders
    : nl === 'boat' ? (x, z) => 1.418 - (z > 0 ? 0.012 : 0)
    : nl === 'blouse' ? (x, z) => 1.44 - (z > 0 ? 0.075 * Math.max(0, 1 - Math.abs(x) / 0.036) : 0)
    : (x, z) => 1.432 - (z > 0 ? 0.038 * Math.exp(-sq(x / 0.06)) : 0.008 * Math.exp(-sq(x / 0.06)));
  const wpat = o.pattern === 'stripes' || o.pattern === 'check' ? o.pattern : null, wpc = C.pat || '#f6efe0';
  const cloth = (x, y, z) => { const c = y < 1.09 ? dress : y < edge(x, z) ? top : skin; return wpat && c !== skin ? patternAt(wpat, c, wpc, x, y) : c; };
  loft(k, R, rows, n, cloth);
  if (!fac && q > 0) for (const s of [-1, 1]) k.sphere(0.058 * bu, cloth, s * 0.062 * w, 1.262, 0.052 * bu, 1, 0.95, 0.92, 1.1);  // the bust under the bodice
  if (nl !== 'off' && q > 0) edgePipe(k, R, edge, 0.0045, nl === 'modest' || nl === 'blouse' || nl === 'boat' ? tone(top, 0.86) : trimC, { y0: 1.3 });
  // the belt at the waist: cut to the waist it sits on (its width, its depth in front and behind, where its middle is)
  // and to the top of the skirt gathered under it, so it takes in and lets out with the figure's waist, belly,
  // shoulders and hips rather than floating off a slim one or sinking into a full one
  const rw = interp(R, 1.09), skTop = skirt === 'slacks' ? 0 : 0.118 * w * (1 + 0.25 * be) * wa * 1.075, skSz = ({ aline: 0.8, long: 0.8, pencil: 0.73, gown: 0.68 })[skirt] || 0.84;
  const bw = Math.max(rw[1], skTop) + 0.005, bd = Math.max((rw[2] + rw[3]) / 2, skTop * skSz) + 0.005, bzc = rw[5] + (rw[2] - rw[3]) / 2;
  k.lathe([[bw * 0.985, 1.07], [bw, 1.091], [bw * 0.985, 1.112]], trimC, 0, 0, bzc, { f: 2.5, sz: bd / bw });
  if (o.buckle !== false && !o.apron && q > 0) { const bf = bzc + bd + 0.003; k.rbox(0.03, 0.036, 0.008, 0.004, gold, 0, 1.091, bf); k.rbox(0.016, 0.022, 0.01, 0.003, trimC, 0, 1.091, bf + 0.001); }

  if (nl === 'off') { // off the shoulder: a ruffle that runs across the chest and round both arms, gathered so it ripples
    const M = fac ? 16 : q ? 56 : 20, pts = (yy, rr, amp) => { const a = []; for (let i = 0; i < M; i++) { const t = i / M * Math.PI * 2, s = Math.sin(t), c = Math.cos(t), wv = 1 + (q ? amp : 0) * Math.sin(t * 15 + 0.6); a.push([s * 0.2 * w * rr * wv, yy - 0.01 * Math.pow(Math.abs(s), 4) - (c > 0 ? 0.012 * Math.max(0, 1 - Math.abs(s) * 2.2) : 0), (c > 0 ? c * 0.112 * bu + 0.012 : c * 0.088) * rr * wv]); } return a; };
    const r0 = pts(1.354, 0.975, 0), r1 = pts(1.332, 1.07, 0.012), r2 = pts(1.285, 1.12, 0.04), r3 = pts(1.262, 1.1, 0.06);
    k.surf([r0, r1, r2, r3].map((r) => [...r, r[0]]), top, true);
    if (q > 0) pipe(k, r0, 0.006, trimC, { closed: true, sub: 1, n: 5 });
    pipe(k, r3, 0.0034, tone(top, 0.96), { closed: true, sub: 1, n: 5 });                         // its hem, rolled
  }
  if (nl === 'halter') { // straps from the top of the bodice up round the back of the neck
    for (const s of [-1, 1]) pipe(k, [onFront(R, s * 0.064 * w, 1.325, 0.006), onFront(R, s * 0.058, 1.375, 0.004), onFront(R, s * 0.047, 1.42, 0.004), [s * 0.043 * nk, 1.452, 0.0], [s * 0.03 * nk, 1.462, -0.045 * nk], [0, 1.464, -0.058 * nk]], 0.014, top, { t: 0.004, sub: 3, n: 6, fwd: [s, 0, 0.2] });
    if (q > 0) k.sphere(0.011 * CLOTH.button, gold, 0, 1.262, frontZ(R, 1.262) + 0.004, 1, 1.2, 0.5, 0.5);                    // a brooch where the bodice dips
  }
  if (nl === 'strapless' && q > 0) k.sphere(0.011 * CLOTH.button, gold, 0, 1.262, frontZ(R, 1.262) + 0.004, 1, 1.2, 0.5, 0.5);
  if (nl === 'modest' || nl === 'blouse') {
    const cc = C.collar || (nl === 'blouse' ? top : '#f6f2e6');
    if (nl === 'blouse') collar(k, R, cc, { w: 0.04, open: 0.5, top: 1.44, rn: 0.047 * nk, point: [0.062, 1.365] });
    else if (o.collar) collar(k, R, cc, { round: true, w: 0.05, open: 0.16, top: 1.437, rn: 0.049 * nk });
    if (q > 0) { for (let i = 0; i < 4; i++) { const y = (nl === 'blouse' ? 1.34 : 1.36) - i * 0.068; k.sphere(0.0075 * CLOTH.button, C.collar || tone(top, 1.15), 0, y, frontZ(R, y) + 0.004, 1, 1, 0.5, 0.5); } // buttons down the bodice
      pipe(k, ys(1.385, 1.115).map((y) => onFront(R, 0, y, 0.002)), 0.003, tone(top, 0.86), { sub: 1, n: 4 }); }
  }
  if (o.pattern === 'polka' && q > 0) { const P = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 9; j++) { const y = 1.13 + i * 0.045, th = (j + (i % 2) * 0.5) / 9 * Math.PI * 2, p = ringPt(interp(R, y), th, 0.004); if (y < edge(p[0], p[2]) - 0.02) P.push([p[0], p[1], p[2], Math.sin(th), Math.cos(th)]); } dots(k, P, 0.012, C.pat || '#f6efe0'); }

  // ---- the skirt
  const sw = 0.118 * w * (1 + 0.25 * be) * wa, fl = Math.max((o.flare || 1) * hp, sw * 6.6), // a full waist widens the skirt below it, so it never pinches in under the belt
    fold = (th) => 0.6 * Math.sin(th * 9 + 0.4) + 0.28 * Math.sin(th * 4 + 1.3) + 0.16 * Math.sin(th * 15 + 2.1);
  const sf = (fac ? 2 : [2.2, 3, 5][q]) * (o.rig ? 1.5 : 1); /* (more round on the rig, to wrap a thigh) */ let hem = o.hem, prof = null, psz = 0.84, pwave = null;
  // On the game's rig the skirt is its own mesh that rides the thighs (rigparts.js skinSkirt), so it
  // opens round the knees when she sits or kicks: there it is left open at the hem (no cap across it, which would turn
  // into a plate over the knees) and lined, a shade darker, so the inside shows where the hem lifts.
  // ...and cut with rings close together down its length, so it can bend round a thigh that comes up under it (the cloth
  // is pushed off the legs a vertex at a time: people.js SKIRT_SKIN) instead of a long flat panel cutting through the lap
  const dense = (pr) => { const D = q > 1 ? 0.03 : 0.045, out = [pr[0]]; for (let i = 1; i < pr.length; i++) { const a = pr[i - 1], b = pr[i], m = Math.max(1, Math.ceil(Math.abs(b[1] - a[1]) / D)); for (let j = 1; j <= m; j++) out.push([lerp(a[0], b[0], j / m), lerp(a[1], b[1], j / m)]); } return out; };
  const sk0 = k.pos.length, open = (pr) => (o.rig ? dense(pr.slice(0, -1)) : pr);
  const lined = (fn) => { const a = k.pos.length; fn(); if (!o.rig) return; const b = k.pos.length;
    for (let i = a; i < b; i += 9) for (const j of [0, 6, 3]) { const p = i + j; k.pos.push(k.pos[p] * 0.985, k.pos[p + 1], k.pos[p + 2] * 0.985); k.nrm.push(-k.nrm[p], -k.nrm[p + 1], -k.nrm[p + 2]); k.col.push(k.col[p] * 0.62, k.col[p + 1] * 0.62, k.col[p + 2] * 0.62); } };
  if (skirt === 'slacks') { // high-waisted slacks: the seat and the rise (the legs are the limbs')
    loft(k, [[0.93, 0.15 * hp * w, 0.09 * (1 + 0.3 * be), 0.095 * hp, 2.4, 0], [0.86, 0.16 * hp * w, 0.09, 0.098 * hp, 2.5, -0.004], [0.8, 0.15 * hp * w, 0.084, 0.09, 2.4, -0.004], [0.74, 0.095, 0.07, 0.07, 2.2, 0]], fac ? 4 : 8, n, dress);
  } else if (skirt === 'gown') { // fitted over the hips to the knee, then out to a hem that sweeps the floor, longer behind
    hem = hem || 0.035; const hx = Math.max(0.166 * hp * w * (o.rig ? 1.12 : 1), sw * 1.18), zs = o.rig ? 0.68 : 0.6;
    lined(() => k.lathe(open([[0.001, 1.08], [sw * 1.02, 1.085], [hx * 0.9, 1.0], [hx * 1.02, 0.92], [hx * 1.01, 0.84], [hx * 0.9, 0.68], [hx * 0.8, 0.52], [hx * 0.84, 0.4], [hx * 1.12, 0.24], [hx * 1.5, 0.1], [hx * 1.66, hem], [0.001, hem + 0.02]]), dress, 0, 0, -0.004,
      { f: sf * 0.8, sz: zs, wave: (th, y) => { const t = sstep(0.46, 0.04, y), back = Math.max(0, -Math.cos(th)); return (1 + t * (0.5 * sq(Math.cos(th)) + 0.3 * back * back) + t * 0.07 * fold(th)); } }));
    if (q > 1) { pipe(k, [[0.02, 1.0, frontZ(R, 1.0, 0.02) + 0.004], [0.06, 0.92, 0.1 * hp], [0.1, 0.8, 0.085 * hp]], 0.003, trimC, { sub: 3, n: 4 });   // the drape gathered at one hip
      pipe(k, [[-0.03, 1.02, frontZ(R, 1.02, 0.03) + 0.004], [0.04, 0.9, 0.102 * hp], [0.11, 0.74, 0.072 * hp]], 0.003, trimC, { sub: 3, n: 4 }); }
  } else if (skirt === 'pencil') { // a pencil skirt: close over the hips, narrowing to below the knee (cut wider on the rig, to walk in)
    hem = hem || 0.42; const hx = Math.max(0.168 * hp * w, sw * 1.18), e = o.rig ? 1.22 : 1;
    lined(() => k.lathe(open([[0.001, 1.08], [sw * 1.02, 1.085], [hx * 0.9, 1.0], [hx * 1.02, 0.92], [hx * 1.01 * lerp(1, e, 0.3), 0.82], [hx * 0.92 * lerp(1, e, 0.7), 0.64], [hx * 0.84 * e, hem + 0.01], [hx * 0.835 * e, hem], [0.001, hem + 0.02]]), dress, 0, 0, -0.004, { f: sf * 0.7, sz: lerp(0.62, 0.8, e - 1 > 0 ? 0.6 : 0) }));
    if (q > 0) k.box(0.004, 0.1, 0.006, tone(dress, 0.7), 0, hem + 0.05, -0.004 - hx * 0.84 * e * 0.62);     // the kick pleat behind
  } else if (skirt === 'tiered') { // a rumbera's skirt: three tiers of ruffles, each wider and fuller than the one above
    hem = hem || 0.2; const tops = [1.085, lerp(1.085, hem, 0.36), lerp(1.085, hem, 0.68)], lap = o.rig ? 0.07 : 0.02, bots = [tops[1] - lap, tops[2] - lap, hem]; // (each tier over the top of the next: deeper on the rig, where the legs move under them)
    for (let i = 0; i < 3; i++) {
      const r0 = i ? (o.rig ? (0.16 + 0.05 * i) * 0.9 * fl : 0.17 * fl + 0.06 * i * fl) : sw * 1.02, r1 = (0.22 + 0.075 * i) * fl, A = (q ? 0.05 + 0.04 * i : 0.03);
      lined(() => k.lathe(open([[0.001, tops[i]], [r0, tops[i]], [lerp(r0, r1, 0.5), lerp(tops[i], bots[i], 0.55)], [r1, bots[i] + 0.006], [r1 * 0.99, bots[i]], [0.001, bots[i] + 0.02]]), i % 2 && C.dress2 ? C.dress2 : dress, 0, 0, 0,
        { f: sf * (1 + 0.3 * i), sz: 0.84, wave: (th, y) => 1 + A * sstep(tops[i], bots[i], y) * Math.sin(th * (14 + 6 * i) + i) }));
      if (q > 0) k.lathe([[r1 * 1.0, bots[i] + 0.001], [r1 * 1.004, bots[i] + 0.012]], C.petticoat || tone(dress, 1.2), 0, 0, 0, { f: sf * (1 + 0.3 * i), sz: 0.84, wave: (th) => 1 + A * Math.sin(th * (14 + 6 * i) + i) });
    }
  } else if (skirt === 'aline' || skirt === 'long') { // a housedress or a day skirt: straighter, fewer folds; `long` falls to the ankle
    hem = hem || (skirt === 'long' ? 0.16 : 0.4); const L = skirt === 'long' ? 1.12 : 1;
    prof = [[0.001, 1.08], [sw * 1.02, 1.085], [sw * 1.25, 1.02], [0.2 * fl, 0.9], [0.26 * fl, 0.7], [0.3 * fl * L, lerp(hem, 0.7, 0.45)], [0.325 * fl * L, hem + 0.02], [0.322 * fl * L, hem], [0.001, hem + 0.03]]; psz = 0.8; pwave = (th, y) => 1 + 0.03 * fold(th * 0.66) * sstep(1.0, 0.45, y);
    lined(() => k.lathe(open(prof), dress, 0, 0, 0, { f: sf * 0.8, sz: psz, wave: pwave }));
    if (q > 0) k.lathe([[0.3225 * fl * L, hem + 0.002], [0.326 * fl * L, hem + 0.03]], trimC, 0, 0, 0, { f: sf * 0.8, sz: 0.8, wave: (th) => 1 + 0.03 * fold(th * 0.66) });
  } else { // a full circle skirt, falling in deep folds from the waist, a petticoat's edge at the hem
    hem = hem || 0.36; const A = (y) => (q ? 0.1 : 0.05) * sstep(1.04, 0.45, y);
    prof = [[0.001, 1.08], [sw * 1.02, 1.085], [sw * 1.22, 1.03], [0.2 * fl, 0.92], [0.285 * fl, 0.74], [0.345 * fl, 0.54], [0.372 * fl, hem + 0.025], [0.37 * fl, hem], [0.001, hem + 0.03]]; pwave = (th, y) => 1 + A(y) * fold(th);
    lined(() => k.lathe(open(prof), dress, 0, 0, 0, { f: sf, sz: psz, wave: pwave }));
    if (o.petticoat !== false) { k.lathe([[0.355 * fl, hem - 0.016], [0.366 * fl, hem + 0.012]], C.petticoat || '#f6ead0', 0, 0, 0, { f: sf, sz: 0.84, wave: (th) => 1 + A(hem) * fold(th) + (q ? 0.012 * Math.sin(th * 40) : 0) }); if (q > 1) k.lathe([[0.33 * fl, hem - 0.004], [0.345 * fl, hem + 0.02]], '#eadcbc', 0, 0, 0, { f: 5, sz: 0.84, wave: (th) => 1 + 0.095 * fold(th) }); }
  }
  if (o.pattern === 'polka' && prof && q > 0) { // dots scattered down the skirt, riding its folds
    const rad = (y) => { for (let i = 2; i < prof.length - 1; i++) if (y >= prof[i][1]) { const a = prof[i - 1], b = prof[i]; return lerp(a[0], b[0], (a[1] - y) / (a[1] - b[1])); } return prof[prof.length - 2][0]; }, P = [];
    for (let i = 0; i < 6; i++) { const y = lerp(0.98, hem + 0.06, i / 5), m = 6 + i * 2; for (let j = 0; j < m; j++) { const th = (j + (i % 2) * 0.5) / m * Math.PI * 2, r = rad(y) * pwave(th, y) + 0.006; P.push([Math.sin(th) * r, y, Math.cos(th) * r * psz, Math.sin(th), Math.cos(th) / psz]); } }
    dots(k, P, 0.017, C.pat || '#f6efe0');
  }
  if (wpat && prof && q > 0) { // stripes / checks on the skirt: bands round it, following its folds
    const rad = (y) => { for (let i = 2; i < prof.length - 1; i++) if (y >= prof[i][1]) { const a = prof[i - 1], b = prof[i]; return lerp(a[0], b[0], (a[1] - y) / (a[1] - b[1])); } return prof[prof.length - 2][0]; };
    const step = wpat === 'check' ? 0.052 : 0.068, bw = wpat === 'check' ? 0.026 : 0.034, col = wpat === 'check' ? mixHex(dress, wpc, 0.5) : wpc;
    for (let y = 1.04; y > hem + 0.03; y -= step) { const y1 = Math.max(hem + 0.01, y - bw); k.lathe([[rad(y) + 0.003, y], [rad(y1) + 0.003, y1]], col, 0, 0, 0, { f: sf, sz: psz, wave: pwave }); }
  }
  if (o.apron) { // a half apron tied at the waist, a patch pocket
    const ac = C.apron || '#f6ead0', ah = Math.max((hem || 0) + 0.16, 0.52); // slacks have no hem
    apron(k, R, ac, 1.088, ah, sw, skirt === 'slacks' || skirt === 'pencil' ? 0.175 * hp : 0.29 * fl, 0.82, fac);
  }
  if (o.rig && skirt !== 'slacks') D.skirtV = [sk0, k.pos.length]; // where the skirt (and an apron over it) is in the kit's arrays
  necklace(k, R, o.necklace || (o.pearls ? 'pearls' : null), q, C);
  D.hem = hem; D.skirt = skirt; D.neckline = nl;
  return R;
}

// ---------------------------------------------------------------- the man
function manTorso(k, C, o, S, D) {
  const q = detail(k), fac = k.st.k === 'faceted', [n, rows] = gridOf(k);
  const w = S.shoulders, be = S.belly, ch = S.chest, wa = S.waist, hp = S.hips, nk = S.neck, skin = C.skin, gold = C.gold || '#e0b048';
  const { garment, jacketed, j } = D, jd = jacketed ? 0.008 : 0; // a jacket stands off the body
  // [y, half-width, front, back, squareness, z]
  const R = [
    [1.54, 0.046 * nk, 0.04 * nk, 0.048 * nk, 2, -0.025], [1.47, 0.05 * nk, 0.05 * nk, 0.05 * nk, 2, -0.015], [1.44, 0.056 * nk, 0.055 * nk, 0.056 * nk, 2, -0.015],                   // the neck
    [1.425, 0.095 * w, 0.065, 0.065, 2.2, -0.012], [1.405, 0.15 * w * j, 0.08 + jd, 0.072 + jd, 2.5, -0.008],    // the trapezius sloping to the shoulders
    [1.37, 0.175 * w * j, 0.095 * lerp(1, ch, 0.5) + jd, 0.082 + jd, 2.6, -0.004], [1.3, 0.18 * w * j, 0.118 * ch * (1 + 0.15 * be) + jd, 0.092 + jd, 2.6, 0], // chest
    [1.2, 0.178 * w * j * (1 + 0.1 * be) * lerp(1, wa, 0.4), 0.115 * lerp(1, ch, 0.5) * (1 + 0.5 * be) + jd, 0.09 + jd, 2.5, 0],
    [1.1, 0.165 * w * j * (1 + 0.2 * be) * wa, 0.108 * wa * (1 + 0.85 * be) + jd, 0.088 + jd, 2.5, 0],                      // the waist (a belly on a heavy build)
    [1.0, 0.168 * w * j * (1 + 0.18 * be) * lerp(1, wa, 0.6), 0.106 * (1 + 0.7 * be) + jd, 0.092 + jd, 2.6, 0], [0.88, 0.176 * w * j * (1 + 0.12 * be) * lerp(1, hp, 0.6), 0.1 * (1 + 0.35 * be) + jd, 0.096 * hp + jd, 2.7, 0], // the shirt hangs straight to the hips
    ...(jacketed ? [[0.8, 0.184 * w * j * (1 + 0.1 * be) * lerp(1, hp, 0.6), 0.1 * (1 + 0.25 * be) + jd, 0.1 * hp + jd, 2.7, 0]] : []),                                                              // a jacket's skirt
  ];
  if (S.smooth) smoothRows(R, true);
  const hemY = R[R.length - 1][0], F = (x, y, lift) => onFront(R, x, y, lift), trousers = C.trousers, hr = R[R.length - 1];
  const hemLine = (col) => k.lathe([[hr[1] * 1.004, hemY - 0.004], [hr[1] * 1.012, hemY + 0.01]], col, 0, 0, (hr[2] - hr[3]) / 2, { f: 2.5, sz: (hr[2] + hr[3]) / 2 / hr[1] });
  // the trousers' seat and fly under whatever is worn over them
  loft(k, [[0.93, 0.158 * w * (1 + 0.14 * be) * lerp(1, hp, 0.6), 0.098 * (1 + 0.68 * be), 0.09 * hp, 2.6, 0], [0.86, 0.162 * w * (1 + 0.1 * be) * lerp(1, hp, 0.6), 0.092 * (1 + 0.42 * be), 0.094 * hp, 2.6, 0], [0.8, 0.152 * w, 0.086, 0.09, 2.4, 0], [0.74, 0.1, 0.07, 0.07, 2.2, 0]], fac ? 4 : 8, n, trousers);

  if (garment === 'guayabera') {
    const shirt = C.shirt, pl = C.pleat || tone(shirt, 0.93), V0 = 1.375; // the bottom of the open collar's V
    loft(k, R, rows, n, (x, y, z) => (y > 1.446 || (z > 0 && y > V0 && Math.abs(x) < 0.05 * (y - V0) / 0.07) ? skin : shirt));
    collar(k, R, shirt, { w: 0.05, open: 0.42, point: [0.082, 1.372], rn: 0.057 * nk });
    // alforzas: a band of fine pleats down each side of the front, three down the back
    const st = q > 1 ? 0.03 : 0.06;
    for (const s of [-1, 1]) for (const x0 of [0.06, 0.136]) { const x = s * x0 * w; pipe(k, ys(x0 > 0.1 ? 1.335 : 1.385, hemY + 0.03, st).map((y) => F(x, y, 0.0025)), 0.0105, pl, { t: 0.003, sub: 1, n: q ? 6 : 4, fwd: [s * 0.2, 0, 1] }); }
    if (q > 0) for (const x0 of [-0.09, 0, 0.09]) pipe(k, ys(1.32, hemY + 0.03, st).map((y) => onBack(R, x0 * w, y, 0.0025)), 0.0105, pl, { t: 0.003, sub: 1, n: 6, fwd: [0, 0, -1] });
    if (q > 1) pipe(k, [-0.15, -0.075, 0, 0.075, 0.15].map((x) => onBack(R, x * w, 1.335 - 0.012 * Math.cos(x * 10), 0.002)), 0.003, pl, { sub: 3, n: 4 });   // the yoke
    // four patch pockets, each with a pointed flap and a button
    for (const s of [-1, 1]) for (const [y, pw, ph] of [[1.262, 0.078, 0.078], [0.985, 0.09, 0.092]]) pocket(k, F, s * 0.098 * w, y, pw, ph, shirt, pl, '#d8c8a8', q);
    if (q > 0) { pipe(k, ys(V0 - 0.005, hemY + 0.012, st).map((y) => F(0.011, y, 0.002)), 0.003, pl, { sub: 1, n: 4 });   // the placket
      for (let i = 0; i < 6; i++) { const y = 0.925 + i * 0.082, b = F(0, y, 0.005); k.sphere(0.0058 * CLOTH.button, '#d8c8a8', b[0], b[1], b[2], 1, 1, 0.55, 0.45); } }
    // the hem: straight, worn out, a vent with two buttons at each side
    k.lathe([[hr[1] * 1.012, hemY - 0.004], [hr[1] * 1.022, hemY + 0.012], [hr[1] * 1.012, hemY + 0.028]], shirt, 0, 0, (hr[2] - hr[3]) / 2, { f: 2.5, sz: (hr[2] + hr[3]) / 2 / hr[1] * 1.0 });
    if (q > 0) for (const s of [-1, 1]) { k.box(0.004, 0.07, 0.012, tone(shirt, 0.7), s * hr[1] * 1.0, hemY + 0.035, 0.0); for (const dy of [0.085, 0.11]) k.sphere(0.0055 * CLOTH.button, '#d8c8a8', s * (hr[1] + 0.003), hemY + dy, 0.012, 0.5, 1, 1, 0.45); }
  } else if (garment === 'shirt' || garment === 'singlet' || garment === 'polo' || garment === 'tshirt') {
    // a shirt tucked into the trousers — collar open, or closed under a tie; a waistcoat, braces, an apron, a uniform's
    // pockets and shoulder straps, the bib of a pair of overalls — or a singlet, for the docks and the ring
    const polo = garment === 'polo', tee = garment === 'tshirt', shirt = C.shirt, tie = !!o.tie && !tee, vest = o.waistcoat ? (C.vest || '#3a2a20') : null, single = garment === 'singlet', V0 = tie || tee ? 9 : polo ? 1.402 : 1.385, belt = 0.972;
    const pin = o.pattern === 'pinstripe', pat = (o.pattern === 'stripes' || pin) && !polo && !tee ? (C.pat || tone(shirt, 0.8)) : null, ppat = o.pattern && !pat ? o.pattern : null, pc = C.pat || tone(shirt, 0.72);
    const paint = (x, y, z) => {
      if (y > 1.446) return skin;
      if (single) { if (y > 1.412 - (z > 0 ? 0.11 : 0.05) * Math.max(0, 1 - Math.abs(x) / (0.105 * w)) || (Math.abs(x) > 0.12 * w && y > 1.26)) return skin; } // a scooped neck, cut-away armholes
      else if (tee) { if (y > 1.432 - (z > 0 ? 0.022 * Math.exp(-sq(x / 0.06)) : 0)) return skin; }                 // a crew neck
      else if (z > 0 && y > V0 && Math.abs(x) < (polo ? 0.02 : 0.045) * (y - V0) / 0.06) return skin;
      if (y < belt) return trousers;
      if (o.overalls && ((z > 0 && y < 1.3 && Math.abs(x) < 0.1 * w) || y < 1.1)) return trousers;
      if (vest && y < 1.375 && !(z > 0 && y > 1.14 && Math.abs(x) < 0.085 * (y - 1.14) / 0.235)) return vest;
      return ppat ? patternAt(ppat, shirt, pc, x, y) : shirt;
    };
    loft(k, R, rows, n, paint);
    if (tee) { if (q > 0) edgePipe(k, R, (x, z) => 1.432 - (z > 0 ? 0.022 * Math.exp(-sq(x / 0.06)) : 0), 0.005, tone(shirt, 0.9), { y0: 1.4, m: 24 }); }   // the ribbed neckband
    else if (polo) collar(k, R, tone(shirt, 0.96), { w: 0.034, open: 0.32, point: [0.055, 1.392], rn: 0.057 * nk });
    else if (!single) collar(k, R, tone(shirt, 1.03), tie ? { w: 0.04, open: 0.22, rn: 0.057 * nk, point: [0.04, 1.4] } : { w: 0.048, open: 0.42, point: [0.078, 1.378], rn: 0.057 * nk });
    else if (q > 0) edgePipe(k, R, (x, z) => 1.412 - (z > 0 ? 0.11 : 0.05) * Math.max(0, 1 - Math.abs(x) / (0.105 * w)), 0.004, tone(shirt, 0.85), { y0: 1.38, m: 24 });
    if (pat && q > 0 && !vest) for (let i = pin ? -8 : -5; i <= (pin ? 8 : 5); i++) { const x = i * (pin ? 0.019 : 0.03) * w, yt = 1.415 - Math.max(0, Math.abs(x) - 0.07) * 0.55; if (Math.abs(i) < 1 && !tie) continue; pipe(k, ys(yt, belt + 0.012, q > 1 ? 0.025 : 0.04).map((y) => F(x, y, 0.003)), pin ? 0.0018 : 0.004, pat, { t: 0.002, sub: 1, n: 4, fwd: [0, 0, 1] }); pipe(k, ys(yt, belt + 0.012, 0.05).map((y) => onBack(R, x, y, 0.003)), pin ? 0.0018 : 0.004, pat, { t: 0.002, sub: 1, n: 4, fwd: [0, 0, -1] }); }
    if (polo && q > 0) { pipe(k, ys(1.405, 1.3).map((y) => F(0.012, y, 0.002)), 0.003, tone(shirt, 0.85), { sub: 1, n: 4 }); pipe(k, [F(-0.012, 1.3, 0.002), F(0.012, 1.3, 0.002)], 0.003, tone(shirt, 0.85), { sub: 1, n: 4 }); for (const y of [1.372, 1.33]) { const b = F(0, y, 0.005); k.sphere(0.005 * CLOTH.button, o.buttons || '#f6f2e6', b[0], b[1], b[2], 1, 1, 0.55, 0.45); } }
    if (!single && !vest && !o.overalls && !polo && !tee && q > 0) { pipe(k, ys(Math.min(V0, 1.42) - 0.005, belt + 0.01).map((y) => F(0.011, y, 0.002)), 0.003, tone(shirt, 0.88), { sub: 1, n: 4 }); if (!tie) for (let i = 0; i < 5; i++) { const b = F(0, 1.34 - i * 0.082, 0.005); k.sphere(0.0055 * CLOTH.button, o.buttons || '#d8c8a8', b[0], b[1], b[2], 1, 1, 0.55, 0.45); } }
    if (vest && q > 0) { for (let i = 0; i < 4; i++) { const b = F(0, 1.13 - i * 0.045, 0.005); k.sphere(0.006 * CLOTH.button, tone(vest, 1.6), b[0], b[1], b[2], 1, 1, 0.55, 0.45); } for (const s of [-1, 1]) pipe(k, ys(1.37, 1.15, 0.04).map((y) => F(s * 0.085 * (y - 1.14) / 0.235, y, 0.003)), 0.003, tone(vest, 0.8), { sub: 1, n: 4 }); }
    if (tie) necktie(k, R, C.tie || '#8a2a2a', 1.43, vest ? 1.2 : 1.03);
    if (o.pockets === 'uniform') { for (const s of [-1, 1]) { pocket(k, F, s * 0.098 * w, 1.262, 0.078, 0.078, shirt, tone(shirt, 0.82), gold, q); k.rbox(0.085, 0.01, 0.04, 0.004, tone(shirt, 0.9), s * 0.125 * w, 1.418, -0.008, 0, 0, -s * 0.2); if (q > 0) k.sphere(0.006 * CLOTH.button, gold, s * 0.092 * w, 1.432, -0.008, 1, 0.6, 1, 0.45); } }
    else if (!single && !vest && !o.overalls && !polo && !tee && q > 0) pocket(k, F, -0.098 * w, 1.262, 0.075, 0.075, shirt, tone(shirt, 0.86), '#d8c8a8', q, false);
    if (o.braces && !vest) for (const s of [-1, 1]) { pipe(k, ys(1.405, belt, 0.05).map((y) => F(s * lerp(0.085, 0.07, (1.405 - y) / 0.43) * w, y, 0.003)), 0.008, C.braces || '#6a3a20', { t: 0.003, sub: 1, n: 4, fwd: [0, 0, 1] }); pipe(k, ys(1.405, belt, 0.05).map((y) => onBack(R, s * lerp(0.085, 0.012, (1.405 - y) / 0.43) * w, y, 0.003)), 0.008, C.braces || '#6a3a20', { t: 0.003, sub: 1, n: 4, fwd: [0, 0, -1] }); }
    if (o.overalls) { for (const s of [-1, 1]) { pipe(k, ys(1.415, 1.29, 0.04).map((y) => F(s * 0.08 * w, y, 0.004)), 0.014, trousers, { t: 0.004, sub: 1, n: 4, fwd: [0, 0, 1] }); pipe(k, ys(1.415, 1.1, 0.06).map((y) => onBack(R, s * lerp(0.08, 0.03, (1.415 - y) / 0.31) * w, y, 0.004)), 0.014, trousers, { t: 0.004, sub: 1, n: 4, fwd: [0, 0, -1] }); if (q > 0) { const b = F(s * 0.08 * w, 1.285, 0.008); k.sphere(0.008 * CLOTH.button, gold, b[0], b[1], b[2], 1, 1, 0.55, 0.45); } } if (q > 0) pocket(k, F, 0, 1.2, 0.09, 0.07, trousers, tone(trousers, 0.8), gold, q, false); }
    else if (o.belt !== false) { ringAt(k, R, belt + 0.012, 0.036, C.belt || '#3a2418', 0.005); if (q > 0) { const b = F(0, belt + 0.012, 0.009); k.rbox(0.042, 0.034, 0.008, 0.004, gold, b[0], b[1], b[2]); } }
    if (o.apron) apron(k, R, C.apron || '#f0ece0', belt + 0.02, 0.56, interp(R, belt)[1], 0.2 * w * (1 + 0.15 * be), 0.66 * (1 + 0.3 * be), fac);
  } else if (garment === 'dinner') {
    // a band's dinner jacket: a shawl collar rolling to one button, a dress shirt and a bow tie in its V
    const jc = C.jacket || '#f6f2e6', lapel = C.lapel || tone(jc, 0.86), shirt = C.shirt || '#f6f2e6', By = 1.075, Vw = (y) => 0.092 * w * Math.pow(Math.max(0, (y - By) / (1.43 - By)), 0.8);
    loft(k, R, rows, n, (x, y, z) => (y > 1.452 ? skin : z > 0 && y > By && Math.abs(x) < Vw(y) ? shirt : jc));
    k.lathe([[0.059 * nk, 1.432], [0.06 * nk, 1.47], [0.058 * nk, 1.474]], shirt, 0, 0, -0.014, { f: 2 });   // the wing of a dress collar
    bowTie(k, C.tie || INK, 1.432, frontZ(R, 1.432) + 0.012);
    if (q > 0) for (let i = 0; i < 3; i++) { const b = F(0, 1.36 - i * 0.075, 0.003); k.sphere(0.005 * CLOTH.button, INK, b[0], b[1], b[2], 1, 1, 0.5, 0.4); } // studs
    for (const s of [-1, 1]) { // the shawl lapel: a long crescent rolled back from the V, running on up round the neck
      const inner = [], mid = [], outer = [], m = fac || !q ? 5 : 12;
      for (let i = 0; i <= m; i++) { const t = i / m, y = lerp(By - 0.01, 1.428, t), x = Math.max(0.002, Vw(Math.max(By, y)) - 0.008), ww = 0.012 + 0.04 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)), 0.7);
        inner.push(F(s * x, y, 0.006)); mid.push(F(s * (x + ww * 0.5), y - 0.004, 0.015)); outer.push(F(s * (x + ww), y - 0.008, 0.007)); }
      k.surf([inner, mid, outer], lapel); if (q > 0) pipe(k, outer, 0.003, tone(lapel, 0.85), { sub: 1, n: 4 });
    }
    collar(k, R, lapel, { w: 0.04, open: 0.75, top: 1.452, rn: 0.057 * nk });
    if (q > 0) { const b = F(0.004, By - 0.012, 0.008); k.sphere(0.0095 * CLOTH.button, tone(jc, 0.8), b[0], b[1], b[2], 1, 1, 0.5, 0.5);                                    // its one button
      pipe(k, [F(0.004, By - 0.02, 0.003), F(0.012, 0.95, 0.003), F(0.04, hemY + 0.03, 0.003), F(0.075, hemY + 0.004, 0.003)], 0.003, tone(jc, 0.85), { sub: 3, n: 4 }); // the front edge, cut away to the hem
      for (const s of [-1, 1]) pipe(k, [F(s * 0.075 * w, 1.0, 0.004), F(s * 0.145 * w, 0.99, 0.004)], 0.0035, tone(jc, 0.82), { sub: 2, n: 4 });         // jetted pockets
      pipe(k, [F(-0.085 * w, 1.292, 0.004), F(-0.14 * w, 1.3, 0.004)], 0.0035, tone(jc, 0.82), { n: 4 }); k.surf([[F(-0.09 * w, 1.296, 0.006), F(-0.112 * w, 1.33, 0.009), F(-0.135 * w, 1.302, 0.006)], [F(-0.09 * w, 1.292, 0.005), F(-0.112 * w, 1.294, 0.005), F(-0.135 * w, 1.298, 0.005)]], C.square || '#f6f2e6'); } // a pocket square
    hemLine(tone(jc, 0.9));
  } else if (garment === 'suit') {
    // a lounge suit: notched lapels over a shirt and tie, two buttons, flapped pockets, a square in the breast pocket
    const jc = C.jacket || '#5a4a44', dk = tone(jc, 0.8), shirt = C.shirt || '#f6f2e6', By = 1.12, Vw = (y) => 0.082 * w * Math.pow(Math.max(0, (y - By) / (1.43 - By)), 0.85), open = !o.tie;
    loft(k, R, rows, n, (x, y, z) => (y > 1.452 ? skin : z > 0 && y > By && Math.abs(x) < Vw(y) ? (open && y > 1.385 && Math.abs(x) < 0.045 * (y - 1.385) / 0.06 ? skin : shirt) : jc));
    collar(k, R, tone(shirt, 1.02), open ? { w: 0.034, open: 0.42, top: 1.462, rn: 0.058 * nk, point: [0.05, 1.395] } : { w: 0.03, open: 0.22, top: 1.466, rn: 0.058 * nk, point: [0.034, 1.405] });
    if (!open) necktie(k, R, C.tie || '#8a2a2a', 1.435, By + 0.02);
    for (const s of [-1, 1]) { // the lapel: widening up from the button to its notch, the collar lying above it
      const inner = [], mid = [], outer = [], m = fac || !q ? 4 : 9;
      for (let i = 0; i <= m; i++) { const t = i / m, y = lerp(By - 0.01, 1.372, t), x = Math.max(0.002, Vw(Math.max(By, y)) - 0.008), ww = 0.01 + 0.052 * t;
        inner.push(F(s * x, y, 0.006)); mid.push(F(s * (x + ww * 0.5), y - 0.003, 0.014)); outer.push(F(s * (x + ww), y - 0.006 + 0.012 * t * t, 0.007)); }
      k.surf([inner, mid, outer], jc); if (q > 0) pipe(k, [...outer, inner[m]], 0.003, dk, { sub: 1, n: 4 });
    }
    collar(k, R, jc, { w: 0.05, open: 0.62, top: 1.45, rn: 0.064 * nk, point: [0.088, 1.392] });
    if (q > 0) { for (const dy of [0, -0.085]) { const b = F(0.004, By - 0.014 + dy, 0.008); k.sphere(0.0092 * CLOTH.button, dk, b[0], b[1], b[2], 1, 1, 0.5, 0.5); }
      pipe(k, [F(0.004, By - 0.02, 0.003), F(0.008, 0.95, 0.003), F(0.02, hemY + 0.03, 0.003), F(0.05, hemY + 0.004, 0.003)], 0.003, dk, { sub: 3, n: 4 });
      for (const s of [-1, 1]) { const y = 0.99; k.surf([[F(s * 0.07 * w, y + 0.006, 0.007), F(s * 0.148 * w, y, 0.007)], [F(s * 0.07 * w, y - 0.03, 0.008), F(s * 0.148 * w, y - 0.036, 0.008)]], jc, false); pipe(k, [F(s * 0.07 * w, y + 0.006, 0.008), F(s * 0.07 * w, y - 0.03, 0.009), F(s * 0.148 * w, y - 0.036, 0.009), F(s * 0.148 * w, y, 0.008), F(s * 0.07 * w, y + 0.006, 0.008)], 0.0028, dk, { sub: 1, n: 4 }); }
      pipe(k, [F(-0.085 * w, 1.292, 0.004), F(-0.14 * w, 1.3, 0.004)], 0.0035, dk, { n: 4 });
      if (o.square !== false) k.surf([[F(-0.09 * w, 1.296, 0.006), F(-0.112 * w, 1.33, 0.009), F(-0.135 * w, 1.302, 0.006)], [F(-0.09 * w, 1.292, 0.005), F(-0.112 * w, 1.294, 0.005), F(-0.135 * w, 1.298, 0.005)]], C.square || '#f6f2e6');
      k.box(0.004, 0.14, 0.006, tone(jc, 0.65), 0, hemY + 0.07, backZ(R, hemY + 0.07) - 0.002); }                                                    // the vent behind
    hemLine(dk);
  } else if (garment === 'tunic') {
    // a captain's whites: a tunic buttoned to a stand collar, gold buttons, patch pockets, shoulder boards
    const jc = C.jacket || '#f6f2e6', dk = tone(jc, 0.88), navy = C.board || '#2e3f5c';
    loft(k, R, rows, n, (x, y) => (y > 1.452 ? skin : jc));
    k.lathe([[0.0585 * nk, 1.428], [0.0605 * nk, 1.45], [0.06 * nk, 1.478], [0.057 * nk, 1.48]], jc, 0, 0, -0.014, { f: 2 });                                             // the stand collar
    if (q > 0) { pipe(k, Array.from({ length: 20 }, (_, i) => [Math.sin(i / 20 * Math.PI * 2) * 0.0615 * nk, 1.476, -0.014 + Math.cos(i / 20 * Math.PI * 2) * 0.0615 * nk]), 0.003, gold, { closed: true, sub: 1, n: 4 });
      pipe(k, ys(1.425, hemY + 0.01).map((y) => F(0.016, y, 0.002)), 0.003, dk, { sub: 1, n: 4 }); }                                         // the front edge
    for (let i = 0; i < 5; i++) { const y = 1.385 - i * 0.105, b = F(0, y, 0.006); k.sphere(0.0105 * CLOTH.button, gold, b[0], b[1], b[2], 1, 1, 0.55, 0.6); }       // five gold buttons
    for (const s of [-1, 1]) {
      for (const [y, pw, ph] of [[1.262, 0.08, 0.08], [0.97, 0.095, 0.1]]) pocket(k, F, s * 0.102 * w, y, pw, ph, jc, dk, gold, q);
      // a shoulder board: navy, three gold stripes, a button at the neck end
      const rz = -s * 0.2, bx = s * 0.118 * w, by = 1.416;
      k.rbox(0.1, 0.012, 0.052, 0.005, navy, bx, by, -0.008, 0, 0, rz);
      if (q > 0) { for (let i = 0; i < 3; i++) { const d = 0.012 + i * 0.016; k.box(0.009, 0.014, 0.054, gold, bx + s * d * Math.cos(rz), by + s * d * Math.sin(rz), -0.008, 0, 0, rz); } k.sphere(0.006 * CLOTH.button, gold, bx - s * 0.036, by + 0.014, -0.008, 1, 0.6, 1, 0.45); }
    }
    hemLine(dk);
    if (q > 0) for (const s of [-1, 1]) k.box(0.004, 0.09, 0.01, tone(jc, 0.7), s * hr[1], hemY + 0.045, -0.01);                                                // side vents
  }
  necklace(k, R, o.necklace, q, C);
  return R;
}

export function makeBody(kind, st, mat, C, o = {}) {
  const S = bodyShape(o.build, o.body), k = new Kit(st), g = new THREE.Group(), q = detail(k), gold = C.gold || '#e0b048', skin = C.skin, be = S.belly, w = S.shoulders;
  const D = dressTorso(k, kind, C, o, S), R = D.R, ar = D.ar, lr = D.lr, be2 = 1 + 0.15 * be;
  if (kind === 'woman') {
    // ---- legs: slim, a little turned out; heels as high as the occasion
    const low = o.heels === 'low', ay = low ? 0.068 : 0.1, dress = C.dress, top = C.top || dress;
    const legs = [[[0.075, 0.86, 0], [0.068, 0.48, 0.012], [0.062, ay, -0.01]], [[-0.075, 0.86, 0], [-0.08, 0.48, 0.03], [-0.085, ay, 0.02]]];
    for (const [h, kn, an] of legs) {
      if (D.skirt === 'slacks') trouserLeg(k, dress, h, kn, an, [lr[0] * 0.98, lr[1] * 0.86], { turnup: false });
      else if (D.skirt !== 'gown') bareLeg(k, C.tights || skin, h, kn, an, lr);
      pump(k, C.tights || skin, C.shoes, an, { strap: o.strap });
    }
    // ---- arms: slender; the poster pose has the right hand on the hip, elbow out, the left arm relaxed at the side
    const shR = D.sh, shL = [-D.sh[0], D.sh[1], D.sh[2]], sl = D.sleeves;
    const A = { skin, fem: true, sleeve: sl, cloth: top, cuff: sl === 'short' && (o.collar || C.collar) ? (C.collar || '#f6f2e6') : null, glove: o.gloves ? (C.glove || '#f6f2e6') : null, len: 0.5 };
    if (o.pose === 'relaxed') arm(k, shR, [0.18 * w * be2, 1.075, -0.012], [0.196 * w * be2, 0.845, 0.04], ar, { ...A, hand: { pose: 'open', palm: [-1, 0, 0.15], thumb: [0, 0, 1] } });
    else arm(k, shR, [0.292 * w, 1.13, -0.085], [0.165 * w * (1 + 0.1 * be) * lerp(1, S.waist, 0.7) + 0.03, 1.075, 0.012], ar, { ...A, hand: { pose: 'fist', palm: [-0.2, -1, 0.1], thumb: [0, 0.2, -1] } });
    const hl = arm(k, shL, [-0.178 * w * be2, 1.075, -0.008], [-0.192 * w * be2, 0.845, 0.045], ar, { ...A, hand: { pose: 'open', palm: [1, 0, 0.15], thumb: [0, 0, 1] } });
    if (o.bangle !== false) { const p = hl.at(-0.012, 0, 0); k.torus(0.03, 0.0065, gold, p.x, p.y, p.z, Math.PI / 2 - 0.2, 0, 0, Math.PI * 2, 0.7); if (o.gloves) k.torus(0.031, 0.005, gold, p.x, p.y + 0.016, p.z - 0.003, Math.PI / 2 - 0.2, 0, 0, Math.PI * 2, 0.7); }
  } else {
    // ---- legs in trousers (or shorts), a slight contrapposto; lace-ups
    const garment = D.garment, j = D.j;
    const legs = [[[0.09, 0.85, 0], [0.09, 0.48, 0.012], [0.085, 0.1, 0.0]], [[-0.09, 0.85, 0], [-0.105, 0.48, 0.02], [-0.11, 0.1, 0.03]]];
    for (const [h, kn, an] of legs) {
      if (o.legs === 'shorts') { sweep(k, [[h, lr[0] * 1.2, lr[0] * 1.14], [mixP(h, kn, 0.45), lr[0] * 1.16, lr[0] * 1.12], [mixP(h, kn, 0.82), lr[1] * 1.62, lr[1] * 1.56]], C.trousers, { f: 1.2, hem1: tone(C.trousers, 0.68), p: 2.2 }); bareLeg(k, skin, h, kn, an, [lr[0] * 0.9, lr[1] * 0.95, lr[2] * 0.85]); sweep(k, [[[an[0], an[1] + 0.12, an[2]], lr[2] * 0.98, lr[2] * 1.06], [[an[0], an[1], an[2]], lr[2] * 0.95, lr[2] * 1.1]], C.socks || '#f6f2e6', { f: 1.1, sub: 1 }); }
      else trouserLeg(k, C.trousers, h, kn, an, lr, { stripe: C.stripe, turnup: garment === 'guayabera' || garment === 'shirt' });
      oxford(k, C.shoe, an, { toe: C.toe !== C.shoe ? C.toe : null });
    }
    // ---- arms
    const shR = D.sh, shL = [-D.sh[0], D.sh[1], D.sh[2]], sl = D.sleeves, jc = C.jacket || (garment === 'suit' ? '#5a4a44' : '#f6f2e6');
    const A = sl === 'jacket' ? { skin, sleeve: 'jacket', cloth: jc, ...(garment === 'tunic' ? { cuff: jc, rings: [0.72, 0.8], ringCol: gold } : {}) } : { skin, sleeve: sl, cloth: C.shirt, len: 0.6 };
    let hr;
    if (o.pose === 'cigar') { // the right forearm raised, a cigar between two fingers
      hr = arm(k, shR, [0.222 * w * j * be2, 1.09, -0.04], [0.2 * w * j * (1 + 0.1 * be), 1.01, 0.19], ar, { ...A, hand: { pose: 'grip', palm: [-0.75, 0.25, 0.3], thumb: [0, 1, 0] } });
      const b = hr.between; cigar(k, [b.x, b.y, b.z], [-0.45, 0.35, 0.8]);
    } else hr = arm(k, shR, [0.212 * w * j * be2, 1.085, -0.025], [0.222 * w * j * be2, 0.85, 0.035], ar, { ...A, hand: { pose: o.prop === 'trumpet' ? 'grip' : 'open', palm: [-1, 0, 0.1], thumb: [0, 0, 1] } });
    if (o.prop === 'trumpet') { const p = hr.grip; trumpet(k, [p.x + 0.004, p.y - 0.03, p.z + 0.03], C, [0.05, -0.9, 0.42]); }
    arm(k, shL, [-0.214 * w * j * be2, 1.085, -0.025], [-0.224 * w * j * be2, 0.85, 0.035], ar, { ...A, hand: { pose: 'open', palm: [1, 0, 0.1], thumb: [0, 0, 1] } });
  }
  void R; void q;
  g.add(k.mesh(mat)); g.scale.setScalar(S.height);
  return { group: g, neck: D.neck.map((v) => v * S.height), tris: k.tris, height: S.height, shape: S };
}

// put what was built in one kit into another, moved (the rig's parts are built about their own pivots)
export function mergeKit(K, k, dx = 0, dy = 0, dz = 0) { for (let i = 0; i < k.pos.length; i += 3) { K.pos.push(k.pos[i] + dx, k.pos[i + 1] + dy, k.pos[i + 2] + dz); K.nrm.push(k.nrm[i], k.nrm[i + 1], k.nrm[i + 2]); K.col.push(k.col[i], k.col[i + 1], k.col[i + 2]); } return K; }
