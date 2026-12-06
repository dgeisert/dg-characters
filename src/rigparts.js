// The people of the game, in the style of the character creator (dev/creator.html): the same sculpted, dressed bodies
// (bodies.js) and the same face mesh (facemesh.js), cut into the parts of the shared
// animation rig (people.js): a torso with the head and everything worn on it, and four limbs in two halves
// each (hip / knee, shoulder / elbow). Every pose, gait and clip written for the rig drives them unchanged.
//
//   outfitOf(L, B)       → { kind, C, o, S }: a look (the fields at the top of people.js) as a figure for bodies.js —
//                          'woman' | 'man', its colours, what it wears, and its body shape sliders (BODY_SHAPES)
//   rigDims(L, B)        → where the rig's pivots go (shoulders, hips), how thick its limbs are, what sleeves it has
//   sculptTorso(L, B)    → BufferGeometry in the torso's space (origin at the hips, 0.9 m up; +z is the front);
//                          for the crowd (lod 1) the head is baked into it
//   rigHead(L, B)        → the head of the hero and the named cast: a live face mesh (it can talk and emote —
//                          group.userData.face), with the hat and whatever else the look wears on it
//   sculptLimb(o, part)  → BufferGeometry of half a limb: 'upper' hangs from the pivot, 'lower' from the knee / elbow;
//                          a leg with o.ankle leaves its shoe to part 'foot' (built about the knee, hung from the ankle: ankleOf)
//
// Extra look fields read here: `face` (a FACE_CAST key, or { shape, colours, style } for facemesh), `body` (BODY_SHAPES
// sliders over the build), `garment` (bodies.js GARMENTS), `neck` (NECKLINES), `fem`. Colours are the look's own.
import * as THREE from './three.js';
import { Kit } from './kit.js';
import { patternAt, sweep, pipe, hand, HAND_POSES, HAND_POSE_IDS, HAND_GRIP, pump, oxford, paw, mergeKit, dressTorso, figureDims, bodyShape, sleevesOf } from './bodies.js';
import { buildFaceSteps, faceParams, FACE_CAST, FACE_OPTIONS, SHAPES } from './facemesh.js';
import { drain } from './util.js';
import { HATS } from './hats.js';
import { armourTorso, armourLimb } from './armour.js';

// the hero and the named cast at full detail; the crowd (a look with lod: 1) with fewer segments and no fine seams
const ST = { k: 'smooth', smooth: true, seg: 9, sub: 2, detail: 1 }, ST_CROWD = { k: 'smooth', smooth: true, seg: 6, sub: 1, detail: 0 };
const lerp = (a, b, t) => a + (b - a) * t;
const tint = (hex, f) => { const n = parseInt(hex.slice(1), 16), c = (v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0'); return '#' + c((n >> 16) & 255) + c((n >> 8) & 255) + c(n & 255); };
const mix = (a, b, t) => { const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), c = (s) => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t); return '#' + ((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0'); };
const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const Y0 = 0.9; // bodies stand on the ground; the torso's origin is the hips

// The game's proportions: an animated-feature figure on the same rig (the bones, their lengths and every clip are
// unchanged). A big head on a short, thick neck; chunky, rounded limbs; big hands; heavy, rounded shoes; clothes that
// stand off the body like thick soft cloth with rolled, padded hems. 1 everywhere gives back the creator's figure.
//   body   the whole figure's height (the head and the girth make up for it)
//   girth  shoulders, chest, waist and hips
//   head   the whole head — face, hair, hat — scaled about the top of the neck
//   eyes   on top of the cartoon face's eye size (past the creator's slider range)
//   arms / legs / neck   limb thickness (BODY_SHAPES sliders, on top of the build)
//   hands / feet   the hands, the shoes (about the sole, so they stay on the ground; a shoe grows wider and taller more
//                  than longer: chunky, not clown-long)
//   sink   how far the big head sits down over the neck (m), so there's only a short, thick neck showing
//   cloth  how far sleeves and trouser legs stand off the limb
// the face on top of the cartoon option (FACE_OPTIONS.cartoon), and how far past each slider's range it may go
export const TOON_FACE = { headW: 0.06, jawW: 0.12, chinLen: -0.45, chinProj: -0.35, cheekFull: 0.35, cheekbones: -0.25, irisSize: 0.18, noseLen: -0.3, noseW: -0.1, noseBridge: -0.2, browThick: 0.25, mouthW: -0.2, lidDroop: -0.1 };
const TOON_PAST = { jawW: 0.08, chinLen: 0.2, irisSize: 0.15, cheekFull: 0.15, headH: 0.2, headW: 0.06 };
export const TOON = { head: 1.78, eyes: 1.36, body: 0.88, girth: 1.12, arms: 1.42, legs: 1.26, neck: 1.4, hands: 1.32, feet: 1.32, cloth: 1.1, sink: 0.045 };
// where the eyes and the crown are above the head's pivot (× the figure's height scale), and the eyes above the ground
// for a figure of height 1: what the cameras and the people looking at you aim for (convocam.js, director.js, main.js)
export const HEAD_EYE = 0.11 * TOON.head, HEAD_CROWN = 0.2 * TOON.head, EYE_HT = (1.47 - TOON.sink + HEAD_EYE) * TOON.body;

const SKIRTED = new Set(['swing', 'pencil', 'skirt', 'dress', 'longskirt', 'gown', 'tiered']);
const FEM_HAIR = new Set(['victory', 'bob', 'bun', 'long', 'ponytail', 'pigtails', 'braids', 'puffs']);
export function isFem(L) {
  if (L.fem !== undefined) return !!L.fem;
  const acc = L.acc || [];
  if (acc.some((a) => a === 'moustache' || a === 'beard' || a === 'goatee' || a === 'stubble')) return false;
  return SKIRTED.has(L.legs) || acc.includes('lipstick') || FEM_HAIR.has(L.style);
}
// the one skin a look has: its own, else its cast face's, so a face from the creator's cast and the body under it are
// always the same colour (the cast's looks give a face and no skin: their necks, arms and hands came out the default)
export function skinOf(L) {
  if (L.skin) return L.skin;
  const f = typeof L.face === 'string' ? FACE_CAST[L.face] : L.face && typeof L.face === 'object' ? L.face : null;
  return (f && f.colours && f.colours.skin) || '#d6a882';
}
// what's worn round the neck: the look's own `necklace` (bodies.js NECKLACES), or what its accessories say
export const necklaceOf = (L) => { const acc = L.acc || []; return L.necklace || (acc.includes('pearls') ? 'pearls' : acc.includes('necklace') ? 'chain' : null); };
const coatOf = (L) => L.coat || ((L.acc || []).includes('cardigan') ? 'cardigan' : null);
const coatColOf = (L) => { const c = coatOf(L); return L.coatCol || (c === 'cardigan' ? '#8a6a7a' : c === 'hiviz' ? '#d8e020' : '#5a4a3a'); };
const TAILORED = new Set(['jacket', 'blazer', 'longcoat']);

// ---------------------------------------------------------------- a look, as a figure for bodies.js
export function outfitOf(L, B) {
  if (L.figure) return figureOutfit(L);
  const fem = isFem(L) && !L.unisex, acc = L.acc || [], coat = coatOf(L), cc = coatColOf(L), skin = skinOf(L), top = L.top || '#556b3e', bottom = L.bottom || (fem && SKIRTED.has(L.legs) ? top : '#3a3a40');
  const S = bodyShape({ shoulders: 1 + 0.5 * (B.sw - 1), chest: 1 + 0.5 * ((B.sd || 1) - 1), belly: B.belly || 0, arms: 1 + 0.6 * (B.lw - 1), legs: 1 + 0.5 * (B.lw - 1), neck: 1 + 0.35 * (B.lw - 1), ...(fem ? { hips: 1 + 0.4 * (B.sw - 1) + 0.15 * (B.belly || 0) } : {}), ...(B.shape || {}) }, L.body);
  S.arms *= TOON.arms; S.legs *= TOON.legs; S.neck *= TOON.neck; S.shoulders *= TOON.girth; S.chest *= TOON.girth; S.waist *= TOON.girth; S.hips *= TOON.girth;
  S.height *= TOON.body;
  // other folk (a race's `bodyX`): past the sliders' ranges — a dwarf's barrel, an orc's shoulders (belly: added on)
  if (L.bodyX) for (const k in L.bodyX) if (S[k] !== undefined) S[k] = k === 'belly' ? S[k] + L.bodyX[k] : S[k] * L.bodyX[k];
  if (L.smoothBody) S.smooth = true; // (bodies.js interpSmooth: the sections joined by a curve, not a step between each)
  if (fem) {
    const legs = L.legs || 'skirt', skirted = SKIRTED.has(legs), one = legs === 'dress' || bottom === top;
    const neckline = L.neck || (coat || L.sleeves === 'long' ? 'modest' : !skirted ? 'blouse' : legs === 'swing' && !L.sleeves ? 'off' : 'modest');
    const o = { neckline, skirt: ({ swing: 'circle', skirt: 'aline', dress: 'aline', longskirt: 'long', pencil: 'pencil', gown: 'gown', tiered: 'tiered' })[legs] || 'slacks', hem: L.hem || ({ swing: 0.44, skirt: 0.56, dress: 0.46, pencil: 0.42, longskirt: 0.16, tiered: 0.22 })[legs],
      rig: true, apron: acc.includes('apron'), necklace: necklaceOf(L), flare: L.flare, gloves: undefined, pattern: ['polka', 'stripes', 'check'].includes(L.pattern) ? L.pattern : null, collar: !!L.collar || neckline === 'modest' && !!L.collarCol, buckle: !!L.buckle,
      sleeves: coat ? 'long' : L.sleeves && L.sleeves !== 'short' ? (L.sleeves === 'rolled' ? 'rolled' : L.sleeves) : undefined };
    const C = { skin, dress: skirted && one ? top : bottom, top: coat ? cc : top, dress2: L.beltCol, shoes: L.shoes || '#3a2418', collar: L.collarCol, apron: L.apronCol || '#f0ece0', beads: L.beadCols, ribbon: L.ribbonCol, pat: L.patCol, petticoat: L.patCol2, tights: L.tights };
    o.sleeves = sleevesOf('woman', o);
    // a striped or checked blouse or dress has its sleeves cut from the same cloth (sculptLimb's pat)
    const sleevePat = !coat && (o.pattern === 'stripes' || o.pattern === 'check') ? { kind: o.pattern, col: L.patCol || '#f6efe0' } : null;
    return { kind: 'woman', fem, C, o, S, sleeveCol: C.top, sleevePat };
  }
  const soft = coat && !TAILORED.has(coat); // a cardigan, a hoodie, a work vest: worn as the shirt
  const garment = L.garment || (TAILORED.has(coat) ? 'suit' : L.pattern === 'guayabera' && !coat ? 'guayabera' : L.sleeves === 'none' ? 'singlet' : 'shirt');
  const o = { garment, tie: acc.includes('tie'), waistcoat: acc.includes('waistcoat'), braces: acc.includes('braces'), apron: acc.includes('apron'), overalls: L.legs === 'overalls', necklace: necklaceOf(L),
    pattern: ['stripes', 'pinstripe', 'check'].includes(L.pattern) ? L.pattern : null, pockets: L.hat === 'peaked' || L.uniform ? 'uniform' : null, square: acc.includes('pocketsquare'),
    sleeves: garment === 'shirt' || garment === 'guayabera' ? (soft ? 'long' : L.sleeves || 'long') : undefined };
  const C = { skin, beads: L.beadCols, ribbon: L.ribbonCol, shirt: soft ? cc : top, pleat: L.pattern === 'guayabera' ? L.patCol : undefined, pat: L.patCol, trousers: bottom, jacket: L.jacketCol || (coat ? cc : garment === 'dinner' || garment === 'tunic' ? top : cc), lapel: L.lapelCol, tie: L.tieCol,
    vest: L.vestCol, belt: L.beltCol, square: L.squareCol, apron: L.apronCol || '#e8e4d8', braces: L.bracesCol, board: L.boardCol, stripe: L.stripeCol };
  if (garment === 'dinner' || garment === 'tunic' || garment === 'suit') C.shirt = L.shirtCol || (coat ? top : '#f6f2e6');
  o.sleeves = sleevesOf('man', o);
  // a striped polo or T-shirt, a checked shirt: the sleeves in the same cloth (a dress shirt's fine stripes stay on its body)
  const knit = garment === 'polo' || garment === 'tshirt', sleevePat = o.sleeves !== 'jacket' && !soft && ((knit && (o.pattern === 'stripes' || o.pattern === 'check')) || (garment === 'shirt' && o.pattern === 'check')) ? { kind: o.pattern, col: L.patCol || tint(C.shirt, 0.72) } : null;
  return { kind: 'man', fem, C, o, S, sleeveCol: o.sleeves === 'jacket' ? C.jacket : C.shirt, sleevePat };
}
// A creator figure as it is (dev/creator.html, the style lab's street: src/art/styles/scene.js): `L.figure` is
// { kind: 'woman' | 'man', C: bodies.js colours, o: makeBody's figure options, build, body: BODY_SHAPES sliders },
// put on the rig at the game's proportions instead of being read off a look. What only makeBody's static poses had
// (the hand on the hip, the raised cigar hand, the trumpet, the bangle, the shoe strap) the rig hasn't.
function figureOutfit(L) {
  const f = L.figure, kind = f.kind === 'man' ? 'man' : 'woman', fem = kind === 'woman', skin = skinOf(L);
  const S = bodyShape(f.build, f.body);
  S.arms *= TOON.arms; S.legs *= TOON.legs; S.neck *= TOON.neck; S.shoulders *= TOON.girth; S.chest *= TOON.girth; S.waist *= TOON.girth; S.hips *= TOON.girth;
  S.height *= TOON.body;
  const { pose, prop, gloves, heels, strap, bangle, build, body, ...o } = f.o || {}; void pose; void prop; void gloves; void heels; void strap; void bangle; void build; void body;
  const C = { ...(f.C || {}), skin };
  if (fem) {
    o.rig = true; C.top = C.top || C.dress;
    o.sleeves = sleevesOf('woman', o);
    const sleevePat = o.sleeves !== 'none' && (o.pattern === 'stripes' || o.pattern === 'check') ? { kind: o.pattern, col: C.pat || '#f6efe0' } : null; // (no sleeves: bare arms)
    return { kind, fem, C, o, S, sleeveCol: C.top, sleevePat };
  }
  if (!C.jacket) C.jacket = o.garment === 'suit' ? '#5a4a44' : '#f6f2e6';
  o.sleeves = sleevesOf('man', o);
  const knit = o.garment === 'polo' || o.garment === 'tshirt', sleevePat = o.sleeves !== 'jacket' && ((knit && (o.pattern === 'stripes' || o.pattern === 'check')) || ((o.garment || 'shirt') === 'shirt' && o.pattern === 'check')) ? { kind: o.pattern, col: C.pat || tint(C.shirt || '#f6f2e6', 0.72) } : null;
  return { kind, fem, C, o, S, sleeveCol: o.sleeves === 'jacket' ? C.jacket : C.shirt, sleevePat };
}
// A creator character (its face parameters P, its body kind, sliders, clothes and colours) as a look for the rig
// (people.js makePerson): the creator and the style lab show their people as the game builds them.
export function creatorLook(P, kind, C = {}, o = {}, body = {}, build) {
  const fem = kind === 'woman', L = { fem, faceP: P, skin: P.colours.skin, build: 'average', ht: 1, acc: [], figure: { kind, C, o, body, build } };
  if (fem) {
    const sk = o.skirt || 'circle';
    L.legs = sk === 'slacks' ? 'trousers' : sk === 'gown' ? 'gown' : 'skirt'; L.bottom = C.dress; L.top = C.top || C.dress;
    L.shoes = C.shoes; if (C.tights) L.tights = C.tights; if (o.gloves) L.gloves = C.glove || '#f6f2e6';
  } else {
    L.legs = o.legs === 'shorts' ? 'shorts' : 'trousers'; L.bottom = C.trousers; L.top = C.shirt;
    L.shoes = C.shoe; if (C.toe && C.toe !== C.shoe) L.shoeToe = C.toe;
    if (o.pose === 'cigar') L.acc.push('cigar'); // (in the mouth, as the game's El Hombre has it)
  }
  return L;
}
// the figure for a look: where the rig's pivots go, how thick its limbs are, what its sleeves are
export function rigDims(L, B) {
  const F = outfitOf(L, B), D = figureDims(F.kind, F.S, F.o);
  return { fem: F.fem, arm: D.ar, leg: D.lr, sh: D.sh[0], sx: D.sh[0], hx: D.hipX, sleeves: D.sleeves, sleeveCol: F.sleeveCol, sleevePat: F.sleevePat, neck: D.neck, S: F.S, be: F.S.belly };
}

// ---------------------------------------------------------------- the torso and everything worn on it
// (sculptTorsoSteps: the same, a step at a time — src/occupants.js builds people over several frames)
export function sculptTorso(L, B) { return drain(sculptTorsoSteps(L, B)); }
export function* sculptTorsoSteps(L, B) {
  const lod = L.lod || 0, st = lod ? ST_CROWD : ST, k = new Kit(st), F = outfitOf(L, B), acc = L.acc || [];
  const t = new Kit(st), D = dressTorso(t, F.kind, F.C, F.o, F.S);
  // fantasy clothes and armour over it (armour.js): L.gearV is the game's resolved gear (CozyHearth's gear.js resolveGear)
  const glow = L.gearV ? armourTorso(t, D, L.gearV, F.fem) : [];
  // a skirt is cut out into a mesh of its own that rides the legs (skinSkirt; people.js addSkirt)
  let skirt = null;
  if (D.skirtV) {
    const [a, b] = D.skirtV, part = (lo, hi) => { const p = new Kit(st); p.pos = t.pos.slice(lo, hi); p.nrm = t.nrm.slice(lo, hi); p.col = t.col.slice(lo, hi); return p; };
    const s = mergeKit(new Kit(st), part(a, b), 0, -Y0, 0), rest = part(0, a), tail = part(b, t.pos.length);
    mergeKit(k, rest, 0, -Y0, 0); mergeKit(k, tail, 0, -Y0, 0);
    skirt = s.mesh(null).geometry; skinSkirt(skirt, D.hipX, F.o.skirt); skirt.userData.kind = F.o.skirt; skirt.userData.tris = s.pos.length / 9;
  } else mergeKit(k, t, 0, -Y0, 0);
  const R = D.R.map((r) => [r[0] - Y0, ...r.slice(1)]);
  const at = (y) => { for (let i = 1; i < R.length; i++) if (y >= R[i][0]) { const a = R[i - 1], b = R[i], u = (a[0] - y) / (a[0] - b[0]); return a.map((v, q) => lerp(v, b[q], u)); } return R[R.length - 1]; };
  const fz = (y, x = 0) => { const r = at(y), u = Math.min(0.98, Math.abs(x) / r[1]); return r[5] + r[2] * Math.pow(1 - Math.pow(u, r[4]), 1 / r[4]); };
  const bz = (y, x = 0) => { const r = at(y), u = Math.min(0.98, Math.abs(x) / r[1]); return r[5] - r[3] * Math.pow(1 - Math.pow(u, r[4]), 1 / r[4]); };
  // what hangs on the body, whoever wears it
  if (acc.includes('scarf')) k.torus(0.058, 0.024, L.scarfCol || '#c84a3a', 0, 0.535, -0.012, Math.PI / 2, 0, 0, Math.PI * 2, 0.7);
  if (acc.includes('backpack')) { const pc = L.packCol || '#5a6a3a'; k.rbox(0.24, 0.3, 0.11, 0.03, pc, 0, 0.3, bz(0.3) - 0.05); k.rbox(0.16, 0.1, 0.03, 0.01, tint(pc, 0.85), 0, 0.22, bz(0.3) - 0.115); for (const s of [-1, 1]) k.box(0.035, 0.2, 0.01, tint(pc, 0.7), s * 0.09, 0.4, fz(0.4, 0.09) + 0.004); }
  if (acc.includes('satchel')) { k.rbox(0.07, 0.17, 0.22, 0.02, '#7a5a3a', -(D.sh[0] + 0.08), 0.06, 0); pipe(k, [[-(D.sh[0] + 0.05), 0.12, 0.02], [-0.08, 0.3, fz(0.3, 0.08) + 0.005], [0.06, 0.47, fz(0.47, 0.06) + 0.005], [0.1, 0.52, 0]], 0.012, '#7a5a3a', { t: 0.004, sub: 2, n: 4 }); }
  // a handbag isn't on the torso: it hangs from the upper forearm (sculptBag, people.js)
  if (acc.includes('binoculars')) k.rbox(0.11, 0.055, 0.05, 0.015, '#2a2a2a', 0, 0.4, fz(0.4) + 0.03);
  yield;
  const face = lod ? yield* bakeHead(k, L, D) : null; // the crowd's heads are part of the body (all but the skin of the face, which moves: people.js)
  const g = k.mesh(null).geometry; g.userData.tris = k.tris; if (skirt) g.userData.skirt = skirt; if (face) g.userData.face = face; g.userData.glow = glow.map(([x, y, z, r, c]) => [x, y - Y0, z, r, c]); return g;
}

// ---------------------------------------------------------------- the skirt, riding the legs
// A skirt (torso space: hips at y = 0) is skinned to five bones (people.js addSkirt): 0 the torso, 1 / 2 the left /
// right thigh, 3 / 4 the left / right shin. Down from the hips it goes over to the legs — each side to its own leg,
// the middle shared between them — and below the knee (a long skirt, a gown) to the shins. The leg bones are not the
// legs themselves but a skirt's idea of them (people.js SkirtBone): a walk only sways it, sitting drapes it over the lap.
// how far either side of the middle the cloth goes over from one leg to the other: the middle of the skirt hangs between
// the knees (a knee brought up doesn't open a gap down its inside); not so far that the far side of the skirt lifts off
// the other leg when one kicks
export const SKIRT_SPREAD = { circle: 0.2, aline: 0.2, tiered: 0.2, pencil: 0.18, long: 0.22, gown: 0.2 };
export const SKIRT_KNEE = 0.44; // the knee below the hip pivot (people.js: legs 0.88 long, hinged at JOINT = 0.5)
// Where, down the skirt, the cloth turns down over the knee when she sits (the shin bones hang from there). A skirt to the
// knee would otherwise end at the knee and stick out over it like a tray: sitting draws it up the thigh, so the last of
// it (SKIRT_DROP) is let fall over the front of the knee instead. A short skirt (its hem well above the knee) stays on the
// lap; a long one already turns down at the knee.
export const SKIRT_DROP = 0.14;
export const skirtFold = (hem) => (hem < SKIRT_KNEE - 0.03 || hem > SKIRT_KNEE + 0.12 ? SKIRT_KNEE : Math.max(0.28, Math.min(SKIRT_KNEE, hem - SKIRT_DROP)));
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function skinSkirt(g, hx, kind) {
  const P = g.attributes.position, n = P.count, SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4), K = SKIRT_KNEE, w = [0, 0, 0, 0, 0], SP = SKIRT_SPREAD[kind] || 0.15;
  let hem = 0; for (let i = 0; i < n; i++) hem = Math.max(hem, -P.getY(i));
  const F = skirtFold(hem), lo = F < K ? 0.1 : 0.14; // (a knee-length skirt turns down over the knee in a shorter bend)
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i);
    const leg = sstep(0.12, -0.24, y), left = sstep(-SP, SP, x), shin = sstep(-F - 0.02, -F - 0.02 - lo, y);
    w[0] = 1 - leg; w[1] = leg * left * (1 - shin); w[2] = leg * (1 - left) * (1 - shin); w[3] = leg * left * shin; w[4] = leg * (1 - left) * shin;
    // the four heaviest (there are five), renormalised
    const ord = [0, 1, 2, 3, 4].sort((p, q) => w[q] - w[p]).slice(0, 4); let sum = 0; for (const j of ord) sum += w[j];
    ord.forEach((j, c) => { SI[i * 4 + c] = j; SW[i * 4 + c] = w[j] / sum; });
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  g.userData.hx = hx; g.userData.fold = F; g.userData.hem = hem;
  return g;
}

// ---------------------------------------------------------------- the head: the creator's face mesh
// A look's face. `face` names one of the creator's cast (FACE_CAST) or gives { shape, colours, style }; without it a
// face is made for the look — a blend of two of the cast's, nudged, the same every time for the same look — so the
// two hundred named characters and the crowd all differ. What the look says of hair, skin and make-up goes on top.
// the cast faces a made-up face is blended from: younger and older, for women and men
const ANCHORS = { f: { young: ['woman', 'cantante', 'chica', 'senora'], old: ['abuela', 'senora'] }, m: { young: ['man', 'musico', 'joven', 'gordo'], old: ['capitan', 'viejo', 'gordo'] } };
// the look's haircut (people.js HAIRSTYLES, or any of facemesh.js HAIR_STYLES by name) as the face mesh's
const HAIR = { slick: 'slick', quiff: 'pompadour', pompadour: 'pompadour', sidepart: 'slick', short: 'crop', buzz: 'buzz', messy: 'curls', spiky: 'flattop', flattop: 'flattop', fringe: 'pixie', pixie: 'pixie',
  afro: 'afro', wild: 'afro', mohawk: 'crop', balding: 'balding', bald: 'none', curls: 'curls', crop: 'crop',
  long: 'waves', waves: 'waves', ponytail: 'ponytail', braids: 'braids', pigtails: 'braids', locs: 'braids', mullet: 'waves', bob: 'bob', curly: 'curls', bun: 'updo', updo: 'updo', topknot: 'updo', victory: 'victory', puffs: 'updo' };
// what a look's accessories say of facial hair (a look can also give `beard` and `moustache` by name)
const BEARD_ACC = { beard: 'full', goatee: 'goatee', stubble: 'stubble', sideburns: 'sideburns', chinstrap: 'chinstrap', muttonchops: 'muttonchops', vandyke: 'vandyke' };
export const GAME_FACE = 'cartoon'; // the face style the game builds its people in (a FACE_OPTIONS key)
const NATIVE_HAT = { panama: 'panama', sunhat: 'sunhat' };
// the number a look's face is drawn from when it has no faceSeed: a hash of what it wears (so the crowd differ). A look
// given this as its faceSeed keeps the face it had, and then keeps it through any change of clothes
export const faceSeedOf = (L) => hash([L.skin, L.hair, L.style, L.top, L.bottom, L.hat, (L.acc || []).join(), L.seed].join('|'));
export function faceOf(L, lod = 0) {
  // a creator face as it is (creatorLook): only the game's proportions on top
  if (L.faceP) {
    const F = L.faceP, P = { option: lod ? 'crowd' : F.option, cast: F.cast, shape: { ...F.shape }, colours: { ...F.colours }, style: { ...F.style } };
    for (const [k, , , mn, mx] of SHAPES) if (TOON_FACE[k]) P.shape[k] = Math.min(mx + (TOON_PAST[k] || 0), Math.max(mn - (TOON_PAST[k] || 0), P.shape[k] + TOON_FACE[k]));
    P.shape.eyeSize *= TOON.eyes;
    return P;
  }
  const fem = isFem(L), acc = L.acc || [], given = typeof L.face === 'string' ? FACE_CAST[L.face] : null, own = L.face && typeof L.face === 'object' ? L.face : null;
  const grey = ['#c8c8c0', '#9a9a98', '#e0dcd4', '#a8a49c'].includes(L.hair);
  let P;
  if (given) P = faceParams(L.face, 'classic');
  else {
    // which face: a number of its own when the look gives one (faceSeed: a character creator's — the face then stays the
    // same face whatever is worn, whatever colour the hair is), else one drawn from what the look wears
    const pinned = Number.isFinite(L.faceSeed), old = grey && !pinned;
    let h = pinned ? L.faceSeed >>> 0 : faceSeedOf(L); if (lod) h = h % 7; // the crowd shares a few heads
    let s = (h * 7919 + 13) % 2147483647 || 1; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); rnd(); rnd(); rnd();
    const pool = ANCHORS[fem ? 'f' : 'm'], la = old ? pool.old : pool.young, all = [...new Set([...pool.young, ...pool.old])];
    const ca = la[Math.floor(rnd() * la.length)], others = all.filter((c) => c !== ca), cb = others[Math.floor(rnd() * others.length)], t = old ? rnd() * 0.45 : rnd() * 0.8;
    const list = [ca], ia = 0, A = FACE_CAST[ca], Bc = FACE_CAST[cb], shape = {};
    for (const [key, , , mn, mx, d] of SHAPES) shape[key] = Math.min(mx, Math.max(mn, lerp(A.shape[key] ?? d, Bc.shape[key] ?? d, t) + (rnd() - 0.5) * 0.3 * (mx - mn)));
    P = { option: 'classic', cast: list[ia], shape, colours: { ...A.colours }, style: { ...A.style, mole: rnd() < 0.15 } };
    if (own) { Object.assign(P.shape, own.shape); Object.assign(P.colours, own.colours); Object.assign(P.style, own.style); }
  }
  // the game's faces are the creator's rounded cartoon style (FACE_OPTIONS.cartoon: big eyes, a button nose, soft
  // full cheeks), built at the game's sizes
  const toon = FACE_OPTIONS[GAME_FACE].shape || {};
  for (const [k, , , mn, mx] of SHAPES) if (toon[k]) P.shape[k] = Math.min(mx, Math.max(mn, P.shape[k] + toon[k]));
  // and rounder still for the game's proportions: a wide soft face, full cheeks, a small chin, a button nose, big irises
  // under strong brows (past the creator's slider ranges where it says so)
  for (const [k, , , mn, mx] of SHAPES) if (TOON_FACE[k]) P.shape[k] = Math.min(mx + (TOON_PAST[k] || 0), Math.max(mn - (TOON_PAST[k] || 0), P.shape[k] + TOON_FACE[k]));
  P.shape.eyeSize *= TOON.eyes;
  P.option = lod ? 'crowd' : 'game';
  const skin = skinOf(L), set = !given || L.skin !== undefined; // a cast face keeps its own colouring unless the look gives a skin
  P.colours.skin = skin;
  if (set) Object.assign(P.colours, { skin, lips: mix(tint(skin, 0.8), '#9a3a3a', 0.4), iris: '#2a1a10', shadow: mix(skin, '#6a3a30', 0.3), blush: mix(skin, '#c8604a', fem ? 0.22 : 0.06) });
  if (L.hair) P.colours.hair = L.hair;
  if (L.eyeCol) P.colours.iris = L.eyeCol;
  if (acc.includes('lipstick')) P.colours.lips = L.lipCol || '#b8202a';
  if (L.style || !given) { const st = HAIR[L.style] || (fem ? 'bob' : 'crop'); P.style.hair = st === 'bob' && !fem ? 'crop' : st; P.style.long = st === 'waves' || (st === 'bob' && fem); }
  if (L.beard !== undefined || !given || acc.length) { const b = acc.map((a) => BEARD_ACC[a]).find(Boolean); P.style.beard = L.beard !== undefined ? L.beard : b || (given ? P.style.beard || false : false); }
  if (L.moustache !== undefined) P.style.moustache = L.moustache;
  else if (!given || acc.length) { P.style.moustache = acc.includes('moustache') ? (grey || L.walrus ? 'walrus' : true) : (given ? P.style.moustache : false); P.style.earrings = acc.includes('earrings') ? (L.earrings || 'hoops') : L.earrings || false; P.style.earCol = L.earCol; }
  if (!given) P.style.lashes = fem;
  const hat = L.hat || null;
  // every hat is the face mesh's own now (hats.js), fitted to the head and hair it goes on; the hat's
  // own defaults colour it when the look doesn't
  P.style.hat = hat && HATS.includes(hat) ? hat : 'none';
  P.style.hatCol = hat === 'straw' ? undefined : L.hatCol; P.style.band = hat === 'straw' ? L.hatCol : L.bandCol;
  if (hat === 'headscarf' || hat === 'hood' || hat === 'wimple' || hat === 'turban' || hat === 'coif') { P.style.hair = 'none'; P.style.long = false; }           // all the hair is under it
  else if (hat && (P.style.hair === 'updo' || P.style.hair === 'slick')) P.style.hair = 'crop';  // flattened under the hat: no quiff or bun through the crown
  // other folk (facemesh.js folkFeatures): a race's face-shape offsets and head features, from the game's race data
  if (L.faceShape) for (const [k, , , mn, mx] of SHAPES) if (L.faceShape[k]) P.shape[k] = Math.min(mx + (TOON_PAST[k] || 0), Math.max(mn - (TOON_PAST[k] || 0), P.shape[k] + L.faceShape[k]));
  // a character creator's own adjustments to this face (faceTweak: { a SHAPES key: -1..1 }): 0 leaves the feature as
  // the face has it, ±1 takes it half its slider's range towards that end (or to the end, when that is nearer) — so
  // no value is ever out of range, and the middle of a slider is always the face as it came
  if (L.faceTweak) for (const [k, , , mn, mx] of SHAPES) {
    const c = Math.max(-1, Math.min(1, +L.faceTweak[k] || 0)); if (!c) continue;
    const m = k === 'eyeSize' ? TOON.eyes : 1, lo = (mn - (TOON_PAST[k] || 0)) * m, hi = (mx + (TOON_PAST[k] || 0)) * m, v = P.shape[k];
    P.shape[k] = v + c * Math.min(Math.max(0, c > 0 ? hi - v : v - lo), 0.5 * (hi - lo));
  }
  // a look's own eye scale on top of everything (eyeScale: the figurine line-up's big glossy eyes, past the sliders)
  if (L.eyeScale) P.shape.eyeSize *= L.eyeScale;
  if (L.irisScale) P.shape.irisSize *= L.irisScale;
  if (L.feat) { Object.assign(P.style, L.feat); if (L.feat.beak) P.colours.lips = L.feat.beakCol || '#3a3430'; /* (what lip shows at a beak's gape reads as the beak's edge) */ else if (L.feat.snout) P.colours.lips = mix(P.colours.skin, '#000000', 0.12); else if (L.feat.muzzle3d && L.feat.figurine) P.colours.lips = mix(L.feat.muzzleCol || '#f6efe2', '#b87878', 0.3); /* (a kitten's mouth: no lips to speak of) */ if (L.feat.topEars || L.feat.ears === 'none') P.style.earrings = false; }
  if (L.browCol) P.colours.brow = L.browCol;
  return P;
}
// what the face mesh doesn't make itself: the other hats, facial hair, glasses, a cigar, a flower — built by the old
// rig's measure (eyes 0.69 above the hips, the brim line at 0.78, a head 0.09 wide) and fitted to this head
function headExtras(L, rig, st) {
  const acc = L.acc || [], hair = L.hair || '#3a2a20', R = rig.R, W = R.rx / 0.078, out = new Kit(st), FWD = 0.022;
  const fit = (t, s, ya, yb, za, zb) => { for (let i = 0; i < t.pos.length; i += 3) { out.pos.push(t.pos[i] * s, (t.pos[i + 1] - ya) * s + yb, (t.pos[i + 2] - za) * s + zb); out.nrm.push(t.nrm[i], t.nrm[i + 1], t.nrm[i + 2]); out.col.push(t.col[i], t.col[i + 1], t.col[i + 2]); } };
  const eye = rig.eyes && rig.eyes[0] ? rig.eyes[0].position : new THREE.Vector3(0.031, 0.107, 0.083), t = new Kit(st);
  faceAcc(t, L, acc, hair);
  if (t.pos.length) fit(t, 0.84 * W, 0.69, eye.y, 0.092, eye.z + R.eye.re * 0.9);
  if (acc.includes('cigar') && rig.pts && rig.pts.mouthL) { // in the corner of the mouth, on the face's own lip line: its end just between the lips, angled off to the side and drooping a touch
    const m = rig.pts.mouthL, d = new THREE.Vector3(0.38, -0.16, 1).normalize(), len = 0.072, rr = 0.0078;
    const a = [m[0] - d.x * 0.012, m[1] - d.y * 0.012, m[2] - d.z * 0.012], b = [m[0] + d.x * len, m[1] + d.y * len, m[2] + d.z * len];
    out.limb(a, b, rr, rr * 1.04, '#6a3a20', 0.5); const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    out.limb(at(0.42), at(0.49), rr * 1.09, rr * 1.09, '#e0b048', 0.5); // (the band)
    out.sphere(rr * 0.95, '#e8603a', b[0] - d.x * 0.002, b[1] - d.y * 0.002, b[2] - d.z * 0.002, 1, 1, 1, 0.4); // the lit end
  }
  return out;
}
const OWN = () => new THREE.MeshLambertMaterial({ vertexColors: true });
export function rigHead(L, B) { return drain(rigHeadSteps(L, B)); }
export function* rigHeadSteps(L, B) {
  const D = rigDims(L, B), g = yield* buildFaceSteps(faceOf(L, 0)), ex = headExtras(L, g.userData.face, ST);
  if (ex.pos.length) { const m = ex.mesh(OWN()); m.name = 'extras'; g.add(m); }
  g.position.set(0, D.neck[1] - Y0 - TOON.sink, D.neck[2]); g.scale.setScalar(TOON.head * (L.headScale || 1)); g.name = 'head';
  g.traverse((o) => { if (o.isMesh) o.userData.ownMat = true; });   // the face keeps its own materials (two-sided hair, the mouth)
  return g;
}
// the crowd's head: the same face mesh at a coarse size, put into the torso's own mesh — all but the skin of the face
// (with its brows, lashes and lips) and the facial hair, which come back { geo, hair, at } to ride on the torso as meshes
// of their own with the sixteen morph targets (shared between faces of a shape: facemesh.js opt.share), so a passer-by can frown,
// blink and cry out (moods.js). The dark of the mouth and the upper teeth go in with the rest, for when it
// opens; the lower teeth and the tongue, which ride a jaw the crowd hasn't got, stay out.
const HIDDEN = new Set(['face', 'facehair', 'tongue', 'teethLower']);
const MORPH_SHARE = new Map();
function* bakeHead(K, L, D) {
  const g = yield* buildFaceSteps(faceOf(L, 1), undefined, { share: MORPH_SHARE }), ex = headExtras(L, g.userData.face, ST_CROWD), ox = 0, oy = D.neck[1] - Y0 - TOON.sink, oz = D.neck[2], HS = TOON.head * (L.headScale || 1);
  const rig = g.userData.face, faceGeo = rig.mesh.geometry, hairGeo = rig.hair ? rig.hair.geometry : null; // (kept: the rest is disposed of below)
  rig.mesh.geometry = new THREE.BufferGeometry(); if (rig.hair) rig.hair.geometry = new THREE.BufferGeometry();
  g.updateMatrixWorld(true);
  const c0 = new THREE.Vector3(0, 0.1, 0.02), P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], N = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), cen = new THREE.Vector3(), nm = new THREE.Matrix3(), col = new THREE.Color();
  yield;
  const parts = []; g.traverse((m) => { if (m.isMesh && !HIDDEN.has(m.name)) parts.push(m); });
  // the eyes (each ball with its iris and glints) come out as meshes of their own, in their own frame about their
  // centres, so they can turn to look at things (people.js, facemesh.js aimEyes); the rest goes into the body
  const eyeOf = (m) => { for (let p = m; p; p = p.parent) if (p.name === 'eye') return p; return null; }, eyeK = new Map();
  const eyeKit = (e) => { let E = eyeK.get(e); if (!E) { const inv = e.matrixWorld.clone().invert(); E = { K: new Kit(ST_CROWD), inv, nInv: new THREE.Matrix3().getNormalMatrix(inv) }; eyeK.set(e, E); } return E; };
  const _ev = new THREE.Vector3(), _en = new THREE.Vector3();
  for (const m of parts) {
    const eye = eyeOf(m), E = eye ? eyeKit(eye) : null;
    const geo = m.geometry, pa = geo.attributes.position, na = geo.attributes.normal, ca = geo.attributes.color, I = geo.index ? geo.index.array : null, n = I ? I.length : pa.count;
    let both = false; for (let p = m; p; p = p.parent) if (p.name === 'hat') both = true;   // a brim shows its underside
    nm.getNormalMatrix(m.matrixWorld); if (!ca) col.copy(m.material.color);
    for (let i = 0; i < n; i += 3) {
      const id = [I ? I[i] : i, I ? I[i + 1] : i + 1, I ? I[i + 2] : i + 2];
      for (let q = 0; q < 3; q++) { P[q].fromBufferAttribute(pa, id[q]).applyMatrix4(m.matrixWorld); if (na) N[q].fromBufferAttribute(na, id[q]).applyMatrix3(nm).normalize(); }
      e1.subVectors(P[1], P[0]); e2.subVectors(P[2], P[0]); e1.cross(e2); cen.copy(P[0]).add(P[1]).add(P[2]).multiplyScalar(1 / 3).sub(c0);
      const inward = e1.dot(cen) < 0, order = inward ? [0, 2, 1] : [0, 1, 2];
      const put = (ord, flip) => { for (const q of ord) {
        const nn = na ? N[q] : e1.clone().normalize(), sgn = (na ? (nn.dot(cen) < 0 ? -1 : 1) : (inward ? -1 : 1)) * (flip ? -1 : 1), T = E ? E.K : K;
        if (E) { _ev.copy(P[q]).applyMatrix4(E.inv); T.pos.push(_ev.x, _ev.y, _ev.z); _en.copy(nn).applyMatrix3(E.nInv).normalize(); T.nrm.push(_en.x * sgn, _en.y * sgn, _en.z * sgn); } // (the eye's own frame, the head's units)
        else { T.pos.push(P[q].x * HS + ox, P[q].y * HS + oy, P[q].z * HS + oz); T.nrm.push(nn.x * sgn, nn.y * sgn, nn.z * sgn); }
        if (ca) T.col.push(ca.getX(id[q]), ca.getY(id[q]), ca.getZ(id[q])); else T.col.push(col.r, col.g, col.b); } };
      put(order, false); if (both) put([order[0], order[2], order[1]], true);
    }
    if (geo.index && n > 3000) yield; // (the face itself is the big one)
  }
  for (let i = 0; i < ex.pos.length; i++) ex.pos[i] *= HS;
  mergeKit(K, ex, ox, oy, oz);
  g.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); if (m.material.dispose) m.material.dispose(); } });
  // each eye: its geometry, where its centre is in the torso's frame, its resting turn, and which lid closes over it
  const eyes = [...eyeK].map(([e, E]) => { const geo = E.K.mesh(null).geometry; geo.userData.shared = true; return { geo, at: [e.position.x * HS + ox, e.position.y * HS + oy, e.position.z * HS + oz], rest: e.quaternion.toArray(), blink: e.userData.blink }; });
  return { geo: faceGeo, hair: hairGeo, at: [ox, oy, oz], scale: HS, pts: rig.pts, eyes }; // (pts: where things touch the face, anims.js Poser.face)
}
// facial hair, glasses and the rest, by the old rig's measure
function faceAcc(k, L, acc, hair) {
  const fc = L.frameCol || '#3a2418'; void hair; // (facial hair is the face mesh's own now: facemesh.js St.beard / St.moustache)
  if (acc.includes('catseye')) { for (const s of [-1, 1]) { k.sphere(0.028, '#2f5f66', s * 0.04, 0.692, 0.1, 1.15, 0.72, 0.3, 0.6, 0, 0, s * -0.2); k.limb([s * 0.012, 0.706, 0.11], [s * 0.078, 0.716, 0.098], 0.005, 0.004, fc, 0.4); k.limb([s * 0.076, 0.708, 0.096], [s * 0.1, 0.7, 0.0], 0.003, 0.003, fc, 0.4); } }
  else if (acc.includes('goggles')) { for (const s of [-1, 1]) k.sphere(0.03, '#8ab0c0', s * 0.04, 0.69, 0.098, 1, 1, 0.5, 0.6); k.torus(0.104, 0.008, '#3a3028', 0, 0.69, 0.0, Math.PI / 2, 0, 0, Math.PI * 2, 0.7); }
  else if (acc.includes('glasses')) { for (const s of [-1, 1]) { k.torus(0.023, 0.003, L.frameCol || '#2a2a2a', s * 0.039, 0.69, 0.108, 0, 0, 0, Math.PI * 2, 0.6); k.limb([s * 0.062, 0.693, 0.106], [s * 0.1, 0.695, 0.0], 0.0025, 0.0025, L.frameCol || '#2a2a2a', 0.4); } k.limb([-0.016, 0.693, 0.11], [0.016, 0.693, 0.11], 0.0025, 0.0025, L.frameCol || '#2a2a2a', 0.4); }
  if (acc.includes('eyepatch')) k.sphere(0.026, '#1e1612', 0.038, 0.69, 0.1, 1, 1, 0.4, 0.5);
  if (acc.includes('mask')) k.sphere(0.07, '#1a1a1e', 0, 0.69, 0.05, 1.35, 0.45, 1, 0.8);
  if (acc.includes('flower')) { const c = L.flowerCol || '#e8405a'; for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; k.sphere(0.02, c, 0.106, 0.752 + Math.sin(a) * 0.02, 0.0 + Math.cos(a) * 0.02, 0.6, 1, 1, 0.45); } k.sphere(0.012, '#f2d77a', 0.114, 0.752, 0.0, 1, 1, 1, 0.4); }
  // (the cigar is put in headExtras, at the face's own mouth corner)
}
// ---------------------------------------------------------------- limbs
// o: people.js's limb description — { len, c, lo, split, cuff, foot, toe, boots, hand } — plus kind ('arm' | 'leg'),
// r ([top, joint, end] radii), fem, bare (a leg under a skirt), heels.
// where the wrist is below the elbow, and how big the hand is, for a limb description o
export const wristOf = (o) => (o.len - o.len * 0.5) * 0.97;
// the ankle's pivot below the knee (a leg's lower half, part 'lower'; the shoe, part 'foot', hangs from it): where the
// shoe's own ankle is (bodies.js oxford / pump / paw are built about [0, 0.1, 0] over the sole, then scaled up)
export const ANKLE_UP = 0.1 * TOON.feet * 1.1;
export const ankleOf = (o) => (o.len - o.len * 0.5) + 0.02 - ANKLE_UP;
export const handScale = (o) => (o.r[2] < 0.027 * TOON.arms ? 0.86 : 1) * TOON.hands;
// the bare forearm's end: [half-width across (thumb to little finger), half-depth (palm to back)] — the hand starts from it
export const wristR = (o) => [o.r[2] * 0.98, o.r[2] * 0.82];
const WRIST_TUCK = 0.8; // the forearm narrows just inside the hand's own wrist
// The hand, in the space of its pivot at the wrist (fingers down −y, the palm towards the body when the arm hangs, the
// thumb in front, +z), built in every pose of HAND_POSES: the base geometry is 'open' and each pose is a morph target,
// so the rig blends one into another (people.js handShape). o: the arm's limb description (hand colour, radii, side, lod).
// (sculptHandSteps: the same, a pose a step)
export function sculptHand(o) { return drain(sculptHandSteps(o)); }
export function* sculptHandSteps(o) {
  const st = o.lod ? ST_CROWD : ST, s = o.side || 1, sc = handScale(o);
  const build = (pose) => { const k = new Kit(st); hand(k, o.hand, [0, 0, 0], [0, -1, 0], [-s, 0, 0.12], [0, 0, 1], pose, sc, false, wristR(o)); return k; };
  const base = build('open'), g = base.mesh(null).geometry;
  g.morphAttributes.position = []; g.morphAttributes.normal = [];
  for (const id of HAND_POSE_IDS) {
    yield;
    const k = id === 'open' ? base : build(id);
    if (k.pos.length !== base.pos.length) throw new Error('sculptHand: pose ' + id + ' does not match the open hand');
    const pa = new THREE.Float32BufferAttribute(k.pos, 3), na = new THREE.Float32BufferAttribute(k.nrm, 3); pa.name = na.name = id;
    g.morphAttributes.position.push(pa); g.morphAttributes.normal.push(na);
  }
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.07, 0), 0.16 * sc);
  g.userData.tris = base.tris; g.userData.poses = HAND_POSE_IDS; g.userData.scale = sc; g.userData.side = s;
  return g;
}
export { HAND_POSES, HAND_POSE_IDS, HAND_GRIP };
// A handbag carried in the crook of the arm, 1950s style. Two parts: 'strap' — a loop round the upper forearm, in the
// space of the elbow pivot, so it rides with the arm; 'bag' — the bag on its two short handles, in the space of a pivot
// at the outer edge of that loop (bagHinge), which people.js keeps plumb so the bag always hangs straight down.
// o: the arm's limb description (radii, side, lod); L: the look (bagCol).
export const BAG_DROP = 0.07; // how far below the elbow the strap sits
export const bagHinge = (o) => [(o.side || 1) * (o.r[1] * 1.3 + 0.012), -BAG_DROP, 0];
export function sculptBag(L, o, part) {
  const st = o.lod ? ST_CROWD : ST, k = new Kit(st), bc = L.bagCol || '#3a2418', sc = tint(bc, 1.3), s = o.side || 1, R0 = Math.abs(bagHinge(o)[0]);
  if (part === 'strap') k.torus(R0, 0.0055, sc, 0, -BAG_DROP, 0, Math.PI / 2, 0, 0, Math.PI * 2, 0.7);
  else {
    const x = s * 0.032; // the bag stands off the arm, its broad face to the side
    k.rbox(0.05, 0.1, 0.15, 0.015, bc, x, -0.145, 0);
    k.rbox(0.054, 0.012, 0.154, 0.004, tint(bc, 0.8), x, -0.1, 0); // the frame along its mouth
    if (!o.lod) k.rbox(0.012, 0.018, 0.026, 0.004, '#e0b048', x + s * 0.027, -0.112, 0); // the clasp
    for (const z of [-0.045, 0.045]) k.limb([0, 0, z * 0.2], [x, -0.095, z], 0.005, 0.005, sc, 0.6);
  }
  const g = k.mesh(null).geometry; g.userData.tris = k.tris; return g;
}
export function sculptLimb(o, part = 'upper') {
  const st = o.lod ? ST_CROWD : ST, k = new Kit(st), CL = TOON.cloth, { len, c } = o, J = len * 0.5, up = part === 'upper', [r0, r1, r2] = o.r, lod = !!o.lod;
  const a = o.lo && o.split < 1 ? len * o.split : len;      // how far down the limb the cloth (colour c) reaches
  const under = o.lo || c;                                   // what shows below it
  const P = (y, z = 0) => [0, y, z];
  if (o.kind === 'arm') {
    // the sleeve's cloth: plain, or the shirt's stripes / checks (bands round the arm, run on from the upper arm to the forearm)
    const cp = o.pat ? (x, y, z) => patternAt(o.pat.kind, c, o.pat.col, Math.atan2(x, z) * 0.06, y - (up ? 0 : J) + 2) : c;
    const bare = !o.lo && !o.cuff, cw = bare ? 1 : (o.jacket ? 1.2 : 1.12) * CL, L2 = len - J, s = o.side || 1; // a sleeve stands a little off the arm
    if (up) {
      // the arm: the cap of the shoulder, the upper arm, down to the elbow
      const core = (m, col, opt) => sweep(k, [[P(0.012), r0 * 0.92 * m, r0 * 0.96 * m], [P(-J * 0.14), r0 * 1.08 * m, r0 * 1.06 * m], [P(-J * 0.5), r0 * 0.98 * m, r0 * m], [P(-J * 0.88), r1 * 1.04 * m, r1 * 1.02 * m], [P(-J), r1 * m, r1 * m]], col, { f: 1.1, ...opt });
      if (a < J) { // a short sleeve: off the arm, a touch wider at its turned hem
        core(1, under); const e = a / J, re = lerp(r0, r1, e);
        sweep(k, [[P(0.014), r0 * 1.0 * CL, r0 * 1.04 * CL], [P(-J * 0.14), r0 * 1.2 * CL, r0 * 1.18 * CL], [P(-a * 0.6), lerp(r0, r1, e * 0.6) * 1.28 * CL, lerp(r0, r1, e * 0.6) * 1.26 * CL], [P(-a), re * 1.36 * CL, re * 1.32 * CL]], cp, { f: 1.1, hem1: tint(c, 0.68) });
        if (o.cuff) sweep(k, [[P(-a + 0.05), re * 1.36 * CL, re * 1.32 * CL], [P(-a + 0.042), re * 1.5 * CL, re * 1.46 * CL], [P(-a + 0.004), re * 1.52 * CL, re * 1.48 * CL], [P(-a - 0.006), re * 1.38 * CL, re * 1.34 * CL]], tint(c, 0.94), { f: 1.1, sub: lod ? 1 : 2, cap0: 'none', cap1: 'none' }); // rolled up: a thick padded band
      } else core(cw, cp);
    } else {
      const cl = a - J, long = !bare && cl >= L2 - 0.01, m = long ? cw : 1, col = long ? cp : under;
      sweep(k, [[P(0.012), r1 * 0.98 * m, r1 * 0.98 * m], [P(-L2 * 0.22), r1 * 1.06 * m, r1 * 1.02 * m], [P(-L2 * 0.6), lerp(r1, r2, 0.55) * 1.04 * m, lerp(r1, r2, 0.6) * m], ...(long ? [] : [[P(-L2 * 0.9), wristR(o)[1] * 1.06, wristR(o)[0] * 1.06]]), [P(-L2 * (long ? 0.9 : 0.97)), r2 * (long ? 1.4 : wristR(o)[1] * WRIST_TUCK / r2), r2 * (long ? 1.22 : wristR(o)[0] * WRIST_TUCK / r2)]], col, { f: 1.1, sub: long || lod ? undefined : 4, hem1: long ? tint(c, 0.65) : null, cap1: long ? 'none' : 'round' });
      if (long) { if (o.cuff) sweep(k, [[P(-L2 * 0.82), r2 * 1.36 * CL, r2 * 1.16 * CL], [P(-L2 * 0.96), r2 * 1.34 * CL, r2 * 1.12 * CL]], o.jacket ? '#f6f2e6' : tint(c, 0.88), { f: 1.1, sub: 1, cap0: 'none', cap1: 'flat' }); }
      else if (cl > 0.01 && !bare) { // rolled to below the elbow
        const e = cl / L2, rr = lerp(r1, r2, e * 0.55);
        sweep(k, [[P(0.012), r1 * 1.1 * CL, r1 * 1.1 * CL], [P(-cl * 0.5), r1 * 1.14 * CL, r1 * 1.1 * CL], [P(-cl), rr * 1.2 * CL, rr * 1.16 * CL]], cp, { f: 1.1, hem1: tint(c, 0.68) });
        sweep(k, [[P(-cl + 0.055), rr * 1.22 * CL, rr * 1.18 * CL], [P(-cl + 0.045), rr * 1.38 * CL, rr * 1.34 * CL], [P(-cl + 0.004), rr * 1.4 * CL, rr * 1.36 * CL], [P(-cl - 0.006), rr * 1.26 * CL, rr * 1.22 * CL]], tint(c, 0.9), { f: 1.1, sub: lod ? 1 : 2, cap0: 'none', cap1: 'none' });
      }
      // the hand is its own part, on a pivot at the wrist (sculptHand, people.js rig.handL / handR)
    }
  } else {
    const trousers = !o.bare;
    if (up) {
      if (a < J) { // shorts over a bare thigh
        sweep(k, [[P(0), r0, r0 * 0.96], [P(-J * 0.4), r0 * 0.94, r0 * 0.93], [P(-J * 0.85), r1 * 1.14, r1 * 1.12], [P(-J), r1 * 1.04, r1 * 1.06]], under, { f: 1.2 });
        const e = a / J, re = lerp(r0, r1, e); sweep(k, [[P(0.01), r0 * 1.2, r0 * 1.14], [P(-a * 0.5), lerp(r0, r1, e * 0.5) * 1.3, lerp(r0, r1, e * 0.5) * 1.26], [P(-a), re * 1.5, re * 1.44]], c, { f: 1.2, hem1: tint(c, 0.68), p: 2.2 });
      } else if (trousers) sweep(k, [[P(0), r0 * 1.2 * CL, r0 * 1.14 * CL], [P(-J * 0.45), r0 * 1.12 * CL, r0 * 1.1 * CL], [P(-J), r1 * 1.5 * CL, r1 * 1.48 * CL, r1 * 1.42 * CL]], c, { f: 1.2, p: 2.2 });
      else if (o.thighFrom) { // under a short skirt: only the bit of thigh below its hem (the rest is never seen)
        const y0 = -o.thighFrom, e = Math.min(1, Math.max(0, (o.thighFrom - J * 0.4) / (J * 0.45)));
        sweep(k, [[P(y0), lerp(r0 * 0.94, r1 * 1.14, e), lerp(r0 * 0.93, r1 * 1.12, e)], ...(y0 > -J * 0.85 ? [[P(-J * 0.85), r1 * 1.14, r1 * 1.12]] : []), [P(-J), r1 * 1.04, r1 * 1.06]], under, { f: 1.2 });
      } else sweep(k, [[P(0), r0, r0 * 0.96], [P(-J * 0.4), r0 * 0.94, r0 * 0.93], [P(-J * 0.85), r1 * 1.14, r1 * 1.12], [P(-J), r1 * 1.04, r1 * 1.06]], under, { f: 1.2 });
    } else {
      const yA = -(len - J) + 0.08, yG = -(len - J) - 0.02, long = trousers && a >= len - 0.01, H = yG + 0.072;
      if (part === 'foot') { /* only the shoe (below): its own part, on the ankle's pivot (ankleOf) */ }
      else if (long) { // a trouser leg, straight to a turn-up that breaks on the shoe
        sweep(k, [[P(0.014), r1 * 1.48 * CL, r1 * 1.46 * CL, r1 * 1.4 * CL], [P(yA * 0.5), r1 * 1.46 * CL, r1 * 1.46 * CL, r1 * 1.42 * CL], [P(H), r1 * 1.46 * CL, r1 * 1.6 * CL, r1 * 1.44 * CL]], c, { f: 1.2, cap1: 'flat', p: 2.2 });
        if (o.cuff) sweep(k, [[P(H + 0.06), r1 * 1.5 * CL, r1 * 1.62 * CL, r1 * 1.48 * CL], [P(H + 0.052), r1 * 1.58 * CL, r1 * 1.7 * CL, r1 * 1.56 * CL], [P(H - 0.004), r1 * 1.6 * CL, r1 * 1.72 * CL, r1 * 1.58 * CL]], c, { f: 1.2, sub: 1, cap0: 'none', cap1: 'flat', p: 2.2, hem0: tint(c, 0.8) }); // a deep turn-up
        if (!lod) pipe(k, [P(0, r1 * 1.47 * CL), P(yA * 0.5, r1 * 1.47 * CL), P(H + 0.06, r1 * 1.6 * CL)], 0.0035, tint(c, 0.93), { sub: 2, n: 3 }); // the crease
      } else { // a bare shin: the knee, a calf that swells behind, a slim ankle
        sweep(k, [[P(0.014), r1 * 1.02, r1 * 1.06, r1 * 0.96], [P(yA * 0.28), r1 * 1.04, r1 * 0.8, r1 * 1.3], [P(yA * 0.68), r2 * 1.16, r2 * 1.02, r2 * 1.26], [P(yA + 0.02), r2 * 0.95, r2 * 1.04, r2 * 1.1]], under, { f: 1.2 });
        if (o.lo && a > J) sweep(k, [[P(0.014), r1 * 1.5, r1 * 1.46], [P(-0.03), r1 * 1.5, r1 * 1.46]], c, { f: 1.2, sub: 1, hem1: tint(c, 0.68) }); // long shorts over the knee
      }
      if (o.boots && part !== 'foot') sweep(k, [[P(yA + o.boots), r1 * 1.42, r1 * 1.4], [P(yA + o.boots * 0.5), r1 * 1.3, r1 * 1.3], [P(yA - 0.02), r1 * 1.25, r1 * 1.3]], o.foot, { f: 1.2, hem0: tint(o.foot, 0.7), cap0: 'none' });
      if (o.foot && (!o.ankle || part === 'foot')) { const t = new Kit(st); if (o.paw) paw(t, o.foot, [0, 0.1, 0], { kind: o.paw, claw: o.claw }); else if (o.heels) pump(t, under, o.foot, [0, 0.1, 0], {}); else oxford(t, o.foot, [0, 0.1, 0], { toe: o.toe, sole: o.sole }); for (let i = 0; i < t.pos.length; i += 3) { t.pos[i] *= TOON.feet * 1.04; t.pos[i + 1] *= TOON.feet * 1.1; t.pos[i + 2] *= 1 + (TOON.feet - 1) * 0.55; } mergeKit(k, t, 0, yG, 0); }
    }
  }
  if (o.armour && part !== 'foot') armourLimb(k, o, { up, J, L2: len - J, P, yA: -(len - J) + 0.08 }); // plates and bracers (armour.js)
  const g = k.mesh(null).geometry; g.userData.tris = k.tris; return g;
}
