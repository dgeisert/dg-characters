// Magic: staves, wands, tomes and bare hands — bolts, beams, novas, wards, heals, summons.
//
// Two families, each with its idle that its one-shots start from and settle back into:
//   staff_idle  the staff planted upright in the right hand — staff_bolt, cast_summon
//   cast_idle   bare hands, ready — cast_bolt (thrown with the LEFT hand, so it layers over a weapon in the right),
//               wand_flick, cast_nova, cast_ward, cast_heal, cast_buff, cast_meteor, cast_cone, cast_blink, and
//               cast_charge → cast_release (the charge loops; the release carries on from it)
// Each spell's light is a spell fx (props.js: orb, fireball, frost, spark, rune, beam, ward, halo), carried in a
// palm, at a spot in front of the caster, or flown off by A.place; events { ev: 'release' } mark when the spell leaves.
import * as THREE from '../three.js';
import { registerProps } from '../animprops.js';
import { defineClip, key, ease, win, sm, osc, cosc, pos, mag, lerp, L, R, wield, wield2, stance, dirOf, keyDir, nrm, add, STAND, KNEEL1, UP, DN, FW, BK, INL, INR, CAM_LOW, CAM_WIDE, PI, TAU } from './kit.js';

// ---------------------------------------------------------------- a cone of frost (or flame) off the palm
// (fx: +z out along the fingers from the palm, widening to 0.42 across at 1.1 m; unlit and tintable like props.js's)
const coneMat = (c, o) => { const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide }); m.userData.noGloam = true; return m; };
const coneGeo = (r, h) => { const g = new THREE.ConeGeometry(r, h, 12, 1, true); g.translate(0, -h / 2, 0); g.rotateX(-Math.PI / 2); return g; };
registerProps({ fx: { spell_cone: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(coneGeo(0.42, 1.1), coneMat('#9ad8ff', 0.35)), new THREE.Mesh(coneGeo(0.22, 0.9), coneMat('#e8f8ff', 0.5))); return g; } } });

// ---------------------------------------------------------------- the staff and the wand, laid straight in the fist
// (a handle held ACROSS the palm runs ~19° off the line A.aim lays: this turn takes that out, so a staff aimed along d
// really lies along d — its butt where the clip plants it). slide: the fist this far up the shaft from the prop's grip.
const LINE = 0.1257, BX = 0.119;
const held = (id, side, slide = 0) => { const k = side === R ? -1 : 1; return { id, hand: side, rot: [-0.32, 0, -LINE * k], off: [-slide * BX * k, -slide * 0.993, 0] }; };
const STAFF_SLIDE = 0.4, STAFF_BUTT = 0.58 + STAFF_SLIDE, STAFF_HEAD = 1.22 - STAFF_SLIDE; // fist → butt, fist → the crystal
const STAFF = held('staff', R, STAFF_SLIDE), WAND = held('wand', R), WAND_TIP = 0.29;
// the staff in the right fist with its butt at B, its line along d (person frame)
const staffAt = (A, B, d, o) => { const n = nrm(d), h = add(B, n, STAFF_BUTT); wield(A, R, h, n, o); return h; };
const headOf = (h, d) => add(h, nrm(d), STAFF_HEAD);
// a spell fx in the palm of hand s (the fx's frame: base x is the palm's normal, −x for the left hand; z the fingers)
const palm = (s, d = 0.09, f = 0.03) => [s === L ? -d : d, 0, f];
const inPalm = (id, s, d, f) => ({ id, hand: s, off: palm(s, d, f) });
const fly = (p, dir, dist) => add(p, nrm(dir), dist);

// ---------------------------------------------------------------- the idles
const IDLE_L = [0.24, 0.98, 0.2], IDLE_R = [-0.25, 0.93, 0.14];
const readyBody = (A, u, o = {}) => {
  A.body({ y: 0.895 + 0.004 * osc(u, 2) + (o.dy || 0), rx: 0.04 + (o.rx || 0), ry: -0.08 + (o.ry || 0), rz: o.rz || 0, x: 0.008 * osc(u, 1) + (o.x || 0), z: o.z || 0, feet: 0.08 });
  A.foot(L, [0.13, 0.02 + (o.liftL || 0), 0.1 + (o.stepL || 0)], o.pitchL != null ? { pitch: o.pitchL } : undefined);
  A.foot(R, [-0.13, 0.02 + (o.liftR || 0), -0.06], o.pitchR != null ? { pitch: o.pitchR } : undefined);
};
// the bare-handed caster's hands at rest, breathing (u through a loop; 0 for one-shots that start and end here)
const idleL = (u) => [IDLE_L[0] + 0.008 * osc(u, 1), IDLE_L[1] + 0.012 * osc(u, 2, 0.1), IDLE_L[2]];
const idleR = (u) => [IDLE_R[0] - 0.008 * osc(u, 1), IDLE_R[1] + 0.012 * osc(u, 2, 0.35), IDLE_R[2]];
const readyHands = { L: { pose: { open: 0.7, claw: 0.3 }, flex: 0.15 }, R: { pose: { open: 0.7, claw: 0.3 }, flex: 0.15 } };

defineClip('cast_idle', { name: 'Caster: ready', cat: 'magic', dur: 3, role: 'mage', props: [], hands: readyHands,
  face: [[0, 'Focus', 0.5], [1.8, 'Neutral']], desc: 'Weight easy, hands open and half-raised in front, fingers stirring: a spell a breath away.' }, (A, u) => {
  readyBody(A, u); A.hand(L, idleL(u), { pole: [0.6, -0.8, -0.3] }); A.hand(R, idleR(u), { pole: [0.6, -0.8, -0.3] });
});
defineClip('cast_idle_orb', { name: 'Caster: ready, orb in hand', cat: 'magic', dur: 3, role: 'mage', props: [inPalm('orb', L)], hands: readyHands,
  handFn: (A) => A.orient(L, [0.15, 0.25, 1], UP, false, 0.8),
  face: [[0, 'Focus', 0.5]], desc: 'At the ready, a ball of light idling in the left palm, bobbing with the breath.' }, (A, u) => {
  readyBody(A, u); A.hand(L, idleL(u), { pole: [0.6, -0.8, -0.3] }); A.hand(R, idleR(u), { pole: [0.6, -0.8, -0.3] });
  A.size('orb', 0.8 + 0.08 * osc(u, 3));
});

// the staff planted beside the right foot, leaning a touch out and forward; it rocks a little on its butt as he breathes
const STAFF_B = [-0.34, 0.02, 0.14], STAFF_D = nrm([-0.04, 1, 0.05]);
const staffBody = (A, u, o = {}) => { STAND(A, u); if (o.rx || o.ry || o.dy || o.z) A.tweak({ rx: o.rx || 0, ry: o.ry || 0, dy: o.dy || 0, dz: o.z || 0 }); };
const STAFF_LH = [0.26, 0.86, 0.04];
defineClip('staff_idle', { name: 'Staff: at ease', cat: 'magic', dur: 3, role: 'mage', props: [STAFF], hands: { L: { pose: { open: 0.6, claw: 0.4 }, flex: 0.2 } },
  face: [[0, 'Neutral'], [2.0, 'Solemn', 0.5]], desc: 'Leaning easy on a tall staff planted by the right foot, the crystal at its head catching the light.' }, (A, u) => {
  staffBody(A, u); staffAt(A, STAFF_B, add(STAFF_D, [0.015 * osc(u, 1), 0, 0.012 * osc(u, 1, 0.25)]), { pole: [0.5, -0.6, -0.6] });
  A.hand(L, [STAFF_LH[0] + 0.01 * osc(u), STAFF_LH[1], STAFF_LH[2] + 0.01 * osc(u, 2)]);
});

// ---------------------------------------------------------------- bolts
// thrown with the left hand: gathered at the left shoulder (the body wound away), whipped through palm-first, the
// fireball leaving at the fastest frame and flying straight on; the right hand out ahead for the aim, then pulled back
const BOLT_REL = 0.46;
defineClip('cast_bolt', { name: 'Cast: fire bolt', cat: 'magic', dur: 1.2, loop: false, role: 'mage', props: [inPalm('fireball', L, 0.1, 0.04)],
  events: [{ u: BOLT_REL, ev: 'release' }], hands: { L: 'spread', R: { pose: 'open', flex: 0.1 } },
  handFn: (A, u) => { A.orient(L, [-0.2, 0.35, 1], [0.2, 0.6, -0.6], false, win(u, 0.1, 0.4, 0.12) * 0.8); A.orient(L, [0, 1, 0.25], FW, false, win(u, 0.4, 0.62, 0.08)); A.shape(R, 'spread', win(u, 0.12, 0.5, 0.1) * 0.7); },
  face: [[0, 'Focus'], [0.3, 'Stern'], [0.5, 'Shout', 0.8], [0.8, 'Focus', 0.6]], desc: 'A fireball cupped by the left ear, the body wound away from the mark — then whipped through palm-first and loosed.' }, (A, u) => {
  const ry = key(u, [[0, 0], [0.1, -0.08], [0.36, 0.5], [BOLT_REL, -0.3], [0.62, -0.5], [0.8, -0.2], [1, 0]]);
  const rx = key(u, [[0, 0], [0.36, -0.06], [BOLT_REL, 0.14], [0.62, 0.2], [0.82, 0.06], [1, 0]]);
  const dz = key(u, [[0, 0], [0.36, -0.03], [BOLT_REL, 0.06], [0.62, 0.07], [1, 0]]);
  readyBody(A, 0, { ry, rx, z: dz, stepL: 0.06 * ease(0.3, 0.46, u) * (1 - ease(0.78, 1, u)), liftL: 0.035 * win(u, 0.28, 0.44, 0.08) });
  const c = key(u, [[0, IDLE_L], [0.1, [0.34, 1.1, 0.22]], [0.22, [0.44, 1.3, 0.12]], [0.32, [0.42, 1.46, 0.0]], [0.36, [0.41, 1.48, -0.01]], [0.41, [0.3, 1.52, 0.3]], [BOLT_REL, [0.06, 1.44, 0.72]], [0.56, [-0.1, 1.24, 0.6]], [0.66, [-0.12, 1.1, 0.46]], [1, IDLE_L]]);
  const o = key(u, [[0, IDLE_R], [0.14, [-0.12, 1.3, 0.48]], [0.38, [-0.1, 1.34, 0.5]], [0.5, [-0.28, 1.14, 0.1]], [0.7, [-0.3, 1.06, 0.06]], [1, IDLE_R]]);
  A.hand(L, c, { pole: [1, -0.7, 0.1] }); A.hand(R, o, { pole: [0.6, -0.8, -0.3] });
  // the fireball: kindled in the palm, carried, loosed along the throw
  A.size('fireball', 0.2 + 0.9 * ease(0.04, 0.3, u) + 0.06 * osc(u, 6));
  if (u > BOLT_REL) { const t = (u - BOLT_REL) * 1.2; A.place('fireball', fly([0.06, 1.44, 0.84], [0, 0.03, 1], 14 * t)); A.show('fireball', t < 0.4); }
});

// the staff swung up and back over the shoulder, then whipped forward to point; a spark leaves the crystal
const SB_REL = 0.44;
defineClip('staff_bolt', { name: 'Staff: bolt', cat: 'magic', dur: 1.4, loop: false, role: 'mage', props: [STAFF, { id: 'spark', at: [0, 0, 0] }],
  events: [{ u: SB_REL, ev: 'release' }], hands: { L: { pose: 'spread' } },
  handFn: (A, u) => A.orient(L, [0.3, 0.2, 1], DN, false, win(u, 0.2, 0.6, 0.12) * 0.7),
  face: [[0, 'Neutral'], [0.2, 'Focus'], [0.58, 'Angry', 0.8], [1.0, 'Focus', 0.5]], desc: 'The staff hauled up out of the ground and back over the shoulder, then swung down level at the mark — a spark spat from the crystal.' }, (A, u) => {
  const ry = key(u, [[0, 0], [0.3, 0.3], [SB_REL, -0.2], [0.6, -0.28], [1, 0]]), rx = key(u, [[0, 0], [0.3, -0.1], [SB_REL, 0.18], [0.62, 0.15], [1, 0]]);
  staffBody(A, 0, { ry, rx, z: 0.05 * win(u, 0.36, 0.75, 0.15) });
  A.foot(L, [0.11, 0.02, 0.07 * ease(0.25, 0.42, u) * (1 - ease(0.8, 1, u))]);
  const h0 = add(STAFF_B, STAFF_D, STAFF_BUTT);
  const h = key(u, [[0, h0], [0.1, add(h0, [0, 0.12, 0.02])], [0.3, [-0.3, 1.36, 0.06]], [SB_REL, [-0.2, 1.06, 0.42]], [0.6, [-0.18, 1.0, 0.44]], [0.78, [-0.28, 1.06, 0.3]], [0.92, add(h0, [0, 0.04, 0])], [1, h0]]);
  const d = keyDir(u, [[0, STAFF_D], [0.1, STAFF_D], [0.3, nrm([0.05, 1, -0.3])], [SB_REL, nrm([0.05, 0.36, 1])], [0.6, nrm([0.05, 0.28, 1])], [0.78, nrm([0, 0.9, 0.45])], [0.92, STAFF_D], [1, STAFF_D]]);
  wield(A, R, h, d, { pole: [0.5, -0.6, -0.6] });
  A.hand(L, key(u, [[0, STAFF_LH], [0.3, [0.24, 1.15, 0.3]], [SB_REL, [0.28, 1.05, 0.1]], [0.8, [0.27, 0.92, 0.05]], [1, STAFF_LH]]));
  const head = headOf(h, d);
  if (u < SB_REL) { A.place('spark', head, [0, 0, u * 30]); A.size('spark', 0.3 + 0.9 * ease(0.15, 0.42, u)); }
  else { const t = (u - SB_REL) * 1.4; A.place('spark', fly(headOf([-0.2, 1.06, 0.42], [0.05, 0.36, 1]), [0, 0.02, 1], 16 * t), [0, 0, u * 30]); A.size('spark', 1.2); A.show('spark', t < 0.35); }
});

// a wand: up by the shoulder, then flicked out at the mark and held a beat
const WF_REL = 0.42;
defineClip('wand_flick', { name: 'Wand: flick', cat: 'magic', dur: 0.8, loop: false, role: 'mage', props: [WAND, { id: 'spark', at: [0, 0, 0] }],
  events: [{ u: WF_REL, ev: 'release' }], hands: readyHands,
  face: [[0, 'Focus', 0.6], [0.3, 'Stern'], [0.6, 'Focus', 0.6]], desc: 'A quick flick of the wand from the shoulder, its point snapping level at the mark, a spark off the tip.' }, (A, u) => {
  readyBody(A, 0, { ry: key(u, [[0, 0], [0.28, 0.12], [WF_REL, -0.18], [0.7, -0.12], [1, 0]]), rx: 0.06 * win(u, 0.35, 0.7, 0.12) });
  A.hand(L, idleL(0), { pole: [0.6, -0.8, -0.3] });
  const h = key(u, [[0, IDLE_R], [0.28, [-0.24, 1.38, 0.12]], [WF_REL, [-0.14, 1.32, 0.52]], [0.66, [-0.14, 1.3, 0.5]], [1, IDLE_R]]);
  const d = keyDir(u, [[0, nrm([0.05, 0.3, 1])], [0.28, nrm([0.1, 1, -0.5])], [WF_REL, nrm([0.03, 0.04, 1])], [0.66, nrm([0.03, 0.06, 1])], [1, nrm([0.05, 0.3, 1])]]);
  wield(A, R, h, d, { pole: [0.6, -0.8, -0.3] });
  const tip = add(h, d, WAND_TIP + 0.02);
  if (u < WF_REL) { A.place('spark', tip, [0, 0, u * 40]); A.size('spark', 0.2 + 0.4 * ease(0.2, 0.4, u)); }
  else { const t = (u - WF_REL) * 0.8; A.place('spark', fly([-0.14, 1.34, 0.83], [0, 0.02, 1], 18 * t), [0, 0, u * 40]); A.size('spark', 0.8); A.show('spark', t < 0.3); }
});

// ---------------------------------------------------------------- channelled
// both palms out, braced back against it, a beam pouring out from between them, shuddering
const CH_L = [0.09, 1.32, 0.56], CH_R = [-0.09, 1.32, 0.56];
defineClip('cast_channel', { name: 'Cast: channel a beam', cat: 'magic', dur: 2, role: 'mage', cam: CAM_WIDE, props: [{ id: 'beam', at: [0, 1.32, 0.64] }, { id: 'spark', at: [0, 1.32, 0.62] }],
  hands: { L: 'spread', R: 'spread' }, handFn: (A) => { A.orient(L, [0.15, 1, 0.3], FW); A.orient(R, [-0.15, 1, 0.3], FW); },
  face: [[0, 'Snarl', 0.8], [1.0, 'Angry']], desc: 'Braced, the back foot dug in, both palms out and a beam pouring from between them — the arms shuddering with it.' }, (A, u) => {
  const sh = 0.006, b = osc(u, 2);
  stance(A, { dy: -0.03 + 0.008 * b, rx: 0.02, ry: -0.12, z: -0.02 + 0.005 * osc(u, 4) });
  A.hand(L, add(CH_L, [sh * osc(u, 26), sh * osc(u, 34, 0.2) + 0.01 * b, sh * osc(u, 18)]), { pole: [0.5, -0.8, -0.4] });
  A.hand(R, add(CH_R, [sh * osc(u, 30, 0.3), sh * osc(u, 22, 0.6) + 0.01 * b, sh * osc(u, 14, 0.5)]), { pole: [0.5, -0.8, -0.4] });
  const bm = A.P('beam'); if (bm) bm.holder.scale.set(1.2 + 0.25 * osc(u, 18) + 0.15 * osc(u, 7), 1.2 + 0.25 * osc(u, 16, 0.3) + 0.15 * osc(u, 7), 7);
  A.rot('spark', [0, 0, TAU * 6 * u]); A.size('spark', 1.3 + 0.3 * osc(u, 12));
});

// the charge: an orb gathered between cupped hands at the chest, pulsing and swelling; the release thrusts it out
const CHG_L = [0.1, 1.2, 0.33], CHG_R = [-0.1, 1.2, 0.33], ORB_AT = [0, 1.22, 0.36];
const chargePose = (A, u) => {
  readyBody(A, 0, { dy: -0.035, rx: 0.14, ry: -0.05 });
  const g = 0.015 * osc(u, 2);
  A.hand(L, [CHG_L[0] + g, CHG_L[1] + 0.01 * osc(u, 2, 0.25), CHG_L[2]], { pole: [0.4, -1, -0.2] }); A.hand(R, [CHG_R[0] - g, CHG_R[1] + 0.01 * osc(u, 2, 0.75), CHG_R[2]], { pole: [0.4, -1, -0.2] });
};
const chargeHands = (A, w = 1) => { A.orient(L, [-0.2, 0.3, 1], [-1, 0, 0.1], false, w); A.orient(R, [0.2, 0.3, 1], [1, 0, 0.1], false, w); };
defineClip('cast_charge', { name: 'Cast: charge (hold)', cat: 'magic', dur: 2, role: 'warlock', props: [{ id: 'orb', at: ORB_AT }, { id: 'spark', at: ORB_AT }],
  hands: { L: { pose: { claw: 0.6, spread: 0.4 } }, R: { pose: { claw: 0.6, spread: 0.4 } } }, handFn: (A) => chargeHands(A),
  face: [[0, 'Focus'], [1.0, 'Snarl', 0.6]], desc: 'Hunched over cupped hands at the chest, an orb of power swelling and throbbing between them. Held as long as it\'s held.' }, (A, u) => {
  chargePose(A, u);
  A.size('orb', 1.5 + 0.2 * osc(u, 4) + 0.1 * osc(u, 2)); A.rot('spark', [TAU * u * 3, TAU * 2 * u, 0]); A.size('spark', 1.1 + 0.25 * osc(u, 8));
});
const RL_REL = 0.32;
defineClip('cast_release', { name: 'Cast: release the charge', cat: 'magic', dur: 1.1, loop: false, role: 'warlock', props: [{ id: 'orb', at: [0, 0, 0] }, { id: 'spark', at: [0, 0, 0] }],
  events: [{ u: RL_REL, ev: 'release' }], hands: { L: { pose: { claw: 0.6, spread: 0.4 } }, R: { pose: { claw: 0.6, spread: 0.4 } } },
  handFn: (A, u) => { const f = ease(0.1, 0.3, u) * (1 - ease(0.6, 0.95, u)); chargeHands(A, 1 - ease(0.1, 0.3, u)); A.shape(L, 'spread', f).shape(R, 'spread', f); A.orient(L, [0.15, 1, 0.3], FW, false, f); A.orient(R, [-0.15, 1, 0.3], FW, false, f); A.shape(L, { open: 0.7, claw: 0.3 }, ease(0.7, 1, u)).shape(R, { open: 0.7, claw: 0.3 }, ease(0.7, 1, u)); },
  face: [[0, 'Snarl', 0.6], [0.25, 'Shout'], [0.6, 'Angry', 0.6], [0.95, 'Focus', 0.5]], desc: 'The held charge drawn in once more, then thrust out with both palms — the orb hurled — and back to the ready.' }, (A, u) => {
  const rx = key(u, [[0, 0.14], [0.14, 0.2], [RL_REL, -0.02], [0.5, 0.0], [1, 0.04 - 0.04]]), dy = key(u, [[0, -0.035], [0.14, -0.05], [RL_REL, 0.0], [1, 0]]);
  readyBody(A, 0, { dy, rx: rx - 0.0, ry: key(u, [[0, -0.05], [RL_REL, -0.12], [1, 0]]), z: 0.07 * win(u, 0.22, 0.6, 0.12), stepL: 0.06 * ease(0.15, 0.32, u) * (1 - ease(0.7, 1, u)) });
  const l = key(u, [[0, CHG_L], [0.14, [0.1, 1.18, 0.26]], [RL_REL, [0.09, 1.36, 0.68]], [0.5, [0.1, 1.34, 0.64]], [1, IDLE_L]]), r = key(u, [[0, CHG_R], [0.14, [-0.1, 1.18, 0.26]], [RL_REL, [-0.09, 1.36, 0.68]], [0.5, [-0.1, 1.34, 0.64]], [1, IDLE_R]]);
  A.hand(L, l, { pole: [0.4, -1, -0.2] }); A.hand(R, r, { pole: [0.4, -1, -0.2] });
  const orbP = u < RL_REL ? lerp(ORB_AT, [0, 1.36, 0.78], ease(0.12, RL_REL, u)) : fly([0, 1.36, 0.78], [0, 0.02, 1], 14 * (u - RL_REL) * 1.1);
  A.place('orb', orbP); A.place('spark', orbP, [TAU * u * 3, TAU * u * 2, 0]);
  A.size('orb', 1.5 + 0.6 * ease(0.1, RL_REL, u)); A.size('spark', 1.1 + 0.6 * ease(0.1, RL_REL, u));
  const gone = u > RL_REL && (u - RL_REL) * 1.1 > 0.45; A.show('orb', !gone); A.show('spark', !gone);
});

// ---------------------------------------------------------------- novas, wards, heals
// gathered in and hunched over the hands — then thrown wide open, arched back, up on the toes; a ring of light
// bursting out from the waist and a circle flaring on the ground
const NOVA_REL = 0.46;
defineClip('cast_nova', { name: 'Cast: nova', cat: 'magic', dur: 1.7, loop: false, role: 'mage', cam: CAM_WIDE, props: [{ id: 'halo', at: [0, 1.0, 0] }, { id: 'rune', at: [0, 0.015, 0] }, { id: 'spark', at: [0, 0, 0] }],
  events: [{ u: NOVA_REL, ev: 'release' }], hands: { L: { pose: { claw: 0.5, open: 0.5 } }, R: { pose: { claw: 0.5, open: 0.5 } } },
  handFn: (A, u) => { const o = win(u, 0.42, 0.75, 0.1); A.shape(L, 'spread', o).shape(R, 'spread', o); A.orient(L, [1, 0.4, 0], [0, 0.3, 1], false, o); A.orient(R, [-1, 0.4, 0], [0, 0.3, 1], false, o); },
  face: [[0, 'Focus'], [0.25, 'Snarl', 0.7], [0.75, 'Shout'], [1.2, 'Stern', 0.6]], desc: 'Hunched in over the hands, gathering — then flung wide open, arched back, up on the toes, a ring of light bursting out.' }, (A, u) => {
  const gat = key(u, [[0, 0], [0.1, 0.15], [0.36, 1], [NOVA_REL, 0], [1, 0]]), op = key(u, [[0, 0], [0.36, 0], [NOVA_REL, 1], [0.66, 0.8], [0.9, 0.1], [1, 0]]);
  const toe = key(u, [[0, 0], [0.38, 0], [NOVA_REL, 1], [0.62, 0.8], [0.8, 0], [1, 0]]);
  readyBody(A, 0, { dy: -0.1 * gat + 0.045 * toe, rx: 0.34 * gat - 0.2 * op, liftL: 0.045 * toe, liftR: 0.045 * toe, pitchL: -0.5 * toe, pitchR: -0.5 * toe });
  const l = key(u, [[0, IDLE_L], [0.36, [0.07, 1.16, 0.27]], [NOVA_REL, [0.62, 1.58, 0.12]], [0.68, [0.6, 1.36, 0.06]], [1, IDLE_L]]);
  const r = key(u, [[0, IDLE_R], [0.36, [-0.07, 1.16, 0.27]], [NOVA_REL, [-0.62, 1.58, 0.12]], [0.68, [-0.6, 1.36, 0.06]], [1, IDLE_R]]);
  A.hand(L, l, { pole: [0.5, -0.8, -0.4] }); A.hand(R, r, { pole: [0.5, -0.8, -0.4] });
  A.place('spark', [0, 1.18 - 0.03 * gat, 0.28], [0, 0, TAU * 4 * u]); A.size('spark', 0.2 + 0.9 * ease(0.1, 0.38, u)); A.show('spark', u < NOVA_REL + 0.02);
  const f = ease(NOVA_REL - 0.02, 0.85, u); A.size('halo', 0.5 + 3.2 * f); A.show('halo', u > NOVA_REL - 0.02 && u < 0.85);
  A.size('rune', 0.4 + 1.6 * ease(NOVA_REL - 0.04, 0.6, u)); A.show('rune', u > NOVA_REL - 0.04 && u < 0.92); A.rot('rune', [0, TAU * 0.3 * u, 0]);
});

// both palms shoved out, a barrier of hexes flashing up in front, held a beat, and let go
defineClip('cast_ward', { name: 'Cast: ward', cat: 'magic', dur: 1.8, loop: false, role: 'priest', props: [{ id: 'ward', at: [0, 0, 0.62] }],
  events: [{ u: 0.26, ev: 'release' }], hands: { L: 'flat', R: 'flat' },
  handFn: (A, u) => { const w = win(u, 0.16, 0.78, 0.12); A.shape(L, 'spread', w * 0.6).shape(R, 'spread', w * 0.6); A.orient(L, [0.25, 1, 0.15], FW, false, w); A.orient(R, [-0.25, 1, 0.15], FW, false, w); },
  face: [[0, 'Focus'], [0.35, 'Stern'], [1.4, 'Focus', 0.5]], desc: 'Both palms shoved out flat, a curtain of light-hexes flashing up between the caster and harm, held, and let fall.' }, (A, u) => {
  const p = key(u, [[0, 0], [0.12, -0.25], [0.26, 1], [0.36, 0.85], [0.72, 0.85], [1, 0]]);
  readyBody(A, 0, { rx: 0.08 * p, z: 0.04 * p, dy: -0.02 * pos(p), stepL: 0.05 * ease(0.1, 0.26, u) * (1 - ease(0.75, 1, u)) });
  A.hand(L, key(u, [[0, IDLE_L], [0.12, [0.2, 1.22, 0.16]], [0.26, [0.2, 1.38, 0.6]], [0.36, [0.2, 1.36, 0.56]], [0.72, [0.2, 1.36, 0.56]], [1, IDLE_L]]), { pole: [0.6, -0.8, -0.4] });
  A.hand(R, key(u, [[0, IDLE_R], [0.12, [-0.2, 1.22, 0.16]], [0.26, [-0.2, 1.38, 0.6]], [0.36, [-0.2, 1.36, 0.56]], [0.72, [-0.2, 1.36, 0.56]], [1, IDLE_R]]), { pole: [0.6, -0.8, -0.4] });
  const g = ease(0.2, 0.34, u) * (1 - ease(0.8, 0.96, u)); A.size('ward', 0.4 + 0.6 * ease(0.2, 0.34, u) + 0.02 * osc(u, 9)); A.show('ward', g > 0.02);
});

// the palms lifted, gentle, up past the face; light rising round the body from the feet
defineClip('cast_heal', { name: 'Cast: heal', cat: 'magic', dur: 2.6, loop: false, role: 'priest', cam: CAM_WIDE, props: [{ id: 'halo', at: [0, 0, 0] }, { id: 'halo#2', at: [0, 0, 0] }],
  events: [{ u: 0.45, ev: 'release' }], hands: { L: { pose: { open: 0.5, flat: 0.5 } }, R: { pose: { open: 0.5, flat: 0.5 } } },
  handFn: (A, u) => { const w = win(u, 0.12, 0.85, 0.14); A.orient(L, [0.3, 0.3, 1], UP, false, w); A.orient(R, [-0.3, 0.3, 1], UP, false, w); },
  face: [[0, 'Solemn'], [0.8, 'Warm'], [1.8, 'Smile', 0.6], [2.3, 'Neutral']], desc: 'Palms turned up and lifted slowly from the waist to the brow, eyes closing; rings of warm light rising up the body from the feet.' }, (A, u) => {
  const lift = key(u, [[0, 0], [0.15, 0.1], [0.5, 1], [0.7, 1], [1, 0]]);
  readyBody(A, 0, { rx: -0.1 * lift, dy: 0.015 * lift });
  A.hand(L, key(u, [[0, IDLE_L], [0.15, [0.24, 1.02, 0.28]], [0.5, [0.3, 1.62, 0.32]], [0.7, [0.32, 1.64, 0.3]], [1, IDLE_L]]), { pole: [0.6, -0.8, -0.3] });
  A.hand(R, key(u, [[0, IDLE_R], [0.15, [-0.24, 1.0, 0.26]], [0.5, [-0.3, 1.62, 0.32]], [0.7, [-0.32, 1.64, 0.3]], [1, IDLE_R]]), { pole: [0.6, -0.8, -0.3] });
  for (const [id, o] of [['halo', 0], ['halo#2', 0.22]]) { const f = ease(0.15 + o, 0.75 + o * 0.3, u); A.place(id, [0, 0.1 + 1.6 * f, 0], [0, TAU * (0.5 + o) * u, 0]); A.size(id, 1.2 - 0.4 * f); A.show(id, u > 0.15 + o && f < 0.98); }
});

// fists clenched, a crouch, and up with the power: a flex, the halo flaring at the waist
defineClip('cast_buff', { name: 'Cast: empower', cat: 'magic', dur: 1.5, loop: false, role: 'warlock', props: [{ id: 'halo', at: [0, 0, 0] }],
  events: [{ u: 0.45, ev: 'release' }], hands: readyHands,
  handFn: (A, u) => { const f = win(u, 0.1, 0.82, 0.1); A.shape(L, 'fist', f).shape(R, 'fist', f); },
  face: [[0, 'Focus'], [0.2, 'Snarl'], [0.62, 'Shout'], [1.1, 'Smug', 0.7]], desc: 'Fists clenched and dragged down into a crouch, gathering — then up with a roar and a flex, light flaring round the waist.' }, (A, u) => {
  const cr = key(u, [[0, 0], [0.12, 0.2], [0.36, 1], [0.48, 0], [1, 0]]), up = key(u, [[0, 0], [0.38, 0], [0.5, 1], [0.75, 0.85], [1, 0]]);
  readyBody(A, 0, { dy: -0.09 * cr + 0.02 * up, rx: 0.3 * cr - 0.12 * up });
  A.hand(L, key(u, [[0, IDLE_L], [0.36, [0.2, 0.98, 0.18]], [0.5, [0.38, 1.36, 0.08]], [0.75, [0.38, 1.34, 0.08]], [1, IDLE_L]]), { pole: [0.6, -0.6, -0.4] });
  A.hand(R, key(u, [[0, IDLE_R], [0.36, [-0.2, 0.98, 0.18]], [0.5, [-0.38, 1.36, 0.08]], [0.75, [-0.38, 1.34, 0.08]], [1, IDLE_R]]), { pole: [0.6, -0.6, -0.4] });
  const fl = ease(0.42, 0.55, u); A.size('halo', 0.6 + 2.2 * fl + 0.1 * osc(u, 7)); A.place('halo', [0, 1.0 - 0.3 * cr, 0], [0, TAU * u, 0]); A.show('halo', u > 0.4 && u < 0.92);
});

// ---------------------------------------------------------------- staff and sky
// the staff raised high in both hands and driven butt-first into the ground ahead; a circle of runes blooms from it
const SUM_REL = 0.5, SUM_B = [-0.1, 0.02, 0.42];
defineClip('cast_summon', { name: 'Staff: summon', cat: 'magic', dur: 2.4, loop: false, role: 'druid', cam: CAM_WIDE, props: [STAFF, { id: 'rune', at: [-0.06, 0.015, 0.5] }],
  events: [{ u: SUM_REL, ev: 'release' }], hands: { L: { pose: { open: 0.6, claw: 0.4 }, flex: 0.2 } },
  handFn: (A, u) => A.shape(L, 'grip', ease(0.02, 0.24, u) * (1 - ease(0.66, 0.86, u))),
  face: [[0, 'Solemn'], [0.5, 'Focus'], [1.1, 'Shout'], [1.6, 'Stern'], [2.2, 'Solemn', 0.6]], desc: 'The staff hoisted high in both fists and rammed butt-first into the earth ahead — a ring of runes blazing out from the blow.' }, (A, u) => {
  const h0 = add(STAFF_B, STAFF_D, STAFF_BUTT), dS = nrm([0.02, 1, 0.06]), hSlam = add(SUM_B, dS, STAFF_BUTT);
  const h = key(u, [[0, h0], [0.12, add(h0, [0, 0.12, 0.04])], [0.34, [-0.14, 1.62, 0.3]], [0.4, [-0.14, 1.66, 0.32]], [SUM_REL, hSlam], [0.7, hSlam], [0.84, add(h0, [0.04, 0.1, 0.12])], [1, h0]]);
  const d = keyDir(u, [[0, STAFF_D], [0.12, STAFF_D], [0.34, nrm([0.02, 1, 0.08])], [SUM_REL, dS], [0.7, dS], [0.84, STAFF_D], [1, STAFF_D]]);
  const cr = key(u, [[0, 0], [0.38, -0.3], [SUM_REL, 1], [0.7, 0.8], [0.9, 0], [1, 0]]);
  staffBody(A, 0, { rx: 0.25 * cr, dy: -0.07 * pos(cr), z: 0.06 * pos(cr), ry: 0.1 * pos(cr) });
  A.foot(L, [0.13, 0.02 + 0.05 * win(u, 0.3, 0.46, 0.08), 0.1 * ease(0.32, 0.48, u) * (1 - ease(0.78, 0.98, u))]);
  wield(A, R, h, d, { pole: [0.5, -0.6, -0.6] });
  const on = ease(0.02, 0.24, u) * (1 - ease(0.66, 0.86, u)), lH = add(h, d, -0.17), pl = { pole: [0.5, -0.6, -0.6], slide: false }; // (the left fist under the right: above it, at the top of the hoist, it was 20 cm past the left arm's reach)
  A.hand(L, lerp(STAFF_LH, lH, on), pl); A.aim(L, d, 'w+', false, on);
  A.grip2(L, 'staff', -0.17, pl, sm(0.5, 1, on)); // (the last of the way onto the staff itself, a fist above the right)
  const f = ease(SUM_REL - 0.02, 0.62, u); A.size('rune', 0.05 + 1.15 * f); A.rot('rune', [0, TAU * 0.25 * u, 0]); A.show('rune', u > SUM_REL - 0.02 && u < 0.96);
});

// the right hand flung up at the sky, held there while something gathers — then dragged down at where it's to land
const MET_REL = 0.62;
defineClip('cast_meteor', { name: 'Cast: call down', cat: 'magic', dur: 2.1, loop: false, role: 'mage', cam: CAM_WIDE, props: [{ id: 'fireball', at: [0, 0, 0] }],
  events: [{ u: MET_REL, ev: 'release' }], hands: readyHands,
  handFn: (A, u) => { const p = win(u, 0.18, 0.86, 0.1); A.shape(R, 'spread', win(u, 0.18, 0.55, 0.1)); A.shape(R, 'point', win(u, 0.56, 0.86, 0.06)); A.orient(R, [0, 1, 0.1], FW, false, win(u, 0.22, 0.55, 0.1) * p); },
  face: [[0, 'Focus'], [0.4, 'Surprise', 0.4], [0.8, 'Focus'], [1.3, 'Shout'], [1.7, 'Stern']], desc: 'One hand flung up at the sky and held, fingers spread, while a fire gathers overhead — then dragged down to point at where it falls.' }, (A, u) => {
  const up = key(u, [[0, 0], [0.32, 1], [0.54, 1], [MET_REL, -0.6], [0.8, -0.5], [1, 0]]);
  readyBody(A, 0, { rx: -0.12 * pos(up) + 0.25 * pos(-up), ry: -0.12 * pos(-up), stepL: 0.08 * ease(0.55, MET_REL, u) * (1 - ease(0.85, 1, u)) });
  A.hand(R, key(u, [[0, IDLE_R], [0.14, [-0.24, 1.2, 0.14]], [0.32, [-0.2, 2.02, 0.18]], [0.54, [-0.2, 2.04, 0.16]], [0.58, [-0.17, 1.8, 0.46]], [MET_REL, [-0.14, 1.32, 0.68]], [0.8, [-0.13, 1.2, 0.66]], [1, IDLE_R]]), { pole: [0.6, -0.8, -0.4] });
  A.hand(L, key(u, [[0, IDLE_L], [0.32, [0.3, 1.08, 0.16]], [MET_REL, [0.3, 1.02, 0.0]], [1, IDLE_L]]), { pole: [0.6, -0.8, -0.3] });
  // the fire gathering above the raised hand, then falling far ahead
  const g = ease(0.25, 0.54, u); A.size('fireball', 0.3 + 1.3 * g + 0.1 * osc(u, 9));
  if (u < MET_REL) A.place('fireball', [-0.2, 2.5 + 0.4 * g, 0.2]); else { const f = (u - MET_REL) / 0.25; A.place('fireball', [-0.2 + 0.0 * f, 2.9 - 2.9 * f, 0.2 + 4.5 * f]); }
  A.show('fireball', u > 0.22 && u < MET_REL + 0.25);
});

// a sweep of fire (or frost) across the front: the right palm out flat, swept from right to left, the body turning with it
defineClip('cast_cone', { name: 'Cast: cone sweep', cat: 'magic', dur: 1.5, loop: false, role: 'mage', cam: CAM_WIDE, props: [{ id: 'spell_cone', hand: R, off: [0.05, 0, 0.08] }, inPalm('frost', R, 0.08, 0.06)],
  events: [{ u: 0.3, ev: 'release' }], hands: { R: 'spread', L: { pose: { open: 0.7, claw: 0.3 } } },
  handFn: (A, u) => { const w = win(u, 0.22, 0.72, 0.08); A.orient(R, [0.1, 0.25, 1], FW, false, w); },
  face: [[0, 'Focus'], [0.3, 'Snarl'], [0.95, 'Stern', 0.6]], desc: 'The right palm thrust out flat and swept across the front from right to left, a fan of frost pouring off it, the body turning with it.' }, (A, u) => {
  const sw = key(u, [[0, 0], [0.22, -1], [0.3, -0.9], [0.68, 1], [0.76, 1], [1, 0]]), on = win(u, 0.2, 0.74, 0.08);
  readyBody(A, 0, { ry: (-0.45 * pos(-sw) + 0.4 * pos(sw)) * on - 0.1 * pos(-sw) * (1 - on), rx: 0.08 * on, stepL: 0.06 * on });
  const a = sw < 0 ? sw * 0.85 : sw * 0.5, rP = [Math.sin(a) * 0.62 - 0.12, 1.3, 0.2 + Math.cos(a) * 0.45];
  A.hand(R, lerp(lerp(IDLE_R, [-0.42, 1.24, 0.2], ease(0, 0.2, u)), rP, on), { pole: [0.6, -0.8, -0.4] });
  A.hand(L, key(u, [[0, IDLE_L], [0.25, [0.3, 1.08, 0.02]], [0.75, [0.3, 1.08, 0.02]], [1, IDLE_L]]), { pole: [0.6, -0.8, -0.3] });
  const cn = A.P('spell_cone'); if (cn) cn.holder.scale.set(1 + 0.12 * osc(u, 14), 1 + 0.12 * osc(u, 11), (0.2 + 0.8 * ease(0.2, 0.32, u)) * (1 + 0.08 * osc(u, 9)));
  A.show('spell_cone', on > 0.3); A.size('frost', on > 0.5 ? 1 + 0.15 * osc(u, 12) : 0.3 + 0.7 * on);
});

// ---------------------------------------------------------------- rites
// on one knee, the tome open on the left palm, the right hand drawing glyphs in the air; a circle turning underneath
defineClip('cast_ritual', { name: 'Ritual: read the rite', cat: 'magic', dur: 4, role: 'warlock', cam: CAM_LOW, props: [{ id: 'tome', hand: L }, { id: 'rune', at: [0, 0.015, 0.1] }, { id: 'spark', hand: R, off: [0, 0, 0.1] }],
  hands: { R: 'point' }, handFn: (A, u) => { A.orient(L, [0.1, 0.15, 1], UP, false, 1); A.orient(R, [0, 0.35, 1], DN, false, 0.7); },
  face: [[0, 'Solemn'], [1.5, 'Focus'], [3, 'Solemn']], desc: 'Down on one knee in a turning circle of runes, the grimoire open on one palm, the other hand tracing burning glyphs in the air.' }, (A, u) => {
  KNEEL1(A, { rx: 0.16 + 0.03 * osc(u, 2) }); A.tweak({ ry: -0.04 * osc(u, 1) });
  A.hand(L, [0.12, 0.86 + 0.01 * osc(u, 2), 0.36], { pole: [0.5, -1, -0.2] });
  // a figure of eight, then a stroke down, round the loop
  const a = TAU * u * 2; A.hand(R, [-0.14 + 0.12 * Math.sin(a), 1.0 + 0.07 * Math.sin(2 * a), 0.46 + 0.02 * Math.cos(a)], { pole: [0.6, -0.8, -0.3] });
  A.rot('rune', [0, TAU * u, 0]); A.size('rune', 1.1 + 0.04 * osc(u, 4)); A.size('spark', 0.45 + 0.1 * osc(u, 8)); A.rot('spark', [0, 0, TAU * 8 * u]);
});

// floating a hand's breadth off the ground, toes hanging, arms out and palms down, a slow bob
defineClip('cast_levitate', { name: 'Levitate', cat: 'magic', dur: 3, role: 'mage', props: [{ id: 'rune', at: [0, 0.015, 0] }],
  hands: { L: { pose: { open: 0.6, flat: 0.4 } }, R: { pose: { open: 0.6, flat: 0.4 } } }, handFn: (A) => { A.orient(L, [1, -0.1, 0.4], DN, false, 0.8); A.orient(R, [-1, -0.1, 0.4], DN, false, 0.8); },
  face: [[0, 'Solemn'], [1.5, 'Focus', 0.4]], desc: 'Hanging in the air a hand\'s breadth up, toes pointed down, arms spread palms-down, bobbing slowly over a turning circle.' }, (A, u) => {
  const b = osc(u, 1), hy = 0.2 + 0.03 * b;
  A.body({ y: 0.9 + hy, rx: -0.03, rz: 0.015 * osc(u, 1, 0.25), feet: 0 });
  A.foot(L, [0.1, hy - 0.03 + 0.03 * osc(u, 1, 0.1), 0.0], { pitch: -0.9 }); A.foot(R, [-0.11, hy - 0.05 + 0.03 * osc(u, 1, 0.2), -0.05], { pitch: -0.9 });
  A.hand(L, [0.52, 1.2 + hy - 0.2 + 0.025 * osc(u, 1, 0.15), 0.16], { pole: [0.4, -0.2, -1] }); A.hand(R, [-0.52, 1.2 + hy - 0.2 + 0.025 * osc(u, 1, 0.2), 0.16], { pole: [0.4, -0.2, -1] });
  A.rot('rune', [0, TAU * u, 0]); A.size('rune', 0.75 + 0.04 * osc(u, 2));
});

// a quick crouch, a flash, a hop — gone (the game moves the caster at the release) — and landing in the ready
const BLINK_REL = 0.42;
defineClip('cast_blink', { name: 'Cast: blink', cat: 'magic', dur: 1.2, loop: false, role: 'mage', props: [{ id: 'spark', at: [0, 1.0, 0] }, { id: 'orb', at: [0, 1.0, 0] }],
  events: [{ u: BLINK_REL, ev: 'release' }], hands: readyHands,
  handFn: (A, u) => { const s = win(u, 0.3, 0.55, 0.06); A.shape(L, 'spread', s).shape(R, 'spread', s); },
  face: [[0, 'Focus'], [0.35, 'Stern'], [0.55, 'Surprise', 0.5], [0.85, 'Focus', 0.6]], desc: 'A snap down into a crouch, a flash of light and a hop — the moment to vanish — landing again at the ready.' }, (A, u) => {
  const cr = key(u, [[0, 0], [0.1, 0.15], [0.32, 1], [BLINK_REL, -0.4], [0.56, -0.5], [0.7, 0.55], [0.84, 0.1], [1, 0]]);
  const hop = Math.max(0, key(u, [[0, 0], [0.36, 0], [0.5, 0.12], [0.64, 0], [1, 0]]));
  readyBody(A, 0, { dy: -0.12 * pos(cr) + 0.03 * pos(-cr) + hop, rx: 0.3 * pos(cr) - 0.05 * pos(-cr), liftL: hop, liftR: hop, pitchL: -0.7 * hop / 0.12, pitchR: -0.7 * hop / 0.12 });
  A.hand(L, key(u, [[0, IDLE_L], [0.32, [0.2, 0.96, 0.3]], [BLINK_REL, [0.45, 1.25, 0.12]], [0.6, [0.42, 1.18, 0.1]], [0.8, [0.26, 1.0, 0.2]], [1, IDLE_L]]), { pole: [0.6, -0.8, -0.3] });
  A.hand(R, key(u, [[0, IDLE_R], [0.32, [-0.2, 0.92, 0.26]], [BLINK_REL, [-0.45, 1.22, 0.1]], [0.6, [-0.42, 1.16, 0.08]], [0.8, [-0.26, 0.96, 0.16]], [1, IDLE_R]]), { pole: [0.6, -0.8, -0.3] });
  const f = win(u, BLINK_REL - 0.06, BLINK_REL + 0.14, 0.06);
  A.size('spark', 0.3 + 4 * f); A.rot('spark', [TAU * u * 4, TAU * u * 3, 0]); A.show('spark', f > 0.02);
  A.size('orb', 0.5 + 6 * f); A.show('orb', f > 0.02);
});
