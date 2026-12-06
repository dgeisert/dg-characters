// A custom face mesh: one continuous, deformable head surface for the poster cast, with
//   • shape parameters (the character creator's sliders: head, jaw, chin, eyes, brows, nose, lips…) that rebuild it,
//   • morph targets for talking and expressions (jaw, EE-wide, OO-round, smile, frown, brows, blinks), driven per
//     frame through morphTargetInfluences, so a face costs one draw call however much it moves,
//   • real openings: the eyes and the mouth are slits in the surface (their rows of vertices are doubled), so lids
//     close over the eyeballs and the jaw opens onto teeth, tongue and a dark mouth,
//   • "decals" that ride the skin: brows, lash lines and a moustache are thin strips evaluated through the same
//     surface function, so a raised brow or a closing lid carries them along,
//   • a hair cap grown from the same surface between the hairline and the crown (so it fits any head shape), long
//     hair hanging from it, ears, eyes with painted irises that follow a look target.
//
// The head is sculpted as smooth lumps blended together (a signed distance field: cranium, face, jaw, cheeks, brow,
// nose…), traced once per build into a table of how far out the skin is in each direction (az round the head, el up
// it). The mesh is a grid over those directions whose rows are spaced so that one lands exactly on the eye line and
// one on the mouth line. Every vertex is (az, el, side, lift): side picks the upper or lower lip / lid where the
// surface is split, lift raises decals off the skin (or sinks the inner edges of lids and lips under it).
// pos(vertex, pose) gives its position for a pose; a morph target is pos(·, one pose at 1) − pos(·, rest).
//
// Nothing inside shows through, by construction: over each eye the skin is a sphere one lid's thickness (1 mm) bigger
// than the eyeball and centred on it, so the lids lie on the eye open, shut and in between; the teeth follow the line
// of the lips a few millimetres behind them; and the rims of the lids and lips have inner edges, so there is no gap to
// see through. tools/facecheck.mjs measures it for every cast member and pose.
//
// buildFace(params) → THREE.Group with userData.face = rig; rig.set({ open, wide, blink, brow, smile, … }).
import * as THREE from './three.js';
import { HATS, addHat } from './hats.js';
import { drain } from './util.js';

// ---------------------------------------------------------------- parameters
// [key, label, group, min, max, default]
export const SHAPES = [
  ['headW', 'Head width', 'Head', 0.86, 1.14, 1], ['headH', 'Head height', 'Head', 0.9, 1.12, 1], ['jawW', 'Jaw width', 'Head', 0.6, 0.98, 0.8],
  ['chinLen', 'Chin length', 'Head', -1, 1, 0], ['chinProj', 'Chin forward', 'Head', -1, 1, 0], ['cheekbones', 'Cheekbones', 'Head', 0, 1, 0.5],
  ['cheekFull', 'Cheek fullness', 'Head', 0, 1, 0.3], ['browRidge', 'Brow ridge', 'Head', 0, 1, 0.35],
  ['eyeSize', 'Eye size', 'Eyes', 0.7, 1.5, 1], ['eyeSpacing', 'Eye spacing', 'Eyes', -1, 1, 0], ['eyeHeight', 'Eye height', 'Eyes', -1, 1, 0],
  ['eyeTilt', 'Eye tilt', 'Eyes', -1, 1, 0.2], ['lidDroop', 'Heavy lids', 'Eyes', 0, 1, 0.25], ['eyeDepth', 'Deep set', 'Eyes', 0, 1, 0.45], ['irisSize', 'Iris size', 'Eyes', 0.7, 1.4, 1],
  ['browHeight', 'Brow height', 'Brows', -1, 1, 0], ['browArch', 'Brow arch', 'Brows', 0, 1, 0.5], ['browThick', 'Brow thickness', 'Brows', 0.3, 1.8, 1],
  ['browLen', 'Brow length', 'Brows', 0.6, 1.3, 1], ['browAngle', 'Brow angle', 'Brows', -1, 1, 0],
  ['noseLen', 'Nose length', 'Nose', -1, 1, 0], ['noseW', 'Nose width', 'Nose', -1, 1, 0], ['noseBridge', 'Bridge', 'Nose', 0, 1, 0.5],
  ['noseTip', 'Tip', 'Nose', 0, 1, 0.5], ['noseUp', 'Upturn', 'Nose', -1, 1, 0],
  ['mouthW', 'Mouth width', 'Mouth', -1, 1, 0], ['mouthHeight', 'Mouth height', 'Mouth', -1, 1, 0], ['upperLip', 'Upper lip', 'Mouth', 0, 1, 0.45],
  ['lowerLip', 'Lower lip', 'Mouth', 0, 1, 0.5], ['mouthCorners', 'Corners (rest)', 'Mouth', -1, 1, 0.15],
];
export const COLOURS = [['skin', 'Skin'], ['lips', 'Lips'], ['iris', 'Eyes'], ['hair', 'Hair'], ['shadow', 'Eyeshadow'], ['blush', 'Blush']];
export const STYLE_KEYS = { hair: ['waves', 'slick', 'pompadour', 'bob', 'pixie', 'updo', 'victory', 'ponytail', 'braids', 'crop', 'curls', 'afro', 'buzz', 'flattop', 'balding', 'none'], long: [true, false], moustache: [false, 'pencil', true, 'chevron', 'walrus', 'handlebar'], beard: [false, 'stubble', 'short', 'full', 'goatee', 'vandyke', 'chinstrap', 'muttonchops', 'sideburns'], lashes: [true, false], hat: ['none', ...HATS], earrings: [false, 'studs', 'pearl', 'clip', 'hoops', 'bighoops', 'drop', 'chandelier'], mole: [false, true] };
// jaw … sneer are talking and expressions; press, tuck and part are the speech shapes of the phoneme chart
// (visemes.js): lips pressed shut for M B P, the lower lip under the teeth for F V, lips parted over
// closed teeth for S T D N EE
export const MORPHS = ['jaw', 'wide', 'round', 'smile', 'frown', 'browUp', 'browAngry', 'browSad', 'blinkL', 'blinkR', 'sneer', 'press', 'tuck', 'part', 'squint', 'smirk'];

// three ways to build it — the options
export const FACE_OPTIONS = {
  classic: { label: 'A · Poster classic', NC: 128, NR: 110, iE: 40, iM: 74, flat: false, decalSeg: 14,
    shape: {}, note: 'Smooth, natural proportions, painted brows and lash lines (the guitar woman, the red-dress poster).' },
  deco: { label: 'B · Deco planes', NC: 60, NR: 54, iE: 20, iM: 36, flat: true, decalSeg: 6,
    shape: { cheekbones: 1, jawW: -0.06, browRidge: 0.7, noseBridge: 0.85, eyeTilt: 0.45, lidDroop: 0.45, cheekFull: -0.2 }, note: 'Faceted planes and sharp sculpted features, like a 1930s Deco poster.' },
  // the same face as A at the sizes the game can afford: `game` for the hero and the named cast (it still talks),
  // `crowd` for passers-by (a few hundred triangles of skin; rigparts.js bakes it into the body)
  game: { label: 'A · in game', NC: 72, NR: 64, iE: 23, iM: 43, flat: false, decalSeg: 8, shape: {}, hidden: true },
  crowd: { label: 'A · crowd', NC: 40, NR: 36, iE: 13, iM: 24, flat: false, coarse: true, decalSeg: 4, shape: {}, hidden: true },
  cartoon: { label: 'C · Rounded cartoon', NC: 88, NR: 78, iE: 28, iM: 52, flat: false, decalSeg: 12, cartoon: true,
    shape: { eyeSize: 0.38, irisSize: 0.3, noseLen: -0.6, noseTip: 0.25, headW: 0.06, cheekFull: 0.35, cheekbones: -0.3, eyeDepth: -0.3, lidDroop: -0.15, jawW: 0.05 }, note: 'Round and soft, big eyes, a button nose — an animated-feature look.' },
};

// the cast: the two leads and four more Habaneros. body picks the figure (bodies.js), outfit recolours it.
export const FACE_CAST = {
  woman: { name: 'La Mujer', body: 'woman', figure: { build: 'slim', neckline: 'off', strap: true, necklace: 'pearls' }, shape: { headW: 0.94, lowerLip: 0.75, browRidge: 0.2, jawW: 0.66, chinProj: 0.35, chinLen: 0, cheekbones: 0.8, cheekFull: 0.15, upperLip: 0.55, mouthW: -0.3, browThick: 0.9, browArch: 0.85, noseW: -0.55, noseLen: 0.05, noseBridge: 0.8, noseTip: 0.55, noseUp: 0.35, eyeSize: 1.12, irisSize: 1.08, eyeTilt: 0.45, lidDroop: 0.3, mouthCorners: 0.25 },
    colours: { skin: '#c98a5c', lips: '#b81f2a', iris: '#3a2014', hair: '#2e1a12', shadow: '#9a5a50', blush: '#c47458' },
    style: { hair: 'waves', long: true, moustache: false, lashes: true, hat: 'none', earrings: true, mole: true, hatCol: '#f1dcae', band: '#c8323a' } },
  man: { name: 'El Hombre', body: 'man', figure: { build: 'average', pose: 'cigar' }, shape: { jawW: 0.86, headW: 1.03, chinLen: 0.3, chinProj: 0.3, browThick: 1.3, browArch: 0.25, browRidge: 0.6, noseLen: 0.25, noseBridge: 0.6, upperLip: 0.25, lowerLip: 0.35, lidDroop: 0.2, eyeSize: 1.05, eyeTilt: 0, mouthCorners: 0.1, cheekbones: 0.6 },
    colours: { skin: '#b07a50', lips: '#9a5a44', iris: '#2a1a10', hair: '#2e1a12', shadow: '#9a6a50', blush: '#b07a50' },
    style: { hair: 'slick', long: false, moustache: true, lashes: false, hat: 'none', earrings: false, mole: false, hatCol: '#ecdcaa', band: '#3a2418' } },
  // LA ABUELA — an Afro-Cuban grandmother who runs the corner fonda: a broad, soft, round face, full cheeks, a wide
  // flat nose, full lips, small hooded eyes that have seen everything, low straight brows, grey hair in a bun
  abuela: { name: 'La Abuela', body: 'woman', figure: { build: 'heavy', neckline: 'modest', skirt: 'aline', apron: true, heels: 'low', pose: 'relaxed', hem: 0.28, flare: 0.85, collar: true, body: { height: 0.95 } }, outfit: { dress: '#3f8f74', dress2: '#2f6f5a', shoes: '#3a2418', collar: '#f6f2e6', apron: '#f6ead0' },
    shape: { headW: 1.06, headH: 0.96, jawW: 0.82, chinLen: -0.3, chinProj: -0.4, cheekbones: 0.2, cheekFull: 1, browRidge: 0.3, eyeSize: 0.95, eyeSpacing: 0.2, eyeTilt: -0.3, lidDroop: 0.6, eyeDepth: 0.5,
      browHeight: -0.4, browArch: 0.15, browThick: 0.8, browAngle: -0.3, noseLen: -0.2, noseW: 0.95, noseBridge: 0.15, noseTip: 0.85, noseUp: 0.2, mouthW: 0.35, upperLip: 0.75, lowerLip: 0.9, mouthCorners: 0.35 },
    colours: { skin: '#7e4c30', lips: '#8a4436', iris: '#24140c', hair: '#c4bcb0', shadow: '#5a3020', blush: '#7a4030' },
    style: { hair: 'updo', long: false, moustache: false, lashes: false, hat: 'none', earrings: true, mole: false, hatCol: '#f1dcae', band: '#c8323a' } },
  // EL MÚSICO — a young trumpet player from the Tropicana's band: a long oval face, high cheekbones, big bright eyes,
  // a broad nose, full lips in an easy grin, short-cropped hair
  musico: { name: 'El Músico', body: 'man', figure: { build: 'slim', pose: 'relaxed', garment: 'dinner', prop: 'trumpet', body: { height: 1.04 } }, outfit: { jacket: '#f2d77a', lapel: '#d8b048', shirt: '#f6f2e6', tie: '#3a2418', square: '#c8323a', trousers: '#2e3f5c', stripe: '#22304a', shoe: '#f4efe2', toe: '#3a2418' },
    shape: { headW: 0.94, headH: 1.08, jawW: 0.72, chinLen: 0.45, chinProj: 0.15, cheekbones: 1, cheekFull: 0.1, browRidge: 0.45, eyeSize: 1.2, eyeSpacing: 0.15, eyeTilt: 0.1, lidDroop: 0.05, irisSize: 1.1,
      browHeight: 0.3, browArch: 0.55, browThick: 1.1, noseLen: 0, noseW: 0.75, noseBridge: 0.25, noseTip: 0.7, mouthW: 0.4, upperLip: 0.8, lowerLip: 0.85, mouthCorners: 0.7 },
    colours: { skin: '#6c4028', lips: '#7a3a30', iris: '#1e100a', hair: '#1a0e08', shadow: '#4a2818', blush: '#5a3420' },
    style: { hair: 'crop', long: false, moustache: false, lashes: false, hat: 'none', earrings: false, mole: false, hatCol: '#ecdcaa', band: '#3a2418' } },
  // EL CAPITÁN — a heavy, balding harbour captain past sixty: a wide square head, jowls, a big hooked nose, a thick
  // grey walrus moustache, deep-set eyes under heavy angry brows, thin lips
  capitan: { name: 'El Capitán', body: 'man', figure: { build: 'heavy', pose: 'cigar', garment: 'tunic', body: { height: 1.02 } }, outfit: { jacket: '#f6f2e6', trousers: '#2e3f5c', shoe: '#3a2418', toe: '#3a2418', belt: '#3a2418' },
    shape: { headW: 1.09, headH: 0.98, jawW: 0.9, chinLen: -0.2, chinProj: 0.1, cheekbones: 0.3, cheekFull: 0.9, browRidge: 1, eyeSize: 0.88, eyeSpacing: -0.15, eyeTilt: -0.4, lidDroop: 0.7, eyeDepth: 1,
      browHeight: -0.55, browArch: 0.2, browThick: 1.8, browAngle: -0.6, browLen: 1.2, noseLen: 0.85, noseW: 0.5, noseBridge: 1, noseTip: 0.9, noseUp: -0.8, mouthW: 0.1, upperLip: 0.1, lowerLip: 0.3, mouthCorners: -0.6 },
    colours: { skin: '#d8a07a', lips: '#b07060', iris: '#3f6f7f', hair: '#d0cac0', shadow: '#b07a5a', blush: '#d87a6a' },
    style: { hair: 'balding', long: false, moustache: 'walrus', lashes: false, hat: 'none', earrings: false, mole: true, hatCol: '#ecdcaa', band: '#3a2418' } },
  // LA CANTANTE — a young cabaret singer with a platinum bob: a heart-shaped face, wide cheekbones narrowing to a small
  // pointed chin, wide-set eyes, thin high arched brows, a small upturned nose, a cupid's bow mouth
  cantante: { name: 'La Cantante', body: 'woman', figure: { build: 'curvy', neckline: 'halter', skirt: 'gown', gloves: true }, outfit: { dress: '#f2d77a', dress2: '#d8b048', shoes: '#f2d77a', glove: '#f6f2e6' },
    shape: { headW: 0.98, headH: 1.0, jawW: 0.6, chinLen: 0.2, chinProj: 0.1, cheekbones: 1, cheekFull: 0.35, browRidge: 0, eyeSize: 1.15, eyeSpacing: 0.35, eyeTilt: 0.3, lidDroop: 0.6, irisSize: 1.05,
      browHeight: 0.75, browArch: 1, browThick: 0.35, browLen: 0.85, browAngle: 0.2, noseLen: -0.6, noseW: -0.8, noseBridge: 0.3, noseTip: 0.35, noseUp: 0.9, mouthW: -0.55, upperLip: 0.85, lowerLip: 0.8, mouthCorners: 0.1 },
    colours: { skin: '#f0c8a8', lips: '#c8202c', iris: '#3f7fa0', hair: '#f2e2b0', shadow: '#a080a8', blush: '#f09a8a' },
    style: { hair: 'bob', long: false, moustache: false, lashes: true, hat: 'none', earrings: true, mole: true, hatCol: '#f1dcae', band: '#c8323a' } },
  // EL JOVEN — a teenage shoeshine boy grown into a delivery rider: a round, soft young face, a short nose, big eyes,
  // a wide easy mouth
  joven: { name: 'El Joven', body: 'man', figure: { build: 'slim', pose: 'relaxed', garment: 'shirt', sleeves: 'short', body: { height: 0.97 } }, outfit: { shirt: '#f2d77a', trousers: '#6a4630', shoe: '#3a2418', toe: '#3a2418' },
    shape: { headW: 1.02, headH: 0.94, jawW: 0.7, chinLen: -0.35, chinProj: -0.1, cheekbones: 0.25, cheekFull: 0.7, browRidge: 0.1, eyeSize: 1.22, eyeSpacing: 0.1, eyeTilt: 0.05, lidDroop: 0.1, irisSize: 1.12,
      browHeight: 0.3, browArch: 0.4, browThick: 0.9, noseLen: -0.45, noseW: 0.2, noseBridge: 0.2, noseTip: 0.6, noseUp: 0.4, mouthW: 0.25, upperLip: 0.5, lowerLip: 0.6, mouthCorners: 0.45 },
    colours: { skin: '#a86e46', lips: '#8a4a3a', iris: '#2a1a10', hair: '#1a1410', shadow: '#7a4a30', blush: '#a8664a' },
    style: { hair: 'curls', long: false, moustache: false, lashes: false, hat: 'none', earrings: false, mole: false } },
  // EL VIEJO — a retired cigar roller: a long, lean, lined face, hollow cheeks, a long straight nose, a narrow jaw,
  // hooded eyes, thin lips, white stubble
  viejo: { name: 'El Viejo', body: 'man', figure: { build: 'slim', pose: 'relaxed', garment: 'guayabera', body: { height: 0.96 } }, outfit: { shirt: '#f6efe0', trousers: '#c9b48a', shoe: '#6a4630', toe: '#6a4630' },
    shape: { headW: 0.9, headH: 1.1, jawW: 0.66, chinLen: 0.55, chinProj: 0.25, cheekbones: 0.9, cheekFull: 0, browRidge: 0.75, eyeSize: 0.86, eyeSpacing: -0.1, eyeTilt: -0.35, lidDroop: 0.85, eyeDepth: 0.85,
      browHeight: -0.2, browArch: 0.35, browThick: 1.2, browAngle: -0.3, noseLen: 0.75, noseW: -0.2, noseBridge: 0.9, noseTip: 0.55, noseUp: -0.4, mouthW: 0, upperLip: 0.1, lowerLip: 0.25, mouthCorners: -0.35 },
    colours: { skin: '#c08a5e', lips: '#9a6050', iris: '#3a2a1a', hair: '#e0dcd4', shadow: '#906040', blush: '#b07a5a' },
    style: { hair: 'balding', long: false, moustache: false, beard: 'stubble', lashes: false, hat: 'none', earrings: false, mole: false } },
  // EL GORDO — the bodega owner: a big round head, heavy jowls and a double chin, small eyes in full cheeks, a broad
  // snub nose, a thick moustache
  gordo: { name: 'El Gordo', body: 'man', figure: { build: 'heavy', pose: 'relaxed', garment: 'shirt', sleeves: 'short', apron: true }, outfit: { shirt: '#bfe0dc', trousers: '#3a3040', shoe: '#2a2018', toe: '#2a2018' },
    shape: { headW: 1.13, headH: 0.95, jawW: 0.98, chinLen: -0.5, chinProj: -0.3, cheekbones: 0.1, cheekFull: 1, browRidge: 0.4, eyeSize: 0.82, eyeSpacing: 0.05, eyeTilt: 0, lidDroop: 0.55, eyeDepth: 0.7,
      browHeight: 0.1, browArch: 0.5, browThick: 1.3, noseLen: -0.15, noseW: 0.85, noseBridge: 0.2, noseTip: 0.9, noseUp: 0.3, mouthW: 0.15, upperLip: 0.35, lowerLip: 0.6, mouthCorners: 0.3 },
    colours: { skin: '#e2b48c', lips: '#b07060', iris: '#2a1a10', hair: '#2a1a12', shadow: '#b07a5a', blush: '#d8806a' },
    style: { hair: 'slick', long: false, moustache: 'chevron', lashes: false, hat: 'none', earrings: false, mole: false } },
  // LA CHICA — a girl from the tobacco factory: a small round face, a pointed little chin, very big eyes, a tiny
  // upturned nose, a small full mouth, a ponytail
  chica: { name: 'La Chica', body: 'woman', figure: { build: 'slim', neckline: 'blouse', skirt: 'circle', pose: 'relaxed', hem: 0.4, body: { height: 0.94 } }, outfit: { dress: '#4a7ab0', top: '#f6f2e6', dress2: '#2a4a7a', shoes: '#f6f2e6' },
    shape: { headW: 0.98, headH: 0.95, jawW: 0.62, chinLen: -0.1, chinProj: 0.15, cheekbones: 0.45, cheekFull: 0.55, browRidge: 0, eyeSize: 1.3, eyeSpacing: 0.2, eyeTilt: 0.25, lidDroop: 0.1, irisSize: 1.15,
      browHeight: 0.45, browArch: 0.6, browThick: 0.75, browLen: 0.9, noseLen: -0.7, noseW: -0.45, noseBridge: 0.2, noseTip: 0.45, noseUp: 0.7, mouthW: -0.45, upperLip: 0.6, lowerLip: 0.75, mouthCorners: 0.35 },
    colours: { skin: '#d9a77c', lips: '#c0505a', iris: '#4a2a18', hair: '#3a2418', shadow: '#a87060', blush: '#e08a74' },
    style: { hair: 'ponytail', long: false, moustache: false, lashes: true, hat: 'none', earrings: 'studs', mole: false } },
  // LA SEÑORA — a schoolteacher in her forties: a square jaw, strong straight brows, a long nose, wide-set calm eyes,
  // set waves
  senora: { name: 'La Señora', body: 'woman', figure: { build: 'stocky', neckline: 'modest', skirt: 'pencil', collar: true, pose: 'relaxed' }, outfit: { dress: '#5a4a6a', top: '#5a4a6a', collar: '#f6f2e6', shoes: '#2a2018' },
    shape: { headW: 1.02, headH: 1.02, jawW: 0.86, chinLen: 0.15, chinProj: 0.2, cheekbones: 0.55, cheekFull: 0.35, browRidge: 0.4, eyeSize: 0.98, eyeSpacing: 0.35, eyeTilt: -0.05, lidDroop: 0.4, eyeDepth: 0.55,
      browHeight: -0.1, browArch: 0.2, browThick: 1.15, browAngle: -0.1, noseLen: 0.45, noseW: 0.1, noseBridge: 0.75, noseTip: 0.55, noseUp: -0.1, mouthW: 0.1, upperLip: 0.4, lowerLip: 0.5, mouthCorners: 0 },
    colours: { skin: '#8a5636', lips: '#8a3a30', iris: '#24140c', hair: '#1a1410', shadow: '#6a3a28', blush: '#8a4a34' },
    style: { hair: 'victory', long: false, moustache: false, lashes: true, hat: 'none', earrings: 'pearl', mole: false } },
};

// the full parameter set for a character in an option (option shape values are offsets on the cast's)
export function faceParams(cast = 'woman', option = 'classic') {
  const shape = {}; for (const [k, , , mn, mx, d] of SHAPES) { const v = (FACE_CAST[cast].shape[k] ?? d) + (FACE_OPTIONS[option].shape[k] || 0); shape[k] = Math.min(mx, Math.max(mn, v)); }
  return { option, cast, shape, colours: { ...FACE_CAST[cast].colours }, style: { ...FACE_CAST[cast].style } };
}

// ---------------------------------------------------------------- helpers
const sq = (x) => x * x;
const FWD = 0.022; // the head sits forward of the neck: the spine is under the back half of the skull
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const G = (du, su, dv, sv) => Math.exp(-(du / su) * (du / su) - (dv / sv) * (dv / sv));
const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// a solid-coloured mesh whose colour is in its vertices (the post's albedo pass reads vertex colours)
// The face's own pieces (teeth, the dark of the mouth, the eyeballs, hair, a beak, a cat's ears…) are all coloured by
// their vertices, so they need only a handful of materials between every head there is: one per kind (lit or not,
// faceted or smooth, one- or two-sided), made once and shared. Each extra material per head was its own draw state
// and its own shader setup; shared, a head's pieces batch with every other head's. A shared one is never disposed
// with a head (its dispose does nothing: other heads are still drawing with it).
const MATS = new Map();
function lam(flat = false, side = THREE.FrontSide, basic = false) {
  const key = (basic ? 'b' : 'l') + (flat ? 'f' : 's') + side; let m = MATS.get(key);
  if (!m) { m = basic ? new THREE.MeshBasicMaterial({ vertexColors: true, side }) : new THREE.MeshLambertMaterial({ vertexColors: true, side, flatShading: !!flat }); m.userData.shared = true; m.dispose = () => {}; MATS.set(key, m); }
  return m;
}
function vc(geo, col, o = {}) { const c = new THREE.Color(col), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let k = 0; k < n; k++) { a[k * 3] = c.r; a[k * 3 + 1] = c.g; a[k * 3 + 2] = c.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return new THREE.Mesh(geo, lam(o.flatShading, o.side)); }
const shadeHex = (h, f) => { const c = new THREE.Color(h); c.multiplyScalar(f); return '#' + c.getHexString(); };

// ---------------------------------------------------------------- the sculpt
// The head is sculpted the way a clay head is: smooth lumps blended into each other — a cranium, the block of the
// face, a muzzle, a chin, the two halves of the jaw, cheeks, cheekbones, brow ridge, the nose (bridge, tip, wings) —
// with the eye sockets and temples pressed in. Each lump is a signed distance (metres, head space: the origin is the
// top of the neck, the face looks down +z) and they are joined with a smooth minimum, so there are no seams or
// ripples, and every shape slider just moves or swells a lump.
// The eyelids are part of it: over each eyeball the skin IS a sphere one lid's thickness bigger than the eyeball, so
// the lids lie on the eye however far they open or close, with no gap and nothing poking through.
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz, k0 = Math.sqrt(px * px + py * py + pz * pz);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const qx = px / rx, qy = py / ry, qz = pz / rz; return k0 * (k0 - 1) / Math.sqrt(qx * qx + qy * qy + qz * qz);
}
const sph = (x, y, z, cx, cy, cz, r) => Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy) + (z - cz) * (z - cz)) - r;
// a rod from a to b whose radius runs from ra to rb
function rod(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  let h = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz); h = h < 0 ? 0 : h > 1 ? 1 : h;
  const qx = px - dx * h, qy = py - dy * h, qz = pz - dz * h; return Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * h);
}

const C0 = [0, 0.105, -0.005]; // the centre the surface is measured from (inside the skull, at eye height)
const LID = 0.001;             // the thickness of an eyelid: the skin over the eye is this far off the eyeball

// the numbers a shape resolves to: where the eyes, mouth and nose are, and the distance field of the head
// the sculpt is traced once per shape and kept: a crowd shares a handful of heads, a recoloured face costs nothing
const RESOLVED = new Map();
// (resolveSteps: the same, a step at a time — it yields between rows of the radius table, the slow part)
function resolve(S) { return drain(resolveSteps(S)); }
function* resolveSteps(S) {
  const key = JSON.stringify(S); if (RESOLVED.has(key)) return RESOLVED.get(key);
  const R = yield* resolve0(S); if (RESOLVED.size > 64) RESOLVED.delete(RESOLVED.keys().next().value); RESOLVED.set(key, R); return R;
}
function* resolve0(S) {
  const W = S.headW, Hh = S.headH, Hf = Math.min(1, Hh / 0.9);
  // ---- eyes: an eyeball big enough that the whole opening lies on it
  const eyeSz = 0.6 + 0.4 * S.eyeSize, eA = 0.015 * eyeSz, Rl = eA / 0.8, re = Rl - LID;
  const eX = 0.0308 + S.eyeSpacing * 0.004, eY = 0.107 + S.eyeHeight * 0.005, apexZ = 0.0805 - (S.eyeDepth - 0.45) * 0.006, eZ = apexZ - Rl;
  const eyeAz = Math.atan2(eX, apexZ - C0[2]), eyeEl = Math.atan2(eY - C0[1], Math.hypot(eX, apexZ - C0[2]));
  const cz = eZ + Math.sqrt(Rl * Rl - eA * eA) - C0[2], eWi = (eyeAz - Math.atan2(eX - eA, cz)) * (1 - 0.125 * Math.min(1, Math.max(0, Rl / 0.01875 - 1) / 0.8)), eWo = Math.atan2(eX + eA, cz) - eyeAz;
  const dist = Math.hypot(eX, apexZ - C0[2]), f = Math.pow(S.eyeSize, 1.1);
  // ---- mouth, nose, chin, jaw
  const mouthY = 0.0462 - S.mouthHeight * 0.004 - S.noseLen * 0.0015, mouthEl = Math.atan2(mouthY - C0[1], 0.0985);
  const nl = S.noseLen, nw = S.noseW, nb = S.noseBridge - 0.5, nt = S.noseTip - 0.5, nu = S.noseUp;
  const rt = 0.0078 + nt * 0.0012 + nw * 0.0007, tipY = 0.075 - nl * 0.006 + nu * 0.0025, tipZ = 0.1135 + nt * 0.006 + nl * 0.002, snY = 0.064 - nl * 0.0045;
  const zN = 0.0872 + nb * 0.005, rb = 0.0066 * (1 + nw * 0.12) - nb * 0.0012;
  const alX = 0.0122 + nw * 0.0034, alR = 0.0066 * (1 + nw * 0.14), alY = tipY - 0.0042 + nu * 0.0012, alZ = tipZ - 0.0195;
  const nsX = 0.0062 + nw * 0.0018, nsY = tipY - 0.0082 + nu * 0.001, nsZ = tipZ - 0.0145;
  const jn = (S.jawW - 0.6) / 0.38, jawHalf = (0.049 + (S.jawW - 0.8) * 0.06) * (0.55 + 0.45 * W);
  const chY = 0.0165 - S.chinLen * 0.006, chZ = 0.0705 + S.chinProj * 0.005, chRx = 0.017 + 0.01 * jn;
  const gX = jawHalf - 0.0145, gY = 0.047, gZ = -0.004;
  const cf = S.cheekFull, cb = S.cheekbones - 0.5, br = S.browRidge;
  // (the socket grows with an eye past the sliders' range — the figurine line-up's big eyes — so the face slopes in to
  // the eyeball all round the opening, rather than standing proud of it with the dark showing between; and such an
  // eye's opening stops short on the nose side (eWi above), so the skin of the nose runs on to the eyeball there)
  const sk = 1 + Math.max(0, Rl / 0.01875 - 1) * 0.5;
  const field = (x, y, z) => {
    const ax = Math.abs(x);
    let d = ell(x, y, z, 0, 0.114, -0.012, 0.0775 * W, 0.096 * Hh, 0.098);                                  // cranium
    d = smin(d, ell(x, y, z, 0, 0.114 + 0.029 * Hf, 0.03, 0.06 * W, 0.055 * Hf, 0.0565), 0.03);            // forehead (lowered with the crown only past the slider's end: a toon's short head)
    d = smin(d, ell(x, y, z, 0, 0.08, 0.027, 0.0615 * W, 0.058, 0.0585), 0.02);                             // the block of the face
    d = smin(d, ell(x, y, z, 0, mouthY + 0.004, 0.058, 0.03, 0.025, 0.0345), 0.014);                        // muzzle
    // the jaw: chin, the two sides back to the angle, up to the ear; a floor under the tongue
    let j = ell(x, y, z, 0, chY, chZ, chRx, 0.0172, 0.0205);
    j = smin(j, smin(rod(x, y, z, 0.01 + 0.006 * jn, chY - 0.003, chZ - 0.012, gX, gY, gZ, 0.0135, 0.0145), rod(-x, y, z, 0.01 + 0.006 * jn, chY - 0.003, chZ - 0.012, gX, gY, gZ, 0.0135, 0.0145), 0.014), 0.018);
    j = smin(j, rod(ax, y, z, gX, gY, gZ, 0.0625 * W, 0.098, -0.014, 0.0145, 0.012), 0.012);
    j = smin(j, ell(ax, y, z, 0.5 * (jawHalf + 0.068 * W) - 0.0135, 0.066, 0.012, 0.0135, 0.03, 0.022), 0.016);                // the muscle of the jaw, from the cheekbone down to its angle
    j = smin(j, ell(x, y, z, 0, 0.056, 0.03, jawHalf + 0.002, 0.046, 0.055), 0.016);                           // the egg of the lower face
    d = smin(d, j, 0.016);
    d = smin(d, smin(ell(x, y, z, 0.033, 0.064, 0.047, 0.016 * (1 + 0.4 * cf), 0.027, 0.026 * (1 + 0.25 * cf)), ell(-x, y, z, 0.033, 0.064, 0.047, 0.016 * (1 + 0.4 * cf), 0.027, 0.026 * (1 + 0.25 * cf)), 0.02), 0.024); // cheeks
    d = smin(d, ell(ax, y, z, 0.047 * W + cb * 0.005, 0.084, 0.046 + cb * 0.004, 0.02, 0.013, 0.024), 0.022);       // cheekbones
    d = smin(d, rod(x, y, z, 0, 0, -0.024, 0, 0.045, -0.017, 0.037, 0.037), 0.006);                                          // the neck: only a stub below the head's origin (the body's own neck carries on down from there), so a scaled-up head's neck can't poke out through the chest or the back
    // brow ridge and the root of the nose
    d = smin(d, smin(rod(x, y, z, 0.011, 0.1262, 0.0792, 0.05 * W, 0.1258, 0.0635, 0.0105 + br * 0.0035, 0.0095 + br * 0.0025), rod(-x, y, z, 0.011, 0.1262, 0.0792, 0.05 * W, 0.1258, 0.0635, 0.0105 + br * 0.0035, 0.0095 + br * 0.0025), 0.012), 0.013);
    // the nose
    let n = rod(x, y, z, 0, 0.1175, zN - 0.0072, 0, tipY + 0.011, tipZ - rt - 0.0058 + nb * 0.004, 0.0072, rb);
    n = smin(n, ell(x, y, z, 0, 0.092, 0.0815, 0.0125 * (1 + 0.2 * nw), 0.03, 0.011), 0.012);
    n = smin(n, ell(x, y, z, 0, tipY, tipZ - rt * 1.2, rt * 1.2 * (1 + 0.15 * nw), rt * 1.05, rt * 1.2), 0.008);
    n = smin(n, smin(ell(x, y, z, alX, alY, alZ, alR, alR, alR * 1.4), ell(-x, y, z, alX, alY, alZ, alR, alR, alR * 1.4), 0.004), 0.009);
    n = smin(n, rod(x, y, z, 0, tipY - 0.004, tipZ - rt - 0.001, 0, snY, 0.0915, 0.0038, 0.0048), 0.004);
    d = smin(d, n, 0.012);
    // the eye sockets and temples pressed in; then the lids over the eyeballs
    d = smax(d, -sph(ax, y, z, eX + 0.001 * sk, eY + 0.004 * sk, apexZ + 0.0125 * sk, 0.0205 * sk), 0.012 * sk);
    d = smax(d, -ell(ax, y, z, 0.088 * W, 0.128, 0.034, 0.01, 0.028, 0.03), 0.026);
    d = smin(d, sph(ax, y, z, eX, eY, eZ, Rl), 0.0035);
    return d;
  };
  const R = {
    S, C0, field, rx: 0.078 * W, ry: 0.104 * Hh, rz: 0.094,
    eye: { x: eX, y: eY, z: eZ, R: Rl, re, apexZ }, eyeEl, eyeAz, eWi, eWo, eW: (eWi + eWo) / 2,
    Hu: 0.0068 * f / dist, Hl: 0.0042 * f / dist, lidSag: sq(0.0068 * f + 0.0021 * f) / (8 * Rl) * 1.1,
    mouthEl, mouthY, mW: 0.268 * (1 + S.mouthW * 0.16), browEl: eyeEl + 0.2 + S.browHeight * 0.05 + 0.04 * Math.max(0, Rl / 0.01875 - 1), // (over a big eye, a little higher)
    nose: { tipY, tipZ, rt, nsX, nsY, nsZ, snY },
    pivot: [0, 0.078, -0.022], jawA: 0.2,
  };
  R.rad = yield* radiusTable(field);
  return R;
}

// The surface as a table: for each direction from C0 (az round the head, el up it), how far out the skin is. The
// field is traced once per build on a grid that is finest over the face, and read back with a smooth (bicubic)
// interpolation, so posing a vertex — sliding it over the skin — costs a table look-up.
const TA = 112, TE = 224, WA = 0.4; // az = π (WA t + (1 − WA) t³), t = 0 … 1 over TA steps; el even over TE steps
function* radiusTable(field) { // (yields after each row)
  const T = new Float32Array((TA + 1) * (TE + 1));
  for (let i = 0; i <= TA; i++) {
    const t = i / TA, az = Math.PI * (WA * t + (1 - WA) * t * t * t), sa = Math.sin(az), ca = Math.cos(az);
    for (let k = 0; k <= TE; k++) {
      const el = -Math.PI / 2 + Math.PI * k / TE, ce = Math.cos(el), dx = sa * ce, dy = Math.sin(el), dz = ca * ce;
      // walk in from outside until the skin is crossed, then close in on it
      let r = 0.2, d = 0, n = 0;
      for (; n < 60; n++) { d = field(C0[0] + dx * r, C0[1] + dy * r, C0[2] + dz * r); if (d < 2e-5) break; r -= Math.max(d * 0.9, 1e-5); if (r < 0.01) break; }
      if (d < 0) { let lo = r, hi = r + 0.004; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (field(C0[0] + dx * m, C0[1] + dy * m, C0[2] + dz * m) < 0) lo = m; else hi = m; } r = (lo + hi) / 2; }
      T[i * (TE + 1) + k] = r;
    }
    yield;
  }
  const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const at = (i, k) => { if (i < 0) i = -i; else if (i > TA) i = 2 * TA - i; if (k < 0) k = 0; else if (k > TE) k = TE; return T[i * (TE + 1) + k]; };
  return (az, el) => {
    let a = Math.abs(az); if (a > Math.PI) a = 2 * Math.PI - a;
    const y = a / Math.PI; let t = y; for (let q = 0; q < 5; q++) t -= (WA * t + (1 - WA) * t * t * t - y) / (WA + 3 * (1 - WA) * t * t);
    const u = t * TA, v = (Math.min(Math.PI / 2, Math.max(-Math.PI / 2, el)) + Math.PI / 2) / Math.PI * TE;
    const i = Math.min(TA - 1, Math.floor(u)), k = Math.min(TE - 1, Math.floor(v)), fu = u - i, fv = v - k;
    return cr(
      cr(at(i - 1, k - 1), at(i, k - 1), at(i + 1, k - 1), at(i + 2, k - 1), fu), cr(at(i - 1, k), at(i, k), at(i + 1, k), at(i + 2, k), fu),
      cr(at(i - 1, k + 1), at(i, k + 1), at(i + 1, k + 1), at(i + 2, k + 1), fu), cr(at(i - 1, k + 2), at(i, k + 2), at(i + 1, k + 2), at(i + 2, k + 2), fu), fv);
  };
}

// ---------------------------------------------------------------- lips
// the red of the lips, as heights (in el) above and below the mouth line across the mouth: a cupid's bow on top, a
// fuller lower lip. The same curves shape the lips' volume and their colour, so the edge of the red is where the lip
// turns.
function lipTop(R, az) { const u = az / R.mW, c = Math.max(0, 1 - u * u); return (0.034 + 0.022 * R.S.upperLip) * Math.pow(c, 0.5) * (1 + 0.16 * Math.exp(-sq((Math.abs(u) - 0.24) / 0.17)) - 0.13 * Math.exp(-sq(u / 0.1))); }
function lipBot(R, az) { const u = az / (R.mW * 0.98), c = Math.max(0, 1 - u * u); return (0.046 + 0.026 * R.S.lowerLip) * Math.pow(c, 0.62) * (1 - 0.05 * Math.exp(-sq(u / 0.14))); }
// how far a lip stands out from the face at (az, el) on its side of the mouth line: both lips have the same height on
// the line itself (so the closed mouth is closed), swell to their fullest part-way to the edge of the red, and turn
// back into the skin just past it
function lipBump(R, az, el, sd) {
  const S = R.S, u = az / R.mW; if (Math.abs(u) >= 1.25) return 0;
  const c = Math.max(0, 1 - u * u), h = Math.abs(el - R.mouthEl);
  const Pu = (0.0017 + 0.0026 * S.upperLip) * Math.pow(c, 0.55), Pl = (0.002 + 0.0032 * S.lowerLip) * Math.pow(c, 0.5), line = 0.42 * Math.min(Pu, Pl);
  let b;
  if (sd > 0) { const T = lipTop(R, az) + 0.004, s = h / T, sp = 0.5; b = s < sp ? line + (Pu - line) * sq(Math.sin(Math.PI / 2 * s / sp)) : Pu * Math.exp(-sq((s - sp) / 0.62)); b *= 1 + 0.12 * Math.exp(-sq(u / 0.2)); }
  else { const T = lipBot(R, az) + 0.004, s = h / T, sp = 0.48; b = s < sp ? line + (Pl - line) * sq(Math.sin(Math.PI / 2 * s / sp)) : Pl * Math.exp(-sq((s - sp) / 0.6)) - 0.0009 * Math.exp(-sq((s - 1.7) / 0.5)) * c; }
  return b;
}

// ---------------------------------------------------------------- the surface
// v = [az, el, side, lift]; p = pose weights by MORPHS name. Returns [x, y, z].
// side picks the upper (+1) or lower (−1) lip / lid where the surface is split; lift raises a vertex off the skin
// (decals) or sinks it under it (the inner edges of the lids and lips).
function surf(R, v, p, out) {
  const S = R.S, az0 = v[0], el0 = v[1], side = v[2], lift = v[3];
  let az = az0, el = el0;
  const aaz = Math.abs(az), sg = az < 0 ? -1 : 1;
  let dAz = 0, dEl = 0, dR = 0;
  // ---- eyes: the slit opens into an almond; the lids slide over the eyeball; the outer corner tilts
  {
    const d = aaz - R.eyeAz, du = d >= 0 ? d / R.eWo : d / R.eWi; // −1 inner corner … +1 outer
    if (Math.abs(du) < 2.4) {
      const ve = el - R.eyeEl;
      dEl += S.eyeTilt * 0.028 * Math.max(-1.3, Math.min(1.3, du)) * Math.exp(-sq(ve / 0.15));
      if (Math.abs(du) < 1) {
        const c = 1 - du * du, aU = Math.pow(c, 0.62) * (1 - 0.1 * du), aL = Math.pow(c, 0.8) * (1 + 0.28 * du);
        const blink = sg > 0 ? p.blinkL || 0 : p.blinkR || 0, smile = p.smile || 0, squint = p.squint || 0;
        const up = R.Hu * aU * (1 - S.lidDroop * 0.4), lo = R.Hl * aL * (1 - 0.18 * smile - 0.42 * squint), shut = -0.5 * lo;
        const sd = side || (ve > 0 ? 1 : ve < 0 ? -1 : 0);
        // (the falloff at least as wide as the lid's lift: a lift past ~0.86 of the width folds the skin above back down
        // over the lid's edge — the figurine line-up's big eyes had a flat band of skin across the top of the eyeball)
        const wU = Math.max(0.115, 1.15 * R.Hu), wL = Math.max(0.085, 1.15 * R.Hl);
        if (sd > 0) dEl += (up + (shut - up) * blink - ((p.browAngry || 0) * 0.011 * aU + squint * 0.16 * up) * (1 - blink)) * Math.exp(-sq(ve / wU));
        if (sd < 0) dEl += (-lo + (shut + lo) * blink + smile * 0.008 * aL * (1 - blink)) * Math.exp(-sq(ve / wL));
      }
    }
  }
  // ---- brows (pose)
  const bu = (aaz - 0.33) / 0.32, bv = (el - R.browEl) / 0.14;
  dEl += (p.browUp || 0) * 0.06 * Math.exp(-bu * bu - bv * bv * 0.5);
  dEl -= (p.browAngry || 0) * 0.06 * G(aaz - 0.13, 0.2, el - R.browEl, 0.12);
  dEl += (p.browAngry || 0) * 0.02 * G(aaz - 0.6, 0.15, el - R.browEl, 0.12);
  dR += (p.browAngry || 0) * 0.002 * G(aaz - 0.08, 0.15, el - R.browEl, 0.1);
  dEl += (p.browSad || 0) * (0.06 * G(aaz - 0.14, 0.18, el - R.browEl, 0.13) - 0.03 * G(aaz - 0.6, 0.15, el - R.browEl, 0.12));
  // ---- mouth (pose): corners, EE stretch, OO pucker, and the lips themselves for the speech shapes
  const mdv = el - R.mouthEl, corner = G(aaz - R.mW, 0.17, mdv, 0.11), mouthZone = G(az, R.mW * 1.25, mdv, 0.13);
  const rest = S.mouthCorners * 0.35;
  const press = p.press || 0, tuck = p.tuck || 0, part = p.part || 0, round = p.round || 0, wide = p.wide || 0, jw = p.jaw || 0, smile = p.smile || 0;
  dEl += (smile + rest) * 0.05 * corner * (1 - 0.6 * round) - (p.frown || 0) * 0.055 * corner;
  dAz += sg * smile * 0.03 * corner * (1 - 0.7 * round);
  dR -= smile * 0.0012 * corner;
  dEl += (p.sneer || 0) * 0.045 * G(aaz - 0.16, 0.14, el - (R.mouthEl + 0.08), 0.1);
  dAz -= az * 0.16 * jw * mouthZone; dEl -= jw * 0.012 * corner;
  dAz += az * 0.3 * wide * mouthZone; dR -= 0.001 * wide * mouthZone + 0.0015 * wide * corner;       // EE: corners out and back
  dAz -= az * 0.7 * round * G(az, R.mW * 1.6, mdv, 0.13); dR += 0.007 * round * G(az, R.mW * 0.9, mdv, 0.1);           // OO: gathered and pushed out
  dAz += az * 0.05 * press * mouthZone;                                                               // M B P: a little wider, held
  dEl += (p.squint || 0) * 0.012 * G(aaz - R.eyeAz, 0.2, el - (R.eyeEl - 0.14), 0.07);                  // squint: the cheek bunches up under the eye
  { const sm = (p.smirk || 0) * (0.5 + 0.5 * Math.tanh(az / 0.08)) * corner; dEl += sm * 0.05; dAz += sm * 0.02; dR -= sm * 0.001; } // smirk: one corner of the mouth lifts
  dR += smile * 0.003 * G(aaz - 0.45, 0.2, el - (R.mouthEl + 0.18), 0.12);                            // cheeks lift
  dEl += smile * 0.03 * G(aaz - 0.45, 0.25, el - (R.mouthEl + 0.18), 0.16);
  // the lips: everything within a lip's height of the mouth line (the split vertices most), shaped across the mouth
  // so the middle moves and the corners stay put
  const lipSide = side || (mdv >= 0 ? 1 : -1);
  const cx = 1 - (az / (R.mW * 0.97)) ** 2;
  if (cx > 0 && Math.abs(mdv) < 0.3) {
    const up = lipSide > 0, h = Math.abs(mdv), lipH = up ? 0.06 : 0.08;
    const fall = Math.exp(-sq(h / lipH)), w = Math.pow(cx, 0.4) * fall, wc = Math.pow(cx, 0.75) * fall;
    if (up) {
      dEl += w * (0.02 * part + 0.022 * tuck) + wc * (0.01 * wide + 0.015 * round + 0.012 * smile) + (side > 0 ? 0.018 * Math.pow(cx, 0.7) * jw : 0);
    } else {
      dEl -= w * 0.022 * part + wc * (0.01 * wide + 0.014 * round);
      dEl += w * 0.014 * tuck; dR -= tuck * 0.0036 * Math.pow(cx, 0.5) * Math.exp(-sq(h / 0.06));    // F V: the lower lip up under the teeth
    }
    // M B P: the lips roll in towards the line and thin, pressed together
    dEl -= press * mdv * 0.45 * Math.pow(cx, 0.3) * Math.exp(-sq(h / 0.1));
    dR -= press * 0.002 * w;
    dR += round * 0.0024 * w;                                                                        // pouted lips are fuller
  }
  az += dAz; el += dEl;
  // ---- the skin: out along this direction as far as the sculpt says, plus the lips (which travel with their vertices)
  let r = R.rad(az, el) + lipBump(R, az0, el0, lipSide) + dR + lift;
  r += 0.0007 * (G(aaz - 0.047, 0.026, el0 - (R.mouthEl + 0.1), 0.045) - 1.2 * G(az0, 0.026, el0 - (R.mouthEl + 0.1), 0.04)); // the philtrum
  r -= 0.0012 * G(aaz - R.mW * 1.04, 0.05, el0 - R.mouthEl, 0.04);                                                              // the corners tuck in
  const ce = Math.cos(el);
  let x = Math.sin(az) * ce * r + C0[0], y = Math.sin(el) * r + C0[1], z = Math.cos(az) * ce * r + C0[2];
  // ---- the jaw: everything below the mouth line hinges about the pivot (fading out towards the ears and the neck)
  if (jw && (side ? side < 0 : el0 < R.mouthEl)) {
    const lipCol = 1 - sm(R.mW * 0.55, R.mW * 1.1, aaz);
    let w = Math.max(sm(R.mouthEl, R.mouthEl - 0.28, el0) * (1 - sm(0.8, 1.6, aaz)), lipCol);
    w *= 1 - sm(-1.1, -1.4, el0);                                                              // not the neck
    if (w > 0) {
      const a = R.jawA * jw * w, c = Math.cos(a), s = Math.sin(a), py = y - R.pivot[1], pz = z - R.pivot[2];
      y = R.pivot[1] + py * c - pz * s; z = R.pivot[2] + py * s + pz * c;
    }
  }
  out[0] = x; out[1] = y; out[2] = z + FWD;
  return out;
}

// ---------------------------------------------------------------- building
// buildFaceSteps: the same, a step at a time (yields between the slow parts). opt.still: no morph targets — a head that
// never moves its face (the crowd's, baked into the torso: rigparts.js bakeHead) doesn't need its sixteen
export function buildFace(params, mat) { return drain(buildFaceSteps(params, mat)); }
export function* buildFaceSteps(params, mat, opt = {}) {
  const O = FACE_OPTIONS[params.option] || FACE_OPTIONS.classic, S = params.shape, R = yield* resolveSteps(S), Cc = params.colours, St = params.style;
  const NC = O.NC, NR = O.NR, iE = O.iE, iM = O.iM;
  const V = [], C = [], I = [], I2 = []; // vertices [az, el, side, lift], their colours (null: painted below), triangle indices
  const azOf = (j) => { const t = j / NC * 2 - 1; return Math.PI * (0.4 * t + 0.6 * t * t * t); };
  // rows: one exactly on the eye line and one on the mouth line, and closest together around both
  const tight = (O.flat || O.coarse) ? 0.2 : 0.5, pw = (O.flat || O.coarse) ? 1.15 : 1.3, mid = (s) => s - tight * Math.sin(2 * Math.PI * s) / (2 * Math.PI);
  const elOf = (i) => i <= iE ? R.eyeEl + (Math.PI / 2 - R.eyeEl) * Math.pow((iE - i) / iE, pw)
    : i <= iM ? R.eyeEl + (R.mouthEl - R.eyeEl) * mid((i - iE) / (iM - iE))
    : R.mouthEl - (Math.PI / 2 + R.mouthEl) * Math.pow((i - iM) / (NR - iM), pw) * 0.985; // stops just short of the bottom pole (the neck covers it)
  const eyeU = (az) => { const d = Math.abs(az) - R.eyeAz; return d >= 0 ? d / R.eWo : d / R.eWi; };
  const inEye = (az) => Math.abs(eyeU(az)) < 0.999, inMouth = (az) => Math.abs(az) < R.mW * 0.999;
  // grid vertices: row i, column j, side (+1 upper copy, −1 lower copy) where the row is split
  const id = new Map();
  const vid = (i, j, side) => { j = (j + NC) % NC; const az = azOf(j); const split = (i === iE && inEye(az)) || (i === iM && inMouth(az)); const s = split ? side : 0; const k = i * 4096 + j * 4 + (s + 1); if (!id.has(k)) { id.set(k, V.length); V.push([az, elOf(i), s, 0]); C.push(null); } return id.get(k); };
  for (let i = 0; i < NR; i++) for (let j = 0; j < NC; j++) {
    const a = vid(i, j, -1), b = vid(i, j + 1, -1), c = vid(i + 1, j, 1), d = vid(i + 1, j + 1, 1);
    I.push(a, c, b, b, c, d);
  }
  const nGrid = V.length;
  const add = (az, el, side, lift, col) => { V.push([az, el, side, lift]); C.push(col); return V.length - 1; };
  // decals: ribbons through (az, el) with a thickness in el, lifted off the skin: brows, lash lines, a moustache
  const ribbon = (pts, col, lift, side = 0, lift2 = lift, both = false) => { // pts: [[az, elLow, elHigh], ...]
    const base = V.length, c = hex(col);
    for (const [az, e0, e1] of pts) { add(az, e0, side, lift, c); add(az, e1, side, lift2, c); }
    for (let k = 0; k < pts.length - 1; k++) { const a = base + 2 * k; I.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    if (both) { const b2 = V.length; for (const [az, e0, e1] of pts) { add(az, e0, side, lift, c); add(az, e1, side, lift2, c); } for (let k = 0; k < pts.length - 1; k++) { const a = b2 + 2 * k; I2.push(a, a + 2, a + 1, a + 2, a + 3, a + 1, a, a + 1, a + 2, a + 2, a + 1, a + 3); } }
  };
  // a decal over a grid of (az, el) points: rows[i][j] = [az, el]
  const patch = (rows, col, lift, side = 0) => {
    const base = V.length, nc = rows[0].length, c = hex(col);
    for (const r of rows) for (const [az, el] of r) add(az, el, side, lift, c);
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < nc - 1; j++) { const a = base + i * nc + j; I.push(a, a + nc, a + 1, a + 1, a + nc, a + nc + 1); }
  };
  const band = (pts, col, lift, side = 0, n = 4) => patch(Array.from({ length: n + 1 }, (_, i) => pts.map(([az, e0, e1]) => [az, e0 + (e1 - e0) * i / n])), col, lift, side); // a ribbon with vertices across it too, for wide ones
  // the inner edge of a lid or a lip: a wall from the rim of an opening in under the skin (seen from both sides), so
  // there is never a gap to look through between a lid and the eyeball, or past the lips into the head
  const wall = (cols, el, side, lifts, cols3) => { // cols: [[az, depthScale]], lifts: depths under the skin, cols3: a colour per depth
    for (const flip of [0, 1]) {
      const base = V.length, n = lifts.length;
      for (const [az, k, sd] of cols) for (let q = 0; q < n; q++) add(az, el, sd, lifts[q] * k, cols3[q]);
      for (let c = 0; c < cols.length - 1; c++) for (let q = 0; q < n - 1; q++) { const a = base + c * n + q, b = a + n; if (flip) I2.push(a, a + 1, b, b, a + 1, b + 1); else I2.push(a, b, a + 1, b, b + 1, a + 1); }
    }
  };
  const skin = hex(Cc.skin), lips = hex(Cc.lips), blush = hex(Cc.blush), shadow = hex(Cc.shadow), dark = hex(shadeHex(Cc.skin, 0.45)), ink = hex('#22130c');
  // ---- the lids' inner edges
  for (const s of [-1, 1]) {
    const cols = []; let prev = null;
    for (let j = 0; j <= NC; j++) { const az = azOf(j); if (Math.sign(az) !== s) continue; const inside = inEye(az), next = j < NC && inEye(azOf(j + 1)) && Math.sign(azOf(j + 1)) === s; if (inside || next || prev) cols.push([az, inside ? 1 : 0.4, inside]); prev = inside; }
    wall(cols.map(([az, k, ins]) => [az, k, ins ? 1 : 0]), R.eyeEl, 1, [-0.00005, -0.0026], [ink, ink]);
    wall(cols.map(([az, k, ins]) => [az, k, ins ? -1 : 0]), R.eyeEl, -1, [-0.00005, -0.0026], [mixc(skin, hex('#c8605a'), 0.35), mixc(skin, dark, 0.5)]);
    // the dark behind the eye: a cone from the rim of the opening (both lids, so it opens and shuts with them) to a
    // point straight behind the eyeball, black and two-sided, so a look through the slit past the eyeball (side-on, the
    // eye turned, or the eyeball hidden at a distance) meets black, never the inside of the head and the world beyond.
    // (Behind the eye, not in the middle of the head: a cone to there ran in front of the eyeball on the nose side, and
    // side-on showed as a black wedge between the corner of the eye and the eyeball. To a point behind it, the walls
    // stay inside the eyeball, out of sight.)
    const E = R.eye, ax = s * E.x - C0[0], ay = E.y - C0[1], azz = E.z - 1.3 * E.R - C0[2], aAz = Math.atan2(ax, azz), aEl = Math.atan2(ay, Math.hypot(ax, azz));
    const blk = hex('#000000'), apex = add(aAz, aEl, 0, Math.hypot(ax, ay, azz) - R.rad(aAz, aEl), blk);
    const rim = [...cols.map(([az, , ins]) => add(az, R.eyeEl, ins ? 1 : 0, -0.00005, blk)), ...cols.slice().reverse().map(([az, , ins]) => add(az, R.eyeEl, ins ? -1 : 0, -0.00005, blk))];
    for (let k = 0; k < rim.length; k++) { const a = rim[k], b = rim[(k + 1) % rim.length]; I2.push(a, b, apex, a, apex, b); }
  }
  // ---- the lips' inner edges
  {
    const cols = []; let prev = false;
    for (let j = 0; j <= NC; j++) { const az = azOf(j), inside = inMouth(az), next = j < NC && inMouth(azOf(j + 1)); if (inside || next || prev) cols.push([az, inside ? Math.max(0.25, Math.pow(1 - sq(az / R.mW), 0.5)) : 0.2, inside]); prev = inside; }
    const lipIn = mixc(lips, hex('#5a1618'), 0.45), deep = hex('#3a0c10');
    wall(cols.map(([az, k, ins]) => [az, k, ins ? 1 : 0]), R.mouthEl, 1, [-0.00005, -0.003, -0.008, -0.014], [lips, lipIn, deep, deep]);
    wall(cols.map(([az, k, ins]) => [az, k, ins ? -1 : 0]), R.mouthEl, -1, [-0.00005, -0.003, -0.008, -0.014], [lips, lipIn, deep, deep]);
  }
  // ---- the red of the lips, as crisp-edged decals riding the lip surfaces
  {
    const nc = O.decalSeg * 2 + 1, nr = 6, U = [], L = [];
    for (let i = 0; i < nr; i++) { const t = i / (nr - 1); const ru = [], rl = []; for (let j = 0; j < nc; j++) { const az = (j / (nc - 1) * 2 - 1) * R.mW * 0.995; ru.push([az, R.mouthEl + 1e-4 + t * lipTop(R, az)]); rl.push([az, R.mouthEl - 1e-4 - (1 - t) * lipBot(R, az)]); } U.push(ru); L.push(rl); }
    patch(U, Cc.lips, 0.00025, 1); patch(L, Cc.lips, 0.00025, -1);
  }
  const N = O.decalSeg;
  const hl = new THREE.Color(Cc.hair), hLum = 0.3 * hl.r + 0.6 * hl.g + 0.1 * hl.b; // fair and grey hair: brows a good deal darker, so they read
  const browCol = hLum > 0.25 ? '#' + hl.clone().lerp(new THREE.Color('#5a3c26'), 0.55).getHexString() : shadeHex(Cc.hair, 1.15);
  for (const s of [-1, 1]) {
    // brows: starting over the inner corner of the eye, rising to an arch two-thirds of the way out, tapering to a point
    const pts = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N, az = s * (0.13 + 0.47 * S.browLen * t), arch = Math.sin(Math.PI * Math.pow(t, 1.5)) * 0.042 * S.browArch;
      const e = R.browEl - 0.004 + arch + 0.022 * t - 0.032 * t * t + S.browAngle * 0.04 * (t - 0.4), th = (0.046 * S.browThick * (1 - 0.75 * t * t) + 0.006) * (0.6 + 0.4 * sm(0, 0.14, t));
      pts.push([az, e - th / 2, e + th / 2]);
    }
    if (!St.noBrows) band(pts, browCol, 0.0007); // (St.noBrows: a cat's face has none)
    // the lash line along the upper rim, lashes standing out from it (and a flick at the outer corner)
    const lp = [], fr = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N * 2 - 1, az = s * (R.eyeAz + (t >= 0 ? t * R.eWo : t * R.eWi) * 0.985), out = 0.5 + 0.5 * t;
      lp.push([az, R.eyeEl + 1e-4, R.eyeEl + (St.lashes ? 0.011 + 0.008 * out : 0.007) * (1 - 0.75 * t * t * t * t) + 1e-4]);
      fr.push([az, R.eyeEl + 1e-4, R.eyeEl + (0.006 + 0.012 * out) * (1 - t * t * t * t) + 1e-4]);
    }
    ribbon(lp, '#22130c', 0.0003, 1);
    if (St.lashes) {
      ribbon(fr, '#22130c', 0.0002, 1, 0.0022 + 0.0006, true);
      const o = s * R.eWo, ex = s * R.eyeAz; ribbon([[ex + o * 0.82, R.eyeEl + 0.001, R.eyeEl + 0.016], [ex + o * 1.04, R.eyeEl + 0.012, R.eyeEl + 0.027], [ex + o * 1.24, R.eyeEl + 0.034, R.eyeEl + 0.038]], '#22130c', 0.0005, 1);
    }
  }
  // ---- moustaches: pencil | true (the classic, trimmed above the lip) | chevron (thick, over the whole lip) | walrus
  // (heavy, drooping over the mouth) | handlebar (waxed out and up at the ends)
  const fhCol = mixc(hex(Cc.hair), hex(shadeHex(Cc.hair, 0.8)), 0.4), fhHex = '#' + new THREE.Color(...fhCol).getHexString();
  const vH0 = V.length; // (from here to vH1: the facial hair — opt.share keeps it a mesh of its own)
  if (St.moustache) for (const s of [-1, 1]) {
    const m = St.moustache === true ? 'classic' : St.moustache, pts = [], L = { pencil: 0.25, classic: 0.27, chevron: 0.3, walrus: 0.33, handlebar: 0.42 }[m] || 0.27;
    for (let k = 0; k <= N; k++) {
      const t = k / N, az = s * (0.004 + L * t * (1 + S.mouthW * 0.16)), top = R.mouthEl + lipTop(R, Math.min(Math.abs(az), R.mW * 0.98));
      let e, th;
      if (m === 'walrus') { e = top + 0.03 - 0.07 * t * t; th = 0.085 * (1 - 0.4 * t) + 0.015; }
      else if (m === 'chevron') { e = top + 0.03 - 0.04 * t * t; th = 0.06 * (1 - 0.35 * t) + 0.012; }
      else if (m === 'pencil') { e = top + 0.022 - 0.008 * t * t; th = 0.012 * (1 - 0.5 * t) + 0.004; }
      else if (m === 'handlebar') { e = top + 0.034 - 0.03 * t + 0.11 * Math.pow(Math.max(0, t - 0.6) / 0.4, 2); th = 0.034 * (1 - 0.8 * t) + 0.006; }
      else { e = top + 0.034 - 0.02 * t * t; th = 0.03 * (1 - 0.75 * t) + 0.006; }
      pts.push([az, e - th / 2, e + th / 2]);
    }
    band(pts, fhHex, m === 'walrus' || m === 'chevron' ? 0.002 : m === 'handlebar' ? 0.0014 : 0.0008, 1);
  }
  // ---- beards: a shell over the skin, its thickness a function of where on the face it is, so it rides the jaw when
  // the mouth opens and follows any face shape. St.beard: full | short | goatee | vandyke | chinstrap | muttonchops |
  // sideburns | stubble. Crisp-edged, like the brows, to suit the poster style.
  if (St.beard) {
    const kind = St.beard === true ? 'full' : St.beard, mW = R.mW, mE = R.mouthEl, eE = R.eyeEl;
    const JAW = -1.02;                                                                                  // under the chin, short of the neck
    const cheek = (aaz) => aaz < mW * 1.25 ? mE + 0.06 : mE + 0.06 + (eE - 0.12 - mE - 0.06) * sm(mW * 1.25, 1.3, aaz); // the beard's upper line across the cheek, rising to the sideburn
    const mouthHole = (aaz, el) => aaz < mW * 1.1 && el > mE - lipBot(R, Math.min(aaz, mW * 0.97)) - 0.035 && el < mE + 0.11;
    const full = (aaz, el) => aaz < 1.5 && el > JAW && el < cheek(aaz) && !mouthHole(aaz, el) && !(aaz > 1.32 && el > eE + 0.12);
    const T = {
      full: (a, e) => full(a, e) ? 0.007 + 0.006 * sm(mE - 0.1, JAW, e) * (1 - sm(0.5, 1.2, a)) : 0,
      short: (a, e) => full(a, e) ? 0.0032 : 0,
      goatee: (a, e) => a < mW * (1.15 - 0.55 * sm(mE - 0.15, -0.9, e)) && e > -0.9 && e < mE - 0.035 && !mouthHole(a, e) ? 0.004 + 0.002 * sm(mE - 0.12, -0.9, e) : 0,
      vandyke: (a, e) => a < mW * (0.8 - 0.55 * sm(mE - 0.1, -0.92, e)) && e > -0.93 && e < mE - 0.035 && !mouthHole(a, e) ? 0.004 + 0.004 * sm(mE - 0.12, -0.92, e) : 0,
      chinstrap: (a, e) => full(a, e) && (e < JAW + 0.24 || a > 1.16) ? 0.0035 : 0,
      muttonchops: (a, e) => full(a, e) && a > 0.62 ? 0.0055 : 0,
      sideburns: (a, e) => a > 1.26 && a < 1.5 && e > eE - 0.32 && e < eE + 0.12 ? 0.003 : 0,
      stubble: (a, e) => full(a, e) ? 0.00035 : 0,
    }[kind] || null;
    if (T) {
      const na = O.decalSeg * 10, ne = O.decalSeg * 7, A0 = 1.52, E0 = JAW - 0.01, E1 = eE + 0.14, base = V.length, th = [];
      const col = kind === 'stubble' ? mixc(skin, fhCol, 0.45) : kind === 'short' ? mixc(fhCol, skin, 0.12) : fhCol;
      for (let i = 0; i <= ne; i++) for (let j = 0; j <= na; j++) {
        const az = (j / na * 2 - 1) * A0, el = E0 + (E1 - E0) * i / ne, t = T(Math.abs(az), el);
        th.push(t); add(az, el, 0, t > 0 ? t + 0.0004 : 0.0004, col);
      }
      for (let i = 0; i < ne; i++) for (let j = 0; j < na; j++) {
        const a = i * (na + 1) + j, b = a + 1, c = a + na + 1, d = c + 1;
        if (th[a] > 0 && th[c] > 0 && th[b] > 0) I.push(base + a, base + c, base + b); if (th[b] > 0 && th[c] > 0 && th[d] > 0) I.push(base + b, base + c, base + d); // (by the triangle: the edge runs on the diagonals too)
      }
    }
  }
  const vH1 = V.length;
  if (St.mole) ribbon([[0.4, R.mouthEl + 0.17, R.mouthEl + 0.186], [0.418, R.mouthEl + 0.17, R.mouthEl + 0.186]], '#3a2016', 0.0003, 1);
  // ---- positions, rest and per morph
  const nV = V.length, tmp = [0, 0, 0];
  const evalAll = (pose) => { const P = new Float32Array(nV * 3); for (let n = 0; n < nV; n++) { surf(R, V[n], pose, tmp); P[n * 3] = tmp[0]; P[n * 3 + 1] = tmp[1]; P[n * 3 + 2] = tmp[2]; } return P; };
  const rest = evalAll({});
  yield;
  // ---- colours on the skin: lips, blush, eyeshadow, nostrils
  const Cf = new Float32Array(nV * 3), lidDark = mixc(skin, dark, 0.28), No = R.nose;
  for (let n = 0; n < nV; n++) {
    let c = C[n];
    if (!c) {
      const [az, el, side] = V[n], aaz = Math.abs(az);
      c = skin;
      if (St.muzzle) c = mixc(c, hex(St.muzzleCol || '#f2e8d6'), 0.88 * G(az, 0.36, el - (R.mouthEl - 0.02), 0.15));
      if (St.pattern) c = furMark(c, az, el, R, St, O);
      if (St.disc) c = discMark(c, az, el, R, St);
      if (St.scar) { const du = az - R.eyeAz - 0.02, dv = el - R.eyeEl; c = mixc(c, hex(St.scarCol || '#9a4a3a'), 0.75 * Math.exp(-sq((du * 0.8 + dv * 0.55) / 0.035)) * G(du, 0.22, dv, 0.4)); } // a scar across the left eye
      const u = az / R.mW, dv = el - R.mouthEl, up = side ? side > 0 : dv >= 0;
      if (Math.abs(u) < 1) { const T = up ? lipTop(R, az) : lipBot(R, az); if (T > 1e-9) c = mixc(c, lips, 0.9 * (1 - sm(T * 0.75, T * 1.05, Math.abs(dv)))); }
      c = mixc(c, blush, 0.5 * G(aaz - 0.52, 0.2, el - (R.mouthEl + 0.26), 0.12));
      const ue = aaz - R.eyeAz, ve = el - R.eyeEl;
      if (ve > 0 || side > 0) c = mixc(c, shadow, (St.lashes ? 0.7 : 0.3) * G(ue + 0.01, R.eW * 1.1, ve - 0.045, 0.055));
      c = mixc(c, lidDark, 0.5 * G(ue + 0.03, R.eW * 1.2, ve - 0.11, 0.035));                                  // the fold over the lid
      const x = Math.abs(rest[n * 3]), y = rest[n * 3 + 1], z = rest[n * 3 + 2] - FWD;
      c = mixc(c, dark, 0.92 * (1 - sm(0.0026, 0.0042, Math.hypot(x - No.nsX, (y - No.nsY) * 0.5, (z - No.nsZ) * 0.6)))); // nostrils
    }
    Cf[n * 3] = c[0]; Cf[n * 3 + 1] = c[1]; Cf[n * 3 + 2] = c[2];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(rest, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(Cf, 3));
  // every triangle faces out from the middle of the head (the walls and lashes, in I2, are two-sided already)
  { const ox = C0[0], oy = C0[1], oz = C0[2] + FWD;
    for (let k = 0; k < I.length; k += 3) {
      const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, ux = rest[b] - rest[a], uy = rest[b + 1] - rest[a + 1], uz = rest[b + 2] - rest[a + 2], vx = rest[c] - rest[a], vy = rest[c + 1] - rest[a + 1], vz = rest[c + 2] - rest[a + 2];
      if ((uy * vz - uz * vy) * (rest[a] - ox) + (uz * vx - ux * vz) * (rest[a + 1] - oy) + (ux * vy - uy * vx) * (rest[a + 2] - oz) < 0) { I[k + 1] = c / 3; I[k + 2] = b / 3; }
    }
    for (const x of I2) I.push(x); geo.setIndex(I); }
  geo.computeVertexNormals();
  const restN = geo.attributes.normal.array.slice();
  const mp = [], mn = [];
  if (!opt.still && !opt.share) for (const name of MORPHS) {
    yield;
    const P = evalAll({ [name]: 1 }), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
    const dp = new Float32Array(nV * 3), dn = new Float32Array(nV * 3), Nn = g.attributes.normal.array;
    for (let k = 0; k < nV * 3; k++) { dp[k] = P[k] - rest[k]; dn[k] = Nn[k] - restN[k]; }
    const a = new THREE.BufferAttribute(dp, 3); a.name = name; mp.push(a); const b = new THREE.BufferAttribute(dn, 3); b.name = name; mn.push(b);
  }
  if (mp.length) { geo.morphAttributes.position = mp; geo.morphAttributes.normal = mn; geo.morphTargetsRelative = true; }
  // opt.share (the crowd's faces): a Map the morph targets are shared through. A morph is where each vertex goes less
  // where it was, which hangs only on the head's shape and what's drawn on it, never on its colours — so the skin's are
  // shared by every face of a shape (with or without lashes, a mole), and the facial hair, cut out into a mesh of its
  // own (rig.hair), shares its own by shape and cut. Positions only (the light on a face a few pixels high doesn't
  // need its normals bent): a few dozen sets between the whole crowd, not one each. They're applied on the CPU (morphRig).
  let hairGeo = null, skinGeo = geo;
  if (opt.share) {
    const inH = (v) => v >= vH0 && v < vH1, parts = [[(v) => !inH(v), [params.option, JSON.stringify(S), !!St.lashes, !!St.mole].join('|')]];
    if (vH1 > vH0) parts.push([inH, [params.option, JSON.stringify(S), St.moustache || 0, St.beard || 0].join('|')]);
    const out = [], need = [];
    for (const [keep, key] of parts) {
      const map = new Int32Array(nV).fill(-1); let n = 0; const ix = [];
      for (let k = 0; k < I.length; k += 3) if (keep(I[k])) for (let q = 0; q < 3; q++) { const v = I[k + q]; if (map[v] < 0) map[v] = n++; ix.push(map[v]); }
      const pick = (A) => { const B = new Float32Array(n * 3); for (let v = 0; v < nV; v++) if (map[v] >= 0) { const j = map[v] * 3; B[j] = A[v * 3]; B[j + 1] = A[v * 3 + 1]; B[j + 2] = A[v * 3 + 2]; } return B; };
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pick(rest), 3)); sg.setAttribute('color', new THREE.BufferAttribute(pick(Cf), 3)); sg.setAttribute('normal', new THREE.BufferAttribute(pick(restN), 3)); sg.setIndex(ix);
      const k2 = key + '|' + n, have = opt.share.get(k2);
      out.push({ sg, map, n, k2, mp: have || null }); if (!have) need.push(out[out.length - 1]);
    }
    if (need.length) for (const r of need) r.mp = [];
    if (need.length) for (const name of MORPHS) {
      yield;
      const P = evalAll({ [name]: 1 });
      for (const r of need) { const d = new Float32Array(r.n * 3); for (let v = 0; v < nV; v++) if (r.map[v] >= 0) { const j = r.map[v] * 3; d[j] = P[v * 3] - rest[v * 3]; d[j + 1] = P[v * 3 + 1] - rest[v * 3 + 1]; d[j + 2] = P[v * 3 + 2] - rest[v * 3 + 2]; } r.mp.push(d); }
    }
    for (const r of need) opt.share.set(r.k2, r.mp);
    // (morphed on the CPU, morphRig: a morph texture is the GPU's per geometry, and every face here is a geometry of its
    // own for its colours — so the shared sets would be copied out to the card once a face; this way they aren't)
    for (const r of out) { r.sg.userData.morph = r.mp; r.sg.computeBoundingSphere(); }
    geo.dispose(); skinGeo = out[0].sg; hairGeo = out[1] ? out[1].sg : null;
  }
  skinGeo.computeBoundingSphere(); skinGeo.userData.beak = !!St.beak; // (the crowd's morphRig reads it: a beak keeps its lips in)
  yield;
  const faceMat = mat || lam(O.flat);
  const mkFace = (gg, name) => { const m = new THREE.Mesh(gg, faceMat); m.castShadow = m.receiveShadow = true; m.name = name; m.morphTargetInfluences = MORPHS.map(() => 0); m.morphTargetDictionary = Object.fromEntries(MORPHS.map((n, k) => [n, k])); return m; };
  const mesh = mkFace(skinGeo, 'face'), hairMesh = hairGeo ? mkFace(hairGeo, 'facehair') : null;
  const g = new THREE.Group(); g.name = 'head'; g.add(mesh); if (hairMesh) g.add(hairMesh);
  const at = (az, el, lift = 0, side = 0) => new THREE.Vector3(...surf(R, [az, el, side, lift], {}, [0, 0, 0]));
  // ---- eyes: each a ball a lid's thickness under the skin, turning about its own centre to look at things
  const eyes = [];
  for (const s of [-1, 1]) {
    const pg = new THREE.Group(); pg.position.set(s * R.eye.x, R.eye.y, R.eye.z + FWD); pg.name = 'eye';
    pg.userData.z = pg.position.z; pg.userData.blink = s > 0 ? 'blinkL' : 'blinkR';
    pg.add(eyeball(R, S, Cc, O, St)); pg.userData.rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(-EYE_UP, 0, 0)); pg.quaternion.copy(pg.userData.rest);
    g.add(pg); eyes.push(pg);
  }
  // ---- inside the mouth: teeth along the line of the lips but well behind them, the tongue, and the dark of the
  // mouth; the lower ones hinge with the jaw
  const mP = at(0, R.mouthEl, 0, 1), inAxis = new THREE.Vector3(0, 0, C0[2] + FWD + 0.022);
  const inward = (p) => new THREE.Vector3(inAxis.x - p.x, 0, inAxis.z - p.z).normalize();
  const jawG = new THREE.Group(); jawG.position.set(R.pivot[0], R.pivot[1], R.pivot[2] + FWD); jawG.name = 'jaw'; g.add(jawG);
  const teeth = (sideSign, y0, y1, inset0, inset1) => { // a band of teeth following the lip line, from y0 to y1 about it, set back by inset
    const n = (O.flat || O.coarse) ? 10 : 20, P = [], Ct = [], It = [], ivory = hex('#f6f0e2'), shade = hex('#8a5a50');
    for (let k = 0; k <= n; k++) {
      const u = k / n * 2 - 1, az = u * R.mW * 0.94, p = at(az, R.mouthEl, 0, sideSign), d = inward(p), f = p.clone().addScaledVector(d, inset0 + inset1 * u * u), b = f.clone().addScaledVector(d, 0.003);
      const yLine = mP.y + (p.y - mP.y) * 0.5, c = mixc(ivory, shade, 0.55 * Math.pow(Math.abs(u), 2.5)), ya = yLine + y0, yb = yLine + y1, edge = sideSign > 0 ? ya : yb, root = sideSign > 0 ? yb : ya;
      P.push(b.x, edge, b.z, f.x, edge, f.z, f.x, root, f.z); Ct.push(...mixc(c, shade, 0.3), ...c, ...c);
    }
    for (let k = 0; k < n; k++) for (let q = 0; q < 2; q++) { const a = k * 3 + q, b = a + 3; if (sideSign > 0) It.push(a, b, a + 1, b, b + 1, a + 1); else It.push(a, a + 1, b, b, a + 1, b + 1); }
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); tg.setAttribute('color', new THREE.Float32BufferAttribute(Ct, 3)); tg.setIndex(It); tg.computeVertexNormals();
    const m = new THREE.Mesh(tg, lam(O.flat, THREE.DoubleSide)); m.name = sideSign > 0 ? 'teethUpper' : 'teethLower'; return m;
  };
  if (!St.beak) { // (a beak has no teeth)
    g.add(teeth(1, -0.0028, 0.0065, 0.0046, 0.0045));
    const lowerT = teeth(-1, -0.0085, 0.0008, 0.0082, 0.004); lowerT.position.sub(jawG.position); jawG.add(lowerT);
  }
  const mIn = inward(mP), wM = R.mW / 0.268;
  const cav = vc(new THREE.SphereGeometry(1, 16, 12), '#3a0c10'); cav.name = 'mouth';
  cav.scale.set(0.023 * wM, 0.016, 0.019); cav.position.copy(mP).addScaledVector(mIn, 0.031); cav.position.y -= 0.005; g.add(cav);
  const tongue = vc(new THREE.SphereGeometry(1, 14, 10), '#c45a58'); tongue.name = 'tongue'; tongue.scale.set(0.0155 * wM, 0.0055, 0.016);
  tongue.position.copy(mP).addScaledVector(mIn, 0.0285).sub(jawG.position); tongue.position.y -= 0.0085; jawG.add(tongue);
  tongue.userData.base = tongue.position.clone();
  // ---- ears (under the hair for long styles; other folk's ears poke through it — EAR_SHAPES, and none at all for
  // folk with ears on top, or none to speak of: St.ears 'none'). The ear is built in place and its upper half drawn out
  // towards the shape's tip, so a point grows smoothly out of the same bowl and rim.
  const ES = EAR_SHAPES[St.ears] || EAR_SHAPES.round, oddEar = !!(St.ears && St.ears !== 'round' && St.ears !== 'small');
  if (St.ears !== 'none' && !St.topEars && (oddEar || !(St.long && (St.hair === 'waves' || St.hair === 'bob')))) for (const s of [-1, 1]) {
    const ep = at(s * 1.5, R.eyeEl - 0.1, -0.0035), eg = new THREE.SphereGeometry(0.017, (O.flat || O.coarse) ? 6 : 14, (O.flat || O.coarse) ? 5 : 12), ec = [], P = eg.attributes.position;
    const tip = ES.tip ? new THREE.Vector3(s * ES.tip[0], ES.tip[1], ES.tip[2]).normalize() : null, etint = St.earTint ? hex(St.earTint) : null, ts = [];
    for (let k = 0; k < P.count; k++) { // the bowl of the ear: pressed in and darker on the outer face, a rim left round it
      const x = P.getX(k) * s, y = P.getY(k), z = P.getZ(k), inr = Math.exp(-sq((z - 0.002) / 0.0085) - sq((y - 0.001) / 0.0105)) * (x > 0 ? 1 : 0);
      const t = Math.max(0, y / 0.017);
      P.setX(k, (x - inr * 0.008) * s); ts.push(t * t);
      let c = mixc(skin, dark, 0.45 * inr); if (etint) c = mixc(c, etint, 0.25 + 0.5 * t); ec.push(...c);
    }
    const sc = ES.sc || 1; eg.scale(0.4 * sc, 1.58 * sc, 0.92 * sc); eg.rotateY(s * 0.3); eg.rotateX(-0.12);
    if (tip) for (let k = 0; k < P.count; k++) { const w = ts[k] * ES.len; P.setXYZ(k, P.getX(k) + tip.x * w, P.getY(k) + tip.y * w, P.getZ(k) + tip.z * w); }
    eg.setAttribute('color', new THREE.Float32BufferAttribute(ec, 3)); eg.computeVertexNormals();
    const e = new THREE.Mesh(eg, faceMat); e.position.copy(ep); e.castShadow = true; e.name = 'ear'; g.add(e);
    if (St.earrings) earring(g, St.earrings === true ? 'hoops' : St.earrings, ep.clone().add(new THREE.Vector3(s * 0.003, -0.036, 0.004)), s, St.earCol, O);
  }
  folkFeatures(g, jawG, at, R, St, Cc, O);
  // ---- hair, hats
  yield;
  const hair = buildHair(R, params, O); if (hair) g.add(hair);
  if (St.hat && St.hat !== 'none') addHat(g, { hat: St.hat, hatCol: St.hatCol, bandCol: St.band, eyeY: R.eye.y }, { k: 'smooth', smooth: !O.flat, seg: (O.flat || O.coarse) ? 7 : 16 }); // (hats.js: fitted to this head and its hair)
  // ---- the rig
  // where things touch the face, in the head's frame (anims.js Poser.face: a cigar to the lips, a receiver to
  // the ear, a hand to the chin or the brow): on the skin at rest
  const pts = { lips: mP.toArray(), chin: at(0, R.mouthEl - 0.3).toArray(), nose: at(0, (R.eyeEl + R.mouthEl) / 2 - 0.02).toArray(),
    brow: at(0, R.browEl + 0.06).toArray(), eyes: [0, R.eye.y, R.eye.z + FWD + R.eye.re], cheekL: at(0.62, R.mouthEl + 0.12).toArray(), cheekR: at(-0.62, R.mouthEl + 0.12).toArray(),
    mouthL: at(R.mW * 0.6, R.mouthEl, 0, 1).toArray(), mouthR: at(-R.mW * 0.6, R.mouthEl, 0, 1).toArray(),
    earL: at(1.5, R.eyeEl - 0.1).toArray(), earR: at(-1.5, R.eyeEl - 0.1).toArray(), back: at(Math.PI, R.eyeEl).toArray(), crown: at(0, 1.4).toArray() };
  const rig = { head: g, mesh, hair: hairMesh, eyes, jaw: jawG, tongue, R, params, look: null, pts, beak: !!St.beak, w: Object.fromEntries(MORPHS.map((n) => [n, 0])) };
  rig.set = (v) => setPose(rig, v);
  rig.tris = I.length / 3; rig.skinTris = NR * NC * 2; // the first skinTris triangles are the skin itself (then decals, lids' and lips' inner edges)
  g.userData.face = rig;
  setPose(rig, {});
  return g;
}

// ---------------------------------------------------------------- other folk: races' heads (a look's `feat`)
// Ported from CozyHearth's folk of the valley, plus what the Hollow's peoples need (owl-folk, lizard-folk, dark elves).
// St (the face's style) can carry:
//   ears      'round' | 'small' | 'big' | 'pointed' | 'notched' | 'long' | 'leaf' | 'none'   (the side ears' shape)
//   earTint   a colour the ear shades towards at its tip
//   topEars   'cat' | 'wolf'      ears up on the head instead of at the sides (innerCol: inside them)
//   tufts     true | 'mid' | 'big'   an owl's feather tufts up off the brow (tuftCol)
//   tusks     'small' | 'big'     lower tusks up past the lip, riding the jaw (tuskCol)
//   whiskers  true                (whiskerCol)          noseTip  '#rrggbb' a pad of colour on the end of the nose
//   pupil     'slit' | 'big'      cat's / lizard's eyes, an owl's wide dark ones
//   muzzle    true                a lighter patch round the mouth and chin (muzzleCol)
//   disc      true                an owl's facial disc: pale round each eye, a dark rim outside it (discCol, rimCol)
//   fewFeathers true             (with disc3d) a lighter ruff of feathers round the face: fewer, smaller, softer
//   beak      'owl'               a hooked beak over the nose and mouth, its lower half on the jaw (beakCol)
//   snout     'lizard'            a rounded snout split along the mouth line, its lower half riding the jaw (snoutCol, jawCol, markCol, teeth: true)
//   crest     CREST_KINDS         spikes on the head: 'spines' a row from the brow down the back, 'sail' a few tall swept-back
//                                 spikes, 'double' two staggered rows, 'frill' a fan behind each cheek, 'horns' two swept-back
//                                 horns, 'nubs' round bumps, 'crown' a ring round the top (crestCol, crestScale)
//   pattern   'tabby' | 'mask' | 'bark' | 'mottle' | 'freckle' | 'scales' | 'feather' | 'runes'   painted on (markCol)
//   ruff      true                tufts of fur at the jaw (ruffCol)
//   leaves    true                a crown of leaves, twigs and blossom (leafCols, blossomCol)
// Everything is a small mesh of its own colour, named 'folk' (or 'tusk' / 'beakLower' / 'snoutLower' on the jaw).
export const CREST_KINDS = ['spines', 'sail', 'double', 'frill', 'horns', 'nubs', 'crown'];
export const EAR_SHAPES = {
  round: {}, small: { sc: 0.78 }, none: {},
  big: { sc: 1.4, tip: [0.5, 0.4, -0.2], len: 0.008 },
  pointed: { tip: [0.9, 0.6, -0.4], len: 0.05 },
  elf: { sc: 1.05, tip: [0.95, 0.42, -0.35], len: 0.075 },  // a dark elf's: long and swept out
  leaf: { sc: 1.05, tip: [0.65, 0.6, -0.45], len: 0.036 },
  notched: { sc: 1.08, tip: [0.6, 0.6, -0.35], len: 0.018 },
  long: { sc: 1.3, tip: [1, 0.32, -0.18], len: 0.06 },
  goblin: { sc: 1.75, tip: [1, 0.2, -0.16], len: 0.115 },    // a goblin's: great leaves of ears, straight out sideways
  drow: { sc: 1.12, tip: [0.95, 0.5, -0.42], len: 0.105 },   // longer than an elf's, swept up and back
  orc: { sc: 1.15, tip: [0.8, 0.55, -0.3], len: 0.03 },
};
// an owl's facial disc: each eye in a pale dish, ringed darker
function discMark(c, az, el, R, St) {
  const pale = hex(St.discCol || '#f2ead8'), rim = hex(St.rimCol || '#5a3a24');
  const du = Math.abs(az) - R.eyeAz, dv = el - R.eyeEl, d = Math.hypot(du / 0.42, dv / 0.36);
  c = mixc(c, pale, 0.9 * (1 - sm(0.75, 1.0, d)));
  c = mixc(c, rim, 0.75 * G(d - 1.08, 0.12, 0, 1) * (Math.abs(az) > 0.12 || dv > 0.1 ? 1 : 0.3));
  return c;
}
// markings painted into the skin's colours
function furMark(c, az, el, R, St, O) {
  const m = hex(St.markCol || '#3a2418'), a = Math.abs(az), up = el - R.eyeEl, k = O.coarse ? 0.55 : 1;
  let w = 0;
  if (St.pattern === 'tabby') {
    w = 0.85 * sm(0.35, 0.8, Math.cos(az * 24 * k)) * sm(0.2, 0.32, up) * (1 - sm(0.45, 0.7, a));            // stripes up the forehead
    if (!St.figurine) w = Math.max(w, 0.8 * sm(0.4, 0.85, Math.cos(up * 34 * k)) * G(a - 0.95, 0.22, up + 0.05, 0.12)); // swept back across the cheeks (not on the line-up's clean little faces)
    w = Math.max(w, 0.7 * sm(0.4, 0.85, Math.cos(az * 9 * k)) * sm(0.55, 0.85, up));                          // and over the crown
  } else if (St.pattern === 'mask') {
    w = 0.7 * sm(-0.1, 0.22, up) * (1 - 0.9 * G(az, 0.11, up - 0.3, 0.45));
    w = Math.max(w, 0.55 * sm(1.0, 1.6, a));
  } else if (St.pattern === 'bark') {
    const grain = sm(0.72, 0.97, Math.cos(az * 30 * k + Math.sin(el * 9) * 1.3));
    w = grain * Math.max(0.7 * sm(0.5, 0.75, a) * (1 - sm(1.4, 1.7, a)), 0.55 * sm(0.3, 0.45, up));
  } else if (St.pattern === 'mottle') {
    const n = Math.sin(az * 13 + 0.7) * Math.sin(el * 11 + 1.9) + 0.5 * Math.sin(az * 29 - el * 23);
    w = 0.45 * sm(0.5, 1.1, n);
  } else if (St.pattern === 'freckle') {
    const n = Math.sin(az * 61) * Math.sin(el * 67);
    w = 0.55 * sm(0.8, 0.97, n) * G(a - 0.3, 0.3, up + 0.12, 0.1);
  } else if (St.pattern === 'scales') { // a lizard's: round scales, larger and darker over the crown and down the back of the head
    const u = az * 16 * k, v = el * 16 * k + (Math.floor(u / Math.PI) % 2) * Math.PI / 2, n = Math.abs(Math.sin(u) * Math.sin(v));
    w = (0.22 + 0.4 * sm(0.1, 0.6, up) + 0.3 * sm(1.0, 1.8, a)) * sm(0.05, 0.3, 1 - n);
  } else if (St.pattern === 'feather') { // scalloped rows of feathers over the crown and the back of the head
    const rows = Math.cos(el * 28 * k + Math.cos(az * 14 * k) * 0.9);
    w = 0.5 * sm(0.55, 0.95, rows) * sm(0.15, 0.45, up + 0.25 * sm(0.9, 1.6, a));
  } else if (St.pattern === 'runes') { // a dark elf's glowing marks: a line down each cheek from under the eye, a tick across the brow
    const cheek = G(a - R.eyeAz + 0.02 * up, 0.045, up + 0.3, 0.16) * (Math.cos(up * 55) > -0.5 ? 1 : 0.25);   // a dashed line down each cheek
    const tick = G(a - R.eyeAz - 0.12, 0.13, up - 0.3, 0.03);                                                     // a stroke over each brow
    const dot = G(az, 0.05, up - 0.42, 0.05);                                                                     // a mark on the brow
    w = Math.min(1, 1.3 * Math.max(cheek, tick, dot));
  }
  return w > 0 ? mixc(c, m, Math.min(1, w)) : c;
}
function folkFeatures(g, jawG, at, R, St, Cc, O) {
  const lo = O.flat || O.coarse, C0 = new THREE.Vector3(R.C0[0], R.C0[1], R.C0[2] + FWD), UP = new THREE.Vector3(0, 1, 0), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const put = (geo, col, pos, dir, parent = g, name = 'folk') => { const m = vc(geo, col); m.position.copy(pos); if (dir) m.quaternion.setFromUnitVectors(UP, dir.clone().normalize()); m.castShadow = true; m.name = name; parent.add(m); return m; };
  const cone = (r, h, n) => { const c = new THREE.ConeGeometry(r, h, n, 1); c.translate(0, h / 2, 0); return c; };
  const stick = (r0, r1, h) => { const c = new THREE.CylinderGeometry(r1, r0, h, lo ? 4 : 6); c.translate(0, h / 2, 0); return c; };
  const blob = (sx, sy, sz, ws = 14, hs = 10) => { const b = new THREE.SphereGeometry(1, lo ? Math.ceil(ws / 2) : ws, lo ? Math.ceil(hs / 2) : hs); b.scale(sx, sy, sz); return b; };
  const noseAt = () => { let tip = null; for (let e = R.mouthEl + 0.03; e < R.eyeEl - 0.02; e += 0.006) { const p = at(0, e); if (!tip || p.z > tip.z) tip = p; } return tip; };
  if (St.topEars) for (const s of [-1, 1]) {
    const cat = St.topEars === 'cat', es = St.earScale || 1, h = (cat ? 0.052 : 0.064) * es, r = (cat ? 0.027 : 0.025) * es, n = lo ? 5 : 12;
    if (cat) { // a cat's ear, grown out of the head: its root sunk well into the skull, a wide base narrowing to a softly rounded
      // point that leans a touch outward, thin front to back, the front cupped (the rims stand forward of a hollow middle),
      // pink inside, the tip dusted with the markings' colour
      const NT = lo ? 10 : 22, NJ = lo ? 6 : 12, sink = 0.42, b = r * 0.5, P = [], Cl = [], I = [];
      const skin = hex(Cc.skin), pink = hex(St.innerCol || '#e8a8a8'), tipC = St.markCol ? mixc(skin, hex(St.markCol), 0.45) : skin;
      for (let j = 0; j <= NJ; j++) {
        const v = -sink + (1 + sink) * j / NJ, vv = Math.max(0, v), w = Math.pow(1 - Math.min(vv, 0.985), 0.8) * (v < 0 ? 1 + 0.12 * v : 1);
        const lean = s * r * 0.35 * vv * vv;
        for (let i = 0; i < NT; i++) {
          const t = i / NT * Math.PI * 2, ct = Math.cos(t), st = Math.sin(t);
          const z = st >= 0 ? b * w * st * (1 - 0.85 * st) : b * w * st;                        // the front cupped, the back rounded
          P.push(r * w * ct + lean, v * h, z + b * 0.15 * w);
          const inr = sm(0.22, 0.5, st) * (1 - sm(0.5, 0.78, Math.abs(ct))) * sm(0.02, 0.14, v) * (1 - sm(0.72, 0.9, v));
          let c = mixc(skin, tipC, sm(0.62, 0.95, vv)); c = mixc(c, pink, inr); Cl.push(...c);
        }
      }
      const tipI = P.length / 3; P.push(r * 0.35 * s, h * 1.02, b * 0.05); Cl.push(...tipC);
      for (let j = 0; j < NJ; j++) for (let i = 0; i < NT; i++) { const a = j * NT + i, b2 = j * NT + (i + 1) % NT, c = a + NT, d = b2 + NT; I.push(a, b2, d, a, d, c); }
      for (let i = 0; i < NT; i++) I.push(NJ * NT + i, NJ * NT + (i + 1) % NT, tipI);
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); eg.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3)); eg.setIndex(I); eg.computeVertexNormals();
      const ear = new THREE.Mesh(eg, lam(false, THREE.DoubleSide));
      ear.position.copy(at(s * 0.98, R.eyeEl + 0.78, -0.003)); ear.quaternion.setFromUnitVectors(UP, V(s * 0.52, 1, -0.06).normalize()); ear.rotateY(s * 0.42); // (set wide at the corners of the head, the outer edge carrying on the line of the cheek)
      ear.castShadow = true; ear.name = 'topEar'; ear.userData.side = s; g.add(ear);
      continue;
    }
    const og = cone(r, h * 1.3, n); og.translate(0, -h * 0.3, 0); og.scale(1, 1, 0.42); // (its root sunk into the head, so it grows out of it)
    const ear = put(og, Cc.skin, at(s * 0.72, R.eyeEl + 0.95, -0.002), V(s * 0.28, 1, -0.18)); ear.rotateY(s * 0.3); ear.name = 'topEar'; ear.userData.side = s;
    const ig = cone(r * 0.62, h * 0.74, n); ig.scale(1, 1, 0.3);
    const inner = vc(ig, St.innerCol || '#5a4a44'); inner.position.set(0, h * 0.04, r * 0.2); inner.name = 'folk'; ear.add(inner);
  }
  if (St.tufts) for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { // an owl's horns: three feathers each side, splayed up and out
    const ts = St.tufts === 'big' ? 2 : St.tufts === 'mid' ? 1.45 : 1, fg = blob(0.006 * ts, (0.026 - k * 0.004) * ts, 0.003 * ts, 8, 6); fg.translate(0, (0.022 - k * 0.003) * ts, 0);
    put(fg, k === 1 ? (St.tuftCol || Cc.skin) : mixHex(St.tuftCol || Cc.skin, '#2a1a10', 0.3), at(s * (0.55 + k * 0.1), R.eyeEl + 0.62 - k * 0.04, 0.006), V(s * (0.55 + k * 0.18), 1, -0.15));
  }
  if (St.whiskers && !O.coarse) for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const len = 0.055 - k * 0.006; put(stick(0.0007, 0.00035, len), St.whiskerCol || '#f8f4ec', at(s * 0.2, R.mouthEl + 0.07 - k * 0.025, 0.0008), V(s, 0.18 - k * 0.16, 0.22));
  }
  if (St.noseTip && !St.beak && !St.snout && !St.muzzle3d) { const m = put(blob(1, 1, 1), St.noseTip, noseAt().add(V(0, 0.0015, -0.002))); m.scale.set(0.0095, 0.0062, 0.0055); }
  if (St.beak) { // a hooked beak that is the mouth: grown out of the face, split along the line of the lips
    // The upper half is grafted onto the skin — a sheet laid over the face from between the eyes down to the mouth line,
    // standing proud along the ridge and sinking back under the skin at its edges, so it grows out of the face rather
    // than floating in front of it — wide at the mouth (its cutting edges run out to the corners of the mouth, where
    // the feathers take over) and ending in a hook just over the lower half. The lower half is the same kind of sheet
    // over the lower lip and chin, on the jaw: the two meet along the mouth line, and part as the jaw drops.
    const col = St.beakCol || '#3a3430', bs = St.beakScale || 1, nr = lo ? 8 : 22, nc = lo ? 7 : 17;
    const cA = new THREE.Color(col), cRidge = cA.clone().lerp(new THREE.Color('#ffffff'), 0.12), cEdge = cA.clone().lerp(new THREE.Color('#000000'), 0.35);
    const sheet = (rows, name, parent, off) => { // rows[i][j] = [Vector3, shade 0 (edge) … 1 (ridge)] → a mesh of its own
      const P = [], Cl = [], I = [], R0 = rows.length, C0n = rows[0].length;
      for (const row of rows) for (const [p, k] of row) { P.push(p.x - off.x, p.y - off.y, p.z - off.z); const c = cEdge.clone().lerp(cA, Math.min(1, k * 2)).lerp(cRidge, Math.max(0, k - 0.75) * 2); Cl.push(c.r, c.g, c.b); }
      for (let i = 0; i < R0 - 1; i++) for (let j = 0; j < C0n - 1; j++) { const a = i * C0n + j, b2 = a + C0n; I.push(a, b2, a + 1, a + 1, b2, b2 + 1); }
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3)); sg.setIndex(I);
      // (wound to face out of the head; check one triangle and flip if the grid came out the other way round)
      const t0 = [0, 1, 2].map((q) => new THREE.Vector3().fromBufferAttribute(sg.attributes.position, I[q]).add(off)), nrm = t0[1].clone().sub(t0[0]).cross(t0[2].clone().sub(t0[0]));
      if (nrm.dot(t0[0].clone().sub(C0)) < 0) { for (let k = 0; k < I.length; k += 3) { const t = I[k + 1]; I[k + 1] = I[k + 2]; I[k + 2] = t; } sg.setIndex(I); }
      sg.computeVertexNormals();
      const m = new THREE.Mesh(sg, lam(O.flat, THREE.DoubleSide)); m.castShadow = true; m.name = name; parent.add(m); return m;
    };
    const mE = R.mouthEl, wM0 = R.mW * 1.08, top = lerp(mE, R.eyeEl, 0.7), ridgeW = 0.095 * bs, rise = 0.011 * bs;
    // upper: u 0 at the mouth line … 1 up between the eyes; v −1 … 1 across
    // (the culmen — the line down the middle of the beak — runs in one convex sweep from the root to the hook, bridging
    // whatever the face does under it — the bridge of the nose, the dip over the lip — rather than following the skin)
    const elU = (u) => mE + 0.0006 + (top - mE) * u, skinAt = (u) => at(0, elU(u), 0, 1);
    const cB = skinAt(0), cT = skinAt(1), chord = cT.clone().sub(cB), outN = new THREE.Vector3(0, -chord.z, chord.y).normalize(); if (outN.z < 0) outN.negate();
    const NS = 24, prof = []; for (let k = 0; k <= NS; k++) prof.push(skinAt(k / NS).sub(cB).dot(outN));
    const peak = Math.max(...prof), hook = Math.max(0.005 * bs, peak * 0.6);   // the beak bows out highest up and curves down and back to the hook, as an owl's does
    const hull = [[0, hook]]; // the upper hull of the profile from the hook to the root: the culmen can only bow outwards
    for (let k = 1; k <= NS; k++) { const pt = [k / NS, prof[k] + (k === NS ? 0 : 0.0012)]; while (hull.length > 1) { const [a1, b1] = hull[hull.length - 2], [a2, b2] = hull[hull.length - 1]; if ((a2 - a1) * (pt[1] - b1) - (b2 - b1) * (pt[0] - a1) >= 0) hull.pop(); else break; } hull.push(pt); }
    const hullAt = (u) => { for (let k = 1; k < hull.length; k++) if (u <= hull[k][0]) { const t = (u - hull[k - 1][0]) / (hull[k][0] - hull[k - 1][0] || 1); return lerp(hull[k - 1][1], hull[k][1], t); } return hull[hull.length - 1][1]; };
    const fill = (u) => Math.max(0, hullAt(u) + 0.0015 * bs * Math.sin(Math.PI * u) - skinAt(u).sub(cB).dot(outN));
    const upRows = [];
    for (let i = 0; i <= nr; i++) {
      const u = i / nr, el = mE + 0.0006 + (top - mE) * u;
      const w = lerp(wM0, ridgeW * lerp(0.85, 1.35, u), sm(0, 0.3, u)) * Math.sqrt(Math.max(0.04, 1 - sq(Math.max(0, u - 0.72) / 0.28)));   // wide at the mouth (the cutting edges), then the ridge: broad at its root, narrowing to the hook
      const prof = Math.sin(Math.min(1, u * 1.25 + 0.12) * Math.PI * 0.5) * (1 - 0.55 * sm(0.7, 1, u)); // how proud the ridge stands: most just above the mouth, fading into the brow
      const row = [];
      for (let j = 0; j <= nc; j++) {
        const v = j / nc * 2 - 1, az = v * w, r = Math.abs(v), crown = Math.pow(Math.max(0, 1 - r * r), 0.7);
        const ridge = Math.max(rise * prof, fill(u) - 0.0012) * crown * (1 - 0.7 * (1 - sm(0, 0.3, u)) * sm(0.25, 0.9, r));  // (out at the corners the edge lies flat on the lip)
        const sink = -0.0022 * sm(0.75, 1, r) * sm(0.15, 0.6, u) - 0.003 * sm(0.85, 1, u);   // edges and top tuck under the skin
        row.push([at(az, el, 0.0012 + ridge + sink, 1), crown * (0.35 + 0.65 * sm(0.1, 0.5, u))]);
      }
      upRows.unshift(row);
    }
    const base = upRows[upRows.length - 1];
    // (each half's cutting edge turns in over the lip, so that when the beak opens it is beak, not lip, that shows at the gape)
    const inw = (p) => new THREE.Vector3(-p.x, 0, C0.z + 0.022 - p.z).normalize();
    const curl = (row, dy, k0, d = 0.0065) => row.map(([p, k], j) => { const v = j / (row.length - 1) * 2 - 1, f = 1 - v * v; return [p.clone().addScaledVector(inw(p), d * (0.4 + 0.6 * f)).add(V(0, dy * f, 0)), k * k0]; });
    upRows.push(curl(base, -0.0004, 0.6));
    sheet(upRows, 'beak', g, new THREE.Vector3());
    // lower: from the mouth line down over the chin, on the jaw — as wide as the mouth at the top, a blunt rounded point below
    const loRows = [], drop = 0.13 * bs;
    for (let i = 0; i <= nr; i++) {
      const u = i / nr, el = mE - 0.0006 - drop * u, w = wM0 * 0.97 * (1 - 0.8 * Math.pow(u, 1.25)) + 0.01, row = [];
      for (let j = 0; j <= nc; j++) {
        const v = j / nc * 2 - 1, az = v * w, r = Math.abs(v), crown = Math.pow(Math.max(0, 1 - r * r), 0.8);
        const lift = 0.0012 + 0.0055 * bs * crown * Math.sin(Math.min(1, u * 1.6 + 0.25) * Math.PI * 0.5) * (1 - 0.6 * (1 - sm(0, 0.3, u)) * sm(0.3, 0.9, r)) - 0.0018 * sm(0.75, 1, r) * sm(0.1, 0.5, u) - 0.0025 * sm(0.85, 1, u);
        row.push([at(az, el, lift, -1), crown * 0.7]);
      }
      loRows.push(row);
    }
    loRows.unshift(curl(loRows[0], 0.0026, 0.6, 0.0045)); loRows.unshift(curl(loRows[1], 0.0034, 0.45, 0.011));
    sheet(loRows, 'beakLower', jawG, jawG.position);
    // the beak itself, pointing forward: two halves standing out of the face, flat where they meet — on the line of the
    // lips, so they shut on each other there and part as the jaw drops. The upper is the longer, its tip hooked down in
    // front of the lower's. Each is a run of arched sections from the face (its back sunk in the sheets above) to the tip.
    // The upper is big enough to cover the nose: it rises from above the tip of the nose, its arch clears it, and it
    // comes down to the lower lip; the lower half is sized off it (as wide, nearly, and reaching most of the way to its tip).
    const nose = noseAt(), mid = at(0, mE, 0, 1), y0 = mid.y, zb = mid.z - 0.006, ns = lo ? 6 : 16, na = lo ? 5 : 12;
    const L = Math.max(0.026 * bs, nose.z - mid.z + 0.016 * bs), Ll = L * 0.72, w0 = Math.max(0.0145 * bs, R.mW * 0.06 * bs);
    const elN = Math.atan2(nose.y - R.C0[1], 0.0985), qU = at(0, Math.min(top - 0.02, elN + 0.12), 0.002, 1), qL = at(0, mE - 0.13 * bs, 0.004, -1), tipU = new THREE.Vector3(0, y0 - 0.009 * bs, mid.z + L), tipL = new THREE.Vector3(0, y0 - 0.002 * bs, mid.z + Ll);
    const bez = (a, c, b2, t) => a.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(c, 2 * t * (1 - t)).addScaledVector(b2, t * t);
    const half = (up, name, parent, off) => {
      const sL = Ll / L, P = [], Cl = [], I = [], ring = 2 * na + 1;
      const tipP = up ? tipU : tipL, q = up ? qU : qL, ctrl = up ? new THREE.Vector3(0, nose.y + 0.006 * bs, Math.max(nose.z + 0.009 * bs, tipP.z - 0.002 * bs)) : new THREE.Vector3(0, q.y - 0.002 * bs, tipP.z - 0.001 * bs);   // (a deep lower jaw, its chin rounded forward under the hook)
      for (let i = 0; i <= ns; i++) {
        const t = i / ns, sz = lerp(zb, tipP.z, t);
        const by = up ? y0 - 0.009 * bs * sm(sL * 0.9, 1, t) ** 1.5 : y0 - 0.002 * bs * sm(0.6, 1, t);    // where the halves meet: flat, then the upper's hook dips past the lower's tip
        const B = new THREE.Vector3(0, by, sz), U = bez(q, ctrl, tipP, up ? t : Math.pow(t, 0.85)); U.z = Math.max(U.z, sz - 0.004); if (up) U.y = Math.max(U.y, by); else U.y = Math.min(U.y, by);
        const w = (up ? w0 : w0 * 0.92) * Math.pow(Math.max(0, 1 - Math.pow(t, up ? 1.8 : 1.5)), 0.6) + 0.0004;
        for (let k = 0; k <= na; k++) { const ph = k / na * Math.PI, pt = B.clone().addScaledVector(U.clone().sub(B), Math.sin(ph)); pt.x = w * Math.cos(ph); pt.z += (U.z - B.z) * 0 ; P.push(pt.x - off.x, pt.y - off.y, pt.z - off.z); const c = cA.clone().lerp(cRidge, 0.5 * Math.sin(ph) * (1 - t * 0.5)).lerp(cEdge, 0.5 * (1 - Math.sin(ph))); Cl.push(c.r, c.g, c.b); }
        for (let k = 1; k <= na; k++) { const x = -w + 2 * w * k / na; P.push(x * 0.98 - off.x, by - off.y, sz - off.z); const c = cEdge.clone().lerp(new THREE.Color('#1a1010'), 0.3); Cl.push(c.r, c.g, c.b); } // the flat where the halves meet
      }
      for (let i = 0; i < ns; i++) for (let k = 0; k < ring; k++) { const a1 = i * ring + k, b1 = i * ring + (k + 1) % ring, a2 = a1 + ring, b2 = b1 + ring; I.push(a1, a2, b1, b1, a2, b2); }
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3)); sg.setIndex(I); sg.computeVertexNormals();
      const m = new THREE.Mesh(sg, lam(O.flat, THREE.DoubleSide)); m.castShadow = true; m.name = name; parent.add(m); return m;
    };
    half(true, 'beak', g, new THREE.Vector3()); half(false, 'beakLower', jawG, jawG.position);
  }
  if (St.snout) { // a short rounded snout split along the mouth line: the upper half on the head, the lower half on the jaw, so the
    // split is the mouth itself and opens as they talk, onto a dark mouth and a pink tongue (the face's own lips hide behind it)
    const col = St.snoutCol || Cc.skin, jcol = St.jawCol || mixHex(col, '#f2e6b0', 0.45), mark = St.markCol || mixHex(col, '#1a2a10', 0.3);
    const croc = St.snout === 'croc' && !St.figurine, fg = !!St.figurine, L = 0.085 * (St.snoutLen || (croc ? 1.3 : 1));
    const base = at(0, (R.eyeEl + R.mouthEl) / 2 - 0.02, -0.03);          // (where the brows and a croc's boss hang from)
    const M = at(0, R.mouthEl, -0.03), my = M.y - 0.008, z0 = M.z;      // the split: a little under the face's own mouth line
    const wU = 0.048, hU = fg ? 0.042 : 0.044, hL = fg ? 0.024 : 0.021, W1 = 0.64, H1 = 0.62, inner = '#5a1e28';
    const lerpT = (z, len, a, b) => lerp(a, b, Math.min(1, Math.max(0, z / len)));
    // a half dome, flat on one side (flat −1: the underside, +1: the top) with the flat side at y 0, running z 0…len, narrower and
    // lower towards the tip; then the split's corners curve up at the back, a little smile (the same for every piece, so they meet)
    const smile = (x, z, len, w) => (fg ? 0.0055 : 0.003) * sq(1 - Math.min(1, z / len)) * Math.min(1, sq(x / w));
    const half = (w, h, len, flat, cIn, cOut, ws = 22, hs = 16) => {
      const g = blob(w, h, len / 2, lo ? 10 : ws, lo ? 7 : hs), P = g.attributes.position, C = [], ci = new THREE.Color(cIn || cOut), co = new THREE.Color(cOut);
      for (let k = 0; k < P.count; k++) {
        let x = P.getX(k), y = P.getY(k), z = P.getZ(k) + len / 2; const f = y * flat > 0 ? Math.abs(y) / h : 0; // (how far into the flat side)
        if (f) y *= 0.14; y -= flat * h * 0.14;
        const sw = lerpT(z, len, 1, W1), sh = lerpT(z, len, 1, H1); x *= sw; y *= sh; y += smile(x, z, L, wU * sw);
        P.setXYZ(k, x, y, z); const c = co.clone().lerp(ci, sm(0.35, 0.6, f)); C.push(c.r, c.g, c.b);
      }
      g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return g;
    };
    const putC = (geo, pos, parent = g, name = 'folk') => { const m = new THREE.Mesh(geo, lam()); m.position.copy(pos); m.castShadow = true; m.name = name; parent.add(m); return m; };
    // the top of the upper half at (x, z), for what sits on it
    const topY = (x, z) => { const u = (z - L / 2) / (L / 2), sw = lerpT(z, L, 1, W1), sh = lerpT(z, L, 1, H1), xp = x / sw, r = 1 - u * u - sq(xp / wU);
      return (hU * Math.sqrt(Math.max(0, r)) + hU * 0.14) * sh + smile(x, z, L, wU * sw); };
    const onTop = (x, z, s = 0.0008) => { const y = topY(x, z), e = 0.001, n = V(-(topY(x + e, z) - topY(x - e, z)) / (2 * e), 1, -(topY(x, z + e) - topY(x, z - e)) / (2 * e)).normalize(); return { p: V(x, my + y, z0 + z).addScaledVector(n, -s), n }; };
    for (const m of [...g.children, ...jawG.children]) if (/^(teethUpper|teethLower|tongue|mouth)$/.test(m.name)) m.visible = false;
    putC(half(wU, hU, L, -1, inner, col), V(0, my, z0)).name = 'snout';                                                    // the upper half
    putC(half(wU * 0.97, hL, L - 0.004, 1, mixHex(inner, '#a04450', 0.35), jcol), V(0, my - 0.0004, z0).sub(jawG.position), jawG, 'snoutLower'); // the lower, on the jaw
    // the inside of the mouth: dark, filling the gap as the jaw drops (hidden inside the two halves when it's shut), and a tongue on the jaw
    const th = blob(wU * 0.72, 0.0125, (L - 0.014) / 2, lo ? 8 : 14, lo ? 5 : 8), TP = th.attributes.position;
    for (let k = 0; k < TP.count; k++) { const z = TP.getZ(k) + (L - 0.014) / 2, sw = lerpT(z, L, 1, W1), sh = lerpT(z, L, 1, H1), x = TP.getX(k) * sw; TP.setXYZ(k, x, (TP.getY(k) - 0.006) * sh + smile(x, z, L, wU * sw), z); }
    th.computeVertexNormals(); put(th, '#3a1018', V(0, my, z0)).name = 'mouth';
    const tg = blob(0.017, 0.005, 0.016, lo ? 8 : 14, lo ? 5 : 8); put(tg, '#d4707c', V(0, my - 0.004, z0 + L * 0.58).sub(jawG.position), null, jawG, 'tongue');
    // nostrils: two small dimples close together near the tip, tipped up a little
    for (const s of [-1, 1]) { const { p, n } = onTop(s * 0.0085, L * 0.86, 0.0006); put(blob(0.0032, 0.0016, 0.0024, 8, 6), '#1a1410', p, n); }
    if (!lo) { // a few darker scales over the top of the snout, like freckles
      for (const [x, z, r] of [[0, 0.42, 1], [-0.013, 0.5, 0.8], [0.013, 0.5, 0.8], [-0.007, 0.28, 0.85], [0.007, 0.28, 0.85], [0, 0.62, 0.7], [-0.022, 0.32, 0.7], [0.022, 0.32, 0.7]]) {
        const { p, n } = onTop(x, L * z, 0.0003); put(blob(0.005 * r, 0.0008, 0.0044 * r, 8, 5), mark, p, n);
      }
    }
    if (fg) { // the line-up's: a soft bridge up between the eyes (over the face's own nose), and rosy cheeks either side of the snout
      const br = put(blob(1, 1, 1, 14, 10), col, at(0, (R.eyeEl + R.mouthEl) / 2 - 0.07, -0.014)); br.scale.set(0.03, 0.028, 0.017);
      for (const s of [-1, 1]) { const p = at(s * 0.56, R.mouthEl + 0.11, -0.0004), n = at(s * 0.56, R.mouthEl + 0.11, 0.01).sub(p).normalize(); put(blob(0.0095, 0.0011, 0.0065, 12, 6), mixHex(col, '#ffa0a8', 0.72), p, n); }
    }
    for (const s of [-1, 1]) { const b = put(blob(0.012, 0.009, 0.014, 8, 6), col, base.clone().add(V(s * 0.05, 0.052, -0.012))); b.name = 'folk'; } // brow ridges over the eyes
    if (St.browSpikes) { // brows of spikes, in the crest's colour (the lizard-folk's "hair"): a line of short spikes along the front of each ridge, from the
      // inner corner out, following its arch like an eyebrow and pointing forward (a little up, and fanning out towards the outer end)
      const bc = St.crestCol || mixHex(col, '#c8a040', 0.4), n = lo ? 3 : 6;
      for (const s of [-1, 1]) for (let k = 0; k < n; k++) { const t = k / (n - 1), arch = Math.sin(Math.pow(t, 0.8) * Math.PI) * 0.005;
        const p = base.clone().add(V(s * (0.024 + 0.0352 * t), 0.054 + arch - 0.003 * t, 0.001 + 0.006 * (1 - t) * (1 - t) - 0.008 * t * t)); // (the inner ones brought forward, clear of the face between the eyes)
        put(cone(0.0034, 0.0105 + 0.004 * Math.sin(t * Math.PI), lo ? 4 : 6), bc, p, V(s * (0.1 + 0.5 * t), 0.45, 1)).name = 'crest'; }
    }
    if (St.teeth && !lo) { const nt = croc ? 6 : 4; for (const s of [-1, 1]) for (let k = 0; k < nt; k++) { const z = 0.016 + k * (L - 0.026) / nt, w = wU * lerpT(z, L, 1, W1) * Math.sqrt(Math.max(0, 1 - sq((z - L / 2) / (L / 2))));
      put(cone(croc ? 0.0034 : 0.0028, croc ? 0.01 : 0.008, 4), '#f4ecd8', V(s * (w - 0.004), my + 0.003 + smile(w, z, L, w), z0 + z), V(0, -1, 0)); } }
    if (croc) { // a crocodile's: the nostrils on a boss at the end of the snout, a heavier brow
      const { p } = onTop(0, L - 0.018, 0.008); put(blob(0.026, 0.012, 0.016, 12, 8), col, p);
      for (const s of [-1, 1]) { const q = onTop(s * 0.011, L - 0.014, -0.006); put(blob(0.005, 0.0035, 0.003, 6, 4), '#1a1410', q.p, q.n);
        const b = put(blob(0.016, 0.012, 0.02, 8, 6), col, base.clone().add(V(s * 0.052, 0.058, -0.014))); b.name = 'folk'; }
    }
  }
  if (St.crest) { // spikes on the head, in one of CREST_KINDS' layouts ('spines', the first, if it isn't one of them)
    const col = St.crestCol || mixHex(Cc.skin, '#c8a040', 0.4), tipC = mixHex(col, '#fff4d8', 0.35), cs = St.crestScale || 1, kind = CREST_KINDS.includes(St.crest) ? St.crest : 'spines';
    const N = (n) => (lo ? Math.max(3, Math.ceil(n * 0.6)) : n);
    // a spike: a cone flattened side to side (flat 1: round), its root sunk a little into the skin, leaning along dir
    const spike = (az, el, r, h, lean = V(0, 0, 0), flat = 0.45, c = col) => { const p = at(az, el, -0.004), d = p.clone().sub(C0).normalize().add(lean);
      const sg = cone(r * cs, h * cs, lo ? 4 : 7); sg.scale(flat, 1, 1); const m = put(sg, c, p, d); m.name = 'crest'; return m; };
    const nub = (az, el, sx, sy, sz, c = col) => { const p = at(az, el, -0.003 * cs), d = p.clone().sub(C0).normalize(); const m = put(blob(sx * cs, sy * cs, sz * cs, 10, 8), c, p, d); m.name = 'crest'; return m; };
    const row = (n, el0, el1, f) => { for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : 0.5; f(t, R.eyeEl + el0 + (el1 - el0) * t, i); } };
    if (kind === 'spines') // a row from the brow back over the crown and down the back of the head
      row(N(8), 0.55, 2.15, (t, el) => spike(0, el, 0.011, 0.028 + 0.016 * Math.sin(t * Math.PI), V(0, 0, -0.35 * t)));
    else if (kind === 'sail') // a few tall spikes swept back, tallest over the crown, their tips paler
      row(N(5), 0.8, 1.95, (t, el) => spike(0, el, 0.013, 0.03 + 0.036 * Math.sin(t * Math.PI * 0.9 + 0.2), V(0, 0, -0.55 - 0.3 * t), 0.4, t > 0.2 && t < 0.8 ? tipC : col));
    else if (kind === 'double') // two rows of little spikes, staggered, leaning apart
      for (const s of [-1, 1]) row(N(6), 0.7 + (s > 0 ? 0.12 : 0), 2.0 + (s > 0 ? 0.12 : 0), (t, el) => spike(s * 0.24, el, 0.008, 0.02 + 0.01 * Math.sin(t * Math.PI), V(s * 0.35, 0, -0.3 * t)));
    else if (kind === 'frill') { // a fan of spikes behind each cheek, and a short row of nubs down the middle
      for (const s of [-1, 1]) row(N(5), 0.5, -0.3, (t, el, i) => spike(s * (1.32 + 0.1 * Math.sin(t * Math.PI)), el, 0.009, 0.026 + 0.01 * Math.sin(t * Math.PI), V(s * 0.2, (0.5 - t) * 0.9, -0.55), 0.4, i % 2 ? tipC : col));
      row(N(4), 0.9, 1.7, (t, el) => nub(0, el, 0.008, 0.007, 0.01));
    } else if (kind === 'horns') { // two horns swept back from the top of the head, a few nubs down the middle between them
      for (const s of [-1, 1]) { spike(s * 0.42, R.eyeEl + 0.82, 0.0105, 0.05, V(s * 0.25, 0.1, -1.0), 1);
        spike(s * 0.62, R.eyeEl + 1.05, 0.006, 0.022, V(s * 0.3, 0, -0.8), 1); }  // (and a smaller one behind each)
      row(N(5), 1.0, 2.1, (t, el) => nub(0, el, 0.007 - 0.002 * t, 0.006, 0.009));
    } else if (kind === 'nubs') // a row of round bumps, big over the crown and smaller down the back: soft, no points at all
      row(N(7), 0.6, 2.15, (t, el) => nub(0, el, 0.006 + 0.005 * Math.sin(t * Math.PI), 0.006 + 0.005 * Math.sin(t * Math.PI), 0.009 + 0.004 * Math.sin(t * Math.PI)));
    else if (kind === 'crown') // a ring of short spikes round the top of the head, long and short in turn
      row(N(9), 0, 0, (t, el, i) => spike((t - 0.5) * 3.1, R.eyeEl + 1.0 + 0.3 * Math.abs(t - 0.5), 0.009, i % 2 ? 0.016 : 0.027, V(0, 0.35, -0.1), 0.6, i % 2 ? col : tipC));
  }
  if (St.tusks) { // lower tusks: rooted behind the lower lip, in from the corners, rising up past the upper lip with a slight
    // outward curve. Each is sunk along the lip's own normal so the lip hides its base, and leans forward enough to clear
    // the upper lip in profile; on the jaw, so they ride it when the mouth opens.
    const huge = St.tusks === 'huge', big = St.tusks === 'big';
    const h = huge ? 0.038 : big ? 0.027 : 0.016, r = huge ? 0.0092 : big ? 0.0068 : 0.004;
    const az = R.mW * (huge ? 0.74 : big ? 0.68 : 0.6), el = R.mouthEl - (huge ? 0.05 : big ? 0.04 : 0.03);
    const tusk = (s) => { // a tapered horn, bent out and back along its length, its tip blunted
      const n = lo ? 5 : 10, g0 = new THREE.CylinderGeometry(r * 0.22, r, h, n, lo ? 2 : 5); g0.translate(0, h / 2, 0);
      const P = g0.attributes.position;
      for (let i = 0; i < P.count; i++) { const t = P.getY(i) / h, b = t * t; P.setX(i, P.getX(i) + s * b * h * 0.16); P.setZ(i, P.getZ(i) - b * h * 0.14); }
      g0.computeVertexNormals(); return g0;
    };
    for (const s of [-1, 1]) {
      const lip = at(s * az, el, 0, -1), nrm = at(s * az, el, 0.002, -1).sub(lip).normalize();
      const base = lip.addScaledVector(nrm, -r * 0.8);
      put(tusk(s), St.tuskCol || '#efe6cc', base.sub(jawG.position), V(s * (huge ? 0.2 : 0.12), 1, huge ? 0.45 : 0.4), jawG, 'tusk');
    }
  }
  if (St.muzzle3d) { // a cat's muzzle, in the round: two whisker pads and a chin (on the jaw), the bridge furred over, a nose pad
    const mc = St.muzzleCol || '#f6efe2', mid = (R.eyeEl + R.mouthEl) / 2, sph = () => blob(1, 1, 1, 12, 9), fg = !!St.figurine;
    // (St.figurine: a kitten's face, as the figurine line-up has it — no bridge to the nose, a small pink nose tucked up
    // between the eyes, two round whisker pads straight under it, a little chin)
    const padY = fg ? mid - 0.075 : R.mouthEl + 0.1, padX = fg ? 0.12 : 0.13; // (the line-up's: a little larger, and set lower under the nose)
    for (const s of [-1, 1]) { const m = put(sph(), mc, at(s * padX, padY, 0.001)); if (fg) m.scale.set(0.028, 0.023, 0.0175); else m.scale.set(0.02, 0.0155, 0.014); }
    if (!fg) { const br = put(sph(), Cc.skin, at(0, mid + 0.06, -0.004)); br.scale.set(0.015, 0.026, 0.012); }
    const ch = put(sph(), mc, at(0, R.mouthEl - (fg ? 0.12 : 0.17), -0.002, -1).sub(jawG.position), null, jawG, 'folk'); ch.scale.set(fg ? 0.014 : 0.018, fg ? 0.01 : 0.012, 0.011);
    const np = put(sph(), St.noseTip || '#d8828a', fg ? at(0, mid + 0.065, 0.009) : at(0, R.mouthEl + 0.19, 0.0125)); if (fg) np.scale.set(0.0085, 0.0058, 0.0055); else np.scale.set(0.0105, 0.0072, 0.006);
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const f = put(blob(0.019, 0.03 - k * 0.004, 0.018, 12, 9), k === 2 ? mixHex(Cc.skin, mc, 0.4) : Cc.skin, at(s * (1.0 + k * 0.07), R.mouthEl + 0.22 - k * 0.15, -0.013), V(s * 1, -0.45 - k * 0.3, 0.1)); f.name = 'folk'; } // the cheeks' fluff: a soft ruff, so the face is widest across the cheeks
  }
  if (St.disc3d) { // an owl's facial disc, raised: a ruff of small feathers round the face, pale brows sweeping up from the beak to the tufts
    // (St.fewFeathers: a lighter ruff — half as many, smaller, and nearer the colour of the face — for a softer face)
    const few = !!St.fewFeathers, rim = St.rimCol || '#5a3a24', pale = St.discCol || '#f2ead8', n = few ? (lo ? 8 : 14) : lo ? 12 : 26, ce = R.eyeEl - 0.12, fs = few ? 0.72 : 1;
    for (let i = 0; i < n; i++) { const th = (i + 0.5) / n * Math.PI * 2, sn = Math.sin(th), cs = Math.cos(th); if (cs > 0.75) continue; // (open at the brow: the tufts are there)
      const az = sn * 1.02, el = ce + cs * 0.66 + 0.1 * Math.abs(sn), p = at(az, el, 0.001), out = p.clone().sub(C0).normalize();
      const onJaw = sm(R.mouthEl, R.mouthEl - 0.28, el) * (1 - sm(0.8, 1.6, Math.abs(az))) > 0.5; // (those round the chin go down with it as they talk, as the skin under them does)
      put(blob(0.012 * fs, 0.017 * fs, 0.0055 * fs, 8, 6), few ? mixHex(rim, Cc.skin, i % 2 ? 0.45 : 0.7) : i % 2 ? rim : mixHex(rim, Cc.skin, 0.45), onJaw ? at(az, el, 0.001, -1).sub(jawG.position) : p, out.multiplyScalar(0.35).add(V(sn, cs, 0)), onJaw ? jawG : g); }
    // (St.figurine: the pale brows lie in a soft arc over each eye — a wise old owl, not a cross one)
    for (const s of [-1, 1]) { const fg = !!St.figurine, a = at(s * (fg ? 0.1 : 0.07), R.eyeEl + (fg ? 0.3 : 0.13), 0.003), b = at(s * (fg ? 0.62 : 0.6), R.eyeEl + (fg ? 0.4 : 0.56), 0.004), d = b.clone().sub(a), len = d.length();
      put(blob(0.0085, len * 0.56, 0.0045, 8, 6), pale, a.clone().addScaledVector(d, 0.5), d); }
    const bib = put(blob(1, 1, 1, 12, 8), pale, at(0, R.mouthEl - (St.beak ? 0.2 : 0.06), -0.006, -1).sub(jawG.position), null, jawG, 'folk'); if (St.figurine) bib.scale.set(0.026, 0.014, 0.01); else bib.scale.set(0.034, 0.02, 0.014); // (the feathers of the throat, over where a mouth would be)
  }
  if (St.braidBeard) { // a dwarf's: a great beard down over the chest (on the jaw: it wags as they talk), plaited in three and ringed; a heavy moustache
    const hc = Cc.hair, hd = mixHex(hc, '#1a0c06', 0.28), ring = St.ringCol || '#c8a040', chin = at(0, R.mouthEl - 0.34, 0, -1).sub(jawG.position), sph = () => blob(1, 1, 1, 12, 9);
    const mass = put(sph(), hc, chin.clone().add(V(0, -0.02, -0.004)), null, jawG, 'beard'); mass.scale.set(0.072, 0.056, 0.04);
    for (const s of [-1, 1]) { const ck = put(sph(), hc, at(s * 0.95, R.mouthEl - 0.08, -0.004, -1).sub(jawG.position), null, jawG, 'beard'); ck.scale.set(0.03, 0.042, 0.03); }
    for (const [x, len, r] of [[0, 0.1, 0.024], [-0.048, 0.07, 0.019], [0.048, 0.07, 0.019]]) {
      const nb = lo ? 3 : 4; for (let i = 0; i < nb; i++) { const t = i / (nb - 1), b = put(sph(), i % 2 ? hd : hc, chin.clone().add(V(x * (1 - 0.12 * t), -0.058 - len * t, 0.012 - 0.012 * t)), null, jawG, 'beard'), rr = r * (1 - 0.28 * t); b.scale.set(rr, rr * 1.2, rr * 0.9); }
      const rg = new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.011, lo ? 6 : 10); put(rg, ring, chin.clone().add(V(x * 0.88, -0.058 - len - 0.012, 0)), null, jawG, 'beard');
      const tf = put(sph(), hc, chin.clone().add(V(x * 0.88, -0.058 - len - 0.03, 0)), null, jawG, 'beard'); tf.scale.set(r * 0.5, r * 0.85, r * 0.45);
    }
    for (const s of [-1, 1]) { const m = put(sph(), hc, at(s * 0.2, R.mouthEl + 0.075, 0.004)); m.scale.set(0.034, 0.014, 0.014); m.rotation.z = -s * 0.55; m.rotation.y = s * 0.35; m.name = 'beard'; }
  }
  if (St.crestHair) { // hair stood up along the middle of a shaved head (a mohawk), or tied up in a knot on the crown with a tail
    const hc = Cc.hair, hd = mixHex(hc, '#000000', 0.25);
    if (St.crestHair === 'topknot') {
      const c0 = at(0, 1.42, 0.004); put(blob(0.024, 0.02, 0.024, 10, 8), hc, c0.clone().add(V(0, 0.012, -0.008)));
      put(new THREE.CylinderGeometry(0.014, 0.016, 0.01, lo ? 6 : 10), St.bandCol || '#8a3a2a', c0.clone().add(V(0, 0.03, -0.008)));
      for (let i = 0; i < 4; i++) put(blob(0.015 - i * 0.002, 0.022, 0.014 - i * 0.002, 8, 6), i % 2 ? hd : hc, c0.clone().add(V(0, 0.05 - i * i * 0.006, -0.012 - i * 0.022)), V(0, 0.9 - i * 0.5, -1));
    } else { const n = lo ? 6 : 10; for (let i = 0; i < n; i++) { const t = i / (n - 1), p = at(0, R.eyeEl + 0.72 + 1.75 * t, -0.006), out = p.clone().sub(C0).normalize(), h = 0.03 + 0.03 * Math.sin(Math.min(1, t * 1.25) * Math.PI);
        put(blob(0.011, h, 0.02, 8, 6), i % 2 ? hd : hc, p.clone().addScaledVector(out, h * 0.55), out.add(V(0, 0, -0.25))); } }
  }
  if (St.ruff) { const col = St.ruffCol || St.muzzleCol || Cc.skin;
    for (const s of [-1, 1]) for (let k = 0; k < (lo ? 3 : 4); k++) { const h = 0.034 - k * 0.003; put(cone(0.013, h, lo ? 5 : 8), k % 2 ? Cc.skin : col, at(s * (1.0 + k * 0.18), R.mouthEl - 0.06 - k * 0.06, -0.002), V(s * 0.85, -0.45 + k * 0.1, -0.15)); }
  }
  if (St.leaves) {
    const cols = St.leafCols || ['#6a9a4a', '#8ab85a', '#4f7f3a'], n = lo ? 7 : 15, twig = St.twigCol || '#6a4a32';
    const leaf = (p, dir, col, sz = 1) => { const lg = new THREE.SphereGeometry(1, lo ? 6 : 10, lo ? 4 : 8); lg.scale(0.0075 * sz, 0.022 * sz, 0.0035 * sz); lg.translate(0, 0.016 * sz, 0); return put(lg, col, p, dir); };
    for (let i = 0; i < n; i++) {
      const az = -1.35 + 2.7 * i / (n - 1), p = at(az, R.eyeEl + 0.72 + 0.1 * Math.cos(az * 1.7), 0.014), out = p.clone().sub(C0).normalize();
      leaf(p, out.clone().add(V(0, 0.9, 0)), cols[i % cols.length]).rotateY(az);
      if (St.blossomCol && i % 3 === 1) put(new THREE.SphereGeometry(0.0075, lo ? 6 : 8, lo ? 4 : 6), St.blossomCol, p.clone().addScaledVector(out, 0.008));
    }
    for (const s of [-1, 1]) {
      const b = at(s * 0.45, R.eyeEl + 1.05, 0.01), d1 = V(s * 0.35, 1, -0.15).normalize(), L1 = 0.055, f = b.clone().addScaledVector(d1, L1 * 0.6), d2 = V(s, 0.6, 0).normalize(), L2 = 0.03;
      put(stick(0.004, 0.0022, L1), twig, b, d1); put(stick(0.0025, 0.0015, L2), twig, f, d2);
      leaf(b.clone().addScaledVector(d1, L1), d1, cols[0], 0.9); leaf(f.clone().addScaledVector(d2, L2), d2, cols[1 % cols.length], 0.8);
    }
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
const mixHex = (a, b, t) => { const p = new THREE.Color(a), q = new THREE.Color(b); return '#' + p.lerp(q, t).getHexString(); };

// an eyeball: the white, a painted iris with a darker rim and a lighter lower half, the pupil, two glints. It looks
// down +z; the rings of the sphere are packed into the iris so its edges are crisp.
const EYE_UP = 0.055; // at rest the eyes look a touch above the line of the lids, so the upper lid just covers the top of the iris
function eyeball(R, S, Cc, O, St = {}) {
  const re = R.eye.re, ir = Math.min(0.75, 0.0064 * S.irisSize * (0.7 + 0.3 * S.eyeSize) / re), seg = (O.flat || O.coarse) ? 12 : 32;
  const rings = [0, 0.2, 0.4, 0.44, 0.62, 0.8, 0.93, 1, 1.06].map((k) => k * ir); for (let a = ir * 1.06 + 0.16; a < 2.0; a += 0.16) rings.push(a);
  const white = hex('#f6f1e8'), whiteD = hex('#d8c4b4'), iris = hex(Cc.iris), irisL = mixc(iris, hex('#d8823c'), 0.3), irisD = hex(shadeHex(Cc.iris, 0.45)), pupil = hex('#140a08');
  const P = [], Cl = [], I = [];
  rings.forEach((a, q) => { for (let k = 0; k <= seg; k++) {
    const th = k / seg * Math.PI * 2, sx = Math.cos(th), sy = Math.sin(th), f = a / ir;
    P.push(Math.sin(a) * sx * re, Math.sin(a) * sy * re, Math.cos(a) * re);
    let c;
    if (St.pupil === 'slit' ? f < 0.97 && Math.abs(sx) * f < 0.15 : St.pupil === 'big' ? f < 0.7 : f < 0.42) c = pupil; else if (f <= 1.001) { const low = 0.5 - 0.5 * sy; c = mixc(mixc(iris, irisL, low * (0.35 + 0.65 * sm(0.44, 0.8, f))), irisD, sm(0.8, 1, f)); } else if (f < 1.07) c = mixc(irisD, white, 0.45); else c = mixc(white, whiteD, sm(0.75, 1.5, a));
    Cl.push(...c);
  } });
  for (let q = 0; q < rings.length - 1; q++) for (let k = 0; k < seg; k++) { const a = q * (seg + 1) + k, b = a + seg + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
  const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); eg.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3)); eg.setIndex(I); eg.computeVertexNormals();
  const em = new THREE.Mesh(eg, lam(O.flat)); em.castShadow = false; em.name = 'eyeball';
  for (const [gx, gy, gr] of [[-0.34, 0.4, 0.2], [0.3, -0.34, 0.1]]) { // the glints sit on the eye, up and to one side of the pupil
    const a = Math.hypot(gx, gy) * ir, th = Math.atan2(gy, gx), gl = vc(new THREE.CircleGeometry(re * ir * gr, 10), '#ffffff'); gl.material = lam(false, THREE.FrontSide, true);
    const d = new THREE.Vector3(Math.sin(a) * Math.cos(th), Math.sin(a) * Math.sin(th), Math.cos(a)); gl.position.copy(d).multiplyScalar(re + 0.00012); gl.lookAt(d.clone().multiplyScalar(2 * re)); em.add(gl);
  }
  return em;
}

// the morph weights (rig.w) from what a face is asked for: the talk values folded into the morphs, the lids with a
// downcast look, a beak's lips kept in, and the closed-lip shapes winning over any opening. One reading for the live
// faces (setPose) and the crowd's (morphRig), so an owl in the crowd talks with its beak as the cast's owls do.
// lookDown: how far below their easy reach the eyes are looking (0–1) · maxJaw: how far the jaw may drop
function weigh(rig, v, lookDown, maxJaw = Infinity) {
  const w = rig.w;
  for (const n of MORPHS) w[n] = v[n] || 0;
  if (v.open !== undefined) w.jaw = Math.max(w.jaw, v.open);
  if (v.wide !== undefined) w.round = Math.max(w.round, -v.wide);
  w.wide = Math.max(0, w.wide); // (wide is −1 round … +1 wide in the talk values: its round end is the round morph above, never the wide one run backwards, which turns the lips inside out)
  if (v.blink !== undefined) { w.blinkL = Math.max(w.blinkL, v.blink); w.blinkR = Math.max(w.blinkR, v.blink); }
  if (v.droop) { w.blinkL = Math.max(w.blinkL, v.droop * 0.3); w.blinkR = Math.max(w.blinkR, v.droop * 0.3); }
  if (v.brow !== undefined) w.browUp = Math.max(w.browUp, v.brow);
  const down = v.eyesDown || 0; rig.down = down; // (the eyes turn down with it: aimEyes)
  if (down) { w.blinkL = Math.max(w.blinkL, down * 0.7); w.blinkR = Math.max(w.blinkR, down * 0.7); }
  // lookDown (0–1): the look point is further below than the eyes turn at rest (a hand under the chin) — they go
  // further down to it, and the upper lids come down with them, as eyes looking down do
  if (lookDown) { w.blinkL = Math.max(w.blinkL, lookDown * 0.5); w.blinkR = Math.max(w.blinkR, lookDown * 0.5); }
  if (v.smile !== undefined) w.smile = Math.max(w.smile, v.smile);
  // a beak's lips are under its two halves: they hardly shape the vowels (the beak does the talking — the jaw opens
  // and shuts it), so they stay tucked in behind its edges rather than pushing out through them
  if (rig.beak) { w.round *= 0.15; w.wide *= 0.2; w.smile *= 0.3; w.smirk *= 0.3; w.sneer *= 0.25; w.part *= 0.2; w.frown *= 0.5; w.tuck *= 0.3; }
  // closed-lip shapes win over whatever opening they are blended with: M B P shuts the mouth, F V keeps it nearly shut
  w.jaw = Math.min(maxJaw, w.jaw) * (1 - 0.95 * w.press); w.part *= 1 - w.press; w.jaw *= 1 - 0.6 * w.tuck; w.part *= 1 - 0.7 * w.tuck;
  return w;
}

// a face that is only its skin's morphs: the crowd's (rigparts.js bakeHead keeps the eyes, hair and hat
// in the body's mesh and the skin apart, so it can move). rig.set takes what setPose does; there's no jaw to hinge
// (no lower teeth or tongue: only the dark of the mouth shows when it opens, so it opens only so far) and no eyes to turn.
// A beak (the skin geometry's userData.beak, from buildFaceSteps) keeps its lips in, as setPose's does.
// The morphs are worked on the CPU (the sets are shared between the crowd: see buildFaceSteps' opt.share), and only
// over the stretch of the vertices a morph moves (the front of the face: a blink only the lids), sent to the card as
// just that range — not the whole head's positions every time an eyelid twitches.
const SPAN = new WeakMap(); // a morph set (Float32Array of offsets) → [first, end) of the floats it moves
function span(d) {
  let r = SPAN.get(d); if (r) return r;
  let lo = d.length, hi = 0; for (let i = 0; i < d.length; i++) if (d[i] !== 0) { if (i < lo) lo = i; hi = i + 1; }
  r = hi > lo ? [lo - lo % 3, hi + (3 - hi % 3) % 3] : [0, 0]; SPAN.set(d, r); return r;
}
export function morphRig(mesh, ...more) {
  const rig = { mesh, more, crowd: true, beak: !!(mesh.geometry.userData && mesh.geometry.userData.beak), eyes: [], look: null, down: 0, lookDown: 0, w: Object.fromEntries(MORPHS.map((n) => [n, 0])), last: new Float32Array(MORPHS.length) };
  // each mesh: its geometry its own (its own positions, everything else shared), moved from rest by the shared sets
  const parts = [mesh, ...more].map((m) => {
    const src = m.geometry, own = new THREE.BufferGeometry();
    for (const k in src.attributes) own.setAttribute(k, src.attributes[k]);
    own.setIndex(src.index); own.boundingSphere = src.boundingSphere; own.userData = src.userData;
    const pos = src.attributes.position.clone(); pos.setUsage(THREE.DynamicDrawUsage); own.setAttribute('position', pos);
    m.geometry = own;
    return { pos, rest: src.attributes.position.array, d: src.userData.morph || [] };
  });
  const W = new Float32Array(MORPHS.length), ON = 0.002;
  rig.set = (v) => {
    const w = weigh(rig, v, rig.lookDown, 0.55);
    // only when it has changed (a held expression costs nothing)
    let ch = false; MORPHS.forEach((n, k) => { W[k] = w[n]; if (Math.abs(W[k] - rig.last[k]) > 0.004) ch = true; });
    if (!ch) return;
    const L = rig.last;
    for (const P of parts) {
      // the stretch to put back to rest and work again: every morph on now or on last time (one going off has to be taken out)
      let lo = Infinity, hi = 0;
      for (let k = 0; k < W.length; k++) { const d = P.d[k]; if (!d || (W[k] < ON && L[k] < ON)) continue; const r = span(d); if (r[1] > r[0]) { if (r[0] < lo) lo = r[0]; if (r[1] > hi) hi = r[1]; } }
      if (!(hi > lo)) continue;
      const a = P.pos.array; a.set(P.rest.subarray(lo, hi), lo);
      for (let k = 0; k < W.length; k++) { const x = W[k], d = P.d[k]; if (x < ON || !d) continue; const r = span(d); for (let i = r[0]; i < r[1]; i++) a[i] += d[i] * x; }
      if (P.pos.addUpdateRange) P.pos.addUpdateRange(lo, hi - lo); // (three r159+: just this range goes to the card; ranges added before a draw are all sent)
      P.pos.needsUpdate = true;
    }
    L.set(W);
  };
  return rig;
}

// pose: talk values { open, wide (−1 round … +1 wide), blink, brow, smile, droop } plus any MORPHS by name, plus the
// tongue: tongue (tip up behind the teeth, L) and tongueOut (tip between the teeth, TH). v.fresh: the eyes' parent's
// world matrix is already up to date this frame (lipsync.js Talker works the head's out once and says so), so the
// eyes aim from it as it is rather than working it out again from the root of the scene.
export function setPose(rig, v) {
  const ld = v.lookDown || 0; rig.lookDown = ld;
  const w = weigh(rig, v, ld);
  const inf = rig.mesh.morphTargetInfluences; MORPHS.forEach((n, k) => { inf[k] = w[n]; });
  if (rig.hair) { const o = rig.hair.morphTargetInfluences; for (let k = 0; k < inf.length; k++) o[k] = inf[k]; } // (the crowd's facial hair: a mesh of its own)
  rig.jaw.rotation.x = rig.R.jawA * w.jaw;
  if (rig.tongue) { // the tongue rides the jaw; its tip lifts to the upper teeth (L) or shows between them (TH)
    const t = rig.tongue, b = t.userData.base, up = (v.tongue || 0) * (1 - w.press), out = (v.tongueOut || 0) * (1 - w.press);
    t.position.set(b.x, b.y + 0.004 * up + 0.0016 * out, b.z + 0.003 * up + 0.0085 * out);
    t.rotation.x = -0.5 * up + 0.1 * out;
  }
  // eyes: look at a world point (or straight ahead); they turn about their own centres, so they stay under the lids
  for (const e of rig.eyes) { const b = w[e.userData.blink]; e.position.z = e.userData.z - rig.R.lidSag * 4 * b * (1 - b); } // a half-shut lid cuts straight across the curve of the eye: the eyeball gives way by that much
  aimEyes(rig, v.fresh === true);
}
// turn a face's eyes (rig.eyes: groups about each eye's centre, userData.rest their resting turn) to rig.look, a world
// point (null: ahead; down with rig.down, eyesDown); rig.lookDown (and a downcast face) lets them go further down. The live faces (setPose)
// and the crowd's (morphRig, every frame from moods.js crowdEyes)
const _ew = new THREE.Vector3(), _eq = new THREE.Quaternion(), _ed = new THREE.Vector3(), _eu = new THREE.Euler(0, 0, 0, 'YXZ'), _eq2 = new THREE.Quaternion();
const _es = new THREE.Vector3(), _ep = new THREE.Vector3();
export function aimEyes(rig, fresh = false) {
  let par = null; // (both eyes hang from the same parent: its world turn once)
  for (const e of rig.eyes || []) {
    if (rig.look && e.parent !== par) { par = e.parent; if (!fresh) par.updateWorldMatrix(true, false); par.matrixWorld.decompose(_ep, _eq, _es); _eq.invert(); }
    e.quaternion.copy(e.userData.rest);
    if (rig.down && !rig.look) e.quaternion.multiply(_eq2.setFromEuler(_eu.set(rig.down * 0.5, 0, 0))); // (downcast, with nothing to look at)
    if (rig.look) {
      _ew.copy(e.position).applyMatrix4(par.matrixWorld);
      const d = _ed.copy(rig.look).sub(_ew).normalize().applyQuaternion(_eq);
      const lo = -0.3 - 0.3 * Math.max(rig.lookDown || 0, rig.down || 0); // (looking down, as far again with the lids lowered — and a downcast face's eyes still go where they look)
      const yaw = Math.max(-0.5, Math.min(0.5, Math.atan2(d.x, d.z))), pitch = Math.max(lo, Math.min(0.3, Math.asin(Math.max(-1, Math.min(1, d.y)))));
      e.quaternion.setFromEuler(_eu.set(-pitch - EYE_UP * Math.max(0, 1 - Math.abs(pitch) / 0.3), yaw, 0));
    }
  }
}

// ---------------------------------------------------------------- earrings
// at the lobe (p), on side s: studs | pearl | clip (a 1950s button clip-on) | hoops | bighoops | drop (a pearl drop on a
// short chain) | chandelier (three tiers of drops); col: the metal (gold unless given)
export const EARRINGS = ['studs', 'pearl', 'clip', 'hoops', 'bighoops', 'drop', 'chandelier'];
function earring(g, kind, p, s, col, O) {
  const gold = col || '#e0b048', pearl = '#f6f0e4', lo = O.flat || O.coarse, n = lo ? 6 : 12, e = new THREE.Group();
  const ball = (r, c, x, y, z, sy = 1) => { const m = vc(new THREE.SphereGeometry(r, n, Math.max(4, n - 4)), c); m.position.set(x, y, z); m.scale.y = sy; e.add(m); };
  const ring = (r, t, c, y) => { const m = vc(new THREE.TorusGeometry(r, t, lo ? 4 : 6, lo ? 10 : 20), c); m.position.set(0, y, 0); m.rotation.y = Math.PI / 2; e.add(m); };
  const link = (y0, y1) => { const m = vc(new THREE.CylinderGeometry(0.0007, 0.0007, y0 - y1, 4), gold); m.position.set(0, (y0 + y1) / 2, 0); e.add(m); };
  if (kind === 'studs') ball(0.0034, gold, 0, 0, 0.001);
  else if (kind === 'pearl') ball(0.0046, pearl, 0, 0, 0.001);
  else if (kind === 'clip') { const d = vc(new THREE.CylinderGeometry(0.0072, 0.0072, 0.0025, n), gold); d.rotation.z = Math.PI / 2; d.position.x = s * 0.001; e.add(d); ball(0.005, pearl, s * 0.0025, 0, 0, 1); }
  else if (kind === 'hoops') ring(0.009, 0.002, gold, -0.008);
  else if (kind === 'bighoops') ring(0.017, 0.0017, gold, -0.016);
  else if (kind === 'drop') { ball(0.0025, gold, 0, 0, 0.001); link(0, -0.012); ball(0.0055, pearl, 0, -0.018, 0, 1.3); }
  else if (kind === 'chandelier') { ball(0.003, gold, 0, 0, 0.001); link(0, -0.01); ring(0.006, 0.0012, gold, -0.015); for (const [x, y] of [[-0.005, -0.024], [0, -0.028], [0.005, -0.024]]) { link(-0.018, y + 0.003); ball(0.0026, x ? pearl : '#c8323a', 0, y, x * 0.8, 1.4); } }
  else return;
  e.position.copy(p); e.name = 'earring'; g.add(e);
}

// ---------------------------------------------------------------- hair grown from the head surface
// the families the new styles grow from (their hairline and cap), and what's added on top of each
const HAIR_BASE = { afro: 'crop', curls: 'crop', buzz: 'crop', pompadour: 'slick', ponytail: 'slick', braids: 'slick', victory: 'updo', pixie: 'crop', flattop: 'crop' };
export const HAIR_STYLES = ['waves', 'slick', 'pompadour', 'bob', 'pixie', 'updo', 'victory', 'ponytail', 'braids', 'crop', 'curls', 'afro', 'buzz', 'flattop', 'balding', 'none'];
function buildHair(R, params, O) {
  const St = params.style, look = St.hair; if (look === 'none') return null;
  const style = HAIR_BASE[look] || look;
  const col = hex(params.colours.hair), colL = hex(shadeHex(params.colours.hair, 1.9)), part = style === 'waves' ? 0.28 : style === 'slick' ? -0.3 : 0;
  // the hairline: high on the forehead, a widow's peak or a parting, down over the ears for the longer styles, the nape
  const line = (az) => {
    const a = Math.abs(az), front = R.eyeEl + 0.74 + (style === 'crop' ? -0.03 + 0.05 * sm(0.2, 0.6, a) : 0) - 0.04 * Math.exp(-sq(az / 0.12)) * (style === 'slick' ? 1 : 0) + (style === 'bob' ? -0.12 : 0) + (style === 'waves' ? 0.05 * Math.exp(-sq((az - part) / 0.3)) - 0.06 * Math.exp(-sq((az + 0.45) / 0.3)) : 0);
    const short = style === 'slick' || style === 'updo' || style === 'crop' || style === 'balding';
    const side = short ? R.eyeEl + 0.2 : R.eyeEl - 0.32;
    const back = short ? -0.55 : -0.75;
    return a < 0.9 ? front + (side - front) * sm(0.55, 0.9, a) : a < 2.0 ? side + (back - side) * sm(1.4, 2.0, a) * (short ? 1 : 0.3) + (style === 'slick' || style === 'crop' || style === 'balding' ? (R.eyeEl - 0.1 - side) * sm(1.2, 1.45, a) * (1 - sm(1.45, 1.75, a)) : 0) : back;
  };
  const NC = (O.flat || O.coarse) ? 36 : 72, NR = (O.flat || O.coarse) ? 10 : 22, V = [], C = [], I = [], tmp = [0, 0, 0];
  const C0 = new THREE.Vector3(R.C0[0], R.C0[1], R.C0[2] + FWD), flatY = surf(R, [0, Math.PI / 2, 0, 0], {}, [0, 0, 0])[1] + 0.012;
  const thick = (az, s) => {
    let t = style === 'slick' ? 0.0035 + 0.006 * s : style === 'updo' ? 0.004 + 0.01 * s : 0.005 + 0.014 * Math.sqrt(s);
    if (style === 'slick') t += 0.012 * G(az - 0.1, 0.5, s - 0.45, 0.25);                     // the wave over the brow
    if (style === 'waves') t += 0.006 * Math.sin(az * 5 + s * 9) * s + 0.01 * G(az - part - 0.25, 0.3, s - 0.3, 0.2) + 0.014 * sm(0.7, 1.3, Math.abs(az)) * (1 - sm(2.2, 2.8, Math.abs(az))) * (1 - s * 0.6);
    if (style === 'bob') t += 0.012 * (1 - s) * sm(0.6, 1.4, Math.abs(az)) + 0.012 * G(az + 0.3, 0.45, s - 0.25, 0.2); // a deep side wave
    if (style === 'crop') t = 0.0045 + 0.0035 * s + 0.0012 * Math.sin(az * 40) * Math.sin(s * 30);
    if (style === 'balding') t = 0.003 + 0.003 * s;
    if (look === 'afro') t = 0.03 + 0.018 * Math.sqrt(s) + 0.002 * Math.sin(az * 31) * Math.sin(s * 27);   // a big round halo
    if (look === 'curls') t = 0.011 + 0.006 * s + 0.0035 * Math.sin(az * 26 + 3 * Math.sin(s * 9)) * Math.sin(s * 22);
    if (look === 'buzz') t = 0.0022 + 0.0008 * s;
    if (look === 'pixie') t = 0.006 + 0.008 * s + 0.008 * G(az + 0.25, 0.4, s - 0.2, 0.18);                 // a short side-swept fringe
    if (look === 'flattop') t = 0.004 + 0.03 * sm(0.25, 0.7, s);                                         // grown up at the sides, cut flat on top (below)
    if (look === 'pompadour') t += 0.022 * G(az, 1.0, s - 0.22, 0.16);                                    // the roll over the brow
    if (look === 'victory') t += 0.02 * (G(az - 0.45, 0.25, s - 0.3, 0.16) + G(az + 0.45, 0.25, s - 0.3, 0.16)); // victory rolls either side of the parting
    t -= 0.004 * G(az - part, 0.05, s - 0.6, 0.5) * (style === 'waves' || style === 'slick' ? 1 : 0); // the parting
    return t + 0.0015;
  };
  for (let i = 0; i <= NR; i++) for (let j = 0; j <= NC; j++) {
    const az = -Math.PI + j / NC * Math.PI * 2, s = i / NR, l = line(az), el = l + (Math.PI / 2 - l) * Math.pow(s, 0.85);
    const p = new THREE.Vector3(...surf(R, [az, el, 0, 0], {}, tmp)), d = p.clone().sub(C0).normalize();
    const top = sm(0.82, 1, s), th = thick(az, s) * (1 - top) + thick(0, 1) * top; // one thickness at the crown, where all the columns meet
    p.addScaledVector(d, th * Math.min(1, s * 6 + 0.25));
    if (look === 'flattop') p.y = Math.min(p.y, flatY);
    V.push(p.x, p.y, p.z);
    const streak = 0.5 + 0.5 * Math.sin(az * 14 + s * 3);
    C.push(...mixc(col, colL, (style === 'slick' ? 0.35 : 0.3) * Math.pow(streak, 3) * (s > 0.25 ? 1 : 0.3)));
  }
  for (let i = 0; i < NR; i++) for (let j = 0; j < NC; j++) {
    // balding: only a horseshoe round the sides and back stays
    if (style === 'balding') { const az = -Math.PI + (j + 0.5) / NC * Math.PI * 2; if ((i + 0.5) / NR > 0.32 || Math.abs(az) < 1.25) continue; }
    const a = i * (NC + 1) + j, b = a + 1, c = a + NC + 1, d = c + 1; I.push(a, b, c, b, d, c);
  }
  // long hair: wavy locks hanging from the hairline behind the temples, round the back, to the shoulders
  const locks = [];
  if (St.long && style !== 'slick') {
    const n = (O.flat || O.coarse) ? 9 : 15, len = style === 'bob' ? 0.11 : 0.24;
    for (let k = 0; k < n; k++) {
      const ang = 1.85 + (2 * Math.PI - 3.7) * k / (n - 1), azr = ang > Math.PI ? ang - 2 * Math.PI : ang;
      const l = line(azr), top = new THREE.Vector3(...surf(R, [azr, Math.max(l, -0.2) + 0.06, 0, 0], {}, tmp)), d = top.clone().sub(C0); d.y = 0; d.normalize();
      const pts = [], ph = k * 0.45;
      for (let i = 0; i <= 8; i++) { const t = i / 8, out = 0.014 + 0.026 * t + 0.009 * Math.sin(t * 10 + ph) * Math.min(1, t * 3); pts.push(new THREE.Vector3(top.x + d.x * out, top.y - t * len, top.z + d.z * out + (Math.abs(azr) < 2 ? 0.015 * t : 0))); }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), (O.flat || O.coarse) ? 8 : 20, 0.015 + 0.004 * Math.sin(k * 2.3), (O.flat || O.coarse) ? 5 : 9, false);
      const P = tube.attributes.position, uvs = tube.attributes.uv; // taper the tip
      { // flatten the lock into a broad ribbon lying round the head, so neighbours overlap into one mass
        const ring = ((O.flat || O.coarse) ? 5 : 9) + 1, tx = -d.z, tz = d.x;
        for (let r0 = 0; r0 < P.count; r0 += ring) { let cx = 0, cy = 0, cz = 0; for (let q = r0; q < r0 + ring - 1; q++) { cx += P.getX(q); cy += P.getY(q); cz += P.getZ(q); } cx /= ring - 1; cy /= ring - 1; cz /= ring - 1;
          const f = 0.3 + 0.7 * sm(0, 0.2, uvs.getX(r0)); // thin where it leaves the cap
          for (let q = r0; q < r0 + ring; q++) { const ox = P.getX(q) - cx, oz = P.getZ(q) - cz, a = ox * d.x + oz * d.z, b = ox * tx + oz * tz; P.setXYZ(q, cx + (d.x * a * 0.8 + tx * b * 1.9) * f, cy + (P.getY(q) - cy) * f, cz + (d.z * a * 0.8 + tz * b * 1.9) * f); } } }
      for (let q = 0; q < P.count; q++) { const t = uvs.getX(q); if (t > 0.8) { const c = pts[8], f = 1 - (t - 0.8) / 0.2 * 0.6; P.setXYZ(q, c.x + (P.getX(q) - c.x) * f + 0 * t, P.getY(q), c.z + (P.getZ(q) - c.z) * f); } }
      locks.push(tube);
    }
  }
  // a ponytail: a lock from the back of the crown down to between the shoulders, tied at the top
  if (look === 'ponytail' || look === 'braids') {
    const tails = look === 'ponytail' ? [[Math.PI, 0.55, 0.26]] : [[2.35, -0.2, 0.3], [-2.35, -0.2, 0.3]];
    for (const [az, el, len] of tails) {
      const top = new THREE.Vector3(...surf(R, [az, el, 0, 0], {}, tmp)), d = top.clone().sub(C0); d.y = 0; d.normalize(); const pts = [];
      for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector3(top.x + d.x * (0.012 + 0.03 * Math.sin(t * 2.2)), top.y + 0.01 - t * len, top.z + d.z * (0.012 + 0.03 * Math.sin(t * 2.2)))); }
      const lo = O.flat || O.coarse, tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), lo ? 10 : 24, look === 'ponytail' ? 0.024 : 0.016, lo ? 5 : 9, false), P = tube.attributes.position, uv = tube.attributes.uv;
      for (let q = 0; q < P.count; q++) { const t = uv.getX(q), c = new THREE.CatmullRomCurve3(pts).getPoint(t), f = (look === 'braids' ? 0.75 + 0.3 * Math.abs(Math.sin(t * 28)) : 0.7 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.2))) * (t > 0.9 ? 1 - (t - 0.9) * 6 : 1); P.setXYZ(q, c.x + (P.getX(q) - c.x) * f, c.y + (P.getY(q) - c.y) * f, c.z + (P.getZ(q) - c.z) * f); }
      locks.push(tube);
      const tie = new THREE.TorusGeometry(0.012, 0.004, 5, 12); tie.rotateX(Math.PI / 2); tie.translate(pts[1].x, pts[1].y, pts[1].z); locks.push(tie);
    }
  }
  if (style === 'updo') { const top = new THREE.Vector3(...surf(R, [Math.PI, 0.95, 0, 0], {}, tmp)); const bun = new THREE.SphereGeometry(0.048, 14, 10); bun.scale(1.1, 0.85, 1); bun.translate(top.x, top.y + 0.01, top.z - 0.012); const bp = bun.attributes.position.array, base = V.length / 3; for (let k = 0; k < bp.length; k++) V.push(bp[k]); for (let k = 0; k < bp.length / 3; k++) C.push(...col); const bi = bun.index.array; for (const x of bi) I.push(base + x); }
  for (const tube of locks) { const ti = tube.toNonIndexed ? tube : tube; const base = V.length / 3, pa = tube.attributes.position.array; for (let k = 0; k < pa.length; k++) V.push(pa[k]); for (let k = 0; k < pa.length / 3; k++) C.push(...mixc(col, colL, 0.1 + 0.15 * ((k >> 3) % 2))); for (const x of tube.index.array) I.push(base + x); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, lam(O.flat, THREE.DoubleSide)); m.castShadow = true; m.receiveShadow = true; m.name = 'hair';
  return m;
}

