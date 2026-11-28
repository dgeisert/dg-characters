// Style lab: the talking head. A static skull (cranium, cheeks, nose, ears — plus whatever hair and hat the caller
// adds to the same Kit) and the moving parts of a face, each its own mesh so it can be posed every frame:
//   jaw      chin, lower lip and lower teeth, hinged below the ears
//   mouth    the dark inside of the mouth and the upper teeth (opens with the jaw, widens for EE, narrows for OO)
//   lipU     the upper lip (and a moustache), widening and pouting with the mouth
//   lidL/R   upper eyelids with their lash lines, rotating down over the eyes to blink
//   browL/R  brows that lift with emphasis
// setFace(rig, { open, wide, round, blink, brow, smile }) poses it; lipsync.js drives it from audio.
import * as THREE from './three.js';
import { Kit } from './kit.js';

const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16), c = (v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0'); return '#' + c((n >> 16) & 255) + c((n >> 8) & 255) + c(n & 255); };

// o: { lips (colour), lidCol (eyeshadow), lash (heavy lashes), blush, moustache, iris, brow (thickness) }
// Head origin = the top of the neck. Face looks down +z.
export function head(st, C, o = {}) {
  const k = new Kit(st), skin = C.skin, dk = shade(skin, 0.86);
  const lipC = o.lips || shade(skin, 0.8);
  // skull, the cheekbones, the brow ridge, the soft jaw under the ears (the chin itself moves with the jaw)
  k.sphere(0.1, skin, 0, 0.107, -0.006, o.skullW || 0.8, 1.06, 0.94, 1.3);
  for (const s of [-1, 1]) {
    k.sphere(0.03, skin, s * 0.04, 0.086, 0.058, 1.0, 0.8, 0.7, 0.9);             // cheekbone
    k.sphere(0.034, skin, s * 0.044, 0.056, 0.02, 0.85, 1.1, 0.9, 0.8);           // jaw angle
    k.sphere(0.022, skin, s * 0.086, 0.094, -0.004, 0.45, 1.15, 0.8, 0.7);          // ear
    k.sphere(0.012, dk, s * 0.088, 0.094, 0.0, 0.3, 0.8, 0.5, 0.5);                 // its hollow
    // the eye: a white, a dark iris with a glint, set into the face under the brow ridge
    const ex = s * 0.033, ey = 0.108, ez = 0.073;
    k.sphere(0.0165, '#f4ece0', ex, ey, ez, 1.12, 0.74, 0.95, 0.9);
    k.sphere(0.0074, o.iris || '#3a2014', ex - s * 0.002, ey - 0.001, ez + 0.0128, 1, 1, 0.45, 0.7);
    k.sphere(0.0038, '#140a06', ex - s * 0.002, ey - 0.001, ez + 0.0156, 1, 1, 0.4, 0.5);
    k.sphere(0.0022, '#ffffff', ex - s * 0.0045, ey + 0.003, ez + 0.0172, 1, 1, 0.4, 0.4);
    k.sphere(0.021, skin, ex, ey + 0.012, ez - 0.002, 1.15, 0.55, 0.9, 0.8);        // brow ridge over the socket
    k.sphere(0.0172, shade(skin, 0.95), ex, ey - 0.0105, ez - 0.001, 1.12, 0.28, 0.95, 0.7); // lower lid
    if (o.blush) k.sphere(0.018, o.blush, s * 0.047, 0.076, 0.064, 1.2, 0.7, 0.5, 0.7);
  }
  // nose: a bridge, a rounded tip, the wings of the nostrils
  k.limb([0, 0.112, 0.083], [0, 0.079, 0.099], 0.0075, 0.0095, skin, 0.8, 0.9);
  k.sphere(0.0112, skin, 0, 0.0745, 0.0995, 1.05, 0.9, 0.95, 0.9);
  for (const s of [-1, 1]) { k.sphere(0.0078, skin, s * 0.0105, 0.0712, 0.0915, 1, 0.85, 1, 0.7); k.sphere(0.0034, shade(skin, 0.55), s * 0.0062, 0.067, 0.0955, 1, 0.6, 1, 0.5); }
  // philtrum and the corners of the mouth
  k.sphere(0.012, skin, 0, 0.06, 0.088, 1.4, 0.7, 0.6, 0.8);
  // ---- moving parts
  const parts = {};
  const mk = (fn) => { const kk = new Kit(st); fn(kk); return kk; };
  // jaw: pivot below the ears; the chin, the lower lip and the lower teeth hang off it
  const pivot = [0, 0.085, 0.0];
  const rel = (x, y, z) => [x - pivot[0], y - pivot[1], z - pivot[2]];
  parts.jaw = mk((j) => {
    j.sphere(0.062, skin, ...rel(0, 0.034, 0.036), o.jawW || 0.74, 0.74, 0.9, 1.2); // chin and jaw line
    j.sphere(0.015, skin, ...rel(0, 0.02, 0.08), 1.35, 0.95, 0.9, 0.8);            // the point of the chin
    j.sphere(o.lips ? 0.0165 : 0.014, lipC, ...rel(0, 0.0415, 0.086), 1.38, 0.55, 0.62, 0.9); // lower lip
    j.box(0.03, 0.006, 0.006, '#f4efe4', ...rel(0, 0.047, 0.083));                 // lower teeth
  });
  parts.jaw.pivot = pivot;
  parts.mouth = mk((m) => {
    m.sphere(0.017, '#6a1c1c', 0, 0, -0.001, 1.45, 0.8, 0.45, 0.8);               // inside of the mouth
    m.sphere(0.011, '#c8605a', 0, -0.008, 0.0, 1.5, 0.55, 0.5, 0.6);              // the tongue
    m.box(0.032, 0.007, 0.006, '#f6f2ea', 0, 0.006, 0.004);                         // upper teeth
  });
  parts.mouth.at = [0, 0.047, 0.084];
  parts.lipU = mk((u) => {
    for (const s of [-1, 1]) u.sphere(0.0118, lipC, s * 0.0085, 0.003, 0.0, 1.25, 0.48, 0.62, 0.8); // the two arches of the cupid's bow
    u.sphere(0.006, lipC, 0, 0.0015, 0.004, 1, 0.6, 0.6, 0.6);
    if (o.moustache) { for (const s of [-1, 1]) u.limb([s * 0.003, 0.0115, 0.006], [s * 0.029, 0.0075, 0.0005], 0.0042, 0.002, o.moustache, 0.6, 0.6); } // a pencil moustache, parted in the middle }
  });
  parts.lipU.at = [0, 0.0505, 0.0875];
  for (const s of [-1, 1]) {
    const ex = s * 0.033, ey = 0.108, ez = 0.073;
    // the upper lid: a shell over the top of the eye with the lash line along its edge, rotating about the eye's centre
    const lid = new Kit(st);
    lid.add(new THREE.SphereGeometry(0.0192, st.k === 'faceted' ? 8 : 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), o.lidCol || skin, 0, 0, 0, 0, 0, 0, 1.08, 0.97, 0.95);
    lid.add(new THREE.SphereGeometry(0.0197, st.k === 'faceted' ? 8 : 16, 3, Math.PI * 0.05, Math.PI * 0.9, Math.PI / 2 - 0.26, 0.26), '#1e100a', 0, 0, 0, 0, 0, 0, 1.08, 0.97, 0.95);
    if (o.lash) lid.limb([s * 0.016, 0.001, 0.004], [s * 0.025, 0.008, 0.002], 0.0022, 0.0008, '#1e100a', 0.5); // the flick at the outer corner
    parts[s > 0 ? 'lidL' : 'lidR'] = lid; lid.at = [ex, ey, ez];
    const b = new Kit(st), bw = o.brow || 0.0032;
    const pts = [[-0.017, -0.002], [-0.006, 0.004], [0.006, 0.005], [0.017, 0.0]].map(([x, y]) => [s * x, y, 0.0]);
    if (s < 0) pts.reverse();
    for (let i = 0; i < 3; i++) b.limb(pts[i], pts[i + 1], bw * (i === 0 ? 1.2 : i === 1 ? 1 : 0.7), bw * (i === 0 ? 1 : 0.7), C.hair, 0.5, 0.6);
    parts[s > 0 ? 'browL' : 'browR'] = b; b.at = [ex, ey + 0.026, ez + 0.017];
  }
  // finish: the static mesh + each moving part as its own mesh in a head group; returns the rig
  k.finish = (mat) => {
    const g = new THREE.Group(), rig = { head: g };
    g.add(k.mesh(mat));
    const jg = new THREE.Group(); jg.position.set(...pivot); jg.add(parts.jaw.mesh(mat)); g.add(jg); rig.jaw = jg;
    for (const n of ['mouth', 'lipU', 'lidL', 'lidR', 'browL', 'browR']) { const me = parts[n].mesh(mat); const pg = new THREE.Group(); pg.position.set(...parts[n].at); pg.add(me); g.add(pg); rig[n] = pg; pg.userData.base = pg.position.clone(); }
    rig.tris = k.tris + Object.values(parts).reduce((a, p) => a + p.tris, 0);
    g.userData.face = rig;
    setFace(rig, {});
    return g;
  };
  return k;
}

// pose a face: open 0..1 (jaw), wide -1..1 (round OO … wide EE), blink 0..1, brow 0..1, smile 0..1, and the
// phoneme-chart controls (visemes.js) as far as this simpler rig can show them: round, press (M B P),
// tuck (F V), part (S T EE: the teeth show). With round given, wide is read as 0..1.
export function setFace(F, v) {
  const press = v.press || 0, tuck = v.tuck || 0, part = (v.part || 0) * (1 - press);
  const open = (v.open || 0) * (1 - 0.95 * press) * (1 - 0.6 * tuck), wide = v.round !== undefined ? (v.wide || 0) - v.round : v.wide || 0, blink = v.blink || 0, brow = v.brow || 0, smile = v.smile ?? 0.3;
  F.jaw.rotation.x = 0.02 + open * 0.3;
  const m = F.mouth, mb = m.userData.base;
  m.scale.set(Math.max(0.35, 0.75 + wide * 0.35 + smile * 0.15), (0.05 + open * 1.25 + part * 0.35 + tuck * 0.25) * (1 - press), 1);
  m.position.set(mb.x, mb.y - open * 0.011, mb.z);
  const u = F.lipU, ub = u.userData.base;
  u.scale.set(1 + wide * 0.22 + smile * 0.08, 1, 1 + Math.max(0, -wide) * 0.6);
  u.scale.y = 1 - press * 0.35;
  u.position.set(ub.x, ub.y + open * 0.0015 + Math.max(0, -wide) * 0.001 + (part + tuck) * 0.0018 - press * 0.0008, ub.z + Math.max(0, -wide) * 0.004);
  F.jaw.scale.set(1 + wide * 0.06, 1, 1);
  const lidOpen = -0.5 + (v.droop || 0) * 0.45;
  for (const l of [F.lidL, F.lidR]) l.rotation.x = lidOpen + (1.55 - lidOpen) * blink;
  for (const b of [F.browL, F.browR]) b.position.y = b.userData.base.y + brow * 0.006 - blink * 0.002;
}
