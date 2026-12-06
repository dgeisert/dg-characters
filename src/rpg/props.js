// The sword-and-sorcery props for the RPG clips (src/rpg/*.js): blades, hafts, shields, bows, staves and the light a
// spell gives off. Built like every other prop (animprops.js): MB boxes and blobs, vertex-coloured, cached per id.
//
// Held things are built in the hand's "aim frame" (origin where the fingers close, +z along the handle to the
// business end, +y up with the arm held straight out in front) and laid in the fist by HOLD (pose, contact point, turn).
// A sword's handle runs across the palm and the blade comes out of the thumb side, like the machete's; the clips point
// it with A.aim(side, dir, 'w+') — the line from the pommel to the point, in the person's frame.
//   blades   sword, greatsword, dagger, axe, greataxe, mace, warhammer, spear
//   guard    shield (round), kite, buckler — all gripped behind the middle: the face out in front of the knuckles,
//            so A.orient(L, forward, palm-in) faces it forward (kit.js shieldAt)
//   ranged   bow (in the left fist, its string drawn to the right hand: A.pull('bow', k)), arrow, crossbow, bolt,
//            javelin, throwing_knife, flask (a thrown potion or bomb)
//   magic    staff, wand, tome (open, in the left hand), orb · fireball · frost · spark · rune · beam · ward · halo
//            (fx: glowing, unlit, tintable — tintSpell(anim, colour) — and set up by the clips that use them)
//   worn     quiver, scabbard (torso frame)
import * as THREE from '../three.js';
import { MB } from '../mb.js';
import { registerProps } from '../animprops.js';

const RX = Math.PI / 2, PI = Math.PI;
const STEEL = '#c4c8d0', STEEL2 = '#8e939c', EDGE = '#eef2f6', DARK = '#3a3a42', WOOD = '#8a5a34', WOOD2 = '#5e3c22';
const LEATHER = '#5a3420', BRASS = '#d0a548', GOLD = '#e8c25a', RED = '#a8322c', BLUE = '#2f5a9a', STRING = '#efe6cc';
const FEATHER = '#e8e0d0', FLETCH = '#c8402a';

// ---------------------------------------------------------------- held (hand frame)
const grip = (m, z0, z1, r = 0.016, c = LEATHER) => { m.cylc(r, r, z1 - z0, c, 0, 0, (z0 + z1) / 2, 6, RX, 0, 0); for (let z = z0 + 0.025; z < z1 - 0.01; z += 0.035) m.cylc(r + 0.002, r + 0.002, 0.006, '#2e1a10', 0, 0, z, 6, RX, 0, 0); };
// a blade along +z from z0 to z1: w wide (y: its edges toward the knuckles and the wrist, as a hammer grip holds a
// sword — the true edge leads a cut), t thick (x: the flats to the sides), a bevelled point, the edges bright
const blade = (m, z0, z1, w, t = 0.008, c = STEEL) => {
  const L = z1 - z0 - w * 0.9; m.boxc(t, w, L, c, 0, 0, z0 + L / 2);
  for (const y of [-1, 1]) m.boxc(t * 0.7, w * 0.16, L, EDGE, 0, y * w * 0.43, z0 + L / 2);
  m.boxc(t * 1.25, w * 0.18, L * 0.8, STEEL2, 0, 0, z0 + L * 0.42); // the fuller
  for (let i = 0; i < 3; i++) { const f = (i + 1) / 4, ww = w * (1 - f); m.boxc(t * 0.9, ww, w * 0.32, i === 2 ? EDGE : c, 0, 0, z0 + L + w * 0.3 * (i + 0.5)); }
};
const HAND = {
  sword: (m) => { grip(m, -0.05, 0.065); m.blob(0.026, BRASS, 0, 0, -0.07, 1, 1, 0.8); m.boxc(0.2, 0.024, 0.026, BRASS, 0, 0, 0.08); for (const x of [-0.1, 0.1]) m.blob(0.016, BRASS, x, 0, 0.08); blade(m, 0.093, 0.86, 0.048); },
  greatsword: (m) => { grip(m, -0.2, 0.08, 0.018); m.blob(0.032, DARK, 0, 0, -0.22, 1, 1, 0.8); m.boxc(0.3, 0.03, 0.032, DARK, 0, 0, 0.1); for (const x of [-0.15, 0.15]) m.boxc(0.03, 0.05, 0.034, DARK, x, 0, 0.1); m.boxc(0.07, 0.014, 0.06, LEATHER, 0, 0, 0.145); blade(m, 0.115, 1.3, 0.066, 0.011); },
  dagger: (m) => { grip(m, -0.04, 0.05, 0.014, '#3a2418'); m.blob(0.018, BRASS, 0, 0, -0.05); m.boxc(0.09, 0.016, 0.018, BRASS, 0, 0, 0.06); blade(m, 0.07, 0.31, 0.032, 0.007); },
  axe: (m) => { m.cylc(0.017, 0.02, 0.62, WOOD, 0, 0, 0.21, 6, RX, 0, 0); grip(m, -0.08, 0.06, 0.019); m.boxc(0.024, 0.07, 0.07, DARK, 0, 0, 0.47); m.boxc(0.016, 0.16, 0.12, STEEL2, 0, 0.09, 0.47); m.boxc(0.018, 0.05, 0.17, EDGE, 0, 0.165, 0.47); m.boxc(0.02, 0.05, 0.05, STEEL2, 0, -0.05, 0.47); },
  greataxe: (m) => { m.cylc(0.02, 0.022, 1.25, WOOD2, 0, 0, 0.45, 6, RX, 0, 0); grip(m, -0.16, 0.1, 0.022); m.boxc(0.03, 0.09, 0.1, DARK, 0, 0, 0.98); for (const k of [1, -1]) { m.boxc(0.018, 0.2, 0.16, STEEL2, 0, k * 0.13, 0.98); m.boxc(0.02, 0.06, 0.26, EDGE, 0, k * 0.235, 0.98); } m.add(new THREE.ConeGeometry(0.02, 0.1, 5), STEEL, 0, 0, 1.07, RX, 0, 0); },
  mace: (m) => { m.cylc(0.016, 0.018, 0.48, '#6a6e76', 0, 0, 0.15, 6, RX, 0, 0); grip(m, -0.06, 0.07, 0.019); m.blob(0.07, STEEL2, 0, 0, 0.42, 1, 1, 1.1, 1); for (let i = 0; i < 6; i++) { const a = i * PI / 3; m.boxc(0.018, 0.05, 0.13, STEEL, Math.cos(a) * 0.065, Math.sin(a) * 0.065, 0.42, 0, 0, a); } m.add(new THREE.ConeGeometry(0.018, 0.06, 5), STEEL, 0, 0, 0.5, RX, 0, 0); },
  warhammer: (m) => { m.cylc(0.019, 0.021, 1.1, WOOD2, 0, 0, 0.36, 6, RX, 0, 0); grip(m, -0.16, 0.1, 0.021); m.boxc(0.13, 0.13, 0.13, STEEL2, 0, 0.02, 0.88); m.boxc(0.15, 0.15, 0.04, DARK, 0, 0.02, 0.88); m.boxc(0.14, 0.03, 0.14, STEEL, 0, 0.1, 0.88); m.add(new THREE.ConeGeometry(0.035, 0.16, 4), STEEL, 0, -0.12, 0.88, PI, 0, 0); },
  spear: (m) => { m.cylc(0.016, 0.017, 1.9, WOOD, 0, 0, 0.45, 6, RX, 0, 0); grip(m, -0.08, 0.08, 0.018); m.cylc(0.02, 0.02, 0.06, DARK, 0, 0, 1.4, 6, RX, 0, 0); blade(m, 1.42, 1.72, 0.06, 0.012); m.cylc(0.02, 0.012, 0.05, DARK, 0, 0, -0.5, 6, RX, 0, 0); },
  // a round shield gripped behind its boss: the fist's knuckles (+z: no turn in the hand) into the boss, the face out
  // in front of them, the grip bar running with the thumb (y)
  shield: (m) => { const r = 0.3, z = 0.07; m.cylc(r, r, 0.03, WOOD, 0, 0, z, 18, RX, 0, 0); for (let i = 0; i < 5; i++) m.boxc(0.11, r * 2 * Math.sqrt(1 - ((i - 2) * 0.115 / r) ** 2) - 0.03, 0.032, i % 2 ? WOOD2 : WOOD, (i - 2) * 0.115, 0, z + 0.002); for (let i = 0; i < 24; i++) { const a = i / 24 * 2 * PI; m.boxc(0.085, 0.03, 0.04, STEEL2, Math.cos(a) * r, Math.sin(a) * r, z, 0, 0, a + RX); } m.cylc(r * 0.5, r * 0.5, 0.034, RED, 0, 0, z + 0.003, 18, RX, 0, 0); m.blob(0.07, STEEL, 0, 0, z + 0.025, 1, 1, 0.55, 1); m.boxc(0.03, 0.12, 0.03, LEATHER, 0, 0, 0.0); },
  // a kite (heater-topped) shield, gripped like the round one: the face out in front of the knuckles, the long way
  // along the grip (the thumb's way, +y: the top up), its point well down below the fist
  kite: (m) => { const z = 0.07; for (let i = 0; i < 10; i++) { const y = 0.24 - i * 0.08, w = 0.46 * (i < 4 ? 1 : 1 - (i - 3) / 7.2); m.boxc(w, 0.084, 0.03, i % 2 ? BLUE : '#3a6aaa', 0, y, z); m.boxc(w + 0.03, 0.084, 0.024, STEEL2, 0, y, z - 0.006); } m.boxc(0.05, 0.72, 0.034, GOLD, 0, -0.1, z + 0.01); m.boxc(0.38, 0.05, 0.034, GOLD, 0, 0.12, z + 0.01); m.boxc(0.03, 0.12, 0.03, LEATHER, 0, 0, 0.0); },
  buckler: (m) => { const z = 0.06; m.cylc(0.17, 0.17, 0.03, STEEL2, 0, 0, z, 14, RX, 0, 0); for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * PI; m.boxc(0.07, 0.022, 0.034, STEEL, Math.cos(a) * 0.17, Math.sin(a) * 0.17, z, 0, 0, a + RX); } m.blob(0.05, STEEL, 0, 0, z + 0.02, 1, 1, 0.6, 1); m.boxc(0.03, 0.1, 0.03, LEATHER, 0, 0, 0); },
  // the bow, in the left fist: its limbs along the handle's line (±z), the string toward the archer (−y: the back of
  // the fist is +y); the string is two pieces the follow (below) swings to the drawing fingers
};
const BOW = (m) => {
    const N = 7;
    for (let i = -N; i <= N; i++) { if (i === 0) continue; const z = i * 0.095, f = Math.abs(i) / N, y = 0.05 + 0.1 * f * f - 0.04 * f; const c = Math.abs(i) <= 1 ? LEATHER : WOOD; m.boxc(0.034 - 0.012 * f, 0.03 - 0.01 * f, 0.1, c, 0, y, z, -Math.sign(i) * (0.2 * f), 0, 0); }
    m.boxc(0.038, 0.05, 0.12, LEATHER, 0, 0.04, 0);
    for (const k of [-1, 1]) m.blob(0.016, '#d8c8a0', 0, 0.09, k * N * 0.095 + k * 0.035);
};
Object.assign(HAND, {
  arrow: (m) => { m.cylc(0.005, 0.005, 0.78, '#c8a46a', 0, 0, 0.39, 4, RX, 0, 0); m.add(new THREE.ConeGeometry(0.014, 0.06, 4), STEEL2, 0, 0, 0.8, RX, 0, 0); for (let i = 0; i < 3; i++) { const a = i * 2 * PI / 3; m.boxc(0.002, 0.024, 0.1, i ? FEATHER : FLETCH, Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0.07, 0, 0, a + RX); } m.boxc(0.012, 0.012, 0.014, '#2a2a2a', 0, 0, 0.004); },
  bolt: (m) => { m.cylc(0.006, 0.006, 0.36, '#8a6a44', 0, 0, 0.18, 4, RX, 0, 0); m.add(new THREE.ConeGeometry(0.014, 0.05, 4), STEEL2, 0, 0, 0.38, RX, 0, 0); for (const a of [0, RX]) m.boxc(0.002, 0.03, 0.06, '#3a3a3a', 0, 0, 0.04, 0, 0, a); },
  // the crossbow: stock along +z from the trigger fist, the prod across at the front, a bolt in the groove
  crossbow: (m) => { m.boxc(0.05, 0.06, 0.62, WOOD, 0, 0.03, 0.17); m.boxc(0.045, 0.09, 0.16, WOOD2, 0, -0.01, -0.13); m.boxc(0.016, 0.05, 0.04, DARK, 0, -0.03, 0.02); m.boxc(0.6, 0.03, 0.035, STEEL2, 0, 0.06, 0.44, 0, 0, 0); for (const k of [-1, 1]) m.boxc(0.1, 0.03, 0.035, STEEL2, k * 0.33, 0.06, 0.42, 0, k * 0.3, 0); m.boxc(0.004, 0.004, 0.66, STRING, 0, 0.075, 0.3, 0, RX, 0); m.boxc(0.06, 0.06, 0.04, DARK, 0, 0.03, 0.47); m.cylc(0.006, 0.006, 0.36, '#8a6a44', 0, 0.075, 0.32, 4, RX, 0, 0); },
  javelin: (m) => { m.cylc(0.013, 0.013, 1.5, WOOD, 0, 0, 0.3, 6, RX, 0, 0); grip(m, -0.06, 0.06, 0.016); blade(m, 1.04, 1.24, 0.04, 0.01); },
  throwing_knife: (m) => { m.boxc(0.022, 0.012, 0.08, DARK, 0, 0, 0); m.cylc(0.012, 0.012, 0.012, STEEL2, 0, 0, -0.05, 8); blade(m, 0.04, 0.2, 0.028, 0.006); },
  flask: (m) => { m.blob(0.05, '#7ad0a8', 0, 0.0, 0.05, 1, 1, 1, 1); m.cylc(0.016, 0.018, 0.05, '#bfe8e0', 0, 0, 0.11, 6, RX, 0, 0); m.cylc(0.018, 0.018, 0.02, WOOD, 0, 0, 0.14, 6, RX, 0, 0); },
  // the casters'
  staff: (m) => { m.cylc(0.018, 0.022, 1.72, WOOD2, 0, 0, 0.3, 6, RX, 0, 0); for (const z of [-0.06, 0.06]) m.cylc(0.024, 0.024, 0.02, BRASS, 0, 0, z, 6, RX, 0, 0); for (let i = 0; i < 4; i++) { const a = i * RX; m.boxc(0.012, 0.012, 0.16, WOOD, Math.cos(a) * 0.04, Math.sin(a) * 0.04, 1.2, Math.sin(a) * 0.35, -Math.cos(a) * 0.35, 0); } m.blob(0.05, '#a8e0ff', 0, 0, 1.22, 1, 1, 1.2, 1); m.cylc(0.02, 0.018, 0.04, BRASS, 0, 0, -0.56, 6, RX, 0, 0); },
  wand: (m) => { m.cylc(0.011, 0.013, 0.1, '#2a1a12', 0, 0, 0.0, 6, RX, 0, 0); m.cylc(0.008, 0.011, 0.24, '#6a4a6a', 0, 0, 0.16, 6, RX, 0, 0); m.blob(0.014, '#f0d8ff', 0, 0, 0.29); m.cylc(0.014, 0.014, 0.012, GOLD, 0, 0, 0.05, 6, RX, 0, 0); },
  // an open book on the left palm: its spine along z, the pages up off the palm (−y: the palm's side of the fist frame)
  tome: (m) => { for (const k of [-1, 1]) { m.boxc(0.12, 0.012, 0.2, '#5a2a2a', k * 0.065, -0.03, 0.03, 0, 0, k * 0.12); m.boxc(0.11, 0.022, 0.185, '#f0e6cc', k * 0.06, -0.048, 0.03, 0, 0, k * 0.1); } m.boxc(0.02, 0.02, 0.2, '#3a1a1a', 0, -0.02, 0.03); },
});

// how each is held (animprops.js HOLD): the fist's shape, the point of the prop in the closed fingers, and its turn
const ACROSS = [-(PI / 2 - 0.32), 0, 0];
const HOLD = {
  sword: { pose: 'grip', at: [0, 0, 0], turn: ACROSS }, greatsword: { pose: 'grip', at: [0, 0, 0], turn: ACROSS },
  dagger: { pose: 'grip', at: [0, 0, 0], turn: ACROSS }, axe: { pose: 'grip', at: [0, 0, -0.04], turn: ACROSS },
  greataxe: { pose: 'grip', at: [0, 0, -0.04], turn: ACROSS }, mace: { pose: 'grip', at: [0, 0, -0.02], turn: ACROSS },
  warhammer: { pose: 'grip', at: [0, 0, -0.04], turn: ACROSS }, spear: { pose: 'grip', at: [0, 0, 0], turn: ACROSS },
  javelin: { pose: 'grip', at: [0, 0, 0], turn: ACROSS }, staff: { pose: 'grip', at: [0, 0, 0], turn: ACROSS },
  wand: { pose: 'grip', at: [0, 0, 0.0], turn: ACROSS }, throwing_knife: { pose: 'pinch', at: [0, 0, -0.03], turn: ACROSS },
  shield: { pose: 'fist', at: [0, 0, 0] }, kite: { pose: 'fist', at: [0, 0, 0] },
  buckler: { pose: 'fist', at: [0, 0, 0] }, bow: { pose: 'grip', at: [0, 0.04, 0], turn: [-PI / 2, 0, 0] },
  arrow: { pose: 'pinch', at: [0, 0, 0.0] }, bolt: { pose: 'pinch', at: [0, 0, 0.0] },
  crossbow: { pose: 'grip', at: [0, -0.03, 0.0] }, flask: { pose: 'cup', at: [0, 0, 0.05] },
  tome: { pose: 'flat', at: [0, -0.02, 0.03] },
};

// ---------------------------------------------------------------- worn (torso frame: origin at the waist, +z out of the chest)
const TORSO = {
  quiver: (m) => { m.cylc(0.05, 0.045, 0.5, LEATHER, 0, 0, 0, 8); m.cylc(0.052, 0.052, 0.03, BRASS, 0, 0.24, 0, 8); for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.016, z = (i % 2) * 0.016 - 0.008; m.cylc(0.004, 0.004, 0.14, '#c8a46a', x, 0.3, z, 4); m.boxc(0.002, 0.08, 0.02, i % 2 ? FEATHER : FLETCH, x, 0.34, z); } },
  scabbard: (m) => { m.boxc(0.06, 0.8, 0.025, LEATHER, 0, 0, 0); m.boxc(0.066, 0.06, 0.03, BRASS, 0, 0.38, 0); m.boxc(0.066, 0.05, 0.03, BRASS, 0, -0.38, 0); },
};

// ---------------------------------------------------------------- spell light (fx): unlit, each its own material so it can be tinted
const glowMat = (opacity = 1) => { const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }); m.userData.noGloam = true; return m; };
const fxMesh = (fn, opacity = 1) => { const m = new MB(); fn(m); const me = new THREE.Mesh(m.geo(), glowMat(opacity)); me.castShadow = false; return me; };
const group = (...ms) => { const g = new THREE.Group(); for (const m of ms) g.add(m); return g; };
const FX = {
  // a ball of light in the palm (the casting hand's), centred a hand's width out from the palm
  orb: () => group(fxMesh((m) => { m.blob(0.045, '#ffffff', 0, 0, 0, 1, 1, 1, 1); }), fxMesh((m) => { m.blob(0.08, '#b8a0ff', 0, 0, 0, 1, 1, 1, 1); }, 0.45)),
  fireball: () => group(fxMesh((m) => { m.blob(0.06, '#fff0a0', 0, 0, 0, 1, 1, 1, 1); }), fxMesh((m) => { m.blob(0.1, '#ff7a2a', 0, 0, -0.02, 1, 1, 1.25, 1); for (let i = 0; i < 5; i++) { const a = i * 1.26; m.blob(0.05, '#ff4a1a', Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.09, 1, 1, 1.4); } }, 0.6)),
  frost: () => group(fxMesh((m) => { for (let i = 0; i < 6; i++) { const a = i * PI / 3; m.boxc(0.022, 0.16, 0.022, '#e0f6ff', Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0, 0, 0, a - RX); } m.blob(0.04, '#ffffff', 0, 0, 0, 1, 1, 1, 1); }), fxMesh((m) => m.blob(0.11, '#7ac8ff', 0, 0, 0, 1, 1, 1, 1), 0.35)),
  // a crackle of sparks (the clip flickers and spins it)
  spark: () => group(fxMesh((m) => { for (let i = 0; i < 7; i++) { const a = i * 0.9, b = i * 1.7; m.boxc(0.008, 0.008, 0.12 + 0.05 * (i % 3), '#f0f4ff', Math.cos(a) * 0.04, Math.sin(b) * 0.04, 0.03, Math.sin(a) * 0.9, Math.cos(b) * 0.9, 0); } m.blob(0.025, '#ffffff', 0, 0, 0); }), fxMesh((m) => m.blob(0.07, '#8ab8ff', 0, 0, 0, 1, 1, 1, 1), 0.35)),
  // a magic circle on the ground at the feet (or wherever the clip puts it): rings and runes, flat
  rune: () => group(fxMesh((m) => {
    for (const [r, w] of [[0.62, 0.025], [0.5, 0.015], [0.3, 0.015]]) for (let i = 0; i < 40; i++) { const a = i / 40 * 2 * PI; m.boxc(2 * PI * r / 40 + 0.004, 0.004, w, '#e0d0ff', Math.cos(a) * r, 0, Math.sin(a) * r, 0, -a + RX, 0); }
    for (let i = 0; i < 6; i++) { const a = i / 6 * 2 * PI, b = a + 2 * PI / 3 * 1.5; const x0 = Math.cos(a) * 0.5, z0 = Math.sin(a) * 0.5, x1 = Math.cos(a + 2 * PI / 3) * 0.5, z1 = Math.sin(a + 2 * PI / 3) * 0.5; const L = Math.hypot(x1 - x0, z1 - z0); m.boxc(L, 0.004, 0.012, '#c8b0ff', (x0 + x1) / 2, 0, (z0 + z1) / 2, 0, -Math.atan2(z1 - z0, x1 - x0), 0); void b; }
    for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * PI; m.boxc(0.04, 0.004, 0.05, '#ffffff', Math.cos(a) * 0.56, 0.001, Math.sin(a) * 0.56, 0, -a, 0); }
  }, 0.8)),
  // a beam out along +z (1 m: the clip stretches it, holder.scale.z)
  beam: () => group(fxMesh((m) => m.cylc(0.025, 0.025, 1, '#ffffff', 0, 0, 0.5, 6, RX, 0, 0)), fxMesh((m) => m.cylc(0.07, 0.05, 1, '#a0c8ff', 0, 0, 0.5, 8, RX, 0, 0), 0.4)),
  // a curved barrier in front of the caster (person frame, at the clip's spot): hexes on a shallow dome, +z its face
  ward: () => group(fxMesh((m) => { for (let i = -3; i <= 3; i++) for (let j = 0; j < 6; j++) { const a = i * 0.24, y = 0.15 + j * 0.24 + (i % 2 ? 0.12 : 0); if (y > 1.55) continue; m.add(new THREE.CylinderGeometry(0.13, 0.13, 0.01, 6), '#9ad8ff', Math.sin(a) * 0.9, y, Math.cos(a) * 0.9 - 0.9, RX, a, 0); } }, 0.32), fxMesh((m) => { for (let i = -3; i <= 3; i++) for (let j = 0; j < 6; j++) { const a = i * 0.24, y = 0.15 + j * 0.24 + (i % 2 ? 0.12 : 0); if (y > 1.55) continue; for (let k = 0; k < 6; k++) { const b = k * PI / 3 + PI / 6; m.boxc(0.13, 0.008, 0.012, '#e8f8ff', Math.sin(a) * 0.9 + Math.cos(b) * 0.113 * Math.cos(a), y + Math.sin(b) * 0.113, Math.cos(a) * 0.9 - 0.9 - Math.cos(b) * 0.113 * Math.sin(a), 0, a, b + RX); } } }, 0.7)),
  // a ring of light round the body (torso height), and motes rising (heals, buffs): the clip turns it and lifts it
  halo: () => group(fxMesh((m) => { for (let i = 0; i < 28; i++) { const a = i / 28 * 2 * PI; m.boxc(0.06, 0.012, 0.012, '#fff4c0', Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42, 0, -a + RX, 0); } for (let i = 0; i < 10; i++) { const a = i * 2.4; m.boxc(0.02, 0.02, 0.02, '#ffffff', Math.cos(a) * 0.3, 0.15 + (i % 4) * 0.12, Math.sin(a) * 0.3, a, a, 0); } }, 0.85), fxMesh((m) => m.cylc(0.46, 0.4, 0.06, '#ffe8a0', 0, 0, 0, 20), 0.25)),
  // a slash trail (a smear of the blade's arc: the clip turns it to the swing's plane and fades it with size)
  smear: () => group(fxMesh((m) => { for (let i = 0; i < 14; i++) { const a = -1.3 + i * 0.2, w = 0.04 + 0.1 * Math.sin((i / 13) * PI); m.boxc(0.17, 0.006, w, '#ffffff', Math.sin(a) * 0.85, 0, Math.cos(a) * 0.85, 0, a + RX, 0); } }, 0.45)),
};
// the bowstring: from each tip of the bow to the nock — at rest straight between the tips, drawn (pull) to the fingers
// of the other hand. (Its two halves are boxes stretched and turned each frame by follow, in the bow's own frame.)
function bowFx(build) {
  return (mat) => {
    const m = new MB(); build(m); const bow = new THREE.Mesh(m.geo(), mat); bow.castShadow = true;
    const g = new THREE.Group(); g.add(bow);
    const sg = new THREE.BoxGeometry(0.006, 0.006, 1); sg.translate(0, 0, 0.5);
    const sm = new THREE.MeshLambertMaterial({ color: STRING });
    const top = new THREE.Mesh(sg, sm), bot = new THREE.Mesh(sg, sm); g.add(top, bot);
    const TIP = 7 * 0.095 + 0.035, tips = [new THREE.Vector3(0, 0.09, TIP), new THREE.Vector3(0, 0.09, -TIP)];
    const nock = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion(), inv = new THREE.Matrix4(), mq = new THREE.Quaternion();
    g.userData.follow = (P, a, mir) => {
      // the drawing hand's fingers, in the bow's own frame
      const side = a.side === 'L' ? 'R' : 'L';
      P.handAt(mir ? a.side : side, w, mq);
      a.socket.updateMatrix(); a.base.updateMatrix(); a.holder.updateMatrix(); g.updateMatrix();
      inv.copy(a.socket.matrix).multiply(a.base.matrix).multiply(a.holder.matrix).multiply(g.matrix).invert();
      w.applyMatrix4(inv);
      nock.set(0, 0.09, 0).lerp(w, Math.max(0, Math.min(1, a.pull || 0)));
      for (const [s, tip] of [[top, tips[0]], [bot, tips[1]]]) {
        s.position.copy(tip); const d = w.copy(nock).sub(tip), L = d.length();
        q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()); s.quaternion.copy(q); s.scale.set(1, 1, Math.max(1e-3, L));
      }
    };
    return g;
  };
}

registerProps({ hand: HAND, torso: TORSO, hold: HOLD, fx: { ...FX, bow: bowFx(BOW) } });
// (the bow is built with its string, so as an fx-style builder, but held like anything else: { id: 'bow', hand: 'L' })

// recolour every spell light an animator is showing (a fire mage's orbs orange, a priest's halo gold): colour multiplies
export function tintSpell(anim, color) {
  const c = new THREE.Color(color);
  for (const a of anim.P.active) if (FX_IDS.has(a.id.split('#')[0])) a.obj.traverse((o) => { if (o.material && o.material.userData.noGloam) o.material.color.copy(c); });
}
export const FX_IDS = new Set(Object.keys(FX));
export const RPG_PROPS = { hand: [...Object.keys(HAND), 'bow'], torso: Object.keys(TORSO), fx: Object.keys(FX) };
