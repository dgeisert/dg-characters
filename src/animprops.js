// Rum, Smoke & Lead — props for the animation library (anims.js): the things people hold, sit on, lean on
// and set fire to. The weapons are the game's own models (configureProps({ weaponGeometry })); the rest are MB-built, vertex-coloured, palette colours (palette.js), like every other model.
//
// Three kinds, by how a clip attaches them (see the `props` field of a clip):
//   hand   — held: built in the "aim frame": origin at the palm, +z the way the hand points (along the arm), +y up
//            when the arm is held out straight in front. A pistol is built pointing +z with its grip hanging down −y.
//   torso  — worn or hugged: built in the torso's frame (origin at the waist, +z out of the chest): a guitar, a tray,
//            a crate on the shoulder, a basket on the head.
//   set    — furniture and scenery in the person's own frame (origin on the ground between the feet, +z forward): a
//            chair, the domino table, the bar, a wall to lean on. The game will usually supply its own; the gallery
//            draws these so a clip reads on its own.
// Builders return an Object3D; most are one mesh. FX (smoke, muzzle flash, flame) are groups the clip animates.
import * as THREE from './three.js';
import { MB } from './mb.js';
import { PAL } from './palette.js';
import { lowerSeat, SEAT_Y } from './seats.js';

// What a game plugs in (configureProps): its palette (recolours the props), and weaponGeometry(id) → BufferGeometry
// for the held weapons named by id below (pistol → 'm1911'…; Rum, Smoke & Lead: src/art/arms.js armGeometry).
// Without one, weapons are a plain dark stand-in block so clips still read.
let weaponGeometry = null;
export function configureProps({ palette, weaponGeometry: wg } = {}) {
  if (palette) Object.assign(PAL, palette);
  if (wg) { weaponGeometry = wg; for (const k of [...geos.keys()]) if (k.startsWith('a_')) geos.delete(k); }
}
const standIn = (id) => { const m = new MB(); m.boxc(0.035, 0.09, id === 'rifle' || id === 'thompson' ? 0.8 : 0.22, GUN, 0, 0.01, 0.08); return m.geo(); };
const armGeometry = (id) => (weaponGeometry ? weaponGeometry(id) : standIn(id));

const GUN = '#4a3226', GUN2 = '#5e4636', WOOD = '#8a5a34', WOOD2 = '#6a4630', BRASS = '#d8a83a', PAPER = '#f4ead2';
const geos = new Map();
// the sets people sit on: their seat tops at every seat's height (seats.js)
const SEAT_SPOTS = { s_chair: [[0, -0.06]], s_lowstool: [[0, -0.05]], s_bench: [[0, 0.1], [0.4, -0.02]] };
const cached = (k, fn) => { if (!geos.has(k)) { const m = new MB(); fn(m); let g = m.geo(); if (SEAT_SPOTS[k]) g = lowerSeat(g, SEAT_Y, SEAT_SPOTS[k]); geos.set(k, g); } return geos.get(k); };
const mesh = (k, fn) => (mat) => { const me = new THREE.Mesh(cached(k, fn), mat); me.castShadow = true; return me; };
const RX = Math.PI / 2;

// ------------------------------------------------------------------ held
// the weapons among them are the arsenal's sculpted models (src/art/arms.js), named by id
const HAND = {
  pistol: 'm1911',
  revolver: 'm10',
  tommy: 'thompson',
  rifle: 'rifle',
  knife: 'knife',
  machete: 'machete',
  cigar: (m) => { m.boxc(0.02, 0.02, 0.13, '#6a4630', 0.0, 0.02, 0.05); m.boxc(0.022, 0.022, 0.012, '#c8a050', 0, 0.02, 0.02); m.boxc(0.022, 0.022, 0.014, '#e8603a', 0, 0.02, 0.118); },
  glass: (m) => { m.cylc(0.034, 0.03, 0.11, '#d8ece6', 0, 0.05, 0.035, 8); m.cylc(0.03, 0.03, 0.012, PAL.palmLight, 0, 0.1, 0.035, 8); m.boxc(0.006, 0.07, 0.006, PAL.palmDark, 0.015, 0.12, 0.04); },
  bottle: (m) => { m.cylc(0.04, 0.04, 0.2, '#9a4a26', 0, 0.06, 0.04, 8); m.cylc(0.015, 0.035, 0.06, '#9a4a26', 0, 0.19, 0.04, 8); m.cylc(0.041, 0.041, 0.08, PAPER, 0, 0.06, 0.04, 8); m.cylc(0.017, 0.017, 0.03, PAL.cherry, 0, 0.235, 0.04, 6); },
  molotov: 'molotov',
  shaker: (m) => { m.cylc(0.036, 0.03, 0.16, PAL.chrome, 0, 0.05, 0.035, 10); m.cylc(0.03, 0.036, 0.06, '#c8c4bc', 0, 0.16, 0.035, 10); },
  rag: (m) => { m.boxc(0.13, 0.025, 0.11, PAPER, 0, -0.02, 0.03); },
  broom: (m) => { m.cylc(0.015, 0.015, 1.25, WOOD, 0, 0, 0.5, 6, RX, 0, 0); m.boxc(0.3, 0.05, 0.06, WOOD2, 0, 0, 1.13); for (let i = 0; i < 7; i++) m.boxc(0.035, 0.03, 0.14, '#d9b860', -0.13 + i * 0.043, 0, 1.22); },
  rod: (m) => { m.cylc(0.018, 0.018, 0.35, '#3a2418', 0, 0, 0.0, 6, RX, 0, 0); m.cylc(0.012, 0.006, 2.4, WOOD, 0, 0, 1.35, 5, RX, 0, 0); m.cylc(0.035, 0.035, 0.03, PAL.chrome, 0.035, 0, 0.05, 8, 0, 0, RX); },
  // the ribs overlap like a real abanico's: each one a step proud of the last, never coplanar (they used to z-fight)
  fan: (m) => { for (let i = 0; i < 9; i++) { const a = -1.1 + i * 0.275; m.boxc(0.0015, 0.2, 0.045, i % 2 ? PAL.cherry : PAL.butter, (i - 4) * 0.0018, 0.1 * Math.cos(a), 0.1 * Math.sin(a), a, 0, 0); } },
  cone: (m) => { m.add(new THREE.ConeGeometry(0.04, 0.14, 7), PAPER, 0, -0.01, 0.04, Math.PI, 0, 0); m.blob(0.035, '#c8946a', 0, 0.06, 0.04, 1, 0.5, 1); },
  domino: (m) => { m.boxc(0.026, 0.05, 0.012, PAPER, 0, 0.02, 0.04); m.boxc(0.028, 0.004, 0.014, PAL.ink, 0, 0.02, 0.04); },
  card: (m) => { m.boxc(0.06, 0.004, 0.09, PAPER, 0, 0.012, 0.04); m.boxc(0.02, 0.005, 0.02, PAL.cherry, 0, 0.013, 0.04); },
  deck: (m) => { m.boxc(0.065, 0.03, 0.095, PAPER, 0, 0.0, 0.04); m.boxc(0.067, 0.008, 0.097, PAL.cherry, 0, 0.012, 0.04); },
  dice: (m) => { m.boxc(0.03, 0.03, 0.03, PAPER, -0.018, 0.0, 0.035, 0.3, 0.2, 0); m.boxc(0.03, 0.03, 0.03, PAPER, 0.02, 0.005, 0.04, 0, 0.6, 0.4); },
  die: (m) => { m.boxc(0.032, 0.032, 0.032, PAPER, 0, 0, 0); for (const [x, y, z] of [[0, 0, 0.017], [0.017, 0, 0], [0, 0.017, 0]]) m.boxc(x ? 0.004 : 0.008, y ? 0.004 : 0.008, z ? 0.004 : 0.008, PAL.cherry, x, y, z); },
  cash: (m) => { m.boxc(0.07, 0.03, 0.15, '#a8c8a0', 0, 0.0, 0.04); m.boxc(0.072, 0.032, 0.02, PAL.cream, 0, 0, 0.04); },
  handset: (m) => { m.boxc(0.04, 0.035, 0.2, PAL.ink, 0, 0.02, 0.04); m.boxc(0.05, 0.05, 0.05, PAL.ink, 0, 0.0, -0.05); m.boxc(0.05, 0.05, 0.05, PAL.ink, 0, 0.0, 0.13); },
  wrench: (m) => { m.boxc(0.02, 0.012, 0.22, PAL.chrome, 0, 0, 0.06); m.boxc(0.05, 0.014, 0.05, PAL.chrome, 0, 0, 0.18); },
  hammer: (m) => { m.boxc(0.025, 0.025, 0.3, WOOD, 0, 0, 0.1); m.boxc(0.04, 0.12, 0.04, GUN, 0, 0.0, 0.24); },
  bat: 'bat',
  ball: (m) => { m.blob(0.037, PAL.surf, 0, 0.0, 0.04, 1, 1, 1, 1); },
  maraca: (m) => { m.cylc(0.012, 0.014, 0.12, WOOD, 0, 0, 0.05, 6, RX, 0, 0); m.blob(0.05, PAL.coral, 0, 0, 0.15, 1, 1, 1.15, 1); m.cylc(0.052, 0.052, 0.015, PAL.butter, 0, 0, 0.15, 10, RX, 0, 0); },
  suitcase: (m) => { m.boxc(0.12, 0.46, 0.34, PAL.rust, 0, 0, 0.22); m.boxc(0.13, 0.03, 0.35, '#7a3a22', 0, 0.16, 0.22); m.boxc(0.13, 0.03, 0.35, '#7a3a22', 0, -0.16, 0.22); m.boxc(0.03, 0.1, 0.04, WOOD2, 0, 0, 0.03); },
  lighter: (m) => { m.boxc(0.025, 0.045, 0.015, PAL.chrome, 0, 0.02, 0.03); },
  newspaper_folded: (m) => { m.boxc(0.02, 0.24, 0.16, PAPER, 0, 0.04, 0.06); for (let i = 0; i < 5; i++) m.boxc(0.022, 0.006, 0.12, PAL.inkSoft, 0, -0.04 + i * 0.03, 0.06); },
};

// How each held thing is held (Poser.use): the hand's shape (bodies.js HAND_POSES), the point of the prop (its own
// frame) that sits in the hand where that shape closes (HAND_GRIP), and a turn about that point to lay the handle in
// the fingers. A handle runs across the palm and the tool comes out of the thumb side of the fist, as a real hand
// holds a hammer, a knife or a machete; guns keep their grip straight down through the fingers and the barrel along
// the forearm. A clip's own off / rot on the prop still apply, on top, about the same point.
const ACROSS = [-(Math.PI / 2 - 0.32), 0, 0]; // a handle built along +z, laid across the palm with the blade out of the thumb side
export const HOLD = {
  pistol: { pose: 'grip', at: [0, -0.04, -0.012] }, revolver: { pose: 'grip', at: [0, -0.04, -0.018] },
  tommy: { pose: 'grip', at: [0, -0.035, -0.004] }, rifle: { pose: 'grip', at: [0, 0.03, -0.1] },
  knife: { pose: 'grip', at: [0, 0, -0.005], turn: ACROSS }, machete: { pose: 'grip', at: [0, 0, -0.01], turn: ACROSS },
  hammer: { pose: 'grip', at: [0, 0, -0.01], turn: ACROSS }, wrench: { pose: 'grip', at: [0, 0, 0.0], turn: ACROSS },
  maraca: { pose: 'grip', at: [0, 0, 0.02], turn: ACROSS }, bat: { pose: 'grip', at: [0, 0, 0.02], turn: ACROSS },
  handset: { pose: 'grip', at: [0, 0.02, 0.04], turn: ACROSS }, lighter: { pose: 'fist', at: [0, 0.015, 0.03] },
  broom: { pose: 'grip', at: [0, 0, 0] }, rod: { pose: 'grip', at: [0, 0, 0] },
  cigar: { pose: 'vee', at: [0, 0.02, 0.03], turn: (k) => [0, k * Math.PI / 2, 0] }, // between two fingers, through the hand: the lit end out of the back
  glass: { pose: 'cup', at: [0, 0.045, 0.035] }, bottle: { pose: 'cup', at: [0, 0.05, 0.04] }, molotov: { pose: 'cup', at: [0, 0.05, 0.04] },
  shaker: { pose: 'cup', at: [0, 0.06, 0.035] }, cone: { pose: 'cup', at: [0, 0.02, 0.04] },
  rag: { pose: 'claw', at: [0, -0.02, 0.03] }, ball: { pose: 'claw', at: [0, 0, 0.04] }, deck: { pose: 'claw', at: [0, 0, 0.04] },
  dice: { pose: 'fist', at: [0, 0, 0.04] }, die: { pose: 'fist', at: [0, 0, 0] },
  domino: { pose: 'pinch', at: [0, 0.02, 0.03] }, card: { pose: 'pinch', at: [0, 0.012, 0.03] }, cash: { pose: 'pinch', at: [0, 0, 0.03] },
  fan: { pose: 'pinch', at: [0, 0, 0] }, suitcase: { pose: 'grip', at: [0, 0, 0.03] }, newspaper_folded: { pose: 'grip', at: [0, -0.02, 0.06] },
};
export const holdOf = (id) => HOLD[baseId(id)] || null;

// ------------------------------------------------------------------ worn / hugged (torso frame)
const TORSO = {
  newspaper: (m) => { m.boxc(0.46, 0.32, 0.008, PAPER, 0, 0, 0); for (const z of [-0.006, 0.006]) { m.boxc(0.4, 0.05, 0.004, PAL.ink, 0, 0.11, z); for (let i = 0; i < 7; i++) m.boxc(0.17, 0.01, 0.004, PAL.inkSoft, i < 4 ? -0.1 : 0.1, 0.05 - (i % 4) * 0.04, z); } m.boxc(0.004, 0.32, 0.012, '#e0d4b8', 0, 0, 0); },
  guitar: (m) => { // a Cuban tres-ish guitar: neck along +x, the face along +z
    m.cylc(0.17, 0.17, 0.09, '#d9a25a', 0, 0, 0, 14, RX, 0, 0); m.cylc(0.135, 0.135, 0.09, '#d9a25a', 0.17, 0, 0, 14, RX, 0, 0);
    m.cylc(0.172, 0.172, 0.07, '#8a4a2a', 0, 0, -0.004, 14, RX, 0, 0); m.cylc(0.05, 0.05, 0.012, PAL.ink, 0.12, 0, 0.044, 10, RX, 0, 0);
    m.boxc(0.05, 0.04, 0.012, WOOD2, -0.08, 0, 0.046);
    m.boxc(0.48, 0.05, 0.03, WOOD2, 0.52, 0, 0.01); m.boxc(0.1, 0.07, 0.03, '#8a4a2a', 0.8, 0, 0.0);
    for (const y of [-0.012, 0.004, 0.018]) m.boxc(0.62, 0.003, 0.004, PAL.cream, 0.4, y, 0.05);
  },
  trumpet: (m) => { // mouthpiece at the origin, pointing +z
    m.cylc(0.012, 0.012, 0.3, BRASS, 0, 0, 0.15, 6, RX, 0, 0); m.cylc(0.012, 0.012, 0.22, BRASS, 0, -0.06, 0.18, 6, RX, 0, 0);
    m.add(new THREE.CylinderGeometry(0.075, 0.015, 0.16, 10), BRASS, 0, 0, 0.36, RX, 0, 0);
    m.boxc(0.04, 0.07, 0.07, '#e8c25a', 0, -0.03, 0.16); for (let i = 0; i < 3; i++) m.cylc(0.008, 0.008, 0.04, PAL.chrome, 0, 0.025, 0.14 + i * 0.022, 5);
  },
  camera: (m) => { m.boxc(0.15, 0.09, 0.07, PAL.ink, 0, 0, 0); m.boxc(0.15, 0.03, 0.072, PAL.chrome, 0, 0.03, 0); m.cylc(0.03, 0.035, 0.06, PAL.inkSoft, 0, 0, 0.06, 10, RX, 0, 0); m.cylc(0.024, 0.024, 0.01, '#5f9fb0', 0, 0, 0.092, 10, RX, 0, 0); },
  tray: (m) => { m.cylc(0.22, 0.22, 0.015, PAL.chrome, 0, 0, 0, 14); for (const [x, z, c] of [[-0.08, 0.04, PAL.palmLight], [0.07, -0.05, PAL.coral], [0.06, 0.08, PAL.lemon]]) { m.cylc(0.032, 0.028, 0.1, '#d8ece6', x, 0.058, z, 8); m.cylc(0.028, 0.028, 0.012, c, x, 0.1, z, 8); } },
  crate: (m) => { m.boxc(0.46, 0.3, 0.32, WOOD, 0, 0, 0); for (const y of [-0.08, 0.08]) m.boxc(0.47, 0.06, 0.33, '#a07040', 0, y, 0); for (let i = 0; i < 6; i++) m.blob(0.055, i % 2 ? PAL.apricot : PAL.lemon, -0.15 + i * 0.06, 0.18, (i % 3 - 1) * 0.08); },
  basket: (m) => { m.cylc(0.26, 0.2, 0.12, '#d9b860', 0, 0.06, 0, 12); m.cylc(0.265, 0.265, 0.025, '#b8963e', 0, 0.12, 0, 12); for (let i = 0; i < 7; i++) { const a = i * 0.9; m.blob(0.07, [PAL.lemon, PAL.apricot, PAL.palmLight, PAL.coral][i % 4], Math.cos(a) * 0.12, 0.15 + (i % 2) * 0.04, Math.sin(a) * 0.12); } m.blob(0.07, PAL.lemon, 0, 0.21, 0, 1.6, 0.6, 0.7); },
  sack: (m) => { m.blob(0.2, '#c9b48a', 0, 0, 0, 1.5, 0.7, 0.9, 1); m.boxc(0.05, 0.08, 0.05, '#a8925e', 0.3, 0, 0); },
  peanut_can: (m) => { m.cylc(0.1, 0.1, 0.2, '#c9c0a8', 0, 0, 0, 10); m.cylc(0.102, 0.102, 0.04, PAL.cherry, 0, 0.04, 0, 10); m.cylc(0.09, 0.09, 0.02, '#8a6a44', 0, 0.105, 0, 10); for (let i = 0; i < 5; i++) m.add(new THREE.ConeGeometry(0.025, 0.08, 6), PAPER, -0.05 + i * 0.025, 0.14, (i % 2) * 0.03, Math.PI, 0, 0); m.boxc(0.02, 0.5, 0.02, '#8a6a44', 0.1, 0.3, -0.05, 0, 0, 0.35); },
  holster: 'holster',
};

// ------------------------------------------------------------------ set dressing (person frame, on the ground)
const SET = {
  chair: (m) => { const c = WOOD, d = WOOD2; m.boxc(0.46, 0.05, 0.44, c, 0, 0.45, -0.06); for (const [x, z] of [[-0.2, 0.13], [0.2, 0.13], [-0.2, -0.25], [0.2, -0.25]]) m.boxc(0.04, 0.45, 0.04, d, x, 0.225, z); for (const x of [-0.2, 0.2]) m.boxc(0.04, 0.5, 0.04, d, x, 0.72, -0.26); m.boxc(0.44, 0.16, 0.03, c, 0, 0.88, -0.26); m.boxc(0.44, 0.06, 0.03, c, 0, 0.65, -0.26); },
  stool: (m) => { m.cylc(0.2, 0.2, 0.05, '#c8323a', 0, 0.62, -0.04, 12); m.cylc(0.03, 0.04, 0.6, PAL.chrome, 0, 0.3, -0.04, 6); m.cylc(0.18, 0.2, 0.03, PAL.chrome, 0, 0.015, -0.04, 10); m.cylc(0.15, 0.15, 0.02, PAL.chrome, 0, 0.25, -0.04, 10); },
  lowstool: (m) => { m.cylc(0.17, 0.17, 0.05, WOOD, 0, 0.45, -0.05, 10); for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; m.boxc(0.035, 0.45, 0.035, WOOD2, Math.cos(a) * 0.12, 0.225, -0.05 + Math.sin(a) * 0.12); } },
  bench: (m) => { // a Prado bench: stone ends, slatted seat and back
    for (const x of [-0.75, 0.75]) { m.boxc(0.1, 0.45, 0.5, PAL.cream, x, 0.225, -0.08); m.boxc(0.1, 0.38, 0.08, PAL.cream, x, 0.75, -0.32); }
    for (let i = 0; i < 4; i++) m.boxc(1.5, 0.035, 0.1, '#3f8f74', 0, 0.455, 0.1 - i * 0.12);
    for (let i = 0; i < 3; i++) m.boxc(1.5, 0.08, 0.03, '#3f8f74', 0, 0.62 + i * 0.12, -0.33);
  },
  table: (m) => { m.boxc(0.8, 0.04, 0.8, '#a07040', 0, 0.74, 0.5); m.boxc(0.82, 0.06, 0.82, WOOD2, 0, 0.7, 0.5); for (const [x, z] of [[-0.35, 0.15], [0.35, 0.15], [-0.35, 0.85], [0.35, 0.85]]) m.boxc(0.05, 0.7, 0.05, WOOD2, x, 0.35, z); },
  dominoes: (m) => { // a game in progress on the table top (table at y 0.76)
    const tile = (x, z, ry) => { m.boxc(0.026, 0.012, 0.052, PAPER, x, 0.768, z, 0, ry, 0); m.boxc(0.027, 0.013, 0.004, PAL.ink, x, 0.768, z, 0, ry, 0); };
    for (let i = 0; i < 7; i++) tile(-0.18 + i * 0.054, 0.55 + (i % 2) * 0.012, Math.PI / 2);
    tile(0.2, 0.62, 0); tile(0.2, 0.68, 0); tile(-0.22, 0.48, 0);
    for (let i = 0; i < 5; i++) m.boxc(0.026, 0.05, 0.012, PAPER, -0.1 + i * 0.03, 0.79, 0.24); // own hand, stood on edge
  },
  tobacco: (m) => { for (let i = 0; i < 6; i++) m.boxc(0.18, 0.006, 0.1, i % 2 ? '#8a5a2a' : '#a8743a', -0.25 + (i % 3) * 0.04, 0.765 + i * 0.006, 0.55 + (i % 2) * 0.03, 0, i * 0.4, 0); for (let i = 0; i < 4; i++) m.cylc(0.014, 0.014, 0.15, '#6a4630', 0.22, 0.775, 0.45 + i * 0.03, 6, 0, 0, RX); m.boxc(0.1, 0.006, 0.04, PAL.chrome, -0.02, 0.765, 0.4); },
  bar: (m) => { m.boxc(2.4, 1.02, 0.5, '#6a3a24', 0, 0.51, 0.62); m.boxc(2.44, 0.05, 0.6, PAL.cream, 0, 1.045, 0.6); m.boxc(2.42, 0.06, 0.05, PAL.ochre, 0, 0.12, 0.36); for (let i = 0; i < 5; i++) m.boxc(0.04, 0.8, 0.02, '#8a4a2a', -1 + i * 0.5, 0.5, 0.365); },
  bar_glass: (m) => { m.cylc(0.035, 0.03, 0.11, '#d8ece6', -0.06, 1.125, 0.45, 8); m.cylc(0.03, 0.03, 0.012, PAL.palmLight, -0.06, 1.17, 0.45, 8); },
  cardtable: (m) => { m.cylc(0.75, 0.75, 0.05, '#3f8f74', 0, 0.76, 0.9, 20); m.cylc(0.78, 0.78, 0.06, WOOD2, 0, 0.73, 0.9, 20); m.cylc(0.1, 0.18, 0.72, WOOD2, 0, 0.36, 0.9, 8); for (let i = 0; i < 5; i++) m.cylc(0.03, 0.03, 0.04 + i * 0.012, [PAL.cherry, PAL.cream, PAL.navy][i % 3], 0.3, 0.8, 0.7 + i * 0.05, 8); },
  wall: (m) => { m.boxc(3, 2.8, 0.25, PAL.salmon, 0, 1.4, -0.42); m.boxc(3.02, 0.3, 0.28, PAL.trim, 0, 0.15, -0.42); m.boxc(0.9, 1.6, 0.04, '#3f8f74', 1.0, 1.2, -0.29); for (let i = 0; i < 6; i++) m.boxc(0.82, 0.03, 0.05, '#2f7460', 1.0, 0.55 + i * 0.22, -0.27); },
  shoebox: (m) => { m.boxc(0.36, 0.28, 0.26, WOOD, 0, 0.14, 0.45); m.boxc(0.12, 0.06, 0.26, '#a07040', 0, 0.31, 0.45); m.boxc(0.1, 0.04, 0.05, PAL.ink, 0.1, 0.3, 0.38); m.boxc(0.08, 0.04, 0.05, PAL.cherry, -0.1, 0.3, 0.38); },
  cane: (m) => { for (let i = 0; i < 9; i++) { const x = -0.6 + i * 0.15, z = 0.7 + (i % 3) * 0.12, h = 1.7 + (i % 4) * 0.2; m.cylc(0.025, 0.03, h, i % 2 ? PAL.palmLight : '#b0b060', x, h / 2, z, 6); m.boxc(0.05, 0.5, 0.012, PAL.palm, x + 0.06, h - 0.1, z, 0, 0.5, -0.5); m.boxc(0.05, 0.5, 0.012, PAL.palmDark, x - 0.06, h - 0.2, z, 0, -0.4, 0.6); } for (let i = 0; i < 4; i++) m.cylc(0.025, 0.025, 1.2, '#b0b060', -0.2 + i * 0.12, 0.03, 0.2 + i * 0.05, 6, 0, 0.3, RX); },
  cover: (m) => { m.boxc(1.3, 0.85, 0.55, WOOD, 0, 0.425, 0.65); for (const y of [0.2, 0.62]) m.boxc(1.32, 0.08, 0.57, '#a07040', 0, y, 0.65); m.boxc(0.6, 0.05, 0.5, PAL.ink, 0.15, 0.875, 0.65); m.boxc(1.0, 0.12, 0.56, PAL.inkSoft, 0, 0.45, 0.65); m.boxc(0.5, 0.4, 0.5, '#a07040', 0.6, 0.2, 0.15); },
  desk: (m) => { m.boxc(1.1, 0.05, 0.6, '#8a5a34', 0, 0.74, 0.45); m.boxc(0.35, 0.7, 0.56, WOOD2, -0.35, 0.36, 0.45); m.boxc(0.05, 0.7, 0.56, WOOD2, 0.5, 0.36, 0.45); m.boxc(0.36, 0.1, 0.3, GUN2, 0, 0.82, 0.42); m.boxc(0.4, 0.06, 0.06, GUN, 0, 0.9, 0.52); m.boxc(0.22, 0.18, 0.006, PAPER, 0, 0.98, 0.55, -0.2, 0, 0); m.cylc(0.025, 0.025, 0.42, PAL.ink, 0, 0.92, 0.55, 8, 0, 0, RX); },
  mic: (m) => { m.cylc(0.14, 0.16, 0.03, PAL.chrome, 0, 0.015, 0.45, 10); m.cylc(0.012, 0.012, 1.45, PAL.chrome, 0, 0.74, 0.45, 6); m.boxc(0.07, 0.11, 0.05, PAL.chrome, 0, 1.52, 0.42); for (let i = 0; i < 4; i++) m.boxc(0.072, 0.008, 0.052, PAL.inkSoft, 0, 1.48 + i * 0.025, 0.42); },
  conga: (m) => { m.cylc(0.15, 0.13, 0.8, PAL.rust, 0, 0.4, 0.38, 12); m.cylc(0.16, 0.16, 0.03, PAL.cream, 0, 0.8, 0.38, 12); for (const y of [0.25, 0.55]) m.cylc(0.16, 0.16, 0.025, PAL.chrome, 0, y, 0.38, 12); },
  bongos: (m) => { m.cylc(0.1, 0.08, 0.16, PAL.ochre, 0.1, 0.6, 0.28, 10); m.cylc(0.08, 0.065, 0.15, PAL.ochre, -0.1, 0.6, 0.28, 10); m.boxc(0.08, 0.05, 0.05, WOOD2, 0, 0.62, 0.28); m.cylc(0.102, 0.102, 0.012, PAL.cream, 0.1, 0.685, 0.28, 10); m.cylc(0.082, 0.082, 0.012, PAL.cream, -0.1, 0.68, 0.28, 10); },
  door: (m) => { m.boxc(1.4, 2.6, 0.2, PAL.mint, 0, 1.3, 0.62); m.boxc(1.0, 2.2, 0.05, '#3f8f74', 0, 1.1, 0.5); m.boxc(0.06, 0.1, 0.04, PAL.ochre, -0.32, 1.0, 0.47); m.boxc(1.1, 0.12, 0.08, PAL.trim, 0, 2.27, 0.5); },
  line: (m) => { for (const x of [-1.1, 1.1]) m.cylc(0.03, 0.03, 2.1, WOOD2, x, 1.05, 0.25, 6); m.cylc(0.006, 0.006, 2.2, PAL.cream, 0, 1.92, 0.25, 4, 0, 0, RX); m.boxc(0.4, 0.55, 0.01, PAL.sky, -0.6, 1.64, 0.25); m.boxc(0.35, 0.3, 0.01, PAL.rose, 0.55, 1.76, 0.25); m.cylc(0.25, 0.2, 0.22, '#d9b860', 0.3, 0.11, 0.4, 10); m.boxc(0.3, 0.06, 0.25, PAL.butter, 0.3, 0.22, 0.4); },
  traffic: (m) => { m.cylc(0.42, 0.45, 0.22, PAL.cream, 0, 0.11, 0, 12); for (let i = 0; i < 6; i++) m.boxc(0.12, 0.23, 0.05, PAL.cherry, Math.cos(i) * 0.43, 0.11, Math.sin(i) * 0.43, 0, -i, 0); },
};
// the gallery (or the game) can add builders here: vehicles (src/vehicles.js) are registered by dev/anims.html
const EXTRA = {};
export function registerProp(id, build) { EXTRA[id] = build; }
// whole families of props, as the ones above (src/rpg/props.js: swords, shields, bows, staves, spell effects):
// hand / torso / set — id → (m: MB) => void, built once and cached like the rest; fx — id → (mat) => Object3D;
// hold — id → how the hand holds it (HOLD). Registered after a Poser has built one, an id keeps the one it built.
export function registerProps({ hand, torso, set, fx, hold } = {}) {
  if (hand) Object.assign(HAND, hand); if (torso) Object.assign(TORSO, torso); if (set) Object.assign(SET, set);
  if (fx) Object.assign(FX, fx); if (hold) Object.assign(HOLD, hold);
}

// ------------------------------------------------------------------ FX (groups the clips animate: see Poser.smoke / Poser.flash)
function smokeFx(mat) {
  const g = new THREE.Group(); const geo = cached('fx_puff', (m) => m.blob(0.05, PAL.cloud, 0, 0, 0, 1, 1, 1, 1));
  for (let i = 0; i < 5; i++) { const me = new THREE.Mesh(geo, mat); g.add(me); }
  return g;
}
function flashFx(mat) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(cached('fx_flash', (m) => { m.blob(0.06, PAL.sun, 0, 0, 0.04, 1, 1, 1.6); for (let i = 0; i < 4; i++) m.boxc(0.02, 0.16, 0.02, PAL.lemon, 0, 0, 0.06, RX, 0, i * Math.PI / 4); m.blob(0.035, '#fff6d8', 0, 0, 0.02); }), mat));
  return g;
}
function flameFx(mat) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(cached('fx_flame', (m) => { m.blob(0.035, PAL.coral, 0, 0.03, 0, 1, 1.8, 1); m.blob(0.022, PAL.lemon, 0, 0.025, 0.006, 1, 1.6, 1); }), mat));
  return g;
}
const FX = { smoke: smokeFx, flash: flashFx, flame: flameFx };

// kind of a prop id: 'hand' | 'torso' | 'set' | 'fx' | 'extra'
export function propKind(id) { const b = baseId(id); return HAND[b] ? 'hand' : TORSO[b] ? 'torso' : SET[b] ? 'set' : FX[b] ? 'fx' : EXTRA[b] ? 'extra' : null; }
// ids may carry a suffix after '#' so a clip can use two of a thing (maraca#L, maraca#R)
export const baseId = (id) => id.split('#')[0];
const armed = (b, id, mat) => { if (!geos.has('a_' + b)) geos.set('a_' + b, armGeometry(id)); const me = new THREE.Mesh(geos.get('a_' + b), mat); me.castShadow = true; return me; };
export function buildProp(id, mat) {
  const b = baseId(id);
  if (typeof HAND[b] === 'string') return armed(b, HAND[b], mat);
  if (HAND[b]) return mesh('h_' + b, HAND[b])(mat);
  if (typeof TORSO[b] === 'string') return armed(b, TORSO[b], mat);
  if (TORSO[b]) return mesh('t_' + b, TORSO[b])(mat);
  if (SET[b]) { const me = mesh('s_' + b, SET[b])(mat); me.receiveShadow = true; return me; }
  if (FX[b]) return FX[b](mat);
  if (EXTRA[b]) return EXTRA[b](mat);
  return null;
}
export const PROP_IDS = { get hand() { return Object.keys(HAND); }, get torso() { return Object.keys(TORSO); }, get set() { return Object.keys(SET); }, get fx() { return Object.keys(FX); } };
