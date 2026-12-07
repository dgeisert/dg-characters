// Melee: swords and shields, two-handed blades, axes, maces and hammers, daggers, spears.
// Every blow is keyed the way armpose.js keys the game's (guard → anticipation → the top of the wind-up, held a beat →
// the smear, out on an arc → impact, passed straight through → follow-through well past → settle → guard), as tracks
// through the same beats: the hand (r), the weapon's line (d: pommel → point), the body (b: [ry turn left, rx lean in,
// dy squash, z shift in]), the front foot (f: [step forward, lift]) and the other hand (l). The body leads the hand
// by a hair, the blade's line drags behind it and whips through (strike(), below). Each family's one-shots start and
// end on its idle's guard, so idle → blow → idle chains with nothing to blend across.
import * as THREE from '../three.js';
import { defineClip, key, ease, win, sm, osc, cosc, pos, mag, peck, lerp, clamp, arc, L, R, wield, wield2, wieldPole, stance, shieldAt, dirOf, keyDir, nrm, add, CAM_FIGHT, CAM_WIDE, UP, DN, FW, PI, TAU } from './kit.js';

const LEAD = 0.025, LAG = 0.02;
const SWP = [0.4, -1, -0.3]; // the sword arm's elbow: down and a little out (where a cut keeps it, and never flips it)
const LEAP_P = [0.6, -0.6, -0.4];
const BSP = [1, -0.3, -0.3]; // (the backstab: the elbow up and out, over the plunge)
const P2R = [0.6, -0.6, -0.4], P2L = [0.5, -1, 0.3]; // (both hands on a haft: the elbows out and down, the left one a little forward)
const P2L_SWEEP = [0.5, -1, 0]; // (the flat sweep: straight down and out — wrapped round to the left at its end, with the hilt in the left fist where it really lies, a left elbow forward of that swings round the arm)
const c01 = (x) => Math.max(0, Math.min(1, x));
const tr = (u, t, v) => key(u, t.map((x, i) => [x, v[i]]));
// a blow: K = { t: beats (u), r, d, b, f?, l?, lf? (the shield's facing), ld? (a left weapon's line) } — each a list
// as long as t. o: { two (both hands on the haft), gap, shield (the left hand holds one), st (more stance), pR, pL (poles) }
function strike(A, u, K, o = {}) {
  const T = K.t, b = tr(c01(u + LEAD), T, K.b), f = K.f ? tr(c01(u + LEAD), T, K.f) : [0, 0];
  stance(A, { ry: b[0], rx: b[1], dy: b[2], z: b[3], stepL: f[0], lift: f[1], ...(o.st || {}) });
  const r = tr(u, T, K.r), d = nrm(tr(c01(u - LAG), T, K.d)), pR = { pole: o.pR || (o.two ? undefined : SWP) };
  if (o.two) wield2(A, r, d, o.gap ?? 0.16, pR, o.pL ? { pole: o.pL } : undefined); else wield(A, R, r, d, pR);
  if (K.l) {
    const l = tr(u, T, K.l);
    if (o.shield) shieldAt(A, l, K.lf ? nrm(tr(u, T, K.lf)) : FW, o.pL ? { pole: o.pL } : undefined);
    else if (K.ld) wield(A, L, l, nrm(tr(c01(u - LAG), T, K.ld)), o.pL ? { pole: o.pL } : undefined);
    else A.hand(L, l, o.pL ? { pole: o.pL } : undefined);
  }
  return { b, r, d };
}

// ================================================================== SWORD & SHIELD
const SNS = [{ id: 'sword', hand: R }, { id: 'kite', hand: L }];
const G = { r: [-0.22, 1.1, 0.34], d: [0.08, 0.8, 0.55], b: [-0.2, 0.1, 0, 0], l: [0.13, 1.18, 0.4], f: [0, 0], lf: [0, 0, 1] };
const NEUT = { face: [[0, 'Focus']] };
// the guard, breathing: the weight easing from foot to foot, the point making small circles
function swordGuard(A, u, k = 1) {
  const br = osc(u, k), sw = osc(u, k, 0.25);
  stance(A, { ry: G.b[0] + 0.03 * sw, rx: G.b[1] + 0.01 * br, dy: 0.008 * br, x: 0.012 * sw });
  wield(A, R, add(G.r, [0.01 * sw, 0.012 * br, 0]), nrm(add(G.d, [0.06 * osc(u, k, 0.1), 0, 0.05 * cosc(u, k, 0.1)])));
  shieldAt(A, add(G.l, [0, 0.01 * br, 0.005 * sw]));
}
defineClip('sword_idle', { name: 'Sword & shield: guard', cat: 'melee', dur: 2.4, role: 'knight', cam: CAM_FIGHT, props: SNS, ...NEUT,
  desc: 'Kite shield up, sword cocked at its edge, point to the eyes, the weight breathing from foot to foot.' }, (A, u) => swordGuard(A, u));

const SLASH = {
  t: [0, 0.12, 0.29, 0.37, 0.44, 0.58, 0.8, 1],
  r: [G.r, [-0.2, 1.06, 0.3], [-0.4, 1.6, 0.0], [-0.34, 1.5, 0.45], [-0.02, 1.2, 0.62], [0.24, 0.9, 0.42], [0.0, 1.02, 0.38], G.r],
  d: [G.d, [0.12, 0.85, 0.45], [-0.3, 0.6, -0.75], [-0.5, 0.8, 0.3], [0.5, 0.0, 0.85], [0.8, -0.55, 0.15], [0.35, 0.3, 0.6], G.d],
  b: [G.b, [-0.15, 0.1, 0, 0], [-0.62, 0.02, 0.01, -0.03], [-0.42, 0.1, 0, 0.02], [0.15, 0.22, -0.04, 0.07], [0.38, 0.26, -0.05, 0.07], [0.05, 0.16, -0.02, 0.03], G.b],
  f: [G.f, [0, 0], [-0.02, 0.035], [0.05, 0.04], [0.11, 0], [0.11, 0], [0.06, 0.03], G.f],
  l: [G.l, G.l, [0.18, 1.16, 0.3], [0.2, 1.14, 0.3], [0.22, 1.1, 0.26], [0.22, 1.08, 0.24], [0.17, 1.14, 0.34], G.l],
  lf: [G.lf, G.lf, [0.2, 0, 1], [0.2, 0, 1], [0.4, 0, 1], [0.45, 0, 1], [0.2, 0, 1], G.lf],
};
defineClip('sword_slash', { name: 'Sword: slash', cat: 'melee', dur: 1.0, loop: false, role: 'knight', cam: CAM_FIGHT, props: SNS, events: [{ u: 0.43, ev: 'hit' }],
  face: [[0, 'Focus'], [0.3, 'Snarl'], [0.7, 'Focus']], desc: 'Drawn back over the right shoulder, then a forehand cut down across the body from high right to low left.' }, (A, u) => strike(A, u, SLASH, { shield: true }));

const BACKHAND = {
  t: [0, 0.1, 0.3, 0.37, 0.44, 0.58, 0.8, 1],
  r: [G.r, [-0.24, 1.08, 0.3], [0.2, 1.02, 0.28], [0.12, 1.12, 0.52], [-0.22, 1.24, 0.6], [-0.44, 1.3, 0.3], [-0.3, 1.16, 0.34], G.r],
  d: [G.d, [0.05, 0.85, 0.5], [0.75, 0.35, -0.55], [0.6, 0.25, 0.75], [-0.55, 0.12, 0.85], [-0.85, 0.3, -0.2], [-0.25, 0.6, 0.6], G.d],
  b: [G.b, [-0.26, 0.1, 0, 0], [0.38, 0.16, -0.02, -0.02], [0.2, 0.18, -0.02, 0.02], [-0.42, 0.18, -0.04, 0.06], [-0.62, 0.14, -0.04, 0.05], [-0.34, 0.12, -0.01, 0.02], G.b],
  f: [G.f, [0, 0], [-0.02, 0.03], [0.04, 0.035], [0.09, 0], [0.09, 0], [0.05, 0.03], G.f],
  l: [G.l, G.l, [0.24, 1.08, 0.2], [0.24, 1.1, 0.24], [0.18, 1.16, 0.36], [0.16, 1.18, 0.4], [0.15, 1.18, 0.4], G.l],
  lf: [G.lf, G.lf, [0.6, 0, 0.8], [0.5, 0, 0.9], [0.1, 0, 1], G.lf, G.lf, G.lf],
};
defineClip('sword_backhand', { name: 'Sword: backhand', cat: 'melee', dur: 1.0, loop: false, role: 'knight', cam: CAM_FIGHT, props: SNS, events: [{ u: 0.44, ev: 'hit' }],
  face: [[0, 'Focus'], [0.3, 'Snarl'], [0.7, 'Focus']], desc: 'Wound across to the left hip, the shield swung clear, then a rising backhand cut out to the right.' }, (A, u) => strike(A, u, BACKHAND, { shield: true }));

const THRUST = {
  t: [0, 0.12, 0.3, 0.37, 0.43, 0.56, 0.78, 1],
  r: [G.r, [-0.2, 1.08, 0.32], [-0.3, 1.18, 0.02], [-0.24, 1.18, 0.32], [-0.16, 1.2, 0.64], [-0.16, 1.19, 0.61], [-0.2, 1.14, 0.44], G.r],
  d: [G.d, [0.08, 0.7, 0.65], [0.2, 0.3, 0.93], [0.24, 0.22, 0.95], [0.26, 0.2, 0.95], [0.26, 0.2, 0.95], [0.16, 0.45, 0.85], G.d],
  b: [G.b, [-0.18, 0.08, 0.01, -0.01], [-0.42, 0.06, -0.02, -0.06], [-0.3, 0.14, -0.05, 0.02], [-0.1, 0.26, -0.1, 0.13], [-0.1, 0.26, -0.1, 0.13], [-0.16, 0.16, -0.04, 0.05], G.b],
  f: [G.f, [0, 0], [-0.02, 0.02], [0.08, 0.06], [0.2, 0], [0.2, 0], [0.1, 0.04], G.f],
  l: [G.l, G.l, [0.14, 1.2, 0.36], [0.18, 1.18, 0.34], [0.28, 1.12, 0.3], [0.28, 1.12, 0.3], [0.2, 1.16, 0.36], G.l],
  lf: [G.lf, G.lf, G.lf, [0.3, 0, 1], [0.6, 0, 0.8], [0.6, 0, 0.8], [0.3, 0, 1], G.lf],
};
defineClip('sword_thrust', { name: 'Sword: thrust', cat: 'melee', dur: 1.0, loop: false, role: 'knight', cam: CAM_FIGHT, props: SNS, events: [{ u: 0.43, ev: 'hit' }],
  face: [[0, 'Focus'], [0.3, 'Angry'], [0.7, 'Focus']], desc: 'The point drawn back level, then a lunge off the front foot, the blade driven past the shield\'s edge.' }, (A, u) => strike(A, u, THRUST, { shield: true, pR: [0.6, -1, -0.2] }));

// slash → backhand → the overhead finisher, one breath
const COMBO = {
  t: [0, 0.05, 0.14, 0.18, 0.22, 0.29, 0.34, 0.39, 0.46, 0.57, 0.63, 0.68, 0.77, 0.88, 1],
  r: [G.r, [-0.2, 1.06, 0.3], [-0.4, 1.6, 0.0], [-0.34, 1.5, 0.45], [-0.02, 1.2, 0.62], [0.22, 0.98, 0.34], [0.12, 1.12, 0.52], [-0.22, 1.24, 0.6], [-0.36, 1.42, 0.3], [-0.14, 1.82, 0.02], [-0.1, 1.6, 0.48], [-0.03, 1.08, 0.66], [0.0, 0.86, 0.5], [-0.12, 1.0, 0.4], G.r],
  d: [G.d, [0.12, 0.85, 0.45], [-0.3, 0.6, -0.75], [-0.5, 0.8, 0.3], [0.5, 0.0, 0.85], [0.75, 0.3, -0.5], [0.6, 0.25, 0.75], [-0.55, 0.12, 0.85], [-0.6, 0.6, -0.2], [-0.05, 0.4, -0.9], [0.0, 0.8, 0.6], [0.0, -0.35, 0.9], [0.1, -0.85, 0.4], [0.05, 0.4, 0.8], G.d],
  b: [G.b, [-0.15, 0.1, 0, 0], [-0.62, 0.02, 0.01, -0.03], [-0.42, 0.1, 0, 0.02], [0.15, 0.22, -0.04, 0.07], [0.36, 0.18, -0.03, 0.03], [0.2, 0.18, -0.02, 0.03], [-0.42, 0.18, -0.04, 0.07], [-0.4, 0.06, 0, 0.02], [-0.2, -0.12, 0.03, -0.04], [-0.18, 0.08, 0, 0.04], [-0.1, 0.42, -0.12, 0.12], [-0.08, 0.48, -0.14, 0.12], [-0.16, 0.22, -0.05, 0.04], G.b],
  f: [G.f, [0, 0], [-0.02, 0.035], [0.05, 0.04], [0.11, 0], [0.11, 0], [0.11, 0], [0.11, 0], [0.08, 0.03], [0.0, 0.04], [0.12, 0.05], [0.24, 0], [0.24, 0], [0.12, 0.04], G.f],
  l: [G.l, G.l, [0.18, 1.16, 0.3], [0.2, 1.14, 0.3], [0.22, 1.1, 0.26], [0.24, 1.08, 0.22], [0.24, 1.1, 0.24], [0.18, 1.16, 0.36], [0.16, 1.18, 0.38], [0.26, 1.2, 0.26], [0.26, 1.16, 0.26], [0.3, 1.04, 0.22], [0.3, 1.02, 0.22], [0.2, 1.12, 0.34], G.l],
  lf: [G.lf, G.lf, [0.2, 0, 1], [0.2, 0, 1], [0.4, 0, 1], [0.6, 0, 0.8], [0.5, 0, 0.9], [0.1, 0, 1], G.lf, [0.4, 0, 1], [0.4, 0, 1], [0.6, 0, 0.8], [0.6, 0, 0.8], [0.3, 0, 1], G.lf],
};
defineClip('sword_combo', { name: 'Sword: three-cut combo', cat: 'melee', dur: 2.0, loop: false, role: 'knight', cam: CAM_FIGHT, props: SNS,
  events: [{ u: 0.22, ev: 'hit', n: 1 }, { u: 0.39, ev: 'hit', n: 2 }, { u: 0.68, ev: 'hit', n: 3 }],
  face: [[0, 'Focus'], [0.25, 'Snarl'], [1.1, 'Yell'], [1.6, 'Focus']], desc: 'Forehand, backhand, and the sword brought up over the head and down with the whole body behind it.' }, (A, u) => strike(A, u, COMBO, { shield: true }));

// braced behind the shield, the sword cocked over it; it takes two blows
defineClip('shield_block', { name: 'Shield: block', cat: 'melee', dur: 1.6, role: 'knight', cam: CAM_FIGHT, props: SNS, events: [{ u: 0.04, ev: 'block' }, { u: 0.54, ev: 'block' }],
  face: [[0, 'Stern'], [0.06, 'Flinch'], [0.4, 'Stern'], [0.86, 'Flinch'], [1.2, 'Stern']], desc: 'Hunkered behind the kite shield, sword cocked over its rim, rocked back by one blow and then another.' }, (A, u) => {
  const j = key(u, [[0, 0], [0.06, 1], [0.28, 0], [0.5, 0], [0.56, 0.7], [0.78, 0], [1, 0]]), br = osc(u, 1);
  stance(A, { ry: -0.12, rx: 0.2 - 0.08 * j, dy: -0.06 + 0.004 * br - 0.02 * j, z: -0.04 * j, wide: 1.15 });
  shieldAt(A, [0.07, 1.32 + 0.01 * br, 0.44 - 0.07 * j], nrm([0.05, 0.12 + 0.1 * j, 1]));
  wield(A, R, [-0.27, 1.28, 0.2 - 0.04 * j], nrm([0.25, 0.2 + 0.05 * j, 0.95]), { pole: SWP });
});

const BASH = {
  t: [0, 0.14, 0.32, 0.42, 0.56, 0.78, 1],
  r: [G.r, G.r, [-0.28, 1.16, 0.18], [-0.28, 1.18, 0.22], [-0.28, 1.18, 0.24], [-0.24, 1.12, 0.3], G.r],
  d: [G.d, G.d, [0.0, 0.9, 0.4], [0.0, 0.85, 0.5], [0.0, 0.85, 0.5], G.d, G.d],
  b: [G.b, [-0.18, 0.1, 0, 0], [0.22, 0.12, -0.04, -0.06], [-0.32, 0.26, -0.08, 0.14], [-0.34, 0.24, -0.07, 0.14], [-0.24, 0.14, -0.02, 0.05], G.b],
  f: [G.f, [0, 0], [-0.02, 0.03], [0.22, 0], [0.22, 0], [0.1, 0.04], G.f],
  l: [G.l, [0.14, 1.17, 0.36], [0.22, 1.16, 0.2], [0.04, 1.26, 0.7], [0.05, 1.25, 0.66], [0.1, 1.2, 0.48], G.l],
  lf: [G.lf, G.lf, [0.4, 0, 0.9], [-0.1, 0.05, 1], [-0.1, 0.05, 1], G.lf, G.lf],
};
defineClip('shield_bash', { name: 'Shield: bash', cat: 'melee', dur: 1.0, loop: false, role: 'knight', cam: CAM_FIGHT, props: SNS, events: [{ u: 0.42, ev: 'hit' }],
  face: [[0, 'Focus'], [0.3, 'Yell'], [0.62, 'Focus']], desc: 'The left shoulder loaded back, then a step and the whole body behind the shield, slammed forward.' }, (A, u) => strike(A, u, BASH, { shield: true }));

const PARRY = {
  t: [0, 0.1, 0.2, 0.3, 0.42, 0.5, 0.58, 0.72, 0.86, 1],
  r: [G.r, [-0.2, 1.12, 0.34], [-0.16, 1.62, 0.4], [-0.12, 1.6, 0.38], [-0.24, 1.3, 0.22], [-0.16, 1.28, 0.5], [-0.06, 1.28, 0.8], [-0.08, 1.26, 0.74], [-0.18, 1.16, 0.46], G.r],
  d: [G.d, [0.1, 0.85, 0.5], [0.85, 0.4, 0.3], [0.85, 0.32, 0.35], [0.1, 0.1, 1], [0.05, 0.04, 1], [0.04, 0.02, 1], [0.04, 0.02, 1], [0.06, 0.4, 0.85], G.d],
  b: [G.b, G.b, [-0.1, 0.0, 0.02, -0.03], [-0.06, -0.04, 0.01, -0.05], [-0.36, 0.06, -0.03, -0.04], [-0.24, 0.16, -0.06, 0.05], [-0.1, 0.26, -0.1, 0.13], [-0.1, 0.26, -0.1, 0.13], [-0.16, 0.16, -0.04, 0.05], G.b],
  f: [G.f, G.f, [0, 0], [-0.02, 0.0], [-0.02, 0.03], [0.1, 0.05], [0.2, 0], [0.2, 0], [0.1, 0.04], G.f],
  l: [G.l, G.l, [0.16, 1.14, 0.34], [0.18, 1.14, 0.32], [0.18, 1.16, 0.34], [0.22, 1.14, 0.32], [0.28, 1.12, 0.3], [0.28, 1.12, 0.3], [0.2, 1.16, 0.36], G.l],
};
defineClip('parry_riposte', { name: 'Sword: parry & riposte', cat: 'melee', dur: 1.3, loop: false, role: 'knight', cam: CAM_FIGHT, props: SNS, events: [{ u: 0.24, ev: 'parry' }, { u: 0.58, ev: 'hit' }],
  face: [[0, 'Focus'], [0.3, 'Flinch'], [0.5, 'Snarl'], [1.0, 'Focus']], desc: 'The blade snapped up flat over the head to catch a cut, then turned down and driven straight back in on a lunge.' }, (A, u) => strike(A, u, PARRY, { shield: true }));

// the sword in its scabbard on the left hip (torso frame): hung the way a sword hangs, the hilt forward by the belt
// buckle, the tip back behind the left leg (SD: the blade's way down the scabbard); drawn, it comes out along that
// line, up and forward to the right
const SD = nrm([0.34, -0.7, -0.6]), SCAB = [0.16, -0.32, 0.1], SCAB_TOP = add(SCAB, SD, -0.4), HILT = add(SCAB_TOP, SD, -0.08);
const eulerTo = (from, to) => { const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...from), new THREE.Vector3(...to)); const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); return [e.x, e.y, e.z]; };
const SHEATHED = [{ id: 'scabbard', torso: SCAB, rot: eulerTo([0, 1, 0], SD.map((x) => -x)) }, { id: 'sword#sheath', torso: HILT, rot: eulerTo([0, 0, 1], SD) }];
defineClip('sword_draw', { name: 'Sword: draw', cat: 'melee', dur: 1.4, loop: false, role: 'knight', cam: CAM_FIGHT, props: [...SHEATHED, ...SNS], events: [{ u: 0.3, ev: 'grab' }, { u: 0.55, ev: 'draw' }],
  face: [[0, 'Stern'], [0.45, 'Focus']], desc: 'Hand across to the hilt at the left hip, the blade drawn up out of the scabbard in one long pull, and round into the guard.' }, (A, u) => {
  const g = ease(0.55, 1, u);
  stance(A, { ry: lerp(0.05, G.b[0], g) + 0.15 * win(u, 0.12, 0.45, 0.15), rx: lerp(0.04, G.b[1], ease(0.3, 1, u)) + 0.06 * win(u, 0.15, 0.4, 0.15), dy: lerp(0.02, 0, ease(0.2, 0.8, u)), wide: lerp(0.6, 1, ease(0.1, 0.7, u)) });
  const grab = u >= 0.3, o = A.toBody([0, 0, 0]), hilt = A.toBody(HILT), sd = nrm(A.toBody(SD).map((x, i) => x - o[i]));
  A.show('sword#sheath', !grab); A.show('sword', grab);
  // to the hilt (round in front, not through the belly), out of the sheath along its line, then over and round to the guard
  const out = add(hilt, sd, -0.72);
  const path = u < 0.3 ? arc([-0.26, 0.9, 0.06], [-0.12, 1.05, 0.42], hilt, ease(0.04, 0.3, u)) : u < 0.55 ? lerp(hilt, out, ease(0.3, 0.55, u)) : arc(out, [-0.3, 1.5, 0.45], G.r, g);
  const dir = u < 0.55 ? sd : nrm(arc(sd, [-0.5, 0.9, 0.2], G.d, g));
  wield(A, R, path, dir, { pole: [0.4, -1, -0.3] });
  shieldAt(A, lerp([0.28, 0.95, 0.12], G.l, ease(0.35, 0.95, u)), nrm(lerp([0.8, 0, 0.6], G.lf, ease(0.35, 0.95, u))));
});

// sword up, a shout, and the flat banged twice on the shield's rim
defineClip('warcry', { name: 'War cry', cat: 'melee', dur: 2.2, loop: false, role: 'knight', cam: CAM_FIGHT, props: SNS, events: [{ u: 0.3, ev: 'shout' }, { u: 0.6, ev: 'clang' }, { u: 0.72, ev: 'clang' }],
  face: [[0, 'Focus'], [0.35, 'Shout'], [1.2, 'Yell'], [1.75, 'Stern']], desc: 'Sword thrust at the sky and a roar, then the flat of the blade hammered twice on the shield\'s rim.' }, (A, u) => {
  const up = win(u, 0.12, 0.5, 0.14), bang = win(u, 0.52, 0.8, 0.06), b1 = peak(u, 0.6), b2 = peak(u, 0.72), back = ease(0.82, 1, u);
  const k = b1 + b2;
  stance(A, { ry: lerp(G.b[0], 0.15, up) + 0.1 * bang, rx: lerp(G.b[1], -0.16, up) + 0.12 * bang, dy: 0.03 * up - 0.03 * k, wide: 1 + 0.15 * up });
  const rim = [0.04, 1.48, 0.42];
  let r = G.r, d = G.d;
  r = lerp(r, [-0.3, 2.02, 0.18], up); d = nrm(lerp(d, [-0.08, 1, 0.1], up));
  r = lerp(r, add(rim, [-0.18, 0.12 - 0.12 * k, -0.02]), bang); d = nrm(lerp(d, [0.75, 0.35, 0.45], bang));
  wield(A, R, r, d, { pole: SWP });
  const l = lerp(lerp(G.l, [0.42, 1.2, 0.26], up), [0.14, 1.28, 0.42], bang);
  shieldAt(A, lerp(l, G.l, back), nrm(lerp(lerp(G.lf, [0.7, 0.1, 0.7], up), [0.35, 0.1, 1], bang)));
});
function peak(u, at, w = 0.05) { const x = (u - at) / w; return Math.exp(-x * x * 3); }

// a run-up hop and the sword brought down from the top of the leap; lands forward (root: it travels 0.45 m)
defineClip('leap_strike', { name: 'Leaping strike', cat: 'melee', dur: 1.6, loop: false, role: 'knight', cam: CAM_WIDE, props: SNS, events: [{ u: 0.18, ev: 'jump' }, { u: 0.5, ev: 'hit' }, { u: 0.5, ev: 'land' }],
  face: [[0, 'Focus'], [0.25, 'Yell'], [0.9, 'Snarl'], [1.3, 'Focus']], desc: 'A crouch, a leap forward with the sword swung up behind the head, and the blade brought down as the feet land in a deep crouch.' }, (A, u) => {
  const ld = 0.5, air = win(u, 0.2, ld, 0.08), f = c01((u - 0.2) / (ld - 0.2)), hop = air * Math.sin(PI * f) ** 0.8;
  const crouch = win(u, 0.04, 0.22, 0.1) * 0.12 + win(u, ld - 0.02, 0.8, 0.12) * 0.2;
  A.root({ y: 0.38 * hop, z: 0.45 * ease(0.18, ld, u) });
  const tuck = air * (1 - Math.abs(2 * f - 1));
  stance(A, { ry: -0.2 + 0.1 * air, rx: 0.1 + 0.15 * crouch / 0.2 - 0.25 * tuck + 0.3 * win(u, ld - 0.04, 0.75, 0.1), dy: -crouch, lift: 0.18 * tuck, liftR: 0.24 * tuck, stepL: 0.06 * tuck });
  const r = key(u, [[0, G.r], [0.14, [-0.2, 1.0, 0.2]], [0.26, [-0.3, 1.6, -0.05]], [0.38, [-0.18, 1.95, -0.08]], [0.44, [-0.1, 1.7, 0.45]], [ld, [-0.04, 0.95, 0.7]], [0.66, [0.0, 0.78, 0.58]], [0.85, [-0.1, 0.95, 0.44]], [1, G.r]]);
  const d = keyDir(c01(u - LAG), [[0, G.d], [0.14, [0.1, 0.6, 0.7]], [0.26, [-0.2, 0.7, -0.6]], [0.38, [-0.05, 0.3, -0.95]], [0.44, [0, 0.85, 0.5]], [ld, [0, -0.35, 0.95]], [0.66, [0.08, -0.8, 0.55]], [0.85, [0.06, 0.4, 0.85]], [1, G.d]]);
  wield(A, R, r, d, { pole: LEAP_P });
  shieldAt(A, key(u, [[0, G.l], [0.2, [0.3, 1.1, 0.25]], [0.45, [0.4, 1.25, 0.2]], [ld, [0.3, 1.0, 0.3]], [0.8, [0.22, 1.05, 0.34]], [1, G.l]]), nrm(lerp(G.lf, [0.7, 0, 0.7], win(u, 0.15, 0.8, 0.2))));
});

// ================================================================== TWO-HANDED: GREATSWORD, WARHAMMER
const GS2 = [{ id: 'greatsword', hand: R }];
const G2 = { r: [-0.12, 1.1, 0.36], d: [0.08, 0.65, 0.75], b: [-0.3, 0.12, -0.02, 0], f: [0, 0] };
defineClip('greatsword_idle', { name: 'Greatsword: guard', cat: 'melee', dur: 2.6, role: 'barbarian', cam: CAM_FIGHT, props: GS2, ...NEUT,
  desc: 'Both hands on the long grip, the blade angled up at the throat, rolling the shoulders and waiting.' }, (A, u) => {
  const br = osc(u, 1), sw = osc(u, 1, 0.25);
  stance(A, { ry: G2.b[0] + 0.04 * sw, rx: G2.b[1] + 0.012 * br, dy: G2.b[2] + 0.01 * br, x: 0.012 * sw, wide: 1.1 });
  wield2(A, add(G2.r, [0.012 * sw, 0.015 * br, 0]), nrm(add(G2.d, [0.05 * osc(u, 1, 0.1), 0.03 * br, 0])));
});
const CLEAVE = {
  t: [0, 0.12, 0.33, 0.415, 0.5, 0.63, 0.82, 1],
  r: [G2.r, [-0.12, 1.04, 0.32], [-0.18, 1.72, -0.06], [-0.12, 1.6, 0.4], [-0.04, 1.04, 0.6], [0.0, 0.8, 0.5], [-0.08, 0.94, 0.42], G2.r],
  d: [G2.d, [0.08, 0.55, 0.8], [-0.1, 0.25, -0.95], [0, 0.8, 0.55], [0, -0.4, 0.9], [0.1, -0.85, 0.45], [0.08, 0.25, 0.95], G2.d],
  b: [G2.b, [-0.28, 0.1, 0, 0], [-0.4, -0.12, 0.03, -0.05], [-0.3, 0.1, 0, 0.03], [-0.15, 0.42, -0.12, 0.12], [-0.12, 0.5, -0.15, 0.12], [-0.22, 0.25, -0.05, 0.04], G2.b],
  f: [G2.f, [0, 0], [-0.03, 0.04], [0.08, 0.05], [0.2, 0], [0.2, 0], [0.1, 0.04], G2.f],
};
defineClip('greatsword_cleave', { name: 'Greatsword: cleave', cat: 'melee', dur: 1.4, loop: false, role: 'barbarian', cam: CAM_FIGHT, props: GS2, events: [{ u: 0.5, ev: 'hit' }],
  face: [[0, 'Focus'], [0.4, 'Yell'], [0.95, 'Focus']], desc: 'The long blade hauled up behind the head, then brought straight down with a step and the whole back bent into it.' }, (A, u) => strike(A, u, CLEAVE, { two: true, pR: P2R, pL: P2L, st: { wide: 1.1 } }));
const SWEEP = {
  t: [0, 0.12, 0.32, 0.4, 0.47, 0.62, 0.82, 1],
  r: [G2.r, [-0.14, 1.05, 0.32], [-0.48, 1.2, -0.02], [-0.38, 1.15, 0.42], [0.04, 1.1, 0.6], [0.42, 1.12, 0.2], [0.1, 1.06, 0.36], G2.r],
  d: [G2.d, [0.05, 0.6, 0.8], [-0.75, 0.15, -0.65], [-0.85, 0.05, 0.5], [0.25, -0.02, 1], [0.9, 0.05, -0.35], [0.4, 0.35, 0.85], G2.d],
  b: [G2.b, [-0.32, 0.12, -0.02, 0], [-0.95, 0.1, -0.04, -0.03], [-0.7, 0.15, -0.06, 0.02], [0.05, 0.2, -0.08, 0.06], [0.75, 0.18, -0.07, 0.05], [0.2, 0.15, -0.03, 0.02], G2.b],
  f: [G2.f, [0, 0], [-0.02, 0.03], [0.05, 0.04], [0.12, 0], [0.12, 0], [0.06, 0.03], G2.f],
};
defineClip('greatsword_sweep', { name: 'Greatsword: sweep', cat: 'melee', dur: 1.3, loop: false, role: 'barbarian', cam: CAM_FIGHT, props: GS2, events: [{ u: 0.47, ev: 'hit' }],
  face: [[0, 'Focus'], [0.35, 'Snarl'], [0.95, 'Focus']], desc: 'Wound right round to the back, then the blade swung flat through everything in front, the hips leading it.' }, (A, u) => strike(A, u, SWEEP, { two: true, pR: P2R, pL: P2L_SWEEP, st: { wide: 1.15 } }));
// the whirlwind: round and round on the spot, the blade held out flat and leading
defineClip('greatsword_spin', { name: 'Greatsword: whirlwind', cat: 'melee', dur: 0.9, role: 'barbarian', cam: CAM_WIDE, props: GS2, events: [{ u: 0.25, ev: 'hit' }, { u: 0.75, ev: 'hit' }],
  face: [[0, 'Yell']], desc: 'Spinning on the balls of the feet, the greatsword held out flat at waist height, round and round like a scythe.' }, (A, u) => {
  A.root({ ry: TAU * u });
  const b = osc(u, 2);
  stance(A, { ry: -0.15, rx: 0.16, rz: -0.08, dy: -0.05 + 0.02 * b, x: -0.03, wide: 1.1, lift: 0.04 * pos(osc(u, 1)), liftR: 0.04 * pos(-osc(u, 1)) });
  wield2(A, [-0.4, 1.08 + 0.02 * b, 0.32], nrm([-0.9, 0.02 + 0.03 * b, 0.45]));
});

const W2 = [{ id: 'warhammer', hand: R }];
const GH = { r: [-0.14, 1.0, 0.3], d: [-0.15, 0.75, 0.65], b: [-0.3, 0.1, 0, 0], f: [0, 0] };
const SLAM = {
  t: [0, 0.15, 0.36, 0.44, 0.52, 0.7, 0.86, 1],
  r: [GH.r, [-0.12, 0.92, 0.32], [-0.12, 1.84, -0.04], [-0.06, 1.62, 0.56], [0, 0.52, 0.64], [0, 0.52, 0.62], [-0.08, 0.82, 0.46], GH.r],
  d: [GH.d, [-0.1, 0.6, 0.8], [0, 0.25, -0.97], [0, 0.85, 0.5], [0, -0.45, 0.9], [0, -0.45, 0.9], [-0.08, 0.2, 0.98], GH.d],
  b: [GH.b, [-0.28, 0.22, -0.08, 0], [-0.15, -0.2, 0.04, -0.05], [-0.15, 0.0, 0.02, 0.04], [-0.1, 0.5, -0.2, 0.12], [-0.1, 0.48, -0.19, 0.11], [-0.22, 0.25, -0.08, 0.05], GH.b],
  f: [GH.f, [0, 0], [0.0, 0.03], [0.12, 0.06], [0.2, 0], [0.2, 0], [0.1, 0.04], GH.f],
};
defineClip('hammer_slam', { name: 'Warhammer: ground slam', cat: 'melee', dur: 1.8, loop: false, role: 'barbarian', cam: CAM_WIDE, props: W2, events: [{ u: 0.52, ev: 'hit' }, { u: 0.52, ev: 'quake' }],
  face: [[0, 'Focus'], [0.6, 'Yell'], [1.2, 'Snarl'], [1.55, 'Focus']], desc: 'A dip, the hammer heaved up behind the head with a little hop, and smashed into the ground in a deep crouch.' }, (A, u) => {
  A.root({ y: 0.1 * win(u, 0.36, 0.5, 0.07) });
  strike(A, u, SLAM, { two: true, gap: 0.18, pR: SWP, pL: P2L, st: { wide: 1.15 } });
});

// ================================================================== ONE-HANDED: AXE & BUCKLER, MACE & SHIELD
const AXB = [{ id: 'axe', hand: R }, { id: 'buckler', hand: L }];
const CHOP = {
  t: [0, 0.12, 0.32, 0.4, 0.46, 0.6, 0.8, 1],
  r: [G.r, [-0.2, 1.06, 0.3], [-0.28, 1.78, -0.04], [-0.2, 1.66, 0.4], [-0.06, 1.08, 0.64], [-0.02, 0.86, 0.5], [-0.12, 0.98, 0.4], G.r],
  d: [G.d, [0.05, 0.85, 0.5], [-0.05, 0.35, -0.94], [-0.02, 0.9, 0.4], [0, -0.25, 0.97], [0.08, -0.75, 0.6], [0.05, 0.4, 0.9], G.d],
  b: [G.b, [-0.15, 0.1, 0, 0], [-0.45, -0.1, 0.02, -0.04], [-0.32, 0.08, 0, 0.02], [-0.08, 0.38, -0.1, 0.1], [-0.05, 0.45, -0.12, 0.1], [-0.15, 0.2, -0.04, 0.04], G.b],
  f: [G.f, [0, 0], [-0.02, 0.03], [0.08, 0.05], [0.18, 0], [0.18, 0], [0.09, 0.04], G.f],
  l: [G.l, G.l, [0.24, 1.2, 0.3], [0.24, 1.18, 0.32], [0.26, 1.08, 0.24], [0.26, 1.06, 0.24], [0.2, 1.14, 0.34], G.l],
};
defineClip('axe_chop', { name: 'Axe: overhand chop', cat: 'melee', dur: 1.1, loop: false, role: 'barbarian', cam: CAM_FIGHT, props: AXB, events: [{ u: 0.46, ev: 'hit' }],
  face: [[0, 'Focus'], [0.35, 'Snarl'], [0.85, 'Focus']], desc: 'The axe cocked back over the shoulder, the buckler out front, then chopped straight down like splitting a log.' }, (A, u) => strike(A, u, CHOP, { shield: true, pR: LEAP_P }));
const MSH = [{ id: 'mace', hand: R }, { id: 'kite', hand: L }];
const BASH_SIDE = {
  t: [0, 0.12, 0.3, 0.38, 0.44, 0.58, 0.8, 1],
  r: [G.r, [-0.2, 1.08, 0.3], [-0.5, 1.42, -0.04], [-0.42, 1.36, 0.38], [-0.02, 1.26, 0.62], [0.24, 1.08, 0.36], [0.0, 1.08, 0.36], G.r],
  d: [G.d, [0.1, 0.85, 0.5], [-0.55, 0.55, -0.6], [-0.8, 0.4, 0.45], [0.45, 0.15, 0.88], [0.85, -0.2, 0.3], [0.35, 0.4, 0.6], G.d],
  b: [G.b, [-0.15, 0.1, 0, 0], [-0.7, 0.06, 0.01, -0.03], [-0.5, 0.1, 0, 0.02], [0.1, 0.2, -0.04, 0.07], [0.35, 0.22, -0.05, 0.07], [0.05, 0.15, -0.02, 0.03], G.b],
  f: SLASH.f, l: SLASH.l, lf: SLASH.lf,
};
defineClip('mace_bash', { name: 'Mace: side swing', cat: 'melee', dur: 1.0, loop: false, role: 'knight', cam: CAM_FIGHT, props: MSH, events: [{ u: 0.44, ev: 'hit' }],
  face: [[0, 'Focus'], [0.3, 'Snarl'], [0.7, 'Focus']], desc: 'The flanged mace swung round from out wide on the right, flat and heavy, at the side of a helmet.' }, (A, u) => strike(A, u, BASH_SIDE, { shield: true }));

// ================================================================== DAGGERS
const DGS = [{ id: 'dagger', hand: R }, { id: 'dagger#L', hand: L }];
const GD = { r: [-0.17, 1.05, 0.36], d: [0.15, 0.35, 0.92], l: [0.17, 1.08, 0.3], ld: [-0.15, 0.35, 0.92] };
const dstance = (A, o = {}) => stance(A, { ry: -0.12, rx: 0.2, dy: -0.06, wide: 1.2, ...o });
defineClip('dagger_idle', { name: 'Daggers: guard', cat: 'melee', dur: 1.6, role: 'rogue', cam: CAM_FIGHT, props: DGS, face: [[0, 'Scheming']],
  desc: 'Low and loose on the balls of the feet, a dagger in each hand, weaving a little side to side.' }, (A, u) => {
  const s = osc(u, 1), b = osc(u, 2);
  dstance(A, { x: 0.03 * s, ry: -0.12 + 0.08 * s, dy: -0.06 + 0.012 * b });
  wield(A, R, add(GD.r, [0.02 * s, 0.015 * osc(u, 2, 0.2), 0]), GD.d, { pole: SWP }); wield(A, L, add(GD.l, [0.02 * s, 0.015 * osc(u, 2, 0.7), 0]), GD.ld, { pole: SWP });
});
const jab = (u, c) => key(u, [[0, 0], [c - 0.13, 0], [c - 0.06, -0.25], [c, 1], [c + 0.1, 0], [1, 0]]);
defineClip('dagger_flurry', { name: 'Daggers: flurry', cat: 'melee', dur: 1.3, loop: false, role: 'rogue', cam: CAM_FIGHT, props: DGS,
  events: [{ u: 0.2, ev: 'hit', n: 1 }, { u: 0.38, ev: 'hit', n: 2 }, { u: 0.56, ev: 'hit', n: 3 }, { u: 0.74, ev: 'hit', n: 4 }],
  face: [[0, 'Scheming'], [0.2, 'Snarl'], [1.05, 'Scheming']], desc: 'Right, left, right, left — four quick stabs, the shoulders snapping round behind each one.' }, (A, u) => {
  const r = jab(u, 0.2) + jab(u, 0.56), l = jab(u, 0.38) + jab(u, 0.74), into = win(u, 0.08, 0.85, 0.12);
  dstance(A, { ry: -0.12 + 0.34 * r - 0.3 * l, rx: 0.2 + 0.08 * into, z: 0.06 * into, stepL: 0.1 * into, lift: 0.03 * win(u, 0.02, 0.12, 0.08) + 0.03 * win(u, 0.86, 0.98, 0.08) });
  wield(A, R, lerp(GD.r, [-0.03, 1.24, 0.72], r), nrm(lerp(GD.d, [0.2, 0.15, 1], Math.max(0, r))), { pole: SWP });
  wield(A, L, lerp(GD.l, [0.05, 1.2, 0.66], l), nrm(lerp(GD.ld, [-0.2, 0.15, 1], Math.max(0, l))), { pole: SWP });
});
defineClip('dagger_backstab', { name: 'Daggers: backstab', cat: 'melee', dur: 1.6, loop: false, role: 'rogue', cam: CAM_FIGHT, props: DGS, events: [{ u: 0.6, ev: 'hit' }],
  face: [[0, 'Scheming'], [0.6, 'Snarl'], [1.3, 'Smug']], desc: 'A creeping step in, the left hand clamping a shoulder, the right dagger raised high and plunged down between the shoulder blades.' }, (A, u) => {
  const step = ease(0.05, 0.35, u) * (1 - ease(0.78, 1, u)), lift = win(u, 0.05, 0.33, 0.1) * 0.05 + win(u, 0.8, 0.98, 0.08) * 0.04;
  const crouch = win(u, 0.04, 0.85, 0.15);
  dstance(A, { stepL: 0.22 * step, lift, dy: -0.06 - 0.06 * crouch + 0.04 * win(u, 0.4, 0.52, 0.08), rx: 0.2 + 0.18 * win(u, 0.52, 0.8, 0.08), z: 0.1 * step, ry: -0.12 - 0.18 * win(u, 0.3, 0.55, 0.1) });
  // raised high (the point forward, over the victim's shoulder), plunged down and in, held a beat, and back to the guard
  const r = key(u, [[0, GD.r], [0.3, [-0.18, 1.2, 0.3]], [0.5, [-0.26, 1.74, 0.3]], [0.55, [-0.22, 1.56, 0.52]], [0.61, [-0.12, 1.14, 0.64]], [0.72, [-0.12, 1.1, 0.62]], [1, GD.r]]);
  const d = keyDir(c01(u - LAG), [[0, GD.d], [0.3, [0.1, 0.5, 0.86]], [0.5, [0.05, 0.25, 0.97]], [0.55, [0.05, -0.1, 1]], [0.6, [0.05, -0.75, 0.65]], [0.72, [0.05, -0.75, 0.65]], [1, GD.d]]);
  wield(A, R, r, d, { pole: BSP });
  const g = win(u, 0.3, 0.8, 0.12);
  wield(A, L, lerp(GD.l, [0.08, 1.38, 0.62], g), nrm(lerp(GD.ld, [-0.3, 0.6, 0.7], g)), { pole: SWP });
});

// ================================================================== SPEAR
// the right hand back on the shaft, the left forward (gap along the line from the right): the shaft slides through the
// left hand on a thrust, the right hand driving it
const SPR = [{ id: 'spear', hand: R }];
function spearAt(A, r, d, gap = 0.45) {
  wieldPole(A, r, d, gap, { pole: SWP }, { pole: [0.3, -1, 0] });
}
const GP = { r: [-0.2, 1.0, 0.08], d: nrm([0.12, 0.22, 1]), b: [-0.35, 0.12, -0.03, 0], f: [0, 0] };
defineClip('spear_idle', { name: 'Spear: guard', cat: 'melee', dur: 2.2, role: 'spearman', cam: CAM_FIGHT, props: SPR, ...NEUT,
  desc: 'Side-on behind the spear, left hand forward on the shaft, the point low and searching.' }, (A, u) => {
  const br = osc(u, 1), sw = osc(u, 1, 0.25);
  stance(A, { ry: GP.b[0] + 0.04 * sw, rx: GP.b[1], dy: GP.b[2] + 0.01 * br, wide: 1.2 });
  spearAt(A, add(GP.r, [0.01 * sw, 0.01 * br, 0]), nrm(add(GP.d, [0.06 * osc(u, 2), 0.04 * osc(u, 1, 0.3), 0])));
});
function spearStrike(A, u, K) {
  const T = K.t, b = tr(c01(u + LEAD), T, K.b), f = tr(c01(u + LEAD), T, K.f);
  stance(A, { ry: b[0], rx: b[1], dy: b[2], z: b[3], stepL: f[0], lift: f[1], wide: 1.2 });
  spearAt(A, tr(u, T, K.r), nrm(tr(c01(u - LAG), T, K.d)), tr(u, T, K.g));
}
const SP_THRUST = {
  t: [0, 0.12, 0.3, 0.37, 0.44, 0.56, 0.78, 1],
  r: [GP.r, [-0.21, 1.0, 0.05], [-0.25, 1.0, -0.05], [-0.18, 1.06, 0.22], [-0.09, 1.12, 0.48], [-0.09, 1.11, 0.46], [-0.15, 1.05, 0.26], GP.r],
  d: [GP.d, GP.d, nrm([0.14, 0.24, 1]), nrm([0.1, 0.14, 1]), nrm([0.08, 0.08, 1]), nrm([0.08, 0.08, 1]), nrm([0.1, 0.16, 1]), GP.d],
  g: [0.45, 0.45, 0.55, 0.4, 0.26, 0.26, 0.36, 0.45],
  b: [GP.b, [-0.36, 0.1, -0.02, -0.01], [-0.52, 0.06, -0.04, -0.06], [-0.32, 0.16, -0.07, 0.04], [-0.14, 0.26, -0.1, 0.13], [-0.14, 0.26, -0.1, 0.13], [-0.26, 0.17, -0.05, 0.05], GP.b],
  f: [GP.f, [0, 0], [-0.02, 0.02], [0.08, 0.06], [0.22, 0], [0.22, 0], [0.11, 0.04], GP.f],
};
defineClip('spear_thrust', { name: 'Spear: thrust', cat: 'melee', dur: 1.0, loop: false, role: 'spearman', cam: CAM_FIGHT, props: SPR, events: [{ u: 0.44, ev: 'hit' }],
  face: [[0, 'Focus'], [0.3, 'Angry'], [0.7, 'Focus']], desc: 'The shaft drawn back through the front hand, then driven out at full stretch off a long step.' }, (A, u) => spearStrike(A, u, SP_THRUST));
const SP_SWEEP = {
  t: [0, 0.12, 0.32, 0.4, 0.48, 0.62, 0.82, 1],
  r: [GP.r, [-0.22, 1.0, 0.06], [-0.36, 1.06, -0.08], [-0.28, 1.0, 0.1], [0.0, 0.96, 0.24], [0.2, 0.98, 0.08], [-0.06, 0.98, 0.1], GP.r],
  d: [GP.d, GP.d, nrm([-0.75, -0.12, 0.6]), nrm([-0.6, -0.3, 0.75]), nrm([0.3, -0.36, 0.9]), nrm([0.8, -0.3, 0.5]), nrm([0.3, 0.1, 0.95]), GP.d],
  g: [0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45],
  b: [GP.b, [-0.38, 0.12, -0.03, 0], [-0.85, 0.12, -0.05, -0.03], [-0.6, 0.18, -0.08, 0.01], [0.0, 0.26, -0.13, 0.05], [0.42, 0.24, -0.12, 0.04], [0.0, 0.16, -0.05, 0.02], GP.b],
  f: [GP.f, [0, 0], [-0.02, 0.02], [0.03, 0.03], [0.08, 0], [0.08, 0], [0.04, 0.03], GP.f],
};
defineClip('spear_sweep', { name: 'Spear: low sweep', cat: 'melee', dur: 1.2, loop: false, role: 'spearman', cam: CAM_FIGHT, props: SPR, events: [{ u: 0.48, ev: 'hit' }],
  face: [[0, 'Focus'], [0.4, 'Snarl'], [0.9, 'Focus']], desc: 'Dropping low, the spearhead swung round in a flat arc at shin height to take the legs out.' }, (A, u) => spearStrike(A, u, SP_SWEEP));
