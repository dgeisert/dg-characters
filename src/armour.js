// Gear on the people rig (from CozyHearth): the shapes of the fantasy clothes and armour of src/art/gear.js, and of every
// modifier stacked on them (elements, materials, craft, enchantments, curses).
//
//   armourTorso(k, D, V, fem)   into kit k (standing: feet at y 0, +z the front), over the torso dressTorso built (D: its
//                               measurements and sections R): the shell (a gambeson, a hauberk, a breastplate, a robe…)
//                               painted with its pattern and the modifiers' overlays, then the pieces (pauldrons,
//                               belts, cloaks, tabards…), the modifiers' parts (spikes, feathers, gems, candles…) and the
//                               elemental motifs (flames, icicles, bolts, crystals, leaves, shells, thorns, rays).
//                               → glow: [[x, y, z, r, colour], …] — the points that shine (people.js lights them)
//   armourLimb(k, o, part, m)   plates and bracers on half a limb (rigparts.js sculptLimb): o.armour, m its measures
//
// V is resolveGear(gear). Everything is built from the body's own sections, so it fits every race and build.
import { interp, ringPt, orient, frontZ, backZ, pipe, ringAt, sweep } from './bodies.js';
import * as THREE from './three.js';

const lerp = (a, b, t) => a + (b - a) * t;
const frac = (x) => x - Math.floor(x);
const hash = (x, y, z) => frac(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
const C = new THREE.Color(), C2 = new THREE.Color();
const tint = (h, f) => '#' + C.set(h).multiplyScalar(f).getHexString();
const mix = (a, b, t) => '#' + C.set(a).lerp(C2.set(b), t).getHexString();
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------------------------------- the shell
// sections of a layer over the torso from y0 down to y1, `out` off the body, flaring by `flare` at the hem; below the
// torso's last section (a robe, a long tunic) the hips' section carries on down
function shellSecs(R, y0, y1, out, flare, step) {
  const yl = R[R.length - 1][0], n = Math.max(2, Math.ceil((y0 - y1) / step)), S = [];
  for (let i = 0; i <= n; i++) {
    const y = lerp(y0, y1, i / n), t = (y0 - y) / Math.max(1e-3, y0 - y1), r = y >= yl ? interp(R, y) : R[R.length - 1], fl = flare * Math.pow(t, 1.6) + (y < yl ? (yl - y) * 0.02 : 0);
    S.push([y, r[1] + out + fl, r[2] + out + fl, r[3] + out + fl, Math.min(r[4], 2.6), r[5]]);
  }
  return S;
}
// a tube through the sections, open at both ends, coloured per triangle by colour(x, y, z)
function tube(k, S, n, colour) {
  const pos = [], idx = [];
  for (const s of S) for (let j = 0; j < n; j++) pos.push(...ringPt(s, j / n * Math.PI * 2));
  for (let i = 0; i < S.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = (i + 1) * n + (j + 1) % n; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  k.add(orient(g), colour);
}
// how far a shell stands off the body at height y (so belts and badges sit on it, not in it)
const offAt = (B, y) => (!B || y > B.from || y < B.to ? 0 : B.out + (B.flare || 0) * Math.pow((B.from - y) / Math.max(1e-3, B.from - B.to), 1.6));

// the cloth / metal pattern of the shell, then the modifiers' overlays over it: a colour for a point
function painter(V, B, lod) {
  const base = B.col, c2 = B.col2 || tint(base, 0.8), dark = tint(base, 0.72), lite = tint(base, 1.12), trim = V.trim, glow = V.glow || V.accent;
  const pat = lod && ['mail', 'quilt', 'scale', 'brocade'].includes(B.pattern) ? (B.pattern === 'mail' || B.pattern === 'scale' ? 'rows' : 'plain') : B.pattern;
  const panel = V.pieces && V.pieces.has && V.pieces.has('frontPanel'), ov = V.overlays || [], metalish = ['plate', 'mail', 'scale'].includes(B.pattern) && B.col === V.metal;
  return (x, y, z) => {
    const h = Math.atan2(x, z) * 0.15, r = hash(x, y, z); let c = base;
    switch (pat) {
      case 'quilt': c = frac((h + y) / 0.05) < 0.13 || frac((h - y) / 0.05) < 0.13 ? dark : base; break;
      case 'mail': { const row = frac(y / 0.016); c = row < 0.3 ? dark : r < 0.25 ? lite : base; break; }
      case 'rows': c = frac(y / 0.03) < 0.35 ? dark : base; break;
      case 'scale': { const ro = Math.floor(y / 0.024), d = frac(y / 0.024 + 0.4 * Math.abs(Math.sin(h / 0.024 * Math.PI + ro * Math.PI / 2))); c = d < 0.28 ? dark : d > 0.8 ? lite : base; break; }
      case 'plate': c = Math.abs(x) < 0.01 && z > 0 ? lite : base; break;
      case 'panels': c = Math.abs(Math.abs(h) - 0.09) < 0.006 || Math.abs(Math.abs(h) - 0.24) < 0.006 || Math.abs(y - 1.16) < 0.006 ? dark : base; break;
      case 'panes': c = y < 1.37 && y > 0.94 && Math.floor((h + 1) / 0.03) % 2 ? c2 : base; break;
      case 'brocade': c = Math.abs(frac((h + y) / 0.06) - 0.5) + Math.abs(frac((h - y) / 0.06) - 0.5) < 0.22 ? c2 : base; break;
      case 'robe': c = trim && ((Math.abs(x) < 0.022 && z > 0 && y < 1.3 && !panel) || y < B.to + 0.06) ? trim : base; break; // (an open front's line: the panel's own trim draws it where there is one)
      case 'rivets': c = base; break;
      // other folk's own hides (the Hollow's peoples): a lizard's — pale plated belly down the front, darker scales
      // round the back — and fur or feathers, flecked
      case 'hide': { const a = Math.abs(Math.atan2(x, z)); c = a < 0.62 - 0.25 * sm(1.3, 1.45, y) ? (frac(y / 0.05) < 0.14 ? tint(c2, 0.84) : c2) : hash(Math.floor(Math.atan2(x, z) * 7), Math.floor(y / 0.035), 3) < 0.4 ? dark : base; break; }
      case 'fur': c = r < 0.22 ? dark : r > 0.86 ? lite : base; break;
      case 'ragged': c = r < 0.12 ? dark : y < B.to + 0.05 && hash(Math.floor(Math.atan2(x, z) * 9), 2, 5) < 0.5 ? dark : base; break;
      default: c = base;
    }
    if (metalish) { const a = Math.atan2(x, z); if (a > -0.55 && a < -0.15) c = tint(c, 1.22); else if (Math.abs(a) > 1.25 && Math.abs(a) < 1.9) c = tint(c, 0.85); }
    for (const o of ov) {
      if (o === 'scorch') { const n = Math.sin(x * 23 + 1) * Math.sin(y * 19) + Math.sin(z * 17 + y * 7); if (n > 1.1 - 0.9 * sm(1.1, 0.5, y)) c = mix(c, '#3a2018', 0.55); if (r > 0.993) c = '#ff8a3a'; }
      else if (o === 'rime') { if (y > 1.28 || r < 0.12) c = mix(c, '#eef8ff', 0.55 * (y > 1.28 ? sm(1.28, 1.42, y) + 0.3 : 1)); }
      else if (o === 'runes') { if (Math.abs(frac(y / 0.22) - 0.5) < 0.05 && frac(h / 0.03) < 0.55) c = glow || '#8ae0ff'; }
      else if (o === 'veins') { if (Math.abs(Math.sin(h * 40 + Math.sin(y * 30) * 2)) < 0.07) c = glow || V.accent; }
      else if (o === 'moss') { const n = Math.sin(x * 31 + 1) * Math.sin(y * 27) + Math.sin(z * 23 + y * 11); if (n > 0.7 - 0.6 * sm(1.1, 0.6, y)) c = mix(c, r < 0.5 ? '#5a7a2a' : '#7a9a3a', 0.75); }
      else if (o === 'rust') { const n = Math.sin(x * 41 + 2) * Math.sin(y * 37 + 1) + Math.sin(z * 29 - y * 13); if (n > 0.6 || r < 0.08) c = mix(c, r < 0.5 ? '#8a4a24' : '#a8622e', 0.7); }
      else if (o === 'soot') { const n = Math.sin(x * 19 + 3) * Math.sin(y * 17 + 2) + Math.sin(z * 21 - y * 9); if (n > 0.9 - 0.8 * sm(1.1, 0.6, y)) c = mix(c, '#2a2420', 0.5); }
      else if (o === 'stars') { if (r > 0.965) c = '#ffffff'; else if (r > 0.94) c = mix(c, '#d8e4ff', 0.6); }
      else if (o === 'engraving') { if (Math.abs(Math.sin(h * 70) * Math.sin(y * 70)) > 0.93) c = trim || tint(c, 1.3); }
      else if (o === 'embroidery') { if (trim && (Math.abs(y - (B.to + 0.04)) < 0.012 + 0.006 * Math.sin(h * 120) || (y > B.from - 0.05 && z > 0))) c = trim; }
    }
    if (V.worn && r < 0.06) c = mix(c, '#5a5048', 0.5);
    return c;
  };
}

// ---------------------------------------------------------------------------------------------------- spines
// A lizard-folk woman's spines, down her back and along her arms: 'ridge' one row of tall spines down the middle,
// tallest between the shoulder blades, and a row down the back of each forearm; 'twin' two staggered rows either side
// of the spine, leaning apart, and two along each forearm; 'mantle' a cluster over the shoulder blades thinning down
// the back, and a few over each shoulder; 'studs' rows of short blunt studs in chevrons down the back and along the arms
export const SPINE_KINDS = ['ridge', 'twin', 'mantle', 'studs'];
const spineTip = (c) => mix(c, '#fff4d8', 0.35);
// a spike from root a, h long, leaning out along (dx, dy, dz) — sunk a little at the root
const SPINE_K = 4, SPINE_R = 2.6; // (the figures are small and stout: spines a size up, so they read at a distance)
function spineAt(k, a, d, h, r, col, lod) { h *= SPINE_K; r *= SPINE_R; const l = Math.hypot(d[0], d[1], d[2]) || 1, u = d.map((v) => v / l); k.limb([a[0] - u[0] * 0.004, a[1] - u[1] * 0.004, a[2] - u[2] * 0.004], [a[0] + u[0] * h, a[1] + u[1] * h, a[2] + u[2] * h], r, 0.0012, col, lod ? 0.5 : 0.9); }
function spinesBack(k, Bk, S, lod) {
  const col = S.col || '#c89a3a', tip = spineTip(col), kind = SPINE_KINDS.includes(S.kind) ? S.kind : 'ridge', N = (n) => (lod ? Math.ceil(n * 0.6) : n);
  if (kind === 'ridge') { const n = N(9); for (let i = 0; i < n; i++) { const t = i / (n - 1), y = lerp(1.41, 0.98, t), h = 0.016 + 0.026 * Math.sin(Math.min(1, t * 1.6 + 0.15) * Math.PI) * (1 - 0.4 * t);
    spineAt(k, Bk(0, y, -0.003), [0, 0.8, -1], h, 0.0095, i % 2 ? tip : col, lod); } }
  else if (kind === 'twin') { const n = N(7); for (const sd of [-1, 1]) for (let i = 0; i < n; i++) { const t = (i + (sd > 0 ? 0.5 : 0)) / n, y = lerp(1.39, 1.0, t), h = 0.014 + 0.014 * Math.sin(Math.min(1, t * 1.4 + 0.2) * Math.PI);
    spineAt(k, Bk(sd * 0.045, y, -0.003), [sd * 0.5, 0.75, -1], h, 0.0075, i % 2 ? tip : col, lod); } }
  else if (kind === 'mantle') { const rows = lod ? 3 : 5; for (let j = 0; j < rows; j++) { const m = rows - j + (lod ? 1 : 0), y = 1.385 - j * 0.05, wd = 0.115 * (1 - j / (rows + 1)), h = 0.03 - j * 0.0045;
    for (let i = 0; i < m; i++) { const x = m > 1 ? lerp(-wd, wd, i / (m - 1)) : 0; spineAt(k, Bk(x, y - Math.abs(x) * 0.25, -0.003), [x * 3, 0.6, -1], h * (1 - 0.3 * Math.abs(x) / 0.12), 0.0085, (i + j) % 2 ? tip : col, lod); } } }
  else { const rows = lod ? 4 : 7; for (let j = 0; j < rows; j++) { const y = 1.38 - j * 0.062; for (const x of j % 2 ? [-0.032, 0.032] : [-0.058, 0, 0.058]) { const p = Bk(x, y + Math.abs(x) * 0.5, -0.004);
    spineAt(k, p, [x * 2, 0.6, -1], 0.0095 - j * 0.0006, 0.0085 - j * 0.0004, j % 2 ? tip : col, lod); } } }
}
// along the arm: in the limb's own space (y down the bone from the joint, −z the back of the arm); up: the upper arm
function spinesArm(k, S, up, len, rA, rB, lod) {
  const col = S.col || '#c89a3a', tip = spineTip(col), kind = SPINE_KINDS.includes(S.kind) ? S.kind : 'ridge', R = (t) => lerp(rA, rB, t);
  const along = (n, t0, t1, f) => { for (let i = 0; i < n; i++) { const t = n > 1 ? lerp(t0, t1, i / (n - 1)) : (t0 + t1) / 2; f(t, -len * t, R(t), i); } };
  const ring = (y, r, a) => [Math.sin(a) * r, y, -Math.cos(a) * r]; // a point on the arm's surface, a radians round from the back
  if (kind === 'ridge') { if (!up) along(lod ? 3 : 5, 0.18, 0.78, (t, y, r, i) => spineAt(k, ring(y, r * 0.96, 0), [0, 0.55, -1], 0.022 - 0.01 * t, 0.007, i % 2 ? tip : col, lod)); }
  else if (kind === 'twin') { if (!up) for (const a of [-0.55, 0.55]) along(lod ? 2 : 4, 0.2 + (a > 0 ? 0.08 : 0), 0.74 + (a > 0 ? 0.08 : 0), (t, y, r, i) => spineAt(k, ring(y, r * 0.96, a), [Math.sin(a) * 0.6, 0.5, -1], 0.016 - 0.006 * t, 0.006, i % 2 ? tip : col, lod)); }
  else if (kind === 'mantle') { if (up) along(lod ? 2 : 4, 0.06, 0.4, (t, y, r, i) => spineAt(k, ring(y, r * 0.96, 0.9 - i * 0.35), [Math.sin(0.9 - i * 0.35) * 0.8, 0.7, -1], 0.024 - 0.022 * t, 0.0075, i % 2 ? tip : col, lod));
    else along(lod ? 1 : 2, 0.25, 0.45, (t, y, r, i) => spineAt(k, ring(y, r * 0.96, 0), [0, 0.5, -1], 0.012, 0.006, col, lod)); }
  else for (const a of [-0.35, 0.35]) along(lod ? 2 : up ? 3 : 4, 0.18 + (a > 0 ? 0.07 : 0), 0.8, (t, y, r, i) => { spineAt(k, ring(y, r * 0.95, a), [Math.sin(a) * 0.8, 0.5, -1], 0.0068, 0.0062, i % 2 ? tip : col, lod); });
}

// ---------------------------------------------------------------------------------------------------- the torso
export function armourTorso(k, D, V, fem) {
  const R = D.R, lod = (k.st.detail ?? 1) === 0, n = lod ? 14 : 30, step = lod ? 0.05 : 0.014, glow = [];
  const P = V.pieces, metal = V.metal, leather = V.leather, cloth = V.cloth, cloth2 = V.cloth2, trim = V.trim || tint(cloth, 0.7), q = V.q;
  const sh = D.sh, sx = sh[0], sy = sh[1], sz = sh[2], dark = (c) => tint(c, 0.75);
  // the shell: a dress keeps its own skirt and gets a fitted bodice; everyone else wears it whole
  let B = V.body ? { ...V.body } : null;
  if (fem && V.dress) B = { from: 1.42, to: 1.02, out: 0.005, flare: 0, pattern: V.type === 'noble' ? 'brocade' : V.type === 'robe' ? 'plain' : 'plain', col: V.type === 'kirtle' ? cloth2 : cloth, col2: V.body ? V.body.col2 : cloth2 };
  if (B && fem && !V.dress && B.to < 0.85) B.to = Math.max(B.to, 0.72);
  if (B) tube(k, shellSecs(R, B.from, B.to, B.out, B.flare || 0, step), n, painter(V, B, lod));
  const off = (y) => offAt(B, y);
  const F = (x, y, lift = 0.004) => [x, y, frontZ(R, Math.max(y, R[R.length - 1][0]), x) + off(y) + lift];
  const Bk = (x, y, lift = 0.004) => [x, y, backZ(R, Math.max(y, R[R.length - 1][0]), x) - off(y) - lift];
  const belt = fem ? 1.07 : 0.985;
  // ---------------------------------------- pieces
  const pauldron = (r0, col, lames, rim) => { const r = r0 * (V.pauldronX || 1); for (const s of [-1, 1]) for (let i = 0; i < lames; i++) {
    const rr = r * (1 - i * 0.1), c = i === lames - 1 && rim ? rim : i % 2 ? tint(col, 0.9) : col;
    k.sphere(rr, c, s * (sx + 0.012 + i * 0.012), sy + 0.035 - i * 0.03, sz, 1, 0.72, 1.12, lod ? 0.7 : 1.1, 0, 0, -s * (0.42 + i * 0.12));
  } };
  if (P.has('pauldronsBig')) pauldron(0.098, metal, lod ? 2 : 3, q >= 3 ? trim : null);
  else if (P.has('pauldrons')) pauldron(0.082, metal, lod ? 2 : 3, q >= 3 ? trim : null);
  else if (P.has('pauldronsLeather')) pauldron(0.076, leather, 2, null);
  else if (P.has('shoulderCaps')) pauldron(0.066, leather, 1, null);
  const padTop = (P.has('pauldronsBig') ? 0.098 : P.has('pauldrons') ? 0.082 : P.has('pauldronsLeather') ? 0.076 : P.has('shoulderCaps') ? 0.066 : 0.05) * (V.pauldronX || 1); // how far above the shoulder things can sit
  const top = (s, u = 0) => [s * (sx + 0.03 + u * 0.02), sy + 0.03 + padTop * 0.55, sz]; // a point on top of a shoulder
  if (P.has('gorget')) { k.lathe([[0.082, 1.395], [0.074, 1.43], [0.066, 1.47]], metal, 0, 0, D.neck[2], { f: 2, sz: 1.05 }); if (!lod && q >= 3) k.torus(0.08, 0.004, trim, 0, 1.41, D.neck[2], Math.PI / 2, 0, 0); }
  if (P.has('collar')) k.torus(0.068, 0.018, B ? tint(B.col, 0.92) : cloth, 0, 1.44, D.neck[2], Math.PI / 2 - 0.08, 0, 0, Math.PI * 2, lod ? 0.6 : 1);
  if (P.has('ridge') && !lod) pipe(k, [1.38, 1.28, 1.16, 1.04, 0.94].map((y) => F(0, y, 0.004)), 0.006, tint(metal, 1.12), { sub: 2, n: 5 });
  if (P.has('fauld')) { for (let i = 0; i < 3; i++) { const y = 0.94 - i * 0.045; ringAt(k, R, y, 0.05, i % 2 ? tint(metal, 0.9) : metal, off(y) + 0.012 + i * 0.008); } }
  if (P.has('lacing') && !lod) { const pts = []; for (let i = 0; i <= 8; i++) { const y = 1.36 - i * 0.035; pts.push(F((i % 2 ? 1 : -1) * 0.018, y, 0.004)); } pipe(k, pts, 0.0028, '#e8dcc0', { sub: 1, n: 4 }); }
  if (P.has('bodice') && !lod) { const pts = []; for (let i = 0; i <= 10; i++) pts.push(F((i % 2 ? 1 : -1) * 0.022, 1.36 - i * 0.03, 0.006)); pipe(k, pts, 0.0028, trim, { sub: 1, n: 4 }); }
  if (P.has('buttons')) for (let i = 0; i < (lod ? 4 : 7); i++) { const p = F(0, 1.37 - i * (lod ? 0.1 : 0.06), 0.004); k.sphere(0.007, q >= 3 ? trim : tint(cloth, 0.6), p[0], p[1], p[2], 1, 1, 0.6, 0.5); }
  if (P.has('puffs')) for (const s of [-1, 1]) for (let i = 0; i < (lod ? 2 : 4); i++) { const a = i / 4 * Math.PI; k.sphere(0.035, i % 2 ? cloth2 : cloth, s * (sx + 0.01 + Math.cos(a) * 0.02), sy + 0.02, sz + Math.sin(a) * 0.04 - 0.02, 1, 1.1, 1, lod ? 0.6 : 0.9); }
  if (P.has('studs') && !lod) for (let i = 0; i < 6; i++) for (let j = -3; j <= 3; j++) { if (!j) continue; const y = 1.3 - i * 0.07; for (const p of [F(j * 0.035, y, 0.003), Bk(j * 0.035, y, 0.003)]) k.sphere(0.0055, tint(metal, 1.1), p[0], p[1], p[2], 1, 1, 0.6, 0.45); }
  if (B && B.pattern === 'rivets' && !lod) for (let i = 0; i < 7; i++) for (let j = -4; j <= 4; j++) { const y = 1.34 - i * 0.065, p = F(j * 0.03 + (i % 2) * 0.015, y, 0.002); k.sphere(0.005, metal, p[0], p[1], p[2], 1, 1, 0.6, 0.45); }
  // belts and what hangs from them
  if (P.has('belt') || P.has('rope')) {
    const rope = P.has('rope') && !P.has('belt'), bc = rope ? '#c8b080' : tint(leather, 0.7);
    ringAt(k, R, belt, rope ? 0.018 : 0.038, bc, off(belt) + 0.006);
    const p = F(0, belt, off(belt) ? 0.012 : 0.01);
    if (rope) { if (!lod) for (const s of [-1, 1]) pipe(k, [F(s * 0.03, belt, 0.012), F(s * 0.045, belt - 0.12, 0.02), F(s * 0.05, belt - 0.2, 0.025)], 0.005, bc, { sub: 2, n: 4 }); }
    else k.rbox(0.045, 0.04, 0.01, 0.004, q >= 3 ? trim : tint(metal, 1.05), p[0], p[1], p[2]);
  }
  if (P.has('pouch')) for (const s of q >= 3 ? [-1, 1] : [1]) { const p = F(s * 0.13, belt - 0.055, 0.01); k.rbox(0.07, 0.075, 0.035, 0.012, tint(leather, 0.9), p[0], p[1], p[2], 0, s * 0.5, 0); if (!lod) k.rbox(0.074, 0.03, 0.038, 0.006, tint(leather, 0.75), p[0], p[1] + 0.025, p[2] + 0.002, 0, s * 0.5, 0); }
  if (P.has('bandolier') && !lod) { pipe(k, [F(0.12, 1.4, 0.006), F(0.04, 1.25, 0.006), F(-0.06, 1.12, 0.006), F(-0.14, 1.0, 0.006)], 0.011, tint(leather, 0.7), { t: 0.004, sub: 2, n: 4, fwd: [0, 0, 1] }); for (let i = 0; i < 3; i++) { const p = F(0.06 - i * 0.07, 1.27 - i * 0.09, 0.016); k.rbox(0.03, 0.04, 0.018, 0.006, tint(leather, 0.85), p[0], p[1], p[2]); } }
  if (P.has('sash')) { const shc = V.sash || (V.type === 'robe' ? (V.trim || cloth2) : cloth2); ringAt(k, R, belt + 0.01, 0.06, shc, off(belt) + 0.008); if (!lod) for (const dx of [0.03, 0.06]) pipe(k, [F(-0.08, belt, 0.012), F(-0.08 - dx * 0.3, belt - 0.15, 0.02), F(-0.08 - dx, belt - 0.3, 0.03)], 0.018, V.sash || V.trim || cloth2, { t: 0.004, sub: 2, n: 4, fwd: [0, 0, 1] }); }
  if (P.has('chain')) { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12, x = lerp(-0.12, 0.12, t), y = 1.36 - Math.sin(t * Math.PI) * 0.12; pts.push(F(x, y, 0.008)); } pipe(k, pts, 0.005, V.trim || '#d8a830', { sub: 2, n: 4 }); const m = F(0, 1.23, 0.014); k.sphere(0.02, V.trim || '#d8a830', m[0], m[1], m[2], 1, 1.2, 0.45, 0.7); }
  if (P.has('chains')) { const cc = V.mods.includes('haunted') ? '#7a7a80' : V.trim || '#d8a830'; for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(F(s * lerp(0.15, 0.02, t), lerp(1.36, 1.12, t) - Math.sin(t * Math.PI) * 0.03, 0.01)); } pipe(k, pts, 0.004, cc, { sub: 2, n: 4 }); } }
  // aprons
  if (P.has('apron')) { const rows = []; for (const y of [belt, belt - 0.15, belt - 0.32, belt - 0.5]) rows.push([-0.13, -0.04, 0.04, 0.13].map((x) => { const p = F(x * (1 + (belt - y) * 0.6), Math.max(y, 0.4), 0.012); return [p[0], y, Math.max(p[2], frontZ(R, R[R.length - 1][0], x) + 0.05 + (belt - y) * 0.15)]; })); k.surf(rows, '#efe6d0'); }
  if (P.has('bibApron')) { const ac = tint(leather, 1.05), rows = []; for (const y of [1.33, 1.2, 1.05, 0.9, 0.75, 0.6]) rows.push([-1, -0.33, 0.33, 1].map((u) => { const w = y > 1.08 ? 0.09 : 0.14, p = F(u * w, y, 0.012); return [p[0], y, y < R[R.length - 1][0] ? p[2] + (R[R.length - 1][0] - y) * 0.12 : p[2]]; })); k.surf(rows, ac); if (!lod) { for (const s of [-1, 1]) pipe(k, [F(s * 0.08, 1.33, 0.01), [s * 0.065, 1.46, D.neck[2] + 0.02], [s * 0.05, 1.5, D.neck[2] - 0.04]], 0.005, tint(ac, 0.8), { sub: 2, n: 4 }); const p = F(0, 1.0, 0.022); k.rbox(0.1, 0.05, 0.012, 0.004, tint(ac, 0.85), p[0], p[1], p[2]); } }
  // tabard / surcoat: a panel front and back, with a badge
  if (P.has('tabard') || P.has('surcoat')) {
    const tc = V.mods.includes('heraldic') || P.has('surcoat') ? cloth : cloth2, w = P.has('surcoat') ? 0.15 : 0.11, yb = 0.62, yl = R[R.length - 1][0];
    for (const front of [1, -1]) {
      const rows = []; for (let i = 0; i <= (lod ? 3 : 7); i++) { const y = lerp(1.38, yb, i / (lod ? 3 : 7)); rows.push([-1, -0.5, 0, 0.5, 1].map((u) => { const x = u * w * (1 + (1.38 - y) * 0.25); const z = front > 0 ? frontZ(R, Math.max(y, yl), x) + off(y) + 0.012 + (y < yl ? (yl - y) * 0.12 : 0) : backZ(R, Math.max(y, yl), x) - off(y) - 0.012 - (y < yl ? (yl - y) * 0.12 : 0); return [x, y, z]; })); }
      k.surf(rows, tc);
      if (q >= 3 && !lod) for (const side of [0, 4]) pipe(k, rows.map((r) => [r[side][0], r[side][1], r[side][2] + front * 0.003]), 0.004, trim, { sub: 1, n: 4 });
    }
    const p = F(0, 1.24, 0.02); k.sphere(0.04, V.trim || cloth2, p[0], p[1], p[2], 0.9, 1.1, 0.25, lod ? 0.6 : 1, 0, 0, Math.PI / 4);
  }
  // cloaks and mantles: a cape from the shoulders to the calves (ragged at the hem for shadow), lined, clasped
  if (P.has('cloak') || P.has('mantle')) {
    const cc = P.has('mantle') ? cloth : cloth2, lining = P.has('mantle') ? '#efe6d0' : tint(cloth, 0.85), yb = P.has('mantle') ? 0.25 : 0.34, nr = lod ? 5 : 12, nc = lod ? 5 : 11, yl = R[R.length - 1][0], tatter = V.motifs.includes('thorns');
    const at = (u, i, inset) => { const t = i / nr, y = lerp(1.42, yb, t) + (i === nr && tatter ? 0.05 * Math.abs(Math.sin(u * 13)) : 0), w = lerp(0.15, 0.3, Math.pow(t, 0.8)), x = u * w, yy = Math.max(y, yl);
      const z = backZ(R, yy, Math.min(Math.abs(x), interp(R, yy)[1] * 0.95)) - off(Math.max(y, 0.9)) - 0.022 - (y < yl ? (yl - y) * 0.16 : 0) - (Math.abs(u) > 0.85 ? 0 : 0.004) + inset; return [x, y, z]; };
    const rows = (inset) => Array.from({ length: nr + 1 }, (_, i) => Array.from({ length: nc + 1 }, (_, j) => at(j / nc * 2 - 1, i, inset)));
    k.surf(rows(0), cc); k.surf(rows(0.004), lining);
    if (!lod && q >= 3) pipe(k, rows(0)[nr].map((p) => [p[0], p[1] + 0.006, p[2]]), 0.005, trim, { sub: 1, n: 4 });
    for (const s of [-1, 1]) { const p = [s * 0.075, 1.4, frontZ(R, 1.4, 0.075) + 0.01]; k.sphere(0.014, V.trim || '#a88a4a', p[0], p[1], p[2], 1, 1, 0.6, 0.7); }
    if (!lod) pipe(k, [[-0.075, 1.4, frontZ(R, 1.4, 0.075) + 0.012], [0, 1.385, frontZ(R, 1.385) + 0.016], [0.075, 1.4, frontZ(R, 1.4, 0.075) + 0.012]], 0.003, V.trim || '#a88a4a', { sub: 2, n: 4 });
  }
  if (P.has('mantle') || P.has('fur')) { const fc = P.has('mantle') ? '#f2ece0' : V.mods.includes('bear') ? '#5a3e2a' : '#c8b89a', m = lod ? 10 : 20; for (let i = 0; i < m; i++) { const a = i / m * Math.PI * 2, r = 0.115 + 0.03 * Math.abs(Math.sin(a)); k.sphere(0.034, i % 3 ? fc : tint(fc, 0.9), Math.sin(a) * r * 1.25, 1.415 + 0.01 * Math.cos(a * 3), D.neck[2] + Math.cos(a) * r * 0.85, 1, 0.8, 1, lod ? 0.5 : 0.8); } if (P.has('mantle') && !lod) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.sphere(0.006, '#1a1410', Math.sin(a) * 0.15, 1.4, D.neck[2] + Math.cos(a) * 0.11, 1, 1.6, 1, 0.5); } }
  if (P.has('hoodDown')) { k.sphere(0.09, cloth2, 0, 1.43, D.neck[2] - 0.075, 1.35, 0.6, 0.85, lod ? 0.6 : 1); k.torus(0.07, 0.022, cloth2, 0, 1.44, D.neck[2] - 0.01, Math.PI / 2 - 0.25, 0, 0, Math.PI * 2, lod ? 0.6 : 1); }
  if (P.has('patches')) for (let i = 0; i < 3; i++) { const p = (i % 2 ? Bk : F)((i - 1) * 0.07, 1.25 - i * 0.12, 0.004); k.rbox(0.05, 0.045, 0.006, 0.002, ['#8a6a4a', '#6a7a5a', '#9a8a6a'][i], p[0], p[1], p[2], 0, i % 2 ? Math.PI : 0, (i - 1) * 0.3); }
  // ---------------------------------------- the Hollow's peoples' own (src/data/races.js: a race's kit)
  // a short cape over the shoulders — a cowl, a scholar's capelet — hemmed in the trim, clasped at the throat
  if (P.has('capelet')) {
    const cc = V.cape || cloth2, hem = V.capeTrim || trim, m = lod ? 4 : 9, y1 = V.capeTo || 1.2, secs = [];
    for (let i = 0; i <= m; i++) { const t = i / m, y = lerp(1.47, y1, t), r = interp(R, Math.min(y, R[0][0])), w = Math.max(lerp(0.07, sx + 0.085, Math.pow(t, 0.5)), r[1] + off(y) + 0.014); secs.push([y, w, Math.max(r[2], 0.05) + off(y) + 0.016 + 0.035 * t, Math.max(r[3], 0.05) + off(y) + 0.016 + 0.04 * t, 2.3, r[5]]); } // (never inside the shell under it, however wide the figure)
    tube(k, secs, n, (x, y) => (y < y1 + 0.022 ? hem : cc));
    const p = [0, 1.4, secs[2][5] + secs[2][2] + 0.012 + 0.03 * 0.3]; k.sphere(0.02, V.clasp || trim, p[0], p[1], p[2], 1, 1, 0.5, lod ? 0.6 : 0.9, 0, 0, Math.PI / 4);
  }
  // a lizard-folk woman's spines down her back (V.spines: { kind: SPINE_KINDS, col }), in place of a crest on the head
  if (P.has('dorsal') && V.spines) spinesBack(k, Bk, V.spines, lod);
  // straps crossed on the chest, a ring where they meet (an orc's harness)
  if (P.has('harness')) {
    const hc = tint(leather, 0.62);
    for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(F(s * lerp(0.13, -0.12, t), lerp(1.4, 1.0, t), 0.007)); } pipe(k, pts, lod ? 0.016 : 0.014, hc, { t: 0.005, sub: 2, n: 4, fwd: [0, 0, 1] });
      const bk = []; for (let i = 0; i <= 6; i++) { const t = i / 6; bk.push(Bk(s * lerp(0.13, -0.12, t), lerp(1.4, 1.0, t), 0.007)); } if (!lod) pipe(k, bk, 0.014, hc, { t: 0.005, sub: 2, n: 4, fwd: [0, 0, -1] }); }
    const c0 = F(0, 1.2, 0.014); k.torus(0.026, 0.008, V.ring || tint(metal, 1.1), c0[0], c0[1], c0[2], 0, 0, 0, Math.PI * 2, lod ? 0.6 : 0.9);
  }
  // a broad war belt with a great buckle
  if (P.has('warbelt')) { ringAt(k, R, belt, 0.07, tint(leather, 0.6), off(belt) + 0.01); const p = F(0, belt, off(belt) + 0.018); k.rbox(0.075, 0.07, 0.014, 0.008, V.ring || tint(metal, 1.1), p[0], p[1], p[2]); if (!lod) k.rbox(0.04, 0.036, 0.016, 0.004, tint(leather, 0.45), p[0], p[1], p[2] + 0.002); }
  // a loincloth: a panel hanging from the belt front and back, cut to a point
  if (P.has('loincloth')) {
    const lc = V.loin || leather, lt = V.loinTrim || tint(lc, 0.7), yb = V.loinTo ?? 0.52, yl = R[R.length - 1][0], m = lod ? 3 : 6;
    for (const front of [1, -1]) {
      const rows = [];
      for (let i = 0; i <= m; i++) { const t = i / m; rows.push([-1, -0.5, 0, 0.5, 1].map((u) => { const y = lerp(belt + 0.01, yb + 0.07 * Math.abs(u), t), yy = Math.max(y, yl), x = u * (front > 0 ? 0.09 : 0.08) * (1 - 0.3 * t * t);
        const z = front > 0 ? frontZ(R, yy, x) + off(yy) + 0.016 + (yl - Math.min(y, yl)) * 0.12 : backZ(R, yy, x) - off(yy) - 0.016 - (yl - Math.min(y, yl)) * 0.1; return [x, y, z]; })); }
      k.surf(rows, (x, y) => { const e = y - (yb + 0.07 * Math.abs(x) / 0.09); return e < 0.03 || (e > 0.06 && e < 0.08) ? lt : lc; });
    }
  }
  // strips hanging round the belt (leather tassets, a fringe of hide or rag), longer and shorter by turns
  if (P.has('strips')) {
    const sc = V.strip || tint(leather, 0.85), m = lod ? 8 : 14, yl = R[R.length - 1][0], len = V.stripLen || 0.3;
    for (let i = 0; i < m; i++) {
      const a = (i + 0.5) / m * Math.PI * 2, r0 = interp(R, Math.max(belt - 0.03, yl)), l = len * (0.72 + 0.28 * ((i * 7) % 3) / 2), wd = 0.045;
      const p0 = ringPt([belt, r0[1] + off(belt) + 0.012, r0[2] + off(belt) + 0.012, r0[3] + off(belt) + 0.012, Math.min(r0[4], 2.6), r0[5]], a), nx = Math.sin(a), nz = Math.cos(a);
      const rows = [0, 0.5, 1].map((t) => [-1, 1].map((u) => [p0[0] + u * wd * nz * (1 - 0.75 * t * t) + nx * 0.035 * t, belt - l * t, p0[2] - u * wd * nx * (1 - 0.75 * t * t) + nz * 0.035 * t]));
      k.surf(rows, i % 2 ? tint(sc, 0.82) : sc);
    }
  }
  // a jagged hem under the shell (a goblin's rags)
  if (P.has('tatters') && B) {
    const m = lod ? 9 : 16, yl = R[R.length - 1][0], r0 = interp(R, Math.max(B.to, yl)), o2 = off(B.to + 0.001) + 0.002;
    for (let i = 0; i < m; i++) { const a0 = i / m * Math.PI * 2, a1 = (i + 1) / m * Math.PI * 2, am = (a0 + a1) / 2, S0 = [B.to, r0[1] + o2, r0[2] + o2, r0[3] + o2, Math.min(r0[4], 2.6), r0[5]];
      const p0 = ringPt(S0, a0), p1 = ringPt(S0, a1), pm = ringPt(S0, am), d = 0.04 + 0.05 * hash(i, 3, 1);
      k.surf([[[p0[0], B.to + 0.004, p0[2]], [p1[0], B.to + 0.004, p1[2]]], [[pm[0] * 1.03, B.to - d, pm[2] * 1.03], [pm[0] * 1.03, B.to - d, pm[2] * 1.03]]], i % 3 ? B.col : tint(B.col, 0.8)); }
  }
  // glowing glyphs down the front (a dark elf's house marks): on the tabard if there is one
  if (P.has('glyphs')) {
    const gc = V.glow || '#b878ff', lift = P.has('tabard') || P.has('surcoat') ? 0.02 : 0.007, yl = R[R.length - 1][0];
    const at = (x, y) => { const yy = Math.max(y, yl), p = F(x, yy, lift); return [p[0], y, p[2] + (yl - Math.min(y, yl)) * 0.12]; };
    const stroke = (pts) => pipe(k, pts.map(([x, y]) => at(x, y)), lod ? 0.006 : 0.0045, gc, { sub: 1, n: 4 });
    const marks = [[1.3, 'x'], [1.14, 'v'], [0.96, 'i'], [0.8, 't'], [0.68, 'x']];
    for (const [y, g] of marks) { if (lod && g !== 'x') continue;
      if (g === 'x') { stroke([[-0.022, y + 0.026], [0.022, y - 0.026]]); stroke([[0.022, y + 0.026], [-0.022, y - 0.026]]); }
      else if (g === 'v') { stroke([[-0.024, y + 0.024], [0, y - 0.026], [0.024, y + 0.024]]); }
      else if (g === 'i') { stroke([[0, y + 0.03], [0, y - 0.03]]); stroke([[-0.016, y + 0.012], [0.016, y + 0.012]]); }
      else { stroke([[-0.02, y - 0.024], [0, y + 0.028], [0.02, y - 0.024]]); stroke([[0, y + 0.028], [0, y - 0.03]]); }
      const p = at(0, y); glow.push([p[0], p[1], p[2] + 0.004, 0.02, gc]); }
    if (!lod) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = s * (0.045 + i * 0.028), y = 1.385 - i * 0.012 - Math.abs(x) * 0.1; stroke([[x - 0.008, y + 0.012], [x + 0.008, y - 0.012]]); if (i % 2) stroke([[x + 0.008, y + 0.012], [x - 0.008, y - 0.012]]); }
  }
  // a panel of the under-robe showing down the front of an open robe
  if (P.has('frontPanel') && B) {
    const pc = V.panel || '#efe6d0', yl = R[R.length - 1][0], m = lod ? 4 : 8, y0 = belt - 0.02, rows = [];
    for (let i = 0; i <= m; i++) { const t = i / m, y = lerp(y0, B.to + 0.004, t), yy = Math.max(y, yl); rows.push([-1, -0.5, 0, 0.5, 1].map((u) => { const x = u * lerp(0.035, 0.1, t); return [x, y, frontZ(R, yy, x) + off(y) + 0.006 + (yl - Math.min(y, yl)) * 0.02]; })); }
    k.surf(rows, (x, y) => (y < B.to + 0.05 ? V.trim || tint(pc, 0.8) : pc));
    if (!lod && V.trim) for (const side of [0, 4]) pipe(k, rows.map((r) => [r[side][0], r[side][1], r[side][2] + 0.003]), 0.006, V.trim, { sub: 1, n: 4 });
  }
  // ---------------------------------------- the modifiers' own parts
  if (P.has('spikes')) for (const s of [-1, 1]) for (let i = 0; i < (lod ? 2 : 3); i++) { const b = top(s, i - 1); b[2] += (i - 1) * 0.04; k.limb(b, [b[0] + s * 0.05, b[1] + 0.06, b[2] + (i - 1) * 0.02], 0.012, 0.001, tint(metal, 0.8), lod ? 0.6 : 1); }
  if (P.has('spines')) for (let i = 0; i < (lod ? 4 : 7); i++) { const y = 1.38 - i * 0.07, b = Bk(0, y, 0); k.limb(b, [0, y + 0.025, b[2] - 0.05], 0.014, 0.001, V.accent || tint(leather, 0.7), lod ? 0.6 : 1); }
  if (P.has('feathers')) for (const s of [-1, 1]) for (let i = 0; i < (lod ? 2 : 4); i++) { const b = top(s, 0), a = -0.6 + i * 0.4, fc = ['#f2ece0', '#8a6a4a', '#5a4a3a', V.accent || '#c8b080'][i % 4]; k.sphere(0.012, fc, b[0] + s * 0.03, b[1] + 0.03, b[2] - 0.03 + i * 0.012, 0.6, 5, 1.2, lod ? 0.5 : 0.8, a * 0.3, 0, -s * (0.6 + i * 0.12)); }
  if (P.has('claws')) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const b = [s * (sx + 0.05), sy - 0.02, sz + (i - 1) * 0.03]; k.limb(b, [b[0] + s * 0.015, b[1] - 0.045, b[2] + 0.01], 0.006, 0.001, '#efe6cc', 0.6); }
  if (P.has('furTail')) { const b = F(-0.16, belt - 0.02, 0.01); for (let i = 0; i < (lod ? 4 : 7); i++) { const t = i / 6; k.sphere(0.03 + 0.012 * Math.sin(t * Math.PI), t > 0.8 ? '#f2ece0' : '#c86a2a', b[0] - 0.02 * t, b[1] - 0.05 - t * 0.28, b[2] - 0.02 - t * 0.06, 1, 1.3, 1, lod ? 0.5 : 0.8); } }
  if (P.has('candles')) for (const s of [-1, 1]) { const b = top(s, 0); k.cyl(0.009, 0.01, 0.05, '#f2ead0', b[0], b[1] + 0.025, b[2] - 0.01); glow.push([b[0], b[1] + 0.06, b[2] - 0.01, 0.012, '#ffc060']); }
  if (P.has('flowers')) for (const p of [top(-1, 0), top(1, 0), F(0.1, belt + 0.02, 0.02)]) for (let i = 0; i < (lod ? 1 : 3); i++) { const fx = p[0] + (i - 1) * 0.025, fy = p[1] + (i % 2) * 0.015, fz = p[2] + 0.02, pc = ['#f2a0b8', '#f6f2e6', '#f2d77a'][i % 3]; for (let j = 0; j < 5; j++) { const a = j / 5 * Math.PI * 2; k.sphere(0.008, pc, fx + Math.cos(a) * 0.009, fy + Math.sin(a) * 0.009, fz, 1, 1, 0.5, 0.5); } k.sphere(0.005, '#e8b830', fx, fy, fz + 0.003, 1, 1, 1, 0.5); }
  if (P.has('wings')) for (const s of [-1, 1]) for (let i = 0; i < (lod ? 2 : 4); i++) { const b = Bk(s * 0.06, 1.32, 0.01); k.sphere(0.016, i % 2 ? '#f6f2e6' : '#e0e8f0', b[0] + s * (0.05 + i * 0.022), b[1] + 0.03 - i * 0.03, b[2] - 0.02, 0.45, 3.2, 1.2, lod ? 0.5 : 0.8, 0, 0, -s * (0.9 + i * 0.25)); }
  if (P.has('cogs')) for (const [p, r] of [[F(0.07, 1.25, 0.01), 0.03], [top(1, 0), 0.025]]) { const brass = '#c8903a'; k.torus(r, r * 0.25, brass, p[0], p[1], p[2], 0, 0, 0, Math.PI * 2, lod ? 0.5 : 0.8); if (!lod) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.box(r * 0.3, r * 0.3, r * 0.3, brass, p[0] + Math.cos(a) * r * 1.3, p[1] + Math.sin(a) * r * 1.3, p[2], 0, 0, a); } }
  if (P.has('bells')) for (let i = 0; i < (lod ? 3 : 6); i++) { const x = (i / 5 - 0.5) * 0.3, y = fem && V.dress ? 0.6 : (B ? B.to + 0.01 : belt - 0.08), p = F(x, Math.max(y, 0.5), 0.015); k.sphere(0.011, '#e0b048', p[0], y, p[2] + (y < 0.85 ? 0.06 : 0), 1, 1.1, 1, 0.6); }
  if (P.has('mushrooms')) for (const p of [top(-1, 0), Bk(0.06, 1.1, 0.01), F(-0.1, belt - 0.1, 0.01)]) { k.cyl(0.005, 0.006, 0.02, '#efe6d0', p[0], p[1] + 0.008, p[2]); k.sphere(0.016, '#b8402a', p[0], p[1] + 0.02, p[2], 1, 0.55, 1, 0.6); }
  if (P.has('bones')) { for (const s of [-1, 1]) { const b = top(s, 0); k.sphere(0.03, '#e8dcc0', b[0], b[1] + 0.015, b[2] + 0.01, 1, 1.05, 1.1, lod ? 0.6 : 0.9); if (!lod) for (const ex of [-1, 1]) k.sphere(0.008, '#2a1e18', b[0] + ex * 0.011, b[1] + 0.018, b[2] + 0.038, 1, 1, 0.5, 0.5); } if (!lod) for (let i = 0; i < 4; i++) pipe(k, [-1, -0.5, 0, 0.5, 1].map((u) => F(u * 0.1, 1.28 - i * 0.045 - Math.abs(u) * 0.015, 0.008)), 0.005, '#e8dcc0', { sub: 1, n: 4 }); }
  if (P.has('gems')) { const gc = V.glow || '#c8202a', p = F(0, 1.22, 0.012); k.torus(0.022, 0.006, V.trim || '#d8a830', p[0], p[1], p[2], 0, 0, 0, Math.PI * 2, lod ? 0.5 : 0.8); k.sphere(0.018, gc, p[0], p[1], p[2] + 0.004, 1, 1, 0.6, lod ? 0.6 : 0.9); glow.push([p[0], p[1], p[2] + 0.01, 0.016, gc]);
    for (const s of [-1, 1]) { const t = top(s, 0); k.sphere(0.011, gc, t[0], t[1] - 0.02, t[2] + 0.05, 1, 1, 0.6, 0.6); glow.push([t[0], t[1] - 0.02, t[2] + 0.055, 0.01, gc]); } }
  // ---------------------------------------- elemental motifs
  const acc = V.accent || '#d8a830', gl = V.glow || acc, gl2 = V.glow2 || acc;
  for (const motif of V.motifs || []) {
    if (motif === 'flames') for (const s of [-1, 1]) for (let i = 0; i < (lod ? 2 : 4); i++) {
      const b = top(s, i - 1.5), u = (i - 1.5) * 0.3, h = 0.07 + 0.04 * (1 - Math.abs(u)), tip = [b[0] + s * 0.03 + u * 0.03, b[1] + h, b[2] - 0.01 + u * 0.03];
      k.limb(b, tip, 0.02, 0.002, gl2, lod ? 0.6 : 1); if (!lod) k.limb([b[0], b[1] + 0.005, b[2] + 0.006], [lerp(b[0], tip[0], 0.7), b[1] + h * 0.7, lerp(b[2], tip[2], 0.7) + 0.006], 0.011, 0.002, gl, 0.8);
      glow.push([lerp(b[0], tip[0], 0.4), b[1] + h * 0.4, lerp(b[2], tip[2], 0.4), 0.018, gl]);
    }
    if (motif === 'icicles') for (const s of [-1, 1]) { for (let i = 0; i < (lod ? 2 : 4); i++) { const b = top(s, i - 1.5); k.limb(b, [b[0] + s * (0.05 + i * 0.012), b[1] + 0.08 - i * 0.012, b[2] + (i - 1.5) * 0.03], 0.012, 0.001, i % 2 ? '#e8f6ff' : '#bfe6f6', lod ? 0.5 : 0.8); }
      if (!lod) for (let i = 0; i < 5; i++) { const x = s * (sx + 0.04 + i * 0.012), y = sy - 0.02, z = sz + (i - 2) * 0.03; k.limb([x, y, z], [x + s * 0.005, y - 0.04 - (i % 2) * 0.02, z], 0.007, 0.001, '#e8f6ff', 0.6); }
      glow.push([s * (sx + 0.05), sy + 0.1, sz, 0.012, gl]); }
    if (motif === 'bolts') { const zig = (pts) => pipe(k, pts, lod ? 0.006 : 0.0045, gl, { sub: 1, n: 4 }); zig([F(-0.1, 1.36, 0.008), F(-0.03, 1.27, 0.008), F(-0.08, 1.24, 0.008), F(0.02, 1.12, 0.008), F(-0.03, 1.1, 0.008), F(0.06, 0.98, 0.008)]);
      for (const s of [-1, 1]) { const b = top(s, 0); k.limb(b, [b[0] + s * 0.02, b[1] + 0.08, b[2]], 0.006, 0.003, tint(metal, 0.8), 0.6); k.sphere(0.012, gl, b[0] + s * 0.02, b[1] + 0.085, b[2], 1, 1, 1, 0.6); glow.push([b[0] + s * 0.02, b[1] + 0.085, b[2], 0.016, gl]); } glow.push([...F(-0.03, 1.18, 0.01), 0.012, gl2]); }
    if (motif === 'crystals') for (const s of [-1, 1]) for (let i = 0; i < (lod ? 2 : 4); i++) { const b = top(s, i - 1.5), len = 0.05 + (i % 2) * 0.03, d = new THREE.Vector3(s * 0.6, 1, (i - 1.5) * 0.4).normalize();
      k.limb(b, [b[0] + d.x * len, b[1] + d.y * len, b[2] + d.z * len], 0.014, 0.004, i % 2 ? acc : mix(acc, '#ffffff', 0.35), 0.55); glow.push([b[0] + d.x * len, b[1] + d.y * len, b[2] + d.z * len, 0.01, gl]); }
    if (motif === 'leaves') { for (const s of [-1, 1]) for (let i = 0; i < (lod ? 3 : 6); i++) { const b = top(s, i * 0.3 - 0.8), a = (i - 2.5) * 0.35; k.sphere(0.012, i % 2 ? '#6a9a4a' : '#4f7f3a', b[0] + s * 0.02, b[1] + 0.02, b[2] + Math.sin(a) * 0.05, 0.5, 2.6, 1.3, lod ? 0.5 : 0.8, a * 0.4, 0, -s * (0.5 + i * 0.15)); }
      if (!lod) { const vine = []; for (let i = 0; i <= 10; i++) { const t = i / 10; vine.push(F(lerp(0.14, -0.13, t), lerp(1.38, 0.98, t) + Math.sin(t * 9) * 0.015, 0.008)); } pipe(k, vine, 0.004, '#4f6a2a', { sub: 2, n: 4 }); for (let i = 1; i < 10; i += 2) { const p = vine[i]; k.sphere(0.008, '#6a9a4a', p[0], p[1], p[2] + 0.004, 1.6, 0.8, 0.4, 0.5, 0, 0, i); }
        for (const p of [vine[3], vine[7]]) for (let j = 0; j < 5; j++) { const a = j / 5 * Math.PI * 2; k.sphere(0.006, acc, p[0] + Math.cos(a) * 0.008, p[1] + Math.sin(a) * 0.008, p[2] + 0.008, 1, 1, 0.5, 0.5); } } }
    if (motif === 'shells') for (const s of [-1, 1]) { const b = top(s, 0); for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 2.2; k.sphere(0.01, i % 2 ? acc : mix(acc, gl2, 0.4), b[0] + s * 0.01, b[1] + 0.005, b[2], 0.6, 5, 0.8, lod ? 0.5 : 0.7, 0, 0, -s * 0.3 + a * 0.45); if (lod && i > 2) break; } k.sphere(0.01, '#f6f2ea', b[0] + s * 0.012, b[1] + 0.012, b[2] + 0.04, 1, 1, 1, 0.6); glow.push([b[0], b[1] + 0.04, b[2], 0.01, gl]); }
    if (motif === 'thorns') { for (const s of [-1, 1]) for (let i = 0; i < (lod ? 3 : 6); i++) { const b = top(s, i * 0.35 - 0.9), d = [s * (0.04 + i * 0.006), 0.05 - i * 0.006, (i - 2.5) * 0.015]; k.limb(b, [b[0] + d[0], b[1] + d[1], b[2] + d[2]], 0.01, 0.001, i % 2 ? '#2a1e38' : acc, 0.5); }
      glow.push([0, 1.2, frontZ(R, 1.2) + off(1.2) + 0.01, 0.014, gl]); if (!lod) { const p = F(0, 1.2, 0.008); k.sphere(0.014, gl, p[0], p[1], p[2], 1, 1.4, 0.5, 0.6); } }
    if (motif === 'rays') { const c0 = [0, 1.3, backZ(R, 1.3) - off(1.3) - 0.05]; k.torus(0.18, lod ? 0.008 : 0.006, acc, c0[0], c0[1], c0[2], 0, 0, 0, Math.PI * 2, lod ? 0.6 : 1);
      for (let i = 0; i < (lod ? 8 : 16); i++) { const a = i / (lod ? 8 : 16) * Math.PI * 2, r0 = 0.185, r1 = r0 + (i % 2 ? 0.05 : 0.085); k.limb([c0[0] + Math.cos(a) * r0, c0[1] + Math.sin(a) * r0, c0[2]], [c0[0] + Math.cos(a) * r1, c0[1] + Math.sin(a) * r1, c0[2]], 0.008, 0.001, i % 2 ? gl2 : acc, 0.5); }
      const p = F(0, 1.22, 0.01); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.limb(p, [p[0] + Math.cos(a) * 0.035, p[1] + Math.sin(a) * 0.035, p[2]], 0.006, 0.001, acc, 0.5); } glow.push([p[0], p[1], p[2] + 0.006, 0.016, gl]); }
  }
  return glow;
}

// ---------------------------------------------------------------------------------------------------- the limbs
// o: the limb's description with o.armour = { rere, vamb, couter, cuisse, greave, poleyn, sabatons, spikes, trim, ice,
// thorn, … } (colours, or true for the metal); m = { up, J, L2, r: [r0, r1, r2], P, len, yA }
export function armourLimb(k, o, m) {
  const A = o.armour, lod = !!o.lod, { up, J, L2, P } = m, [r0, r1, r2] = o.r, met = A.metal || '#a8acb0', c = (v) => (typeof v === 'string' ? v : met), f = lod ? 0.7 : 1.1;
  const spike = (y, r, s = 1) => { if (A.spikes) k.limb([s * 0.0, y, -r], [0, y + 0.015, -r - 0.035], 0.008, 0.001, tint(met, 0.8), 0.5); };
  if (o.kind === 'arm' && A.spines && typeof A.spines === 'object') spinesArm(k, A.spines, up, up ? J : L2, up ? r0 : r1, up ? r1 : r2, lod); // a lizard-folk woman's
  if (o.kind === 'arm') {
    if (up) {
      if (A.rere) sweep(k, [[P(-J * 0.15), r0 * 1.36, r0 * 1.34], [P(-J * 0.55), r0 * 1.26, r0 * 1.26], [P(-J * 0.9), r1 * 1.42, r1 * 1.4]], c(A.rere), { f, cap0: 'round', cap1: 'none' });
    } else {
      if (A.couter) { k.sphere(r1 * 1.5, c(A.couter), 0, -0.005, -r1 * 0.3, 1, 1, 1, lod ? 0.6 : 0.9); spike(0, r1 * 1.5); }
      if (A.vamb) { const leatherish = typeof A.vamb === 'string' && A.vamb !== met; sweep(k, [[P(-L2 * (leatherish ? 0.35 : 0.12)), r1 * 1.28, r1 * 1.22], [P(-L2 * 0.55), lerp(r1, r2, 0.55) * 1.34, lerp(r1, r2, 0.6) * 1.28], [P(-L2 * 0.84), r2 * 1.55, r2 * 1.4]], c(A.vamb), { f, cap0: 'none', cap1: 'none' });
        if (A.trim && !lod) sweep(k, [[P(-L2 * 0.8), r2 * 1.6, r2 * 1.45], [P(-L2 * 0.85), r2 * 1.62, r2 * 1.47]], A.trim, { f, sub: 1, cap0: 'none', cap1: 'none' });
        if (A.spikes && !lod) spike(-L2 * 0.5, lerp(r1, r2, 0.5) * 1.3); }
      if (A.ice && !lod) for (let i = 0; i < 3; i++) k.limb([0, -L2 * (0.3 + i * 0.18), -r1 * 1.2], [0, -L2 * (0.25 + i * 0.18), -r1 * 1.2 - 0.03], 0.006, 0.001, '#e8f6ff', 0.5);
      if (A.thorn && !lod) for (let i = 0; i < 3; i++) k.limb([0, -L2 * (0.3 + i * 0.18), -r1 * 1.2], [0, -L2 * (0.22 + i * 0.18), -r1 * 1.2 - 0.03], 0.006, 0.001, A.thorn, 0.5);
    }
  } else {
    if (up) {
      if (A.cuisse) sweep(k, [[P(-J * 0.12, 0.004), r0 * 1.34, r0 * 1.3, r0 * 1.1], [P(-J * 0.55, 0.004), r0 * 1.26, r0 * 1.26, r0 * 1.05], [P(-J * 0.9), r1 * 1.66, r1 * 1.6, r1 * 1.4]], c(A.cuisse), { f, cap0: 'none', cap1: 'none' });
    } else {
      const yA = m.yA;
      if (A.poleyn) { k.sphere(r1 * 1.7, c(A.poleyn), 0, -0.01, r1 * 0.35, 1, 1.1, 0.9, lod ? 0.6 : 0.9); if (A.trim && !lod) k.torus(r1 * 1.3, 0.004, A.trim, 0, -0.01, r1 * 1.3, 0, 0, 0, Math.PI * 2, 0.6); }
      if (A.greave) { const leatherish = typeof A.greave === 'string' && A.greave !== met; sweep(k, [[P(-0.035), r1 * 1.66, r1 * 1.7, r1 * 1.55], [P(yA * 0.45), r1 * 1.62, r1 * 1.66, r1 * 1.55], [P(yA + (leatherish ? 0.2 : -0.01)), r1 * 1.6, r1 * 1.68, r1 * 1.55]], c(A.greave), { f, cap0: 'none', cap1: 'none' });
        if (A.trim && !lod) sweep(k, [[P(-0.03), r1 * 1.72, r1 * 1.76, r1 * 1.6], [P(-0.045), r1 * 1.72, r1 * 1.76, r1 * 1.6]], A.trim, { f, sub: 1, cap0: 'none', cap1: 'none' }); }
    }
  }
}
