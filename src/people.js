// Low-poly people for NPCs: the same rig as the player's rider (torso / legL / legR / armL / armR),
// dressed from a look. Geometry is cached per look. Every field is optional:
//   skin, hair, style (haircut — see HAIRSTYLES), top (shirt), bottom (trousers / skirt), hat, hatCol, acc: [...]
//   ht       height: ~0.86 (short) .. 1.14 (tall); kid: true scales a child down on top of that
//   build    'slim' | 'average' | 'athletic' | 'stocky' | 'heavy'
//   legs     'trousers' | 'shorts' | 'skirt' | 'longskirt' | 'dress' (skirt in the top colour) | 'overalls'
//   sleeves  'long' | 'short' | 'rolled'
//   coat     'jacket' | 'blazer' | 'longcoat' | 'hoodie' | 'gilet' | 'hiviz' | 'poncho' | 'cardigan', coatCol
//   pattern  'stripes' (patCol) on the shirt
//   shoes    shoe colour; boots: true | 'wellies'; tights: leg colour under a skirt or shorts; gloves: hand colour
//   acc      apron waistcoat cardigan robe cape satchel scarf beard moustache goatee stubble sideburns glasses
//            goggles mask leek binoculars tool tie belt backpack necklace earrings
// Havana 1958 additions (Rum, Smoke & Lead — docs/ART_PIPELINE.md, src/art/characters.js):
//   hat      'fedora' | 'panama' | 'sunhat' | 'pillbox' (hatCol, bandCol)
//   style    'slick' (brilliantined, combed back) | 'victory' (victory rolls) — plus a 'flower' acc for a bloom over the ear (flowerCol)
//   legs     'swing' (full circle skirt, knee length, in the top colour, petticoat = patCol2) | 'pencil'
//   pattern  'guayabera' (pleats and four pockets, in patCol) | 'polka' (dots in patCol)
//   acc      pearls cigar handbag (bagCol; hangs from the upper left forearm, rig.bag) pocketsquare lipstick catseye (sunglasses) watch
//   shoeToe  a second shoe colour on the toe cap: two-tone spectators
// ht and build, when missing, are picked from a hash of the look, so the named cast differ in shape as well.
// The face is drawn from a hash of the look too (what it wears), unless the look gives faceSeed (a number): then that
// is its face whatever it wears. faceTweak ({ a facemesh.js SHAPES key: -1..1 }) adjusts that face; eyeCol colours the eyes.
//
// Joints: each limb is two halves. legL / legR / armL / armR are the hip and shoulder pivots (upper leg, upper arm);
// each carries a child pivot at the knee / elbow (rig.kneeL, kneeR, elbowL, elbowR) holding the shin and foot, the
// forearm and hand. A knee bends with a positive rotation.x (shin back), an elbow with a negative one (forearm
// forward). The sculpted figures' shins carry a pivot at the ankle (rig.ankleL, ankleR) holding the shoe: a positive
// rotation.x points the toes down, a negative one lifts them (footLevel() turns a foot flat to the ground). The sculpted figures' forearms carry a third pivot at the wrist (rig.handL, handR) holding the hand, which
// takes any of the shapes in HAND_POSES (bodies.js) and blends between them: handShape(rig, 'L', 'grip'); wrist bends
// with rotation.z (towards the palm: handFlex) and rotation.x (towards the thumb). Code that only swings the upper pivots still works: the lower halves follow. Pose writers should zero
// the joints they don't set (pose() and poseGait() do) — see resetJoints().
import * as THREE from './three.js';
import { MB } from './mb.js';
import { hashStr, drain } from './util.js';
import { morphRig } from './facemesh.js';
import { addAppendages } from './appendages.js';
import { skinOf, rigDims, sculptTorsoSteps, sculptLimb, sculptHandSteps, sculptBag, bagHinge, rigHeadSteps, wristOf, ankleOf, ANKLE_UP, handScale, HAND_POSE_IDS, HAND_GRIP, SKIRT_KNEE } from './rigparts.js';

// People are built in the smooth sculpted style of the style lab (rigparts.js: lofted torsos, tapered
// limbs, sculpted heads). The boxes below are LondonOvergrown's originals: still what a look with `boxy: true` gets,
// and what the robots are made of.
const sculpted = (L) => !L.robot && !L.boxy;

export const HAIRSTYLES = ['slick', 'victory', 'short', 'long', 'bun', 'braids', 'afro', 'puffs', 'curly', 'wild', 'messy', 'bald', 'ponytail', 'pigtails', 'bob', 'mohawk', 'locs', 'topknot', 'buzz', 'fringe', 'mullet', 'quiff', 'sidepart', 'balding', 'spiky'];
export const BUILDS = {
  slim:     { sw: 0.86, sd: 0.9,  belly: 0,    lw: 0.86 },
  average:  { sw: 1,    sd: 1,    belly: 0,    lw: 1 },
  athletic: { sw: 1.17, sd: 1.05, belly: 0,    lw: 1.12 },
  stocky:   { sw: 1.14, sd: 1.15, belly: 0.45, lw: 1.16 },
  heavy:    { sw: 1.3,  sd: 1.3,  belly: 1,    lw: 1.28 },
  // shape: the creator's body sliders (bodies.js BODY_SHAPES) on top of what sw / sd / belly / lw give; dh: a nudge
  // to the height when the look doesn't give one
  petite:   { sw: 0.82, sd: 0.86, belly: 0,    lw: 0.82, dh: -0.07 },
  lanky:    { sw: 0.9,  sd: 0.84, belly: 0,    lw: 0.84, dh: 0.08, shape: { legs: 1.12, neck: 1.08, chest: 0.86 } },
  muscular: { sw: 1.24, sd: 1.12, belly: 0,    lw: 1.3,  shape: { waist: 0.92, chest: 1.18, neck: 1.18 } },
  curvy:    { sw: 1.04, sd: 1.12, belly: 0.1,  lw: 1.06, shape: { chest: 1.22, hips: 1.2, waist: 0.94 } },
  pear:     { sw: 0.94, sd: 1.0,  belly: 0.15, lw: 1.08, shape: { hips: 1.26, chest: 0.94, legs: 1.08 } },
  portly:   { sw: 1.18, sd: 1.22, belly: 0.75, lw: 1.16, shape: { neck: 1.12, waist: 1.12 } },
};
const BUILD_ODDS = [['slim', 0.16], ['petite', 0.22], ['lanky', 0.27], ['average', 0.55], ['athletic', 0.64], ['muscular', 0.68], ['curvy', 0.74], ['pear', 0.78], ['stocky', 0.87], ['portly', 0.93], ['heavy', 1]];
// body shape for a look: { ht, sw (width), sd (depth), belly 0..1, lw (limb thickness) }
export function bodyOf(L) {
  if (L.robot) return { ht: 1, ...BUILDS.average };
  let build = L.build, ht = L.ht;
  if (!build || ht === undefined) {
    const h = hashStr((L.skin || '') + (L.hair || '') + (L.style || '') + (L.top || '') + (L.bottom || '') + (L.hat || '') + (L.acc || []).join());
    const r1 = ((h >>> 0) % 1000) / 1000, r2 = ((h >>> 10) % 1000) / 1000, r3 = ((h >>> 20) % 1000) / 1000;
    if (!build) build = (L.kid ? (r1 < 0.5 ? 'slim' : 'average') : BUILD_ODDS.find(([, p]) => r1 < p)[0]);
    if (ht === undefined) ht = 0.87 + 0.26 * (r2 + r3) / 2 + ((BUILDS[build] || {}).dh || 0);
  }
  return { ht, ...(BUILDS[build] || BUILDS.average) };
}
// darken / lighten a #rrggbb colour
export function tint(hex, f) {
  const n = parseInt(hex.slice(1), 16), c = (v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0');
  return '#' + c((n >> 16) & 255) + c((n >> 8) & 255) + c(n & 255);
}
// blend two #rrggbb colours (t = share of b)
export function mix(a, b, t) {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), c = (s) => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t);
  return '#' + ((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0');
}
// the face on the front of the head box (front at z 0.11): eyes with whites, brows, nose, mouth and ears.
// Every piece keeps a couple of mm clear of the hair, hats and facial hair that can sit over it (tools/zfight_audit.mjs)
export function face(m, L, skin, acc) {
  const hair = L.hair || '#3a2a20', brow = hair === '#c8c8c0' || hair === '#9a9a98' ? '#d8d8d0' : hair;
  for (const s of [-1, 1]) {
    m.boxc(0.05, 0.034, 0.014, '#ece8e0', s * 0.05, 0.69, 0.111);          // white of the eye
    m.boxc(0.024, 0.03, 0.02, '#1a1410', s * 0.048, 0.69, 0.11);           // pupil, a touch towards the nose
    m.boxc(0.052, 0.014, 0.014, brow, s * 0.05, 0.722, 0.11);              // brow
    m.boxc(0.023, 0.06, 0.05, tint(skin, 0.94), s * 0.1065, 0.668, -0.008); // ear
  }
  m.boxc(0.036, 0.05, 0.022, tint(skin, 0.9), 0, 0.652, 0.117);             // nose
  if (!acc.includes('beard') && !acc.includes('goatee')) { const fz = acc.includes('stubble') ? 0.1225 : 0.119; m.boxc(0.056, 0.014, 0.014, acc.includes('lipstick') ? (L.lipCol || '#b8282e') : mix(tint(skin, 0.7), '#9a3a3a', 0.35), 0, 0.612, fz - 0.007); }
}
const SLEEVED = new Set(['jacket', 'blazer', 'longcoat', 'hoodie', 'cardigan']);
export function coatOf(L) { return L.coat || ((L.acc || []).includes('cardigan') ? 'cardigan' : null); }
export function coatColOf(L) { const c = coatOf(L); return L.coatCol || (c === 'cardigan' ? '#8a6a7a' : c === 'hiviz' ? '#d8e020' : '#5a4a3a'); }

const geoCache = new Map();
function* torsoGeo(L) { // (a step at a time: makePersonSteps)
  const key = 't' + JSON.stringify(L);
  if (geoCache.has(key)) return geoCache.get(key);
  if (sculpted(L)) { const g = yield* sculptTorsoSteps(L, bodyOf(L)); geoCache.set(key, g); return g; }
  const m = new MB();
  if (L.robot) { robotTorso(m, L); const g = m.geo(); geoCache.set(key, g); return g; }
  const skin = L.skin || '#d6a882', top = L.top || '#556b3e', hair = L.hair || '#3a2a20', acc = L.acc || [], bottom = L.bottom || '#3a3a40';
  const B = bodyOf(L), sw = B.sw, sd = B.sd, fr = 0.1 * sd; // fr: z of the chest
  // T: a box hugging the torso, scaled to the build
  const T = (w, h, d, c, x, y, z, rx = 0, ry = 0, rz = 0) => m.boxc(w * sw, h, d * sd, c, x * sw, y, z * sd, rx, ry, rz);
  const cyl = (rt, rb, h, c, y, seg = 8) => m.add(new THREE.CylinderGeometry(rt, rb, h, seg), c, 0, y, 0, 0, 0, 0, sw, 1, sd);
  const legs = L.legs || 'trousers', coat = coatOf(L), cc = coatColOf(L);
  // shirt
  T(0.34, 0.5, 0.2, top, 0, 0.25, 0);
  if (L.pattern === 'stripes') for (let i = 0; i < 4; i++) T(0.346, 0.035, 0.206, L.patCol || '#e8e4d8', 0, 0.08 + i * 0.11, 0);
  if (L.pattern === 'guayabera') { // two pleat strips down each side of the front and back, four patch pockets
    const pc = L.patCol || tint(top, 0.88);
    for (const s of [-1, 1]) for (const x of [0.06, 0.12]) { m.boxc(0.014, 0.44, 0.008, pc, s * x * sw, 0.25, 0.1 * sd + 0.004); m.boxc(0.014, 0.44, 0.008, pc, s * x * sw, 0.25, -0.1 * sd - 0.004); }
    for (const s of [-1, 1]) for (const y of [0.11, 0.35]) { m.boxc(0.075 * sw, 0.07, 0.01, tint(top, 0.95), s * 0.09 * sw, y, 0.1 * sd + 0.009); m.boxc(0.008, 0.008, 0.01, '#efe6d0', s * 0.09 * sw, y + 0.022, 0.1 * sd + 0.015); }
    for (const y of [0.05, 0.17, 0.29, 0.41]) m.boxc(0.014, 0.014, 0.008, '#efe6d0', 0, y, 0.1 * sd + 0.006); // buttons
  }
  if (L.pattern === 'polka') for (let i = 0; i < 14; i++) { const a = i * 2.4, y = 0.04 + (i % 7) * 0.065, fz = i < 7 ? 1 : -1; m.boxc(0.03, 0.03, 0.008, L.patCol || '#f6efe0', Math.sin(a) * 0.12 * sw, y, fz * (0.1 * sd + 0.004)); }
  if (B.belly) m.blob(0.15, coat && coat !== 'poncho' ? cc : top, 0, 0.17, 0.05 * sd, 1.12 * sw, 0.85, 0.55 + 0.45 * B.belly); // under a coat, the coat stretches over it
  // below the waist
  if (legs === 'skirt') cyl(0.17, 0.22, 0.34, bottom, -0.12);
  else if (legs === 'dress') cyl(0.17, 0.23, 0.44, top, -0.17);
  else if (legs === 'longskirt') cyl(0.17, 0.27, 0.72, bottom, -0.31);
  else if (legs === 'swing') { // a full circle skirt to just below the knee, a peek of petticoat at the hem, a belt at the waist
    cyl(0.17, 0.34, 0.5, top, -0.2, 14); cyl(0.335, 0.345, 0.03, L.patCol2 || '#f6efe0', -0.44, 14);
    if (L.pattern === 'polka') for (let i = 0; i < 18; i++) { const a = i * 0.7, r = 0.22 + (i % 3) * 0.04, y = -0.06 - (i % 3) * 0.12; m.boxc(0.034, 0.034, 0.012, L.patCol || '#f6efe0', Math.sin(a) * r * sw, y, Math.cos(a) * r * sd); }
  }
  else if (legs === 'pencil') cyl(0.17, 0.16, 0.5, bottom, -0.2);
  else T(0.345, 0.07, 0.206, bottom, 0, 0.02, 0); // trouser waist
  if (legs === 'overalls') { T(0.24, 0.26, 0.02, bottom, 0, 0.18, 0.105 + 0.06 * B.belly); T(0.04, 0.3, 0.21, bottom, 0.097, 0.336, 0); T(0.04, 0.3, 0.21, bottom, -0.097, 0.336, 0); T(0.07, 0.06, 0.01, tint(bottom, 0.8), 0, 0.22, 0.12 + 0.06 * B.belly); }
  // outer layer
  if (coat === 'jacket' || coat === 'blazer' || coat === 'longcoat') {
    T(0.36, 0.47, 0.22, cc, 0, 0.27, 0);
    m.boxc(0.08 * sw, 0.42, 0.012, acc.includes('waistcoat') ? '#3a2a20' : top, 0, 0.29, 0.11 * sd + 0.004); // a waistcoat shows only in the V
    const lap = coat === 'blazer' ? tint(cc, 0.7) : tint(cc, 1.18);
    m.boxc(0.035, 0.17, 0.012, lap, 0.055 * sw, 0.41, 0.11 * sd + 0.008, 0, 0, 0.35); m.boxc(0.035, 0.17, 0.012, lap, -0.055 * sw, 0.41, 0.11 * sd + 0.008, 0, 0, -0.35);
    if (coat === 'longcoat') { T(0.37, 0.5, 0.03, cc, 0, -0.22, -0.095); T(0.03, 0.48, 0.2, cc, 0.185, -0.228, 0); T(0.03, 0.48, 0.2, cc, -0.185, -0.228, 0); T(0.08, 0.49, 0.025, cc, 0.145, -0.22, 0.1); T(0.08, 0.49, 0.025, cc, -0.145, -0.22, 0.1); }
    else T(0.37, 0.1, 0.225, cc, 0, -0.02, 0); // hem over the hips
  } else if (coat === 'hoodie') {
    T(0.36, 0.5, 0.22, cc, 0, 0.24, 0);
    m.boxc(0.27, 0.11, 0.1, cc, 0, 0.524, -0.09 * sd); m.boxc(0.2 * sw, 0.1, 0.012, tint(cc, 0.85), 0, 0.11, 0.11 * sd + 0.004);
    m.boxc(0.012, 0.1, 0.012, '#e8e4d8', 0.04, 0.42, 0.11 * sd + 0.006); m.boxc(0.012, 0.1, 0.012, '#e8e4d8', -0.04, 0.42, 0.11 * sd + 0.006);
  } else if (coat === 'gilet') {
    T(0.36, 0.42, 0.225, cc, 0, 0.28, 0); for (const y of [0.16, 0.28, 0.4]) T(0.366, 0.022, 0.238, tint(cc, 0.78), 0, y, 0);
  } else if (coat === 'hiviz') {
    T(0.352, 0.4, 0.218, cc, 0, 0.27, 0); T(0.358, 0.03, 0.224, '#d8d8d0', 0, 0.18, 0); T(0.358, 0.03, 0.224, '#d8d8d0', 0, 0.32, 0);
  } else if (coat === 'poncho') {
    m.add(new THREE.CylinderGeometry(0.1, 0.33, 0.44, 4), cc, 0, 0.29, 0, 0, Math.PI / 4, 0, sw, 1, sd * 0.85);
    m.add(new THREE.CylinderGeometry(0.21, 0.27, 0.05, 4), tint(cc, 0.65), 0, 0.17, 0, 0, Math.PI / 4, 0, sw, 1, sd * 0.85);
  } else if (coat === 'cardigan') T(0.354, 0.36, 0.226, cc, 0, 0.28, 0.006);
  // buttons and pocket flaps on a tailored coat; buttons down a cardigan
  if (coat === 'jacket' || coat === 'blazer' || coat === 'longcoat') {
    const btn = coat === 'blazer' ? '#c8a050' : tint(cc, 0.55), cz = 0.11 * sd + 0.004;
    for (const y of coat === 'longcoat' ? [0.06, 0.16, 0.26] : [0.15, 0.25]) m.boxc(0.022, 0.022, 0.01, btn, 0.055 * sw, y, cz);
    if (coat !== 'longcoat') for (const s of [-1, 1]) m.boxc(0.08 * sw, 0.02, 0.01, tint(cc, 0.8), s * 0.1 * sw, 0.1, cz);
  } else if (coat === 'cardigan' && !acc.includes('waistcoat') && !acc.includes('tie') && !acc.includes('apron')) {
    for (const y of [0.16, 0.26, 0.36]) m.boxc(0.02, 0.02, 0.01, tint(cc, 0.6), 0, y, 0.119 * sd + 0.004);
  }
  let collarFront = 0; // the collar's front plane, when there is one: a tie and a necklace sit just clear of it
  // a shirt collar shows at the neck over a shirt, or above a cardigan, gilet or hi-vis
  if ((!coat || coat === 'cardigan' || coat === 'gilet' || coat === 'hiviz') && L.sleeves !== 'short' && legs !== 'dress' && legs !== 'swing') {
    const ccol = tint(top, 1.14), under = (coat === 'cardigan' ? 0.119 : coat === 'gilet' ? 0.1125 : coat === 'hiviz' ? 0.109 : L.pattern === 'stripes' ? 0.103 : 0.1) * sd;
    for (const s of [-1, 1]) m.boxc(0.07, 0.035, 0.012, ccol, s * 0.04 * sw, 0.482, under + (s > 0 ? 0.0065 : 0.004), 0, 0, s * 0.45); // the points overlap: one a shade proud
    collarFront = under + 0.0125;
  }
  // a waistcoat under a closed coat is only seen in the jacket's V (above); over a shirt or a cardigan it's a layer of its own
  if (acc.includes('waistcoat') && (!coat || coat === 'cardigan' || coat === 'poncho')) T(coat === 'cardigan' ? 0.366 : 0.354, 0.36, coat === 'cardigan' ? 0.238 : 0.226, '#3a2a20', 0, 0.28, 0.006);
  if (acc.includes('apron')) T(0.3, 0.42, 0.04, '#e8e4d8', 0, 0.18, 0.11 + 0.08 * B.belly);
  if (acc.includes('robe') || acc.includes('cape')) T(0.41, 0.545, 0.06, acc.includes('robe') ? '#1a1a1e' : (L.top === '#7a3a9a' ? '#c83a8a' : '#2a2a3a'), 0, 0.215, -0.12);
  if (acc.includes('belt') && legs !== 'dress' && legs !== 'swing') { T(0.352, 0.045, 0.212, '#2a2018', 0, 0.04, 0); m.boxc(0.05, 0.04, 0.012, '#c8a050', 0, 0.04, fr + 0.012); }
  if (acc.includes('tie')) m.boxc(0.045, 0.28, 0.012, L.tieCol || '#8a2a2a', 0, 0.34, collarFront ? collarFront + 0.008 : fr + (coat ? 0.022 : 0.008));
  if (acc.includes('backpack')) {
    const pc = L.packCol || '#5a6a3a';
    m.boxc(0.26 * sw, 0.32, 0.12, pc, 0, 0.3, -fr - 0.075); m.boxc(0.24 * sw, 0.09, 0.13, tint(pc, 0.8), 0, 0.42, -fr - 0.075);
    m.boxc(0.16 * sw, 0.1, 0.03, tint(pc, 0.88), 0, 0.2, -fr - 0.145); // front pocket
    m.boxc(0.03, 0.12, 0.012, tint(pc, 0.55), 0, 0.38, -fr - 0.1465); m.boxc(0.04, 0.03, 0.012, '#c8a050', 0, 0.33, -fr - 0.1505); // buckle strap
    // shoulder straps down the front, just proud of whatever's outermost there
    const F = Math.max(coat === 'jacket' || coat === 'blazer' || coat === 'longcoat' ? 0.11 * sd + 0.014 : 0, coat === 'hoodie' ? 0.11 * sd : 0, coat === 'gilet' || coat === 'cardigan' ? 0.119 * sd : 0, coat === 'hiviz' ? 0.112 * sd : 0,
      acc.includes('waistcoat') && (!coat || coat === 'cardigan' || coat === 'poncho') ? 0.125 * sd : 0, L.pattern === 'stripes' ? 0.103 * sd : 0.1 * sd);
    if (coat !== 'poncho') for (const s of [-1, 1]) m.boxc(0.04, 0.212, 0.01, tint(pc, 0.7), s * 0.08 * sw, 0.406, F + 0.0115);
  }
  if (acc.includes('letters') && acc.includes('backpack')) { // post poking out of the top of the pack
    m.boxc(0.12, 0.08, 0.012, '#f0ece0', 0.03, 0.49, -fr - 0.06, 0, 0, 0.15); m.boxc(0.1, 0.07, 0.012, '#e8d8b0', -0.04, 0.485, -fr - 0.085, 0, 0, -0.2);
  }
  if (acc.includes('postbadge')) { // the Pigeon Post's badge: a red patch with a white envelope, on the chest
    const bz = (coat === 'hiviz' ? 0.109 : coat ? 0.11 : 0.1) * sd;
    m.boxc(0.06, 0.045, 0.01, '#c83a2a', 0, 0.4, bz + 0.005); m.boxc(0.034, 0.022, 0.01, '#f0ece0', 0, 0.4, bz + 0.008);
  }
  if (acc.includes('satchel')) { T(0.05, 0.5, 0.232, '#7a5a3a', 0.12, 0.3, 0, 0, 0, 0.6); T(0.08, 0.18, 0.25, '#7a5a3a', -0.19, 0.085, 0); }
  if (acc.includes('scarf')) T(0.3, 0.07, 0.27, L.scarfCol || '#c84a3a', 0, 0.5, 0);
  if (acc.includes('necklace')) { // worn over whatever's outermost at the collar
    const out = coat === 'cardigan' || acc.includes('waistcoat') && !coat ? 0.125 : coat === 'gilet' ? 0.12 : coat && coat !== 'poncho' ? 0.125 : 0.1;
    m.boxc(0.1, 0.025, 0.014, '#d8b040', 0, 0.47, Math.max(out * sd + 0.01, collarFront + 0.009));
  }
  // neck & head (a heavy build gets a thicker neck and a jowl)
  m.boxc(0.1 * Math.sqrt(sw), 0.08, 0.1 * Math.sqrt(sd), skin, 0, 0.53, 0);
  m.boxc(0.2, 0.22, 0.2, skin, 0, 0.67, 0.01);
  if (B.belly > 0.6) m.boxc(0.216, 0.07, 0.2, skin, 0, 0.6, 0.016);
  face(m, L, skin, acc);
  const H =(w, h, d, x, y, z, c = hair) => m.boxc(w, h, d, c, x, y, z);
  // hair sits a few mm proud of the head on every side it covers, so no face of it lies flush with the skin
  const cap = () => H(0.216, 0.07, 0.218, 0, 0.79, 0.003), back = (h = 0.1) => H(0.21, h, 0.04, 0, 0.778 - h / 2, -0.1);
  switch (L.style) {
    case 'bald': H(0.21, 0.06, 0.16, 0, 0.66, -0.04); break;
    case 'bun': cap(); back(); H(0.1, 0.1, 0.1, 0, 0.82, -0.1); break;
    case 'long': cap(); H(0.22, 0.3, 0.06, 0, 0.623, -0.109); break;
    case 'braids': { const bz = -(sd > 1.05 ? 0.1 * sd + 0.026 : 0.094); cap(); H(0.04, 0.34, 0.04, 0.09, 0.56, bz); H(0.04, 0.34, 0.04, -0.09, 0.56, bz); break; } // hung clear of a broad back
    case 'afro': m.blob(0.17, hair, 0, 0.8, -0.02, 1, 0.8, 1); break;
    case 'puffs': cap(); m.blob(0.08, hair, 0.12, 0.82, 0); m.blob(0.08, hair, -0.12, 0.82, 0); break;
    case 'curly': m.blob(0.14, hair, 0, 0.79, 0, 1.1, 0.6, 1.1); break;
    case 'wild': m.blob(0.16, hair, 0, 0.8, -0.02, 1.2, 0.7, 1.1); break;
    case 'messy': H(0.24, 0.08, 0.23, 0, 0.79, 0); H(0.06, 0.05, 0.06, 0.06, 0.84, 0.04); back(); break;
    case 'ponytail': cap(); back(); H(0.06, 0.06, 0.06, 0, 0.74, -0.13, L.tieCol || '#c84a3a'); H(0.065, 0.24, 0.065, 0, 0.6, -0.14); break;
    case 'pigtails': cap(); back(); H(0.06, 0.2, 0.06, 0.13, 0.665, -0.05); H(0.06, 0.2, 0.06, -0.13, 0.665, -0.05); break;
    case 'bob': cap(); H(0.04, 0.17, 0.19, 0.115, 0.7, -0.005); H(0.04, 0.17, 0.19, -0.115, 0.7, -0.005); H(0.23, 0.17, 0.04, 0, 0.693, -0.105); H(0.21, 0.04, 0.03, 0, 0.757, 0.105); break;
    case 'mohawk': H(0.21, 0.02, 0.18, 0, 0.785, -0.01, tint(skin, 0.85)); H(0.05, 0.13, 0.22, 0, 0.85, -0.01); break;
    case 'locs': cap(); for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; H(0.045, 0.28 + (i % 2) * 0.05, 0.045, Math.sin(a) * 0.116, 0.62, -Math.cos(a) * 0.12 - 0.018 - Math.max(0, 0.1 * sd - 0.095)); /* pushed back clear of a broad back */ } break;
    case 'topknot': cap(); back(); m.blob(0.06, hair, 0, 0.87, -0.01); break;
    case 'buzz': H(0.206, 0.03, 0.206, 0, 0.785, 0.005); H(0.214, 0.1, 0.03, 0, 0.73, -0.095); break;
    case 'fringe': cap(); back(); H(0.21, 0.05, 0.03, 0, 0.747, 0.105); break;
    case 'mullet': cap(); H(0.212, 0.26, 0.05, 0, 0.64, -0.105); break;
    case 'quiff': cap(); back(); H(0.16, 0.08, 0.1, 0, 0.84, 0.06); break;
    case 'sidepart': cap(); back(); H(0.13, 0.04, 0.21, -0.04, 0.835, 0.005); H(0.03, 0.1, 0.12, -0.11, 0.73, 0.02); break;
    case 'balding': H(0.21, 0.08, 0.04, 0, 0.7, -0.1); H(0.03, 0.07, 0.16, 0.106, 0.7, -0.02); H(0.03, 0.07, 0.16, -0.106, 0.7, -0.02); break;
    case 'spiky': cap(); back(); for (let i = 0; i < 5; i++) H(0.05, 0.08, 0.05, -0.08 + i * 0.04, 0.85 + (i % 2) * 0.02, (i % 2 ? -0.04 : 0.04)); break;
    case 'slick': H(0.214, 0.05, 0.22, 0, 0.792, -0.004); H(0.18, 0.035, 0.06, 0, 0.82, 0.05); back(0.08); break; // brilliantine, combed back with a low wave in front
    case 'victory': cap(); back(0.16); for (const s of [-1, 1]) m.add(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8), hair, s * 0.06, 0.835, 0.04, Math.PI / 2, 0, 0); // two rolls over the brow
      H(0.22, 0.09, 0.07, 0, 0.62, -0.1); break; // curls at the nape
    default: cap(); back();
  }
  // facial hair: grey hair gets a lighter beard
  const fh = hair === '#c8c8c0' || hair === '#9a9a98' ? '#d8d8d0' : hair;
  if (acc.includes('beard')) m.boxc(0.18, 0.1, 0.06, fh, 0, 0.6, 0.09);
  if (acc.includes('moustache')) m.boxc(0.11, 0.03, 0.02, fh, 0, 0.625, 0.115);
  if (acc.includes('goatee')) { m.boxc(0.06, 0.06, 0.03, fh, 0, 0.58, 0.105); m.boxc(0.09, 0.025, 0.02, fh, 0, 0.628, 0.113); }
  if (acc.includes('stubble')) m.boxc(0.208, 0.08, 0.04, tint(skin, 0.72), 0, 0.603, 0.1);
  if (acc.includes('sideburns')) { H(0.02, 0.09, 0.05, 0.1, 0.7, 0.03, fh); H(0.02, 0.09, 0.05, -0.1, 0.7, 0.03, fh); }
  if (acc.includes('earrings')) { m.boxc(0.02, 0.035, 0.02, '#e8c040', 0.112, 0.63, 0.002); m.boxc(0.02, 0.035, 0.02, '#e8c040', -0.112, 0.63, 0.002); }
  if (acc.includes('pearls')) for (let i = 0; i < 9; i++) { const a = -1.1 + i * 0.275; m.blob(0.012, '#f6f0e4', Math.sin(a) * 0.075, 0.5 - Math.cos(a) * 0.035 + 0.035, 0.07 + Math.cos(a) * 0.035); }
  if (acc.includes('flower')) { const fc = L.flowerCol || '#e8405a'; for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; m.blob(0.022, fc, 0.11 + Math.cos(a) * 0.02, 0.76 + Math.sin(a) * 0.02, -0.02); } m.blob(0.013, '#f2d77a', 0.122, 0.76, -0.02); }
  if (acc.includes('catseye')) { for (const s of [-1, 1]) { m.boxc(0.07, 0.04, 0.012, L.frameCol || '#3a2418', s * 0.05, 0.692, 0.124, 0, 0, s * -0.15); m.boxc(0.05, 0.026, 0.008, '#2f5f66', s * 0.05, 0.69, 0.129, 0, 0, s * -0.15); } m.boxc(0.008, 0.008, 0.11, L.frameCol || '#3a2418', 0.106, 0.7, 0.07); m.boxc(0.008, 0.008, 0.11, L.frameCol || '#3a2418', -0.106, 0.7, 0.07); }
  if (acc.includes('cigar')) { m.boxc(0.022, 0.022, 0.13, '#6a4630', 0.035, 0.612, 0.17, 0, 0.2, 0); m.boxc(0.024, 0.024, 0.014, '#e8603a', 0.048, 0.612, 0.235, 0, 0.2, 0); m.boxc(0.026, 0.026, 0.012, '#c8a050', 0.03, 0.612, 0.145, 0, 0.2, 0); }
  if (acc.includes('pocketsquare')) m.boxc(0.05, 0.03, 0.012, L.squareCol || '#c8323a', 0.1 * sw, 0.405, 0.11 * sd + 0.014);
  if (acc.includes('eyepatch')) m.boxc(0.06, 0.06, 0.02, '#141414', 0.05, 0.69, 0.125);
  if (acc.includes('goggles')) { m.boxc(0.18, 0.04, 0.02, '#8ab0c0', 0, 0.69, 0.12); m.boxc(0.224, 0.02, 0.212, '#3a3028', 0, 0.692, 0.006); }
  else if (acc.includes('glasses')) { // wire frames round each eye, a bridge and the arms back to the ears
    const fc = L.frameCol || '#2a2a2a';
    for (const s of [-1, 1]) {
      // the rims' corners overlap, so the uprights are a shade thinner and shorter: no two faces share a plane
      m.boxc(0.06, 0.008, 0.008, fc, s * 0.052, 0.71, 0.1235); m.boxc(0.06, 0.008, 0.008, fc, s * 0.052, 0.669, 0.1235);
      m.boxc(0.008, 0.045, 0.0044, fc, s * 0.024, 0.6895, 0.1235); m.boxc(0.008, 0.045, 0.0044, fc, s * 0.08, 0.6895, 0.1235);
      m.boxc(0.008, 0.008, 0.117, fc, s * 0.104, 0.7, 0.0665);
    }
    m.boxc(0.044, 0.008, 0.008, fc, 0, 0.703, 0.1235);
  }
  if (acc.includes('mask')) { m.boxc(0.21, 0.07, 0.03, '#1a1a1e', 0, 0.69, 0.11); for (const s of [-1, 1]) { m.boxc(0.04, 0.026, 0.008, '#ece8e0', s * 0.05, 0.69, 0.1295); m.boxc(0.016, 0.02, 0.008, '#1a1410', s * 0.044, 0.69, 0.134); } } // eye holes
  const hat = L.hat, hc = L.hatCol;
  if (hat === 'postcap') { m.boxc(0.236, 0.09, 0.236, '#2a3a5a', 0, 0.82, 0); m.boxc(0.2, 0.02, 0.1, '#1a2a4a', 0, 0.78, 0.13); m.boxc(0.04, 0.03, 0.01, '#d8b040', 0, 0.82, 0.121); m.boxc(0.242, 0.016, 0.242, '#c83a2a', 0, 0.79, 0); }
  else if (hat === 'flat') { m.boxc(0.236, 0.06, 0.244, hc || '#5a4a3a', 0, 0.81, 0.01); m.boxc(0.2, 0.02, 0.08, tint(hc || '#5a4a3a', 0.8), 0, 0.794, 0.14); }
  else if (hat === 'beanie') { m.boxc(0.234, 0.12, 0.234, hc || '#c84a3a', 0, 0.83, 0); m.boxc(0.248, 0.04, 0.248, tint(hc || '#c84a3a', 0.8), 0, 0.78, 0); m.boxc(0.07, 0.06, 0.07, tint(hc || '#c84a3a', 1.2), 0, 0.905, 0, 0, 0.6, 0); }
  else if (hat === 'cap') { m.boxc(0.234, 0.08, 0.234, hc || '#3a5a8a', 0, 0.81, 0); m.boxc(0.17, 0.02, 0.12, tint(hc || '#3a5a8a', 0.8), 0, 0.777, 0.15); m.boxc(0.03, 0.02, 0.03, tint(hc || '#3a5a8a', 0.8), 0, 0.856, 0); m.boxc(0.07, 0.04, 0.01, '#e8e4d8', 0, 0.81, 0.121); }
  else if (hat === 'patrol') { const c = hc || '#56603a'; m.boxc(0.236, 0.1, 0.236, c, 0, 0.83, 0); m.boxc(0.17, 0.02, 0.08, tint(c, 0.8), 0, 0.78, 0.14, -0.3, 0, 0); }
  else if (hat === 'garrison') { const c = hc || '#a8946a'; m.boxc(0.13, 0.06, 0.25, c, 0, 0.86, 0, 0, 0, -0.14); }
  else if (hat === 'bucket') { m.cylc(0.11, 0.14, 0.1, hc || '#8a8a5a', 0, 0.83, 0, 8); m.cylc(0.19, 0.19, 0.015, hc || '#8a8a5a', 0, 0.78, 0, 8); }
  else if (hat === 'beret') m.cylc(0.14, 0.12, 0.05, hc || '#2a2a3a', 0.02, 0.82, 0, 10, 0, 0, -0.2);
  else if (hat === 'bandana') { m.boxc(0.23, 0.06, 0.23, hc || '#c83a2a', 0, 0.78, 0); m.boxc(0.06, 0.08, 0.04, hc || '#c83a2a', 0, 0.74, -0.13); }
  else if (hat === 'tophat') { m.cylc(0.1, 0.1, 0.22, hc || '#1a1a1a', 0, 0.9, 0, 8); m.cylc(0.17, 0.17, 0.015, hc || '#1a1a1a', 0, 0.79, 0, 8); m.cylc(0.105, 0.105, 0.03, '#8a2a2a', 0, 0.82, 0, 8); }
  else if (hat === 'helmet') { // a cycle helmet: shell, raised ridge with vents, a little peak and the chin straps
    const c = hc || '#3aa8a0';
    m.boxc(0.236, 0.09, 0.25, c, 0, 0.82, -0.005); m.boxc(0.176, 0.03, 0.22, c, 0, 0.875, -0.01);
    for (const s of [-1, 1]) { m.boxc(0.03, 0.012, 0.2, '#1a1a1e', s * 0.05, 0.886, -0.01); m.boxc(0.008, 0.11, 0.008, '#1a1a1e', s * 0.106, 0.725, 0.06); }
    m.boxc(0.2, 0.015, 0.05, '#1a1a1e', 0, 0.79, 0.14);
  }
  else if (hat === 'straw') { m.cylc(0.24, 0.24, 0.02, '#d8c070', 0, 0.8, 0, 8); m.cylc(0.11, 0.12, 0.1, '#e8d080', 0, 0.85, 0, 8); m.cylc(0.123, 0.123, 0.025, hc || '#a83a2a', 0, 0.8275, 0, 8); }
  else if (hat === 'crown' || hat === 'crownmag') { const c = hat === 'crown' ? '#e8c040' : '#c8c8d0'; m.cylc(0.11, 0.11, 0.09, c, 0, 0.84, 0, 6); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; m.boxc(0.03, 0.06, 0.03, c, Math.cos(a) * 0.104, 0.9, Math.sin(a) * 0.104); } }
  else if (hat === 'hardhat') { m.blob(0.13, hc || '#e8c020', 0, 0.8, 0, 1, 0.55, 1); m.cylc(0.15, 0.15, 0.02, hc || '#e8c020', 0, 0.79, 0.02, 8); }
  else if (hat === 'wimple' || hat === 'hood' || hat === 'headscarf') { const c = hc || (hat === 'wimple' ? '#f0ece0' : hat === 'hood' ? '#3a4a8a' : '#c86a2a'); m.boxc(0.25, 0.12, 0.25, c, 0, 0.8, -0.003); m.boxc(0.25, 0.22, 0.06, c, 0, 0.618, -0.113); }
  else if (hat === 'tudor') { m.cylc(0.17, 0.17, 0.03, '#1e2430', 0, 0.8, 0, 8); m.cylc(0.12, 0.13, 0.06, '#1e2430', 0, 0.84, 0, 8); }
  else if (hat === 'beekeeper') { m.cylc(0.2, 0.2, 0.02, '#e8e4d8', 0, 0.82, 0, 8); m.cylc(0.11, 0.12, 0.1, '#e8e4d8', 0, 0.87, 0, 8); m.boxc(0.26, 0.21, 0.26, '#6a6a6a', 0, 0.684, 0); }
  else if (hat === 'pith') { m.blob(0.13, '#e8d8b0', 0, 0.81, 0, 1, 0.6, 1); m.cylc(0.18, 0.18, 0.02, '#d8c8a0', 0, 0.79, 0, 8); }
  else if (hat === 'bowler') { m.blob(0.12, '#1a1a1a', 0, 0.82, 0, 1, 0.7, 1); m.cylc(0.16, 0.16, 0.02, '#1a1a1a', 0, 0.79, 0, 8); }
  else if (hat === 'bearskin') m.boxc(0.232, 0.3, 0.232, '#3a7a3a', 0, 0.92, 0);
  // the loners' headgear
  else if (hat === 'tricorn') { m.cylc(0.16, 0.18, 0.06, '#1a1a1e', 0, 0.82, 0, 3); m.boxc(0.056, 0.03, 0.056, '#e8e4dc', 0, 0.86, 0.12); }
  else if (hat === 'bicorne') { m.boxc(0.36, 0.12, 0.08, '#1a1a1e', 0, 0.86, 0); m.boxc(0.05, 0.05, 0.02, '#c8302a', 0.06, 0.88, 0.05); }
  else if (hat === 'wig') { m.boxc(0.25, 0.1, 0.25, '#ece8e0', 0, 0.824, 0); m.boxc(0.08, 0.2, 0.08, '#ece8e0', 0.12, 0.665, -0.02); m.boxc(0.08, 0.2, 0.08, '#ece8e0', -0.12, 0.665, -0.02); m.boxc(0.2, 0.14, 0.06, '#ece8e0', 0, 0.64, -0.12); }
  else if (hat === 'aero') { m.blob(0.13, '#e8302a', 0, 0.8, -0.02, 1, 0.6, 1.4); m.boxc(0.2, 0.04, 0.02, '#1a1a1e', 0, 0.74, 0.12); }
  else if (hat === 'peaked') { m.cylc(0.13, 0.12, 0.07, '#f0ece0', 0, 0.83, 0, 8); m.boxc(0.18, 0.02, 0.08, '#1a1a1e', 0, 0.795, 0.12); m.boxc(0.236, 0.02, 0.236, '#1a1a2a', 0, 0.8, 0); }
  else if (hat === 'toque') { m.cylc(0.11, 0.1, 0.18, '#f4f2ec', 0, 0.88, 0, 8); m.blob(0.13, '#f4f2ec', 0, 0.99, 0, 1, 0.6, 1); }
  else if (hat === 'flying') { m.blob(0.13, '#6a4a2a', 0, 0.79, 0, 1, 0.75, 1); m.boxc(0.24, 0.05, 0.05, '#3a4a5a', 0, 0.82, 0.1); m.boxc(0.06, 0.06, 0.02, '#a8c8d8', 0.06, 0.82, 0.13); m.boxc(0.06, 0.06, 0.02, '#a8c8d8', -0.06, 0.82, 0.13); }
  else if (hat === 'bandage') { m.boxc(0.25, 0.25, 0.25, '#d8d0b8', 0, 0.7, 0); m.boxc(0.2, 0.03, 0.02, '#1a1a1a', 0, 0.71, 0.13); }
  else if (hat === 'railway') { m.cylc(0.13, 0.12, 0.07, '#1a2a4a', 0, 0.83, 0, 8); m.boxc(0.18, 0.02, 0.08, '#1a1a1e', 0, 0.8, 0.12); m.boxc(0.05, 0.03, 0.02, '#e8c040', 0, 0.84, 0.13); }
  else if (hat === 'fedora' || hat === 'panama') { // a pinched crown, a ribbon band and a brim snapped down at the front
    const c = hc || (hat === 'panama' ? '#e8d9a8' : '#8a6a44'), band = L.bandCol || (hat === 'panama' ? '#3a2418' : tint(c, 0.6));
    m.cylc(0.11, 0.125, 0.11, c, 0, 0.855, 0, 10); m.boxc(0.03, 0.03, 0.22, tint(c, 0.86), 0, 0.912, 0); // the crease along the crown
    m.cylc(0.127, 0.127, 0.03, band, 0, 0.815, 0, 10);
    m.cylc(0.2, 0.2, 0.014, c, 0, 0.797, 0, 12); m.boxc(0.2, 0.014, 0.07, c, 0, 0.792, 0.17, -0.18, 0, 0);
  }
  else if (hat === 'sunhat') { const c = hc || '#f1dcae'; m.cylc(0.3, 0.3, 0.014, c, 0, 0.8, 0, 16, 0.12, 0, 0); m.cylc(0.11, 0.125, 0.09, c, 0, 0.845, -0.01, 12); m.cylc(0.127, 0.127, 0.03, L.bandCol || '#c8323a', 0, 0.82, -0.01, 12); }
  else if (hat === 'pillbox') { m.cylc(0.08, 0.08, 0.06, hc || '#c8323a', 0.04, 0.835, 0.02, 12, 0, 0, -0.2); }
  // (a handbag hangs from the forearm: see makePerson)
  if (acc.includes('leek')) { m.boxc(0.04, 0.4, 0.04, '#e8e8d8', 0.26 * sw, 0.2, 0.12); m.boxc(0.08, 0.2, 0.046, '#5a8a2a', 0.26 * sw, 0.48, 0.12); }
  if (acc.includes('binoculars')) m.boxc(0.12, 0.06, 0.06, '#2a2a2a', 0, 0.425, fr + 0.034 + 0.08 * B.belly);
  const g = m.geo();
  geoCache.set(key, g);
  return g;
}
// the Curators: museum robots on the same rig. robot: 'unit' (humanoid), 'guide' (screen face), 'duster' (little
// cleaning bot), 'arm' (big conservation arm); top = shell colour, eye = lamp colour; ivy and moss on the old ones
function robotTorso(m, L) {
  const sh = L.top || '#8a9aa0', dk = '#3a4044', eye = L.eye || '#4ac0d0', brass = '#c8a050', moss = '#4d7438';
  if (L.robot === 'duster') {
    m.cylc(0.2, 0.24, 0.32, sh, 0, 0.18, 0, 10); m.blob(0.2, sh, 0, 0.36, 0, 1, 0.6, 1);
    m.boxc(0.22, 0.06, 0.04, dk, 0, 0.38, 0.17); m.boxc(0.05, 0.04, 0.02, eye, 0.05, 0.38, 0.19); m.boxc(0.05, 0.04, 0.02, eye, -0.05, 0.38, 0.19);
    m.cylc(0.26, 0.26, 0.05, '#c8b060', 0, 0.02, 0, 10); m.boxc(0.02, 0.18, 0.02, dk, 0, 0.55, 0); m.blob(0.03, eye, 0, 0.65, 0);
    m.cylc(0.245, 0.245, 0.03, dk, 0, 0.1, 0, 10); // bumper
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; m.boxc(0.05, 0.05, 0.03, '#e8d8a0', Math.sin(a) * 0.25, -0.012, Math.cos(a) * 0.25, 0, a, 0); } // the brush skirt
    m.boxc(0.08, 0.012, 0.012, dk, 0, 0.62, 0); // the sensor's crosspiece
    m.blob(0.05, moss, 0.12, 0.3, -0.12); return;
  }
  if (L.robot === 'arm') {
    m.boxc(0.52, 0.5, 0.32, sh, 0, 0.25, 0); m.boxc(0.6, 0.12, 0.36, brass, 0, 0.48, 0);
    m.boxc(0.3, 0.2, 0.26, dk, 0, 0.66, 0.02); m.boxc(0.22, 0.05, 0.02, eye, 0, 0.68, 0.16);
    m.boxc(0.02, 0.2, 0.02, dk, 0.1, 0.86, 0); m.blob(0.025, '#e84a3a', 0.1, 0.97, 0);
    for (let i = 0; i < 5; i++) m.boxc(0.04, 0.12, 0.012, dk, -0.22 + i * 0.11, 0.48, 0.187, 0, 0, 0.6); // hazard stripes
    for (const [x, y] of [[0.22, 0.05], [-0.22, 0.05], [0.22, 0.38], [-0.22, 0.38]]) m.boxc(0.022, 0.022, 0.01, dk, x, y, 0.164); // rivets
    m.boxc(0.06, 0.06, 0.03, '#1a2a30', 0.1, 0.62, 0.15); m.boxc(0.03, 0.03, 0.01, eye, 0.1, 0.62, 0.167); // inspection camera
    m.blob(0.08, moss, -0.2, 0.52, -0.1, 1.4, 0.5, 1); m.boxc(0.04, 0.4, 0.02, '#3f5e2e', 0.22, 0.25, -0.176); return;
  }
  if (L.robot === 'guide') {
    m.cylc(0.17, 0.2, 0.5, sh, 0, 0.25, 0, 8); m.boxc(0.07, 0.1, 0.07, dk, 0, 0.55, 0);
    m.boxc(0.28, 0.22, 0.08, dk, 0, 0.7, 0); m.boxc(0.24, 0.18, 0.02, '#1a2a30', 0, 0.7, 0.045);
    m.boxc(0.04, 0.04, 0.02, eye, 0.06, 0.73, 0.06); m.boxc(0.04, 0.04, 0.02, eye, -0.06, 0.73, 0.06); m.boxc(0.1, 0.02, 0.02, eye, 0, 0.66, 0.06);
    m.boxc(0.3, 0.08, 0.22, eye, 0, 0.42, 0); m.boxc(0.12, 0.06, 0.02, '#f0ece0', 0, 0.42, 0.115);
    for (const y of [0.12, 0.16, 0.2]) m.boxc(0.14, 0.012, 0.02, dk, 0, y, 0.185); // speaker grille
    for (const s of [-1, 1]) m.boxc(0.03, 0.12, 0.06, dk, s * 0.155, 0.7, 0); // screen hinges
    return;
  }
  // 'unit': a humanoid service robot with a rounded visor head
  m.boxc(0.34, 0.48, 0.22, sh, 0, 0.25, 0); m.boxc(0.36, 0.08, 0.24, brass, 0, 0.47, 0);
  m.cylc(0.08, 0.08, 0.06, eye, 0, 0.3, 0.1, 8);
  m.boxc(0.08, 0.08, 0.08, dk, 0, 0.55, 0); m.blob(0.13, sh, 0, 0.68, 0, 1, 0.95, 1);
  m.boxc(0.22, 0.06, 0.06, '#1a2a30', 0, 0.69, 0.1); m.boxc(0.16, 0.03, 0.02, eye, 0, 0.69, 0.13);
  for (const y of [0.16, 0.38]) m.boxc(0.3, 0.01, 0.01, dk, 0, y, 0.112);          // panel seams
  for (const y of [0.2, 0.25, 0.3]) m.boxc(0.2, 0.015, 0.012, dk, 0, y, -0.114);   // vent on the back
  for (const s of [-1, 1]) { m.boxc(0.1, 0.07, 0.15, dk, s * 0.2, 0.46, 0); m.cylc(0.045, 0.045, 0.03, dk, s * 0.135, 0.68, 0, 8, 0, 0, Math.PI / 2); } // shoulder caps, ear discs
  if ((L.acc || []).includes('ivy')) { m.boxc(0.04, 0.3, 0.02, '#3f5e2e', 0.12, 0.3, 0.115); m.blob(0.05, moss, 0.1, 0.78, -0.04); }
  if ((L.acc || []).includes('sash')) m.boxc(0.05, 0.52, 0.24, brass, 0.0, 0.25, 0.005, 0, 0, 0.6);
}
// a limb hanging from its pivot: o = { len, w, c, lo (lower colour), split (share of len in c), wide, foot, boots, hand },
// in two halves hinged at JOINT × len: part 'upper' hangs from the hip / shoulder, part 'lower' is built about the
// knee / elbow (its own origin) and carries the foot or hand. The lower half's top is a little block slightly narrower
// than the limb that sits up inside the upper half, so the joint stays closed when it bends.
export const JOINT = 0.5;
// how much of a woman's thigh is drawn under her skirt: none under one to the knee or longer; under a short one only the
// bit below its hem (from a little up under it), so the thigh never shows through the cloth and the bare bit still does
const thighOf = (hem) => (hem == null ? {} : hem >= SKIRT_KNEE - 0.03 ? { noThigh: true } : { thighFrom: Math.max(0.05, hem - 0.07) });
function limbGeo(o, part = 'upper') {
  const key = 'l' + part + JSON.stringify(o);
  if (geoCache.has(key)) return geoCache.get(key);
  if (o.r) { const g = sculptLimb(o, part); geoCache.set(key, g); return g; }
  const m = new MB(), { len, w, c } = o, J = len * JOINT, up = part === 'upper';
  const y0 = up ? 0 : -J, y1 = up ? -J : -9, off = up ? 0 : J;
  // a box spanning limb heights [top, bot] (top > bot), clipped to this half
  const seg = (top, bot, wx, col) => { const t = Math.min(top, y0), b = Math.max(bot, y1); if (t - b > 1e-4) m.boxc(wx, t - b, wx, col, 0, (t + b) / 2 + off, 0); };
  // a detail centred at height y goes on whichever half holds it
  const box = (wx, h, wz, col, x, y, z) => { if (up ? y > -J : y <= -J) m.boxc(wx, h, wz, col, x, y + off, z); };
  let jointW = w, jointC = c;
  if (o.lo && o.split < 1) {
    const a = len * o.split, wd = w * (o.wide || 1); seg(0, -a, wd, c); seg(-a, -len, w * 0.88, o.lo);
    if (o.cuff) box(wd * 1.08, 0.03, wd * 1.08, tint(c, 0.82), 0, -a + 0.018, 0); // hem of a short sleeve / shorts
    if (a < J) { jointW = w * 0.88; jointC = o.lo; } else { jointW = wd; }
  } else {
    seg(0, -len, w, c);
    if (o.cuff) box(w * 1.06, 0.035, w * 1.06, tint(c, 0.82), 0, -len + 0.0205, 0); // cuff / turn-up
  }
  if (!up) m.boxc(jointW * 0.965, jointW * 0.5, jointW * 0.965, jointC, 0, jointW * 0.25, 0); // the joint block, up inside the upper half
  if (o.knee) box(w * 1.06, 0.07, w * 0.4, o.knee, 0, -len * 0.5 - 0.001, w * 0.36); // a patch, or a robot's knee plate
  if (o.foot) {
    // the heel sits a fixed 2 cm behind the leg (so it never lines up with a cuff or a boot), the toe 0.9 w ahead of the shin
    const fb = -0.5 * w - 0.02, ff = 0.04 + 0.9 * w;
    box(w * 1.1, 0.07, ff - fb, o.foot, 0, -len, (ff + fb) / 2);
    box(w * 1.18, 0.024, ff - fb + 0.009, o.sole || '#1c1814', 0, -len - 0.026, (ff + fb) / 2 + 0.0005); // sole
    box(w * 0.5, 0.012, w * 0.5, tint(o.foot, 1.35), 0, -len + 0.035, 0.04 + w * 0.5); // laces / strap across the instep
    if (o.toe) { box(w * 1.13, 0.074, 0.06, o.toe, 0, -len, ff - 0.028); box(w * 1.13, 0.074, 0.05, o.toe, 0, -len, fb + 0.026); } // two-tone: toe cap and heel counter
    if (o.boots) box(w * 1.16, o.boots, w * 1.16, o.foot, 0, -len + o.boots / 2, 0);
  }
  if (o.hand) { box(w * 0.95, 0.08, w * 0.95, o.hand, 0, -len - 0.035, 0); box(w * 0.36, 0.05, w * 0.32, o.hand, 0, -len - 0.029, w * 0.52); } // hand and thumb
  const g = m.geo(); geoCache.set(key, g); return g;
}
// a boxy figure's handbag, in the same two parts as sculptBag's
function boxyBag(L, aw, part) {
  const m = new MB(), bc = L.bagCol || '#3a2418', sc = tint(bc, 1.4), r = aw * 0.5 + 0.02;
  if (part === 'strap') { m.boxc(0.012, 0.012, 2 * r, sc, r, -0.06, 0); m.boxc(0.012, 0.012, 2 * r, sc, -r, -0.06, 0); m.boxc(2 * r, 0.012, 0.012, sc, 0, -0.06, r); m.boxc(2 * r, 0.012, 0.012, sc, 0, -0.06, -r); }
  else { m.boxc(0.05, 0.1, 0.15, bc, 0.032, -0.145, 0); for (const z of [-0.045, 0.045]) m.boxc(0.01, 0.1, 0.01, sc, 0.016, -0.05, z); }
  return m.geo();
}
// updateMatrixWorld for a pivot that should hang plumb (in its person's frame) whatever its parent limb is doing
const _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion(), _pv = new THREE.Vector3(), _ps = new THREE.Vector3();
function plumbUpdate(root) {
  return function (force) {
    if (this.parent) { this.parent.matrixWorld.decompose(_pv, _pq, _ps); root.matrixWorld.decompose(_pv, _rq, _ps); this.quaternion.copy(_pq.invert().multiply(_rq)); }
    THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
  };
}
const JOINTS = { legL: 'kneeL', legR: 'kneeR', armL: 'elbowL', armR: 'elbowR' };
// straighten every knee and elbow (call before posing the upper limbs on their own)
export function resetJoints(R) { for (const k of ['kneeL', 'kneeR', 'elbowL', 'elbowR', 'ankleL', 'ankleR']) if (R[k]) R[k].rotation.set(0, 0, 0); }
// ---------------------------------------------------------------- hands
export const HAND_POSE_INDEX = Object.fromEntries(HAND_POSE_IDS.map((id, i) => [id, i]));
// set a hand's shape: a pose name, or { pose: weight, ... } to blend (the weights of the named poses; what's left over
// is the open hand). w < 1 blends the pose in over what the hand is doing already.
export function handShape(R, side, pose, w = 1) {
  const h = R && R['hand' + side]; if (!h) return;
  const inf = h.userData.mesh.morphTargetInfluences; if (!inf) return;
  if (w < 1) for (let i = 0; i < inf.length; i++) inf[i] *= 1 - w; else inf.fill(0);
  if (typeof pose === 'string') { const i = HAND_POSE_INDEX[pose]; if (i !== undefined) inf[i] += w; }
  else for (const [k, v] of Object.entries(pose)) { const i = HAND_POSE_INDEX[k]; if (i !== undefined) inf[i] += v * w; }
}
// bend the wrist: flex towards the palm (− back), dev towards the thumb (− towards the little finger)
export function handFlex(R, side, flex = 0, dev = 0) { const h = R && R['hand' + side]; if (!h) return; h.rotation.set(-dev, 0, -h.userData.side * flex); }
// where a held thing sits in the hand's own frame, for the hand's current shape (HAND_GRIP blended by the weights)
export function gripPoint(R, side, out) {
  const h = R['hand' + side], inf = h.userData.mesh.morphTargetInfluences, s = h.userData.scale, k = h.userData.side;
  let a = 0, b = 0, c = 0, tot = 0;
  HAND_POSE_IDS.forEach((id, i) => { const w = inf[i]; if (w > 0) { const g = HAND_GRIP[id]; a += g[0] * w; b += g[1] * w; c += g[2] * w; tot += w; } });
  const o = HAND_GRIP.open, r = Math.max(0, 1 - tot); a += o[0] * r; b += o[1] * r; c += o[2] * r;
  const n = 1 / Math.hypot(1, 0.12); // the palm faces [-side, 0, 0.12]; along the fingers is −y, the thumb +z
  return out.set(k * (0.12 * b - c) * n * s, -a * s, (b + 0.12 * c) * n * s);
}

// ---------------------------------------------------------------- a skirt that rides the legs
// The skirt is a skinned mesh of its own on the torso (rigparts.js skinSkirt), on five bones: the torso, and a thigh and a
// shin a side. Those leg bones are worked out afresh every frame from wherever the legs are — however a clip, the gait,
// the seating or the ragdoll put them — relative to the torso, so nothing that poses the rig needs to know of them:
//   thigh  swings with the thigh, but only half as far for small swings (a walk sways the skirt, it doesn't scissor it)
//          and nearly all the way once the thigh is well up (sitting, a kick), when the cloth is also flattened onto
//          it, in the direction it swung, so it lies over the lap rather than standing up round the knees like a bell
//   shin   below the knee (a long skirt, a gown): with the thigh while it's down, hanging along the shin once it's up
const _sq = new THREE.Quaternion(), _sr = new THREE.Quaternion(), _sk = new THREE.Quaternion(), _sd = new THREE.Vector3(), _sp = new THREE.Vector3(), _sv = new THREE.Vector3(), _sw = new THREE.Vector3(), _sm = new THREE.Matrix4(), _sM = new THREE.Matrix4(), _sI = new THREE.Quaternion(), _s1 = new THREE.Vector3(1, 1, 1);
const SK_DOWN = new THREE.Vector3(0, -1, 0), _s3 = new THREE.Matrix3();
const ssm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// how far a skirt swings with the thigh while it's down: a full skirt sways (half way), a fitted one goes with the leg
export const SKIRT_FOLLOW = { circle: 0.55, aline: 0.65, tiered: 0.6, long: 0.7, pencil: 0.92, gown: 0.85 };
const LAP = 0.1; // sitting, the cloth is flattened onto the lap from below: its top stays this far over the thigh's line
class SkirtBone extends THREE.Bone {
  constructor(torso, leg, knee, side, hx, shin, follow = 0.5, fold = SKIRT_KNEE) { super(); Object.assign(this, { torso, leg, knee, side, hx, shin, follow, fold }); this.matrixAutoUpdate = false; }
  updateMatrixWorld(force) {
    const t = this.torso, K = SKIRT_KNEE, r = this.side * this.hx;
    t.updateMatrix(); _sm.copy(t.matrix).invert();
    _sp.copy(this.leg.position).applyMatrix4(_sm);                                   // the hip pivot, torso space
    _sq.copy(t.quaternion).invert().multiply(this.leg.quaternion);                 // the thigh, torso space
    _sd.copy(SK_DOWN).applyQuaternion(_sq);                                         // ...and which way it points
    const a = Math.acos(Math.min(1, Math.max(-1, -_sd.y))), up = ssm(0.3, 1.0, a); // how far it's swung from hanging down
    _sr.setFromUnitVectors(SK_DOWN, _sd); _sI.identity().slerp(_sr, this.follow + (0.95 - this.follow) * up); // the skirt's share of the swing (no twist)
    if (!this.shin) {
      // T(pivot) · R · flatten · T(-rest pivot): flattened along the way the thigh swung (horizontal, at rest) — about a
      // plane LAP in front of the thigh's line, so the top of the lap stays clear of the thigh and the cloth under it is
      // what's taken up
      this.matrix.makeRotationFromQuaternion(_sI);
      _sw.set(_sd.x, 0, _sd.z); const h = _sw.length(); let f = 0;
      if (h > 1e-4 && up > 0) { _sw.divideScalar(h); f = -0.45 * up * Math.min(1, h * 3); _sM.set(1 + f * _sw.x * _sw.x, 0, f * _sw.x * _sw.z, 0, 0, 1, 0, 0, f * _sw.z * _sw.x, 0, 1 + f * _sw.z * _sw.z, 0, 0, 0, 0, 1); this.matrix.multiply(_sM); }
      _sv.set(-r, 0, 0).applyMatrix4(this.matrix).add(_sp);
      if (f) _sv.add(_sw.multiplyScalar(f * (_sw.x * r - LAP)).applyQuaternion(_sI));
      this.matrix.setPosition(_sv);
    } else {
      // T(the skirt's knee) · R · T(-rest knee): R goes from the thigh's share over to the shin as the thigh comes up
      // (a knee-length skirt: the cloth from its fold down — skinSkirt — is drawn up to the knee as the thigh comes up,
      // so it falls over the front of the knee rather than ending at it)
      _sk.copy(_sq).multiply(this.knee.quaternion); _sr.copy(_sI).slerp(_sk, up);
      _sv.set(0, -K, 0).applyQuaternion(_sI).add(_sp);
      // and closed in round the shins as it hangs, so the hem falls in front of them instead of flaring out like a bell's
      const tk = this.fold < K ? up : 0;
      this.matrix.compose(_sv, _sr, _sw.set(1 - 0.3 * tk, 1, 1 - 0.55 * tk)).multiply(_sM.makeTranslation(-r, K + (this.fold - K) * up, 0));
    }
    // lying down, the cloth falls flat: the bell is squashed along the way down (torso space) towards the hips' level,
    // onto the legs, instead of standing open round them like a lampshade
    _sd.set(0, -1, 0).applyQuaternion(_sq.copy(t.quaternion).invert());
    const lie = ssm(0.6, 1.3, Math.acos(Math.min(1, Math.max(-1, -_sd.y))));
    if (lie > 0) { const k = -0.55 * lie, x = _sd.x, y = _sd.y, z = _sd.z;
      _sM.set(1 + k * x * x, k * x * y, k * x * z, 0, k * y * x, 1 + k * y * y, k * y * z, 0, k * z * x, k * z * y, 1 + k * z * z, 0, 0, 0, 0, 1);
      _sv.copy(_sp); this.matrix.premultiply(_sM.setPosition(_sv.sub(_sw.copy(_sp).applyMatrix3(_s3.setFromMatrix4(_sM))))); }
    this.matrixWorld.multiplyMatrices(t.matrixWorld, this.matrix);
    this.matrixWorldNeedsUpdate = false;
  }
}
// ...and kept off the legs. Swaying with them isn't enough to keep a leg inside the skirt through every pose (a kick, a
// stride in a fitted gown, a lap, a fall), so the skin itself pushes the cloth clear of them: the skirt carries two
// more "bones" that aren't bones but each leg as a pair of capsules (hip to knee, knee to ankle, with the leg's own
// radii), and the skinning shader (SKIRT_SKIN, patched into three's skinning chunk below) moves any skirt vertex that
// has ended up inside one out along the way the cloth faces, to just over the leg. On the GPU, so free, and in every
// pass that draws the skirt — the lit one, the flat-colour one, the shadow — so it never shows a leg in one and not the
// other. Only a skirt's skeleton carries the marker (7 in the corner of bone 5); nothing else in the game is skinned.
const SKIRT_PAD = 0.02;   // how far over the leg the cloth sits once pushed
const SKIRT_TOP = 0.05;   // the thigh capsule starts this far down from the hip pivot, so the hips keep their line at rest
const legProfile = (up, lo) => { // the leg's radii (the widest the mesh is) at the hip, mid-thigh, knee, calf and ankle
  const k = up.uuid + lo.uuid; if (legProfile.c.has(k)) return legProfile.c.get(k);
  const band = (g, y0, y1, off = 0) => { const P = g.attributes.position; let r = 0; for (let i = 0; i < P.count; i++) { const y = P.getY(i) + off; if (y <= y0 && y >= y1) r = Math.max(r, Math.hypot(P.getX(i), P.getZ(i))); } return r; };
  const J = -0.88 * JOINT, v = { top: band(up, -SKIRT_TOP + 0.04, -0.15), mid: band(up, -0.15, -0.3), knee: Math.max(band(up, J + 0.06, J - 0.02), band(lo, 0.02, -0.06)), calf: band(lo, -0.04, -0.2), ankle: band(lo, -0.26, -0.33) };
  legProfile.c.set(k, v); return v;
};
legProfile.c = new Map();
class SkirtCaps extends THREE.Bone {
  constructor(torso, leg, knee) {
    super(); Object.assign(this, { torso, leg, knee }); this.matrixAutoUpdate = false;
    const up = leg.userData.thigh || leg.children.find((o) => o.isMesh)?.geometry, lo = knee.children.find((o) => o.isMesh);
    this.r = up && lo ? legProfile(up, lo.geometry) : { top: 0.09, mid: 0.085, knee: 0.06, calf: 0.065, ankle: 0.048 };
    this.a = new THREE.Vector3(); this.b = new THREE.Vector3(); this.c = new THREE.Vector3(); this.ft = new THREE.Vector3(); this.fs = new THREE.Vector3();
  }
  updateMatrixWorld() {
    const t = this.torso, r = this.r, A = this.a, B = this.b, C = this.c;
    t.updateMatrix(); _sm.copy(t.matrix).invert(); this.leg.updateMatrix(); this.knee.updateMatrix();
    _sM.multiplyMatrices(_sm, this.leg.matrix);                                     // the thigh, torso space
    A.set(0, -SKIRT_TOP, 0).applyMatrix4(_sM); this.ft.set(0, 0, 1).transformDirection(_sM);  // (and the way its front faces)
    B.set(0, 0, 0).applyMatrix4(_sM.multiply(this.knee.matrix)); C.set(0, -0.33, 0).applyMatrix4(_sM); this.fs.set(0, 0, 1).transformDirection(_sM);
    // (columns: hip + its radius, knee + its, ankle + its, then calf, pad, mid-thigh and the marker)
    this.matrixWorld.set(A.x, B.x, C.x, r.calf, A.y, B.y, C.y, SKIRT_PAD, A.z, B.z, C.z, r.mid, r.top, r.knee, r.ankle, 7);
    this.matrixWorldNeedsUpdate = false;
  }
}
// bone 7: which way the front of each thigh and shin faces (torso space), so the cloth can be put back on its own side of the leg
class SkirtFronts extends THREE.Bone {
  constructor(L, R) { super(); this.L = L; this.R = R; this.matrixAutoUpdate = false; }
  updateMatrixWorld() {
    const a = this.L.ft, b = this.L.fs, c = this.R.ft, d = this.R.fs; // (the caps are updated first: they come before this among the torso's children)
    this.matrixWorld.set(a.x, b.x, c.x, d.x, a.y, b.y, c.y, d.y, a.z, b.z, c.z, d.z, 0, 0, 0, 1);
    this.matrixWorldNeedsUpdate = false;
  }
}
function addSkirt(R, geo, mat, hx) {
  const t = R.torso, bones = [t];
  for (const shin of [false, true]) for (const [leg, knee, side] of [[R.legL, R.kneeL, 1], [R.legR, R.kneeR, -1]]) bones.push(new SkirtBone(t, leg, knee, side, hx, shin, SKIRT_FOLLOW[geo.userData.kind] ?? 0.5, geo.userData.fold ?? SKIRT_KNEE));
  const cl = new SkirtCaps(t, R.legL, R.kneeL), cr = new SkirtCaps(t, R.legR, R.kneeR);
  bones.push(cl, cr, new SkirtFronts(cl, cr)); // bones 5 and 6: the legs, for the shader; 7: which way they face
  for (const b of bones.slice(1)) t.add(b);
  const m = new THREE.SkinnedMesh(geo, mat); m.name = 'skirt';
  m.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
  m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.2, 0.1), 0.95); // (wherever the legs take it)
  t.add(m); R.skirt = m;
  return m;
}
// The push, in GLSL. Each bit of cloth has its own side of a leg: its place round the skirt at rest (rr, out from the
// skirt's axis), carried round with the leg — the cloth at the front of the skirt belongs over the front of the thigh,
// which is the top of the lap when she sits; the back of it over the back of the thigh, under her when she sits, over
// her legs when she lies face down. rslSeg moves cloth that's inside the leg's tapered capsule a→b (radius r0 at a,
// rm at sm of the way, r1 at b, plus the pad), or on the wrong side of it and not far, out to the leg's surface on its
// own side. Past either end of the capsule it is just kept out of the ball there.
const SKIRT_SKIN = `
#define RSL_REACH 0.6
vec3 rslSeg( vec3 p, vec3 rr, vec3 fr, vec3 a, vec3 b, float r0, float rm, float sm, float r1, float pad ) {
  vec3 ab = b - a; float L2 = max( dot( ab, ab ), 1e-6 ); vec3 ax = ab * inversesqrt( L2 );
  float s0 = dot( p - a, ab ) / L2, s = clamp( s0, 0.0, 1.0 );
  float r = ( s < sm ? mix( r0, rm, s / sm ) : mix( rm, r1, ( s - sm ) / ( 1.0 - sm ) ) ) + pad;
  vec3 c = a + ab * s, d = p - c;
  if ( s0 <= 0.0 || s0 >= 1.0 ) { float l = length( d ); return l < r && l > 1e-5 ? c + d * ( r / l ) : p; }
  vec3 up = - ax, X = normalize( cross( up, fr ) ), Z = cross( X, up );
  vec3 sd = normalize( rr.x * X + rr.z * Z );                          // this cloth's side of the leg
  float h = dot( d, sd ); vec3 lat = d - ax * dot( d, ax ) - sd * h; float l2 = dot( lat, lat );
  if ( l2 >= r * r ) return p;                                         // beside the leg, not in front of or behind it
  float hs = sqrt( r * r - l2 );
  if ( h >= hs || h < - hs - RSL_REACH ) return p;                     // clear of it already, or far round the other side
  return p + sd * ( hs - h );
}
vec3 rslLeg( vec3 p, vec3 rr, mat4 L, vec3 ft, vec3 fs ) {
  p = rslSeg( p, rr, ft, L[0].xyz, L[1].xyz, L[0].w, L[3].z, 0.45, L[1].w, L[3].y );
  return rslSeg( p, rr, fs, L[1].xyz, L[2].xyz, L[1].w, L[3].x, 0.35, L[2].w, L[3].y );
}`;
{
  const C = THREE.ShaderChunk;
  if (!/rslLeg/.test(C.skinning_pars_vertex)) {
    C.skinning_pars_vertex = C.skinning_pars_vertex.replace(/#endif\s*$/, SKIRT_SKIN + '\n#endif');
    C.skinning_vertex = C.skinning_vertex.replace(/#endif\s*$/, `
\tmat4 rslL = getBoneMatrix( 5.0 );
\tif ( abs( rslL[3][3] - 7.0 ) < 0.01 && length( position.xz ) > 0.03 ) { // (not the middle of a cap across the skirt: it has no side)
\t\tvec3 rslR = normalize( vec3( position.x, 0.0, position.z ) );
\t\tmat4 rslF = getBoneMatrix( 7.0 );
\t\ttransformed = rslLeg( transformed, rslR, rslL, rslF[0].xyz, rslF[1].xyz );
\t\ttransformed = rslLeg( transformed, rslR, getBoneMatrix( 6.0 ), rslF[2].xyz, rslF[3].xyz );
\t}
#endif`);
  }
}

function wheelGeo() {
  if (geoCache.has('wheelbase')) return geoCache.get('wheelbase');
  const m = new MB(); m.cylc(0.08, 0.12, 0.85, '#5a6a70', 0, 0.45, 0, 6); m.cylc(0.26, 0.28, 0.12, '#3a4044', 0, 0.06, 0, 10); m.blob(0.06, '#4d7438', 0.15, 0.1, 0.1);
  const g = m.geo(); geoCache.set('wheelbase', g); return g;
}
// makePersonSteps: the same, a step at a time — a generator that yields between the parts (and inside the slow ones:
// the face), so a pool can build a person over several frames without a hitch (src/occupants.js); makePerson runs it
// straight through
export function makePerson(L, mat) { return drain(makePersonSteps(L, mat)); }
export function* makePersonSteps(L, mat) {
  const g = new THREE.Group();
  const t = new THREE.Mesh(yield* torsoGeo(L), mat); yield; t.name = 'torso'; t.position.y = 0.9; g.add(t);
  // a limb: the upper half on a pivot at the hip / shoulder, the lower half on a child pivot at the knee / elbow
  const mk = (name, o, x, y) => {
    const pv = new THREE.Group(); pv.name = name; pv.position.set(x, y, 0);
    // a woman's leg under a skirt has no thigh, or under a short one only the bit below its hem (thighOf). The whole
    // thigh's shape is still kept, for the skirt to be pushed off (SkirtCaps)
    if (o.kind === 'leg' && (o.noThigh || o.thighFrom)) { const { noThigh, thighFrom, ...full } = o; pv.userData.thigh = limbGeo(full, 'upper'); }
    if (!o.noThigh) pv.add(new THREE.Mesh(limbGeo(o, 'upper'), mat));
    // a sculpted leg's shoe hangs from a third pivot, at the ankle (rig.ankleL / ankleR), so a planted foot lies flat
    const ank = o.kind === 'leg' && o.r && o.foot, lo = ank ? { ...o, ankle: true } : o;
    const j = new THREE.Group(); j.name = JOINTS[name]; j.position.y = -o.len * JOINT; j.add(new THREE.Mesh(limbGeo(lo, 'lower'), mat)); pv.add(j);
    if (ank) {
      const a = new THREE.Group(), y = -ankleOf(o); a.name = 'ankle' + name.slice(3); a.position.y = y;
      const f = new THREE.Mesh(limbGeo(lo, 'foot'), mat); f.position.y = -y; a.add(f); j.add(a); pv.userData.ankle = a;
    }
    pv.userData.joint = j; g.add(pv); return pv;
  };
  const joints = (rig) => { for (const [n, j] of Object.entries(JOINTS)) rig[j] = rig[n].userData.joint; if (rig.legL.userData.ankle) { rig.ankleL = rig.legL.userData.ankle; rig.ankleR = rig.legR.userData.ankle; } return rig; };
  const bottom = L.bottom || '#3a3a40', top = L.top || '#556b3e', skin = skinOf(L), acc = L.acc || [];
  if (L.robot === 'duster' || L.robot === 'guide') {
    // no legs to speak of: a wheeled base, stubby arms (the rig still needs limbs, so they're tiny)
    const base = L.robot === 'guide' ? 0.9 : 0.25;
    t.position.y = base; t.userData.base = base;
    g.userData.rig = {
      torso: t,
      legL: mk('legL', { len: 0.01, w: 0.01, c: bottom }, 0.0, 0.0), legR: mk('legR', { len: 0.01, w: 0.01, c: bottom }, 0, 0.0),
      armL: mk('armL', { len: 0.35, w: 0.06, c: '#3a4044' }, 0.22, 1.25), armR: mk('armR', { len: 0.35, w: 0.06, c: '#3a4044' }, -0.22, 1.25),
    };
    joints(g.userData.rig);
    g.userData.rig.legL.visible = g.userData.rig.legR.visible = false; // stand-ins for the rig, never seen
    if (L.robot === 'guide') { const wb = new THREE.Mesh(wheelGeo(), mat); g.add(wb); }
    g.userData.robot = L.robot;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.sharedGeo = true; } }); // (receive too: indoors the ceiling's shadow keeps the sun off the body, as it does the face)
    return g;
  }
  if (L.robot) {
    g.userData.robot = L.robot;
    g.userData.rig = {
      torso: t,
      legL: mk('legL', { len: 0.88, w: 0.13, c: bottom, foot: '#2a2420', knee: '#3a4044', cuff: true }, 0.09, 0.9), legR: mk('legR', { len: 0.88, w: 0.13, c: bottom, foot: '#2a2420', knee: '#3a4044', cuff: true }, -0.09, 0.9),
      armL: mk('armL', { len: 0.5, w: 0.09, c: top, cuff: true, hand: '#3a4044' }, 0.22, 1.36), armR: mk('armR', { len: 0.5, w: 0.09, c: top, cuff: true, hand: '#3a4044' }, -0.22, 1.36),
    };
    joints(g.userData.rig);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.sharedGeo = true; } }); // (receive too: indoors the ceiling's shadow keeps the sun off the body, as it does the face)
    if (L.kid) g.scale.setScalar(0.74);
    return g;
  }
  const B = bodyOf(L), lw = 0.13 * B.lw, aw = 0.09 * B.lw;
  const SC = sculpted(L) ? rigDims(L, B) : null;
  const hx = SC ? SC.hx : 0.09 * (0.6 + 0.4 * B.sw), sx = SC ? SC.sx : 0.17 * B.sw + aw / 2;
  // legs
  const legs = L.legs || 'trousers', shoe = L.shoes || (L.boots === 'wellies' ? '#2a4a2a' : '#2a2420');
  const boots = L.boots === 'wellies' ? 0.3 : L.boots ? 0.17 : 0;
  const bare = L.tights || skin;
  const skirted = legs === 'skirt' || legs === 'dress' || legs === 'longskirt' || legs === 'swing' || legs === 'pencil' || legs === 'gown' || legs === 'tiered';
  const bareLegs = legs === 'bare'; // (other folk: fur, feathers or scales all the way down)
  const leg = legs === 'shorts' ? { c: bottom, lo: bare, split: 0.42, wide: 1.08, cuff: true }
    : skirted || bareLegs ? { c: bare }
    : { c: bottom, cuff: !boots };
  // other folk's proportions (a race's legLen / armLen): the bones themselves are shorter or longer; the clips are
  // written for a leg of 0.88, so the figure is stood back on the ground as it's drawn (standOn, below)
  const LL = SC && !skirted ? L.legLen || 1 : 1, AL = SC ? L.armLen || 1 : 1;
  const legO = { len: 0.88 * LL, w: lw, ...leg, foot: shoe, boots, toe: L.shoeToe };
  if (SC && L.paws) { legO.paw = L.paws; legO.foot = L.pawCol || skin; if (L.clawCol) legO.claw = L.clawCol; legO.boots = 0; delete legO.toe; }
  if (SC) Object.assign(legO, { kind: 'leg', lod: L.lod || 0, r: SC.leg, bare: skirted || bareLegs, ...thighOf(SC.fem && skirted ? t.geometry.userData.skirt?.userData.hem : null), heels: SC.fem && skirted && !boots });
  // arms: coat sleeves cover the shirt's; short / rolled sleeves show the forearm
  const coat = coatOf(L);
  const sleeveCol = SC ? SC.sleeveCol : acc.includes('robe') ? '#1a1a1e' : SLEEVED.has(coat) ? coatColOf(L) : top;
  const sl = SC ? SC.sleeves : SLEEVED.has(coat) || acc.includes('robe') ? 'long' : (L.sleeves || 'long'); // the sculpted figure's sleeves come with what it wears (rigparts.js outfitOf)
  const arm = sl === 'none' ? { c: skin, cuff: false } : sl === 'cap' ? { c: sleeveCol, lo: skin, split: 0.2, wide: 1.1, cuff: false } : sl === 'short' ? { c: sleeveCol, lo: skin, split: 0.36, wide: 1.12, cuff: true } : sl === 'rolled' ? { c: sleeveCol, lo: skin, split: 0.62, wide: 1.06, cuff: true } : { c: sleeveCol, cuff: true };
  const armO = { len: 0.5 * AL, w: aw, ...arm, hand: L.gloves || skin };
  if (SC) Object.assign(armO, { kind: 'arm', lod: L.lod || 0, r: SC.arm, jacket: sl === 'jacket' || undefined, pat: SC.sleevePat || undefined });
  const V = SC && L.gearV ? L.gearV : null;
  if (V) { // plates and bracers on the limbs (armour.js armourLimb), from the game's resolved gear
    const common = { metal: V.metal, trim: V.q >= 3 ? V.trim || undefined : undefined, spikes: V.pieces.has('spikes') || undefined };
    if (Object.keys(V.arm).length || V.motifs.includes('icicles') || V.motifs.includes('thorns')) armO.armour = { ...common, ...V.arm, ice: V.motifs.includes('icicles') || undefined, thorn: V.motifs.includes('thorns') ? V.accent : undefined };
    if (Object.keys(V.leg).length) legO.armour = { ...common, ...V.leg };
    if (typeof V.boots === 'number' && V.boots > 0 && !legO.paw) legO.boots = V.boots;
  }
  const legL = mk('legL', legO, hx, 0.9); yield;
  const legR = mk('legR', legO, -hx, 0.9);
  const armL = mk('armL', SC ? { ...armO, side: 1 } : armO, sx, 1.36); yield; // side: which way the palm faces
  const armR = mk('armR', SC ? { ...armO, side: -1 } : armO, -sx, 1.36); yield;
  g.userData.rig = { torso: t, sx, hx, legL, legR, armL, armR };
  joints(g.userData.rig);
  if (SC && t.geometry.userData.skirt) addSkirt(g.userData.rig, t.geometry.userData.skirt, mat, hx);
  // hands: their own part, on a pivot at the wrist, with every hand shape as a morph target
  if (SC) for (const [side, k] of [['L', 1], ['R', -1]]) {
    const o = { ...armO, side: k }, key = 'hand' + JSON.stringify([o.hand, o.r, k, o.lod]);
    if (!geoCache.has(key)) { geoCache.set(key, yield* sculptHandSteps(o)); yield; }
    const hp = new THREE.Group(); hp.name = 'hand' + side; hp.position.y = -wristOf(o);
    const hm = new THREE.Mesh(geoCache.get(key), mat); hm.name = 'handMesh'; hm.updateMorphTargets(); hp.add(hm);
    hp.userData = { mesh: hm, side: k, scale: handScale(o), pose: null };
    g.userData.rig['elbow' + side].add(hp); g.userData.rig['hand' + side] = hp;
  }
  // a handbag on the upper left forearm: the strap rides with the arm, the bag hangs plumb from it
  if (acc.includes('handbag')) {
    const o = { ...armO, side: 1 }, R = g.userData.rig, hinge = SC ? bagHinge(o) : [aw * 0.5 + 0.02, -0.06, 0];
    const part = (p) => { const key = 'bag' + p + JSON.stringify([L.bagCol, SC ? o.r : aw, o.lod]); if (!geoCache.has(key)) geoCache.set(key, SC ? sculptBag(L, o, p) : boxyBag(L, aw, p)); return geoCache.get(key); };
    R.elbowL.add(new THREE.Mesh(part('strap'), mat));
    const hang = new THREE.Group(); hang.name = 'bag'; hang.position.set(...hinge); hang.add(new THREE.Mesh(part('bag'), mat));
    hang.updateMatrixWorld = plumbUpdate(g); R.elbowL.add(hang); R.bag = hang;
  }
  // the hero and the named cast carry the creator's live face mesh (the crowd's heads are baked into their torsos)
  if (SC && !L.lod) { const hd = yield* rigHeadSteps(L, B); t.add(hd); g.userData.face = hd.userData.face; g.userData.head = hd; }
  // the crowd's: the skin of the face on its own (the rest of the head is in the torso), its morphs set through a rig
  // of just them — expressions and blinks (moods.js), not speech (no userData.head: nobody lip-syncs it)
  else if (SC && t.geometry.userData.face) {
    const F = t.geometry.userData.face, mk = (geo, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.position.set(...F.at); if (Array.isArray(F.scale)) m.scale.set(...F.scale); else m.scale.setScalar(F.scale || 1); t.add(m); return m; };
    const fm = mk(F.geo, 'face'), hm = F.hair ? mk(F.hair, 'facehair') : null;
    g.userData.face = hm ? morphRig(fm, hm) : morphRig(fm);
    g.userData.face.pts = F.pts; g.userData.face.root = fm; // (where things touch the face: anims.js Poser.face)
    // the eyes, each turning about its own centre (facemesh.js aimEyes, driven from moods.js)
    for (const E of F.eyes || []) {
      const pg = new THREE.Group(); pg.name = 'eye'; pg.position.set(...E.at); if (Array.isArray(F.scale)) pg.scale.set(...F.scale); else pg.scale.setScalar(F.scale || 1);
      pg.quaternion.fromArray(E.rest); pg.userData.rest = pg.quaternion.clone(); pg.userData.blink = E.blink;
      const m = new THREE.Mesh(E.geo, mat); m.name = 'eyeball'; pg.add(m); t.add(pg); g.userData.face.eyes.push(pg);
    }
  }
  // tails and wings (appendages.js): articulated, moved by updateAppendages (the Animator calls it)
  if (SC && (L.tail || L.wings)) addAppendages(g, L, mat, skin);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.sharedGeo = true; } }); // (receive too: indoors the ceiling's shadow keeps the sun off the body, as it does the face)
  if (g.userData.face && g.userData.face.crowd) for (const e of g.userData.face.eyes) e.children[0].castShadow = false; // (an eye's shadow is lost inside the head's: no shadow pass for it)
  const s = (L.kid ? 0.74 : 1) * B.ht * (SC ? SC.S.height : 1);
  g.scale.setScalar(s);
  g.userData.ht = s;
  if (LL !== 1) standOn(g, LL);
  g.userData.gait = gaitOf(L); // (the way they walk: GAIT_STYLES, chosen by the look or the game)
  return g;
}
// A figure with legs k times the rig's 0.88: every pose is written for the full leg (the hips' height, the feet's
// reach), so its feet would hang in the air (or sink). Each time its matrix is made the figure is moved down (up) its
// own y by the difference between where the lower foot is and where a full-length leg's would be in the same pose —
// standing, it's stood on the ground; lying, hardly moved; mid-stride, the planted foot stays planted. Nothing that
// places or poses the figure has to know. g.userData.seated: sat on something that carries the hips (a mount): no drop;
// g.userData.sitW (the Animator's, 0..1): sat on a real seat, likewise (eased in and out with the clip).
const _lk = new THREE.Vector3();
const legDown = (leg) => { _lk.set(0, -0.5, 0).applyQuaternion(leg.userData.joint.quaternion); _lk.y -= 0.5; return _lk.applyQuaternion(leg.quaternion).y; };
function standOn(g, k) {
  const R = g.userData.rig, compose = g.updateMatrix; g.userData.legLen = k;
  g.updateMatrix = function () {
    compose.call(this);
    if (this.userData.seated) return;
    const w = this.userData.sitW || 0; if (w >= 1) return; // (sat on a seat: the seat carries the hips, the short legs hang — anims.js Poser.sit)
    const a = 0.88 * legDown(R.legL), b = 0.88 * legDown(R.legR), ya = R.legL.position.y, yb = R.legR.position.y;
    const drop = (1 - w) * (Math.min(ya + k * a, yb + k * b) - Math.min(ya + a, yb + b)), e = this.matrix.elements;
    e[12] -= e[4] * drop; e[13] -= e[5] * drop; e[14] -= e[6] * drop;
  };
}

// ---------------------------------------------------------------- shared gait
// One cadence curve and one walk/run cycle for everybody on foot — the courier, the townsfolk and the
// Magpies — so a sprinting player and a chasing raider move their legs at exactly the same rate.
// ph is a phase in radians (one stride cycle = 2π); integrate it with gaitRate(speed) * dt.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// the minimum-jerk ease (as anims.js sm), and max(0, x) rounded off at 0 (exact past ±e): the half-waves the walk is
// built from (the hips' dip, the arms' drive across, the elbows' lift) start and stop without a jolt
const sm5 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * t * (t * (6 * t - 15) + 10); };
const pos = (x, e = 0.12) => x * sm5(-e, e, x);
// (walkStride / runStride: the longest stride pair, m, a leg of this length can plant without skating — past it the
// legs step faster instead of further)
export const GAIT = { walkHz: 1.0, runHz: 1.3, runFrom: 4.8, runTo: 7.5, walkStride: 1.5, runStride: 5.0 };
// 0 = walking, 1 = running; 'run' forces the running cycle whatever the speed (a number 0..1: at least that much run,
// for a figure easing from a walk into a jog — the player's: src/player.js)
export function runBlend(speed, run = false) { const r = smooth(GAIT.runFrom, GAIT.runTo, speed); return run === true ? 1 : typeof run === 'number' ? Math.max(r, Math.min(1, run)) : r; }
// stride cycles per second, as radians/s: slow strollers step a little slower; runners quicken their step as they go
// faster (a jog ~2.5 steps a second, a flat-out sprint ~3.3), rather than only lengthening it
export function gaitRate(speed, run = false) {
  const b = runBlend(speed, run), walkHz = Math.max(GAIT.walkHz * (0.7 + 0.3 * smooth(0, 2.2, speed)), speed / GAIT.walkStride), runHz = Math.max(GAIT.runHz * (0.86 + 0.26 * smooth(3, 8.5, speed)), speed / GAIT.runStride);
  return Math.PI * 2 * (walkHz * (1 - b) + runHz * b);
}
// ---- the legs: two bones and an ankle, in the leg's own plane (nominal lengths: the clips' 0.88 leg; standOn() puts
// a longer- or shorter-legged figure back on the ground)
export const THIGH = 0.44, SHIN = 0.44 + 0.02 - ANKLE_UP; // hip → knee, knee → the ankle's pivot
export const ANKLE_H = ANKLE_UP, HEEL_Z = -0.085, BALL_Z = 0.205; // the ankle over the sole; where a foot rocks (heel, toes)
export const ANKLE_MIN = -0.7, ANKLE_MAX = 0.95, ANKLE_POINT = 1.5; // how far an ankle lifts the toes (−) and points them (+), rad; pointed flat along the floor
const _ik = { th: 0, kn: 0 };
// the hip (thigh forward, rad) and knee bend that put the ankle dy below and dz ahead of the hip
function legAngles(dy, dz) {
  // (eased the last few per cent to full stretch, as anims.js softReach: a hard stop snaps the knee straight)
  const U = THIGH, A = SHIN, L = U + A, ds = L * 0.965, d0 = Math.max(0.06, Math.hypot(dy, dz));
  const d = d0 <= ds ? d0 : Math.min(ds + (L - ds) * (1 - Math.exp(-(d0 - ds) / (L - ds))), L - 1e-4);
  const kn = Math.PI - Math.acos(Math.max(-1, Math.min(1, (U * U + A * A - d * d) / (2 * U * A))));
  _ik.th = Math.atan2(dz, -dy) + Math.acos(Math.max(-1, Math.min(1, (U * U + d * d - A * A) / (2 * U * d)))); _ik.kn = kn;
  return _ik;
}
// turn an ankle so its foot is pitched p to the ground (0 flat, + toes up), whatever the leg is doing; the leg's own
// rotation.x and the knee's are what the shin hangs at. (A figure turned as a whole — lying down — is levelled in its
// own frame, which for a straight leg is a natural right-angled ankle.) No ankle (the boxy figures): nothing to do.
// w (0..1) eases it in from the rigid foot (the shin's own line).
const _lq = new THREE.Quaternion(), _lu = new THREE.Vector3();
export function footLevel(R, s, p = 0, w = 1) {
  const a = R['ankle' + s]; if (!a) return;
  // which way is up, seen from the shin: pitch the foot (about x) and roll it (about z) to stand on it
  _lu.set(0, 1, 0).applyQuaternion(_lq.copy(R['leg' + s].quaternion).multiply(R['knee' + s].quaternion).invert());
  // (the turn measured round from the middle of the ankle's range, so a shin swung up past level — a kick — holds the
  // foot at the end of its range it was nearer, instead of wrapping round to the other end in a frame)
  // And with the shin rolled so far that up lies along the ankle's hinge (a high kick), no pitch of the foot levels it:
  // the nearer to that, the more the foot is left in line with the shin, rather than spun half a turn in a frame.
  // And a leg turned over (a tumble, a roll: the knee below the ankle) has no ground to stand its foot on: the foot
  // is left in line with the shin there too, instead of being turned half round to face a floor that's overhead.
  const sy = _lk.set(0, 1, 0).applyQuaternion(_lq.invert()).y;
  const AC = (ANKLE_MIN + ANKLE_MAX) / 2, lv = Math.atan2(_lu.z, _lu.y) - p - AC, lw = smooth(0.12, 0.4, Math.hypot(_lu.y, _lu.z)) * smooth(-0.35, 0.05, sy);
  // (and faded out as the turn nears half round from the middle of the range, where it wraps from one end to the other)
  const lvw = Math.atan2(Math.sin(lv), Math.cos(lv)), lw2 = lw * smooth(Math.PI, Math.PI - 0.5, Math.abs(lvw));
  const ax = lw2 * Math.max(ANKLE_MIN, Math.min(ANKLE_MAX, AC + lvw)), az = Math.max(-0.3, Math.min(0.3, -Math.asin(Math.max(-1, Math.min(1, _lu.x)))));
  a.rotation.set(ax * w, 0, az * lw * w);
}
// pose a rig { torso, legL, legR, armL, armR } mid-stride. Rotation.x < 0 swings a limb forward.
// Keyed after the classic cycles (Richard Williams, The Animator's Survival Kit; Muybridge's plates):
//   walk — CONTACT (legs spread, heel down, toes up), DOWN just after it (the weight caught: the lowest point, the
//          foot rolling flat), PASSING, UP (the body vaulting over the straight planted leg), the HEEL OFF and the
//          push from the toes;
//   run  — CONTACT (nearly flat-footed, under the body), DOWN (lowest, the stance knee giving under the landing), PUSH
//          (off the toes, the foot pointed), then the FLIGHT (both feet off, the body at its highest, the back heel
//          kicked up, the front knee driving through).
// The feet are placed, not swung: a planted foot stays where it was put on the ground — its stride is the speed over
// the cadence (gaitRate), so it never skates — and the hips sit as high as the planted leg reaches. Each foot rocks
// heel → flat → toes (rig.ankleL / ankleR) and the swinging foot's toes come up to clear the ground.
// Overlapping action throughout: the arms trail the legs a little, the forearms trail the upper arms more, the
// shoulders counter-turn against the hips, and a runner leans in with speed and pumps the arms across the chest.
const fr = (x) => x - Math.floor(x);
// st (Animator.locomote only; null for everyone else, who get exactly what they always did): the foot's own record
// from one call to the next — { on, st, u, z, zl } — so a planted foot is carried back by the ground actually covered
// since it came down (the stride now × the phase gone by: the speed now × the time) rather than placed by the stride
// for the speed now, which slid it as the speed changed mid-step; and the swing leaves from where it really lifted.
function footAt(o, ph01, S, beta, b, a, fast, liftK = 1, rollK = 1, st = null) {
  // the foot's own phase: 0 its heel strikes, beta it leaves the ground, 1 it strikes again
  // (the planted stretch sits back from the hip: a heel lands not far ahead, but the push off the toes is well behind)
  const w = 1 - b, z0 = -S * (0.05 * w + 0.05 * b);
  let z, lift, p;
  o.rel = 0;
  if (ph01 < beta) { // stance: planted, the body passing over it
    const f = ph01 / beta;
    z = z0 + S * (beta / 2 - ph01); lift = 0;
    // (no further back than a few cm past where the gait lifts it, though: speeding up hard, a foot carried back by the
    // ground covered would go out of the leg's reach — its stance is that much longer than the stride allows — and
    // pull the hips down after it; there it gives, softly)
    if (st) { if (st.on && st.st && ph01 >= st.u && ph01 - st.u < 0.5) { const lim = z0 - S * beta / 2 - 0.04; z = lim + pos(st.z - S * (ph01 - st.u) - lim, 0.03); } st.z = z; st.st = true; st.zl = NaN; }
    o.zp = z; o.sw = -1; o.z1 = z;
    // walk: heel strike rolling flat by 15%, heel off from 55%, up on the toes at the push; run: flat by 10%, off from 45%
    const strike = (w * 0.26 + b * 0.06) * (1 - smooth(0, w * 0.17 + b * 0.1, f));
    const off = (w * 0.62 + b * 0.95) * smooth(w * 0.55 + b * 0.42, 1, f) ** 1.6;
    p = strike - off;
  } else { // swing: lifted and carried through to the next strike (a Hermite, leaving and landing at the ground's speed)
    const u = (ph01 - beta) / (1 - beta), d = 1 - beta, P1 = z0 + S * beta / 2, M = -S * d; let P0 = z0 - S * beta / 2;
    if (st) { if (st.on && st.st) st.zl = st.z; else if (!st.on) st.zl = NaN; st.st = false; if (st.zl === st.zl) P0 = st.zl; }
    const u2 = u * u, u3 = u2 * u;
    z = (2 * u3 - 3 * u2 + 1) * P0 + (u3 - 2 * u2 + u) * M + (-2 * u3 + 3 * u2) * P1 + (u3 - u2) * M;
    o.zp = z; o.sw = u; o.z1 = P1;
    // the walker's toes just clear the ground; the runner's heel kicks up behind, early in the swing
    // (the runner's: up fast behind, held as the knee drives through with the foot under it, then reaching down to land)
    // (the walker's lift skewed early, as the toes leave the ground, yet leaving it at no speed: u^0.85 started it at an infinite one)
    lift = w * 0.055 * Math.sin(Math.PI * (u + 0.3 * u * (1 - u) * (1 - u))) * sm5(0, 0.08, u) + b * (0.3 + 0.14 * fast) * smooth(0, 0.32, u) * (1 - 0.4 * smooth(0.3, 0.65, u)) * (1 - smooth(0.68, 1, u));
    const pw = u < 0.5 ? -0.62 + 0.7 * smooth(0, 0.5, u) : 0.08 + 0.18 * smooth(0.5, 1, u);   // toes up through the swing
    const pr = u < 0.45 ? -0.95 + 0.85 * smooth(0, 0.45, u) : -0.1 + 0.16 * smooth(0.45, 0.95, u);
    p = w * pw + b * pr;
    // (a runner's foot, folded up behind and coming through, hangs from the shin, pointed, instead of being held level)
    o.rel = b * smooth(0, 0.15, u) * (1 - smooth(0.55, 0.85, u));
  }
  // a slow start: the steps shorten towards standing, the foot flat
  p *= a * rollK; lift *= a * liftK;
  // the ankle, from the point the foot rocks on (the heel with the toes up, the ball of the foot with them down),
  // which stays where a flat foot's would be: (y, z) of the pivot, then back up the foot to the ankle
  const pz = p >= 0 ? HEEL_Z : BALL_Z, cp = Math.cos(p), sp = Math.sin(p);
  o.y = lift - (-ANKLE_H * cp + pz * sp); o.z = z + pz - (ANKLE_H * sp + pz * cp); o.p = p;
  if (st) { st.u = ph01; st.on = true; }
  return o;
}
const _fL = { y: 0, z: 0, p: 0, rel: 0, zp: 0, sw: -1, z1: 0 }, _fR = { y: 0, z: 0, p: 0, rel: 0, zp: 0, sw: -1, z1: 0 };
// what poseGait tells the Animator about each foot (its io.L / io.R, if given one): stance (planted), x and z (where
// the foot stands, the flat foot's place under the ankle, figure frame), sw (the swing's fraction, -1 planted), z1
// (where the swing will land). With io.integ the planted foot is carried by the ground covered (footAt's st).
export function gaitIO() { const f = () => ({ on: false, st: false, u: 0, z: 0, zl: NaN, stance: false, x: 0, zp: 0, sw: -1, z1: 0 }); return { integ: false, L: f(), R: f() }; }
// ---- walk styles: laid over the shared walk (a runner runs alike), each still planting its feet where they land.
//   sway     the hips swinging over each standing foot, the feet set in a line, the arms close
//   swagger  the shoulders rolling, the arms swinging wide, leaning back a touch
//   march    the knees lifted, the arms swinging stiff and high, fists, upright
//   paseo    the hands clasped behind the back, upright, chin up, unhurried
//   limp     favouring the right leg: it barely lifts, and the body drops onto it
//   stagger  drunk: weaving, the feet put down wherever they land, the body over-correcting, the arms out for balance
// A figure's style is g.userData.gait (a name, or an object of the numbers below), set by makePerson from the look's
// `gait`, or from the game's picker (setGaitPicker); none walks plain.
export const GAIT_STYLES = {
  sway: { track: -0.04, hipX: 0.05, rz: 0.11, ry: 0.09, twist: 0.6, arm: 0.75, out: 0.03 },
  swagger: { track: 0.025, twist: 2.4, roll: 0.06, arm: 1.6, out: 0.14, lean: -0.05, elbow: 0.6 },
  march: { lift: 4.2, roll: 0, arm: 1.8, elbow: 0.15, lean: -0.05, strike: 0.5, fist: 1, twist: 0.3 },
  paseo: { behind: 1, lean: -0.05, twist: 0.4, track: 0.01 },
  limp: { limp: 1, arm: 0.8 },
  stagger: { drunk: 1, track: 0.05, arm: 0.6, out: 0.22 },
};
let gaitPicker = null;
// the game's choice of walk for each look it builds (fn(look) → a GAIT_STYLES name, or null for the plain walk). A
// look's own `gait` wins.
export function setGaitPicker(fn) { gaitPicker = fn; }
export function gaitOf(L) { return L && L.gait !== undefined ? L.gait : gaitPicker ? gaitPicker(L) : null; }
const hash01 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export function poseGait(R, ph, speed, run = false, hands = true, style = null, io = null) {
  const { torso, legL, legR, armL, armR } = R, SX = R.sx || 0.22, HX = R.hx || 0.09;
  const b = runBlend(speed, run), a = smooth(0.05, 1.2, speed); // a eases the stride in/out when starting & stopping
  const s = Math.sin(ph), c = Math.cos(ph), w = 1 - b;
  const fast = smooth(5.5, 9, speed);
  // the walk's style, eased out as the walk becomes a run (and as it slows to standing)
  const G = typeof style === 'string' ? GAIT_STYLES[style] : style, k = G ? w * a : 0, gs = (n, d = 0) => (G && G[n] !== undefined ? d + (G[n] - d) * k : d);
  // the stride: one pair of steps per cycle of ph, as long as the ground covered in it
  // a runner's foot is down for no more of the stride than the leg can sweep (~0.8 m), so the faster, the more flight
  const S = speed / (gaitRate(speed, run) / (2 * Math.PI)), beta = w * 0.58 + b * Math.max(0.16, Math.min(0.42, 0.8 / Math.max(0.01, S)));
  // (the left heel strikes at ph = 3π/2, where the old swung legs had the left one furthest forward)
  const lim = gs('limp'), lift = gs('lift', 1), roll = gs('roll', 1);
  const ig = io && io.integ;
  const uL = fr(ph / (2 * Math.PI) + 0.25), fL = footAt(_fL, uL, S, beta, b, a, fast, lift, roll, ig ? io.L : null), fR = footAt(_fR, fr(uL + 0.5), S, beta, b, a, fast, lift * (1 - 0.7 * lim), roll * (1 - 0.7 * lim), ig ? io.R : null);
  // the hips: a walker's as high as the planted leg reaches (so the body vaults over it: highest passing the planted
  // foot, lowest with both feet down); a runner's lower, sinking on the landing knee and springing up in the flight
  const down = pos(Math.cos(2 * (ph - 0.32))), runDown = pos(Math.cos(2 * (ph - 0.12)));
  const mid = Math.cos(4 * Math.PI * (uL - beta / 2)); // (1 with either foot under the body)
  const want = 0.9 - w * 0.012 * a - b * a * (0.03 + 0.03 * mid + 0.015 * fast);
  const Lr = (THIGH + SHIN) * 0.996, reach = (f) => { const q = Lr * Lr - f.z * f.z; return f.y + Math.sqrt((q + 0.04 + Math.sqrt((q - 0.04) * (q - 0.04) + 0.001)) / 2); }; // (√ of max(0.04, q), rounded off: a foot swung far back or forward caps the hips without a corner)
  const ra = reach(fL), rb = reach(fR), soft = (x, y, k) => (x + y - Math.sqrt((x - y) * (x - y) + k)) / 2;
  const onR = pos(-c), drunk = gs('drunk');
  // (a limper drops onto the bad leg; a drunk's knees go now and then)
  const hy = -soft(-(want - 0.1), -soft(want, soft(ra, rb, 0.0006), 0.0004), 0.0004) - lim * 0.04 * onR * onR - drunk * 0.015 * (1 + Math.sin(ph * 0.5));
  const y = hy - 0.9;
  // the weave: where the hips wander (a drunk's, slowly side to side), and where each foot goes down — fixed while
  // it's planted, moved to the next place through its swing — so a weaving walker's feet still don't skate
  // (a drunk's weave repeats every 8 strides — rates in eighths, the steps' scatter by the stride mod 8 — so the
  // 'walk_stagger' clip loops; nobody watches one drunk for that long)
  const wander = (q) => drunk * (0.08 * Math.sin(q * 0.25) + 0.05 * Math.sin(q * 0.75 + 2));
  const hipX = gs('hipX') * c + wander(ph);
  const place = (side, u, off) => { // side ±1; u: the foot's phase; off: its phase offset (0.25 left, 0.75 right)
    const n = Math.floor(ph / (2 * Math.PI) + off), at = (m) => wander(2 * Math.PI * (m - off)) + drunk * 0.06 * (hash01((((m % 8) + 8) % 8) * 2 + (side > 0 ? 0 : 1)) - 0.5);
    const x0 = at(n), x1 = at(n + 1), t = u < beta ? 0 : smooth(beta, 1, u);
    return side * (HX + gs('track')) + x0 + (x1 - x0) * t;
  };
  const xL = place(1, uL, 0.25), xR = place(-1, fr(uL + 0.5), 0.75);
  if (io) { const A = io.L, B = io.R; A.stance = fL.sw < 0; A.x = xL; A.zp = fL.zp; A.sw = fL.sw; A.z1 = fL.z1; B.stance = fR.sw < 0; B.x = xR; B.zp = fR.zp; B.sw = fR.sw; B.z1 = fR.z1; }
  const lean = a * (b * (0.17 + 0.1 * fast + 0.04 * runDown) + w * 0.02 * down) + gs('lean') + drunk * 0.08 * Math.sin(ph * 0.375 + 1); // (a runner leans in with speed, rocks into each landing)
  const twist = -Math.sin(ph - 0.12) * (0.05 + 0.1 * b) * a * gs('twist', 1) + gs('roll') * Math.sin(ph);  // shoulders counter-rotate against the hips (a beat behind them)
  const sway = c * 0.025 * a * w + gs('rz') * c + drunk * 0.13 * Math.sin(ph * 0.375 + 1) + lim * 0.09 * (onR - 0.3) + gs('roll') * 0.5 * Math.sin(ph); // weight shifts over the stance leg
  torso.position.set(hipX, hy, 0); torso.rotation.set(lean, twist + gs('ry') * s, sway);
  legL.position.set(HX + hipX, hy, 0); legR.position.set(-HX + hipX, hy, 0);
  legL.scale.y = legR.scale.y = 1;
  for (const [leg, knee, f, sd, fx] of [[legL, R.kneeL, fL, 'L', xL], [legR, R.kneeR, fR, 'R', xR]]) {
    const dx = fx - leg.position.x, dy = f.y - hy, gz = Math.atan2(dx, -dy);
    const kk = legAngles(-Math.hypot(dx, dy), f.z);
    if (knee) { leg.rotation.set(-kk.th, 0, gz); knee.rotation.set(kk.kn, 0, 0); footLevel(R, sd, f.p); const an = R['ankle' + sd]; if (an && f.rel > 0) an.rotation.x += (0.4 - an.rotation.x) * f.rel; }
    else leg.rotation.set(-Math.atan2(f.z, hy - f.y), 0, gz); // (a stiff leg: swung to point at its foot)
  }
  // arms hang from the (leaning, twisting, tilted) shoulders and swing opposite the legs, a little behind them (drag);
  // runners bend their elbows near a right angle and pump the hands forward and across towards the chest
  const sh = 0.46, sy = 0.9 + y + sh * Math.cos(lean), sz = sh * Math.sin(lean), tw = 0.22 * Math.sin(torso.rotation.y), tx = hipX - sh * Math.sin(sway), ty = SX * Math.sin(sway);
  armL.position.set(SX + tx, sy + ty, sz - tw); armR.position.set(-SX + tx, sy - ty, sz + tw);
  const sA = Math.sin(ph - 0.22 + 0.1 * b), sF = Math.sin(ph - 0.6 + 0.3 * b); // (upper arm a beat behind the legs, the forearm a beat behind that)
  const armA = (0.4 + 0.55 * b) * a * gs('arm', 1), bend = -0.35 * b * a, across = 0.14 * b * a, out = gs('out');
  armL.rotation.set(-armA * sA + bend, 0, 0.05 + out + 0.1 * b - across * pos(sA)); armR.rotation.set(armA * sA + bend, 0, -0.05 - out - 0.1 * b + across * pos(-sA));
  armL.scale.y = armR.scale.y = 1;
  // elbows: a walker's forearm lifts a little on the forward swing (late, as it follows); a runner's are bent near a
  // right angle, closing further as the hand comes up in front (a marcher's held near straight)
  const el = gs('elbow', 1);
  if (R.elbowL) { R.elbowL.rotation.set(-a * (0.12 + 0.3 * w * el * pos(sF) + b * (0.95 + 0.35 * pos(sF))), 0, 0); R.elbowR.rotation.set(-a * (0.12 + 0.3 * w * el * pos(-sF) + b * (0.95 + 0.35 * pos(-sF))), 0, 0); }
  // the stroller's hands clasped behind the back: the upper arms back and in, the forearms folded across
  const bh = gs('behind');
  if (bh > 0) {
    const L = (o, t) => o + (t - o) * bh;
    armL.rotation.set(L(armL.rotation.x, 0.42), L(armL.rotation.y, -0.25), L(armL.rotation.z, -0.05)); armR.rotation.set(L(armR.rotation.x, 0.42), L(armR.rotation.y, 0.25), L(armR.rotation.z, 0.05));
    if (R.elbowL) { R.elbowL.rotation.set(L(R.elbowL.rotation.x, -1.25), L(0, 0.5), 0); R.elbowR.rotation.set(L(R.elbowR.rotation.x, -1.25), L(0, -0.5), 0); }
  }
  // hands: relaxed on the walk, curling into loose fists as it becomes a run (a marcher's fists)
  if (hands && R.handL) { const fi = Math.max(0.65 * b, gs('fist')); for (const sd of ['L', 'R']) { handShape(R, sd, bh > 0.5 ? 'grip' : { fist: fi, open: 1 - fi }); handFlex(R, sd, 0.12 * w, 0); } }
}

// poses: idle | walk | run | ride | work | wave | sit | talk | fish | angle
// walk/run: ph is a gait phase advanced by gaitRate(speed) and speed is the ground speed in m/s
export function pose(g, mode, ph, speed = 0, run = null) { // (run: walk/run only — a number eases a walk into a jog: poseGait)
  const R = g.userData.rig;
  const { torso, legL, legR, armL, armR } = R;
  if (torso.userData.base !== undefined) {
    const b = torso.userData.base;
    torso.position.set(0, b + Math.sin(ph * 2) * (g.userData.robot === 'duster' ? 0.02 : 0.006), 0); torso.rotation.set(0, mode === 'talk' ? Math.sin(ph) * 0.15 : 0, 0);
    armL.position.set(0.22, b + 0.35, 0); armR.position.set(-0.22, b + 0.35, 0);
    armL.rotation.set(mode === 'talk' || mode === 'wave' ? -0.6 + Math.sin(ph * 2) * 0.4 : Math.sin(ph) * 0.1, 0, 0.2); armR.rotation.set(mode === 'work' ? -1 + Math.sin(ph * 3) * 0.5 : -Math.sin(ph) * 0.1, 0, -0.2);
    resetJoints(R); return;
  }
  const SX = R.sx || 0.22, HX = R.hx || 0.09;
  legL.scale.y = legR.scale.y = armL.scale.y = armR.scale.y = 1;
  torso.rotation.set(0, 0, 0); torso.position.set(0, 0.9, 0);
  legL.position.set(HX, 0.9, 0); legR.position.set(-HX, 0.9, 0);
  armL.position.set(SX, 1.36, 0); armR.position.set(-SX, 1.36, 0);
  legL.rotation.set(0, 0, 0); legR.rotation.set(0, 0, 0); armL.rotation.set(0, 0, 0.05); armR.rotation.set(0, 0, -0.05);
  resetJoints(R); const { kneeL, kneeR, elbowL, elbowR } = R, J = (j, x) => { if (j) j.rotation.x = x; };
  J(elbowL, -0.1); J(elbowR, -0.1);
  // the hands: round the handlebars or the rod, open as they talk, relaxed otherwise (the walk sets its own)
  const hp = mode === 'ride' || mode === 'fish' || mode === 'angle' || mode === 'work' ? 'grip' : mode === 'talk' || mode === 'wave' ? { flat: 0.6 } : 'open';
  for (const s of ['L', 'R']) { handShape(R, s, hp); handFlex(R, s, hp === 'open' ? 0.12 : 0, 0); }
  if (mode === 'walk' || mode === 'run') {
    poseGait(R, ph, speed, mode === 'run' ? true : run ?? false, true, g.userData.gait);
  } else if (mode === 'ride') {
    torso.position.set(0, 0.88, -0.18); torso.rotation.x = 0.35;
    legL.position.set(HX, 0.8, -0.25); legR.position.set(-HX, 0.8, -0.25);
    legL.rotation.x = -1.15 + Math.sin(ph) * 0.45; legR.rotation.x = -1.15 - Math.sin(ph) * 0.45;
    J(kneeL, 1.05 - Math.sin(ph) * 0.5); J(kneeR, 1.05 + Math.sin(ph) * 0.5);
    armL.position.set(SX - 0.02, 1.25, -0.05); armR.position.set(-SX + 0.02, 1.25, -0.05); armL.rotation.set(-0.9, 0, 0.1); armR.rotation.set(-0.9, 0, -0.1); J(elbowL, -0.5); J(elbowR, -0.5);
  } else if (mode === 'work') {
    const k = Math.sin(ph * 0.7);
    torso.rotation.x = 0.35 + k * 0.12; torso.position.y = 0.86;
    armL.rotation.x = -0.7 - k * 0.5; armR.rotation.x = -0.7 - k * 0.5; J(elbowL, -0.4 - 0.3 * k); J(elbowR, -0.4 - 0.3 * k);
    J(kneeL, 0.25); J(kneeR, 0.25);
  } else if (mode === 'wave') {
    armR.rotation.set(0, 0, -2.5 + Math.sin(ph * 3) * 0.2); J(elbowR, -0.5 + Math.sin(ph * 3) * 0.35);
  } else if (mode === 'sit') {
    torso.position.y = 0.47; legL.position.y = legR.position.y = 0.47; legL.rotation.x = legR.rotation.x = -1.5; J(kneeL, 1.45); J(kneeR, 1.45);
    armL.position.y = armR.position.y = 0.93; armL.rotation.x = armR.rotation.x = -0.25; J(elbowL, -0.9); J(elbowR, -0.9);
  } else if (mode === 'fish') { // on a low stool at the water's edge, both hands on the rod (src/game/fishing.js)
    torso.position.y = 0.47 + Math.sin(ph * 0.5) * 0.006; torso.rotation.x = 0.12; legL.position.y = legR.position.y = 0.47; legL.rotation.x = legR.rotation.x = -1.3; J(kneeL, 1.55); J(kneeR, 1.55);
    armL.position.y = armR.position.y = 0.93; armL.rotation.set(-0.7, 0, -0.3); armR.rotation.set(-0.65, 0, 0.12); J(elbowL, -0.5); J(elbowR, -0.5);
  } else if (mode === 'angle') { // standing at the water's edge, both hands on the rod out in front (the hero fishing: src/game/fishing.js); ph sways it
    torso.rotation.x = 0.06; torso.rotation.y = Math.sin(ph * 0.4) * 0.03;
    armL.rotation.set(-0.95 + Math.sin(ph * 0.5) * 0.03, 0, 0.32); armR.rotation.set(-0.8 + Math.sin(ph * 0.5) * 0.03, 0, -0.12); J(elbowL, -0.75); J(elbowR, -0.55);
  } else if (mode === 'talk') {
    standing(R, ph, 0.7, Math.sin(ph * 0.5) * 0.08);
    armL.rotation.x = -0.15 + Math.sin(ph * 1.3) * 0.2; armR.rotation.x = -0.1 - Math.sin(ph * 1.1) * 0.15;
    J(elbowL, -0.9 + Math.sin(ph * 1.3) * 0.35); J(elbowR, -0.5 - Math.sin(ph * 1.1) * 0.3);
  } else { // idle: breathe, shift weight
    standing(R, ph, 1, 0.035 * Math.sin(ph * 0.23));
    armL.rotation.x = Math.sin(ph * 0.3) * 0.05; armR.rotation.x = -Math.sin(ph * 0.3) * 0.05;
  }
}
// standing about (ph: seconds): breathing, and the weight resting on one leg for a while, then the other — the hips
// over the standing foot, the shoulders tilted back over them (contrapposto), the free knee eased and its heel up a
// touch. The feet stay planted. k scales the shift; ry turns the shoulders. (A figure with ankles keeps them flat.)
export function standing(R, ph, k = 1, ry = 0) {
  const { torso, legL, legR, armL, armR } = R, SX = R.sx || 0.22, HX = R.hx || 0.09;
  // (each person's own rhythm comes from their own ph; tanh holds the weight on a side, then shifts it across)
  const wgt = k * Math.tanh(2.4 * Math.sin(ph * 0.41 + 0.6)) / Math.tanh(2.4), sh = 0.032 * wgt, rz = 0.045 * wgt;
  // (breathing four times to each shift of the weight, so a clip of one whole shift loops cleanly: anims.js 'stand')
  const ty = 0.9 - 0.01 * Math.abs(wgt) + 0.004 * Math.sin(ph * 1.64);
  torso.position.set(sh, ty, 0); torso.rotation.set(0.01 * Math.sin(ph * 1.64), ry, rz);
  // the shoulders on the turned torso
  const c = Math.cos(rz), s = Math.sin(rz), cy = Math.cos(ry), sy = Math.sin(ry);
  armL.position.set(sh + SX * c * cy - 0.46 * s, ty + SX * s + 0.46 * c, -SX * sy); armR.position.set(sh - SX * c * cy - 0.46 * s, ty - SX * s + 0.46 * c, SX * sy);
  for (const [leg, knee, side, kk] of [[legL, R.kneeL, 'L', 1], [legR, R.kneeR, 'R', -1]]) {
    const free = Math.max(0, -kk * wgt); // (the leg the weight is off)
    const hx = sh + kk * HX * Math.cos(rz), hy = ty + kk * HX * Math.sin(rz); // (the hips tilt with the body: the free side drops)
    const fx = kk * (HX + 0.015 * free), fz = 0.05 * free, fy = ANKLE_H + 0.015 * free; // (the free foot a touch forward, its heel up)
    leg.position.set(hx, hy, 0);
    const dx = fx - hx, dy = fy - hy, g = Math.atan2(dx, -dy);
    if (knee) { const a = legAngles(-Math.hypot(dx, dy), fz); leg.rotation.set(-a.th, 0, g); knee.rotation.set(a.kn, 0, 0); footLevel(R, side, -0.18 * free); }
    else leg.rotation.set(0, 0, g);
  }
}
