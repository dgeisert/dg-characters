// Ranged: bows, crossbows, thrown blades, javelins and flasks.
// The archer is right-handed: the bow in the left fist (kit.js bowAt), the string drawn by the right hand (A.pull('bow', k):
// the string runs to the drawing fingers while k is 1), the arrow nocked between them ({ id: 'arrow', hand: R, to: L,
// loose: true }: it lies from the nock in the right hand to the bow hand, and doesn't turn either). The quiver rides on
// the back, slung over the right shoulder, its fletching up behind the right ear where the hand finds it.
// Every shot is keyed off the ANCHOR — the drawing hand tucked under the jaw, found from the figure's own face so a
// big cartoon head draws to its own chin — and the bow hand is put out along the line of aim from it, so the arrow
// lies on the line whoever draws it. Loosed things fly off with A.place along their line (and are gone in a moment).
import { defineClip, key, ease, win, sm, osc, pos, lerp, L, R, wield, stance, bowAt, nrm, add, keyDir, T } from './kit.js';
import { registerProps } from '../animprops.js';
import { MB } from '../mb.js';
import * as THREE from '../three.js';

const PI = Math.PI, RX = PI / 2;

// ---------------------------------------------------------------- the crossbow with a working string
// (props.js's crossbow, its bolt left out — a bolt of its own sits in the groove and flies — and its string a part
// of its own: A.pull('xbow', 1) spanned back on the nut, 0 forward against the prod, loosed)
const STEEL2 = '#8e939c', DARK = '#3a3a42', WOOD = '#8a5a34', WOOD2 = '#5e3c22', STRING = '#efe6cc';
const XBOW = (m) => {
  m.boxc(0.05, 0.06, 0.62, WOOD, 0, 0.03, 0.17); m.boxc(0.045, 0.09, 0.16, WOOD2, 0, -0.01, -0.13); m.boxc(0.016, 0.05, 0.04, DARK, 0, -0.03, 0.02);
  m.boxc(0.6, 0.03, 0.035, STEEL2, 0, 0.06, 0.44); for (const k of [-1, 1]) m.boxc(0.1, 0.03, 0.035, STEEL2, k * 0.33, 0.06, 0.42, 0, k * 0.3, 0);
  m.boxc(0.06, 0.06, 0.04, DARK, 0, 0.03, 0.47); m.boxc(0.03, 0.02, 0.02, DARK, 0, 0.068, 0.3); // the nut
  // the stirrup, a loop at the nose for the foot
  m.boxc(0.016, 0.016, 0.12, STEEL2, 0.06, 0.03, 0.54); m.boxc(0.016, 0.016, 0.12, STEEL2, -0.06, 0.03, 0.54); m.boxc(0.136, 0.016, 0.016, STEEL2, 0, 0.03, 0.6);
};
const XBOW_NUT = 0.3, XBOW_PROD = 0.43, XBOW_TIP = 0.37; // where the string sits spanned / loosed; the prod's tips (x)
function xbowFx(mat) {
  const m = new MB(); XBOW(m); const body = new THREE.Mesh(m.geo(), mat); body.castShadow = true;
  const g = new THREE.Group(); g.add(body);
  const sg = new THREE.BoxGeometry(1, 0.005, 0.005), sm2 = new THREE.MeshLambertMaterial({ color: STRING });
  const a = new THREE.Mesh(sg, sm2), b = new THREE.Mesh(sg, sm2); g.add(a, b);
  g.userData.follow = (P, rec) => {
    const z = XBOW_PROD + (XBOW_NUT - XBOW_PROD) * Math.max(0, Math.min(1, rec.pull || 0)), dz = 0.41 - z, L2 = Math.hypot(XBOW_TIP, dz);
    for (const [s, k] of [[a, 1], [b, -1]]) { s.position.set(k * XBOW_TIP / 2, 0.072, z + dz / 2); s.rotation.set(0, Math.atan2(dz, XBOW_TIP) * k, 0); s.scale.set(L2, 1, 1); }
  };
  return g;
}
registerProps({ fx: { xbow: xbowFx }, hold: { xbow: { pose: 'grip', at: [0, -0.03, 0.0] } } });

// ---------------------------------------------------------------- shared
const QUIVER = { id: 'quiver', torso: [-0.07, 0.28, -0.16], rot: [0.12, 0, 0.55] };
const ARROW = { id: 'arrow', hand: R, to: L, loose: true }, BOW = { id: 'bow', hand: L };
const BOW_PROPS = [ARROW, BOW, QUIVER];
const BOW_HANDS = { L: 'grip', R: { pose: 'pinch', flex: 0.1 } };
// the archer's feet: side-on to the mark, the left foot ahead (planted through the whole family: nothing slides)
const BOW_FEET = (A) => { A.foot(L, [0.07, 0.02, 0.18]); A.foot(R, [-0.13, 0.02, -0.15]); };
// the anchor: the drawing hand under the right side of the jaw (person frame, after the body is posed)
const anchor = (A) => { const c = A.toBody(A.face('chin')); return [c[0] + 0.05, c[1] + 0.01, c[2] - 0.02]; };
// where the fletching is, over the right shoulder (person frame)
const quiverTop = (A) => A.toBody([-0.22, 0.66, -0.15]);
const READY_BOW = [0.19, 1.0, 0.34], READY_D = nrm([0.25, -0.55, 0.8]), READY_CANT = 0.55;
const DRAW = 0.66; // anchor → bow hand, along the line (a full draw)
// the ready pose's arrow: nocked, the drawing fingers on the string just behind the bow hand
const nockAt = (bow, d, back = 0.11) => add(bow, d, -back);
// the bow family's body: idle (f 0) to full draw side-on (f 1); pitch tips the line up (a volley), b breath
function bowBody(A, f, o = {}) {
  const lean = o.lean || 0;
  A.body({ y: 0.9 + (o.dy || 0), ry: -0.4 - 0.62 * f + (o.ry || 0), rx: 0.05 - 0.07 * f - lean + (o.rx || 0), rz: -0.03 * f + (o.rz || 0), x: o.x || 0, z: -0.01 * f, hips: 0.5, feet: 0 });
  BOW_FEET(A);
}
// the drawing arm's elbow: down and in at the ready (0), back and up level with the shoulder at the anchor (1)
const drawPole = (k) => ({ pole: lerp([0.3, -1, -0.25], [0.15, 0.05, -1], k) });
// the line of aim at pitch p (up), and the bow hand out along it from the anchor
const aimLine = (p) => nrm([0.08, Math.sin(p), Math.cos(p)]);

// ---------------------------------------------------------------- the bow
defineClip('bow_idle', { name: 'Bow: ready', cat: 'ranged', dur: 2.6, role: 'ranger', props: BOW_PROPS, hands: BOW_HANDS, cam: { yaw: 0.9 }, lockFeet: true,
  face: [[0, 'Focus', 0.5], [1.6, 'Neutral']], desc: 'Arrow on the string, the bow held low and canted across the body, eyes on the treeline.' }, (A, u) => {
  bowBody(A, 0, { dy: 0.005 * osc(u, 2), rx: 0.01 * osc(u, 1) });
  const b = add(READY_BOW, [0, 0.012 * osc(u, 1, 0.2), 0.008 * osc(u, 1)]);
  bowAt(A, b, READY_D, READY_CANT, { pole: [0.5, -0.8, -0.2] });
  A.hand(R, nockAt(b, READY_D), { pole: [0.3, -1, -0.3] }); A.pull('bow', 1);
});

// idle (0) → drawn (1) for the drawing hand and the bow, on the way up (k) — shared by draw, shoot and volley
function raiseAndDraw(A, k, d, pitch = 0) {
  const anc = anchor(A), line = aimLine(pitch), bowUp = add(anc, line, DRAW);
  const up = sm(0, 0.55, k), dr = sm(0.3, 1, k);
  const bp = lerp(READY_BOW, bowUp, up), bd = nrm(lerp(READY_D, line, up));
  bowAt(A, bp, bd, READY_CANT * (1 - up), { pole: [0.5, -0.8, -0.2] });
  // the fingers come back along the arrow from the nock to the anchor (out a little round the face, not through it)
  const nock = nockAt(bp, bd), mid = add(lerp(nock, anc, 0.5), [-0.06, 0.0, 0]);
  const fr = dr < 0.5 ? lerp(nock, mid, dr * 2) : lerp(mid, anc, (dr - 0.5) * 2);
  A.hand(R, fr, drawPole(dr));
  return { anc, line, bow: bp };
}

defineClip('bow_draw', { name: 'Bow: draw', cat: 'ranged', dur: 1.2, loop: false, role: 'ranger', props: BOW_PROPS, hands: BOW_HANDS, cam: { yaw: 1.0 }, lockFeet: true,
  face: [[0, 'Focus', 0.5], [0.5, 'Aim']], desc: 'Up from the ready, turning side-on, the string hauled back to the jaw and held.' }, (A, u) => {
  const k = ease(0.05, 0.85, u);
  bowBody(A, k);
  raiseAndDraw(A, k);
  A.pull('bow', 1);
});

defineClip('bow_aim', { name: 'Bow: hold at full draw', cat: 'ranged', dur: 2.4, role: 'ranger', props: BOW_PROPS, hands: BOW_HANDS, cam: { yaw: 1.0 }, lockFeet: true,
  face: [[0, 'Aim']], desc: 'Side-on at full draw, the string at the jaw, the bow arm trembling a little as the breath is let half out.' }, (A, u) => {
  const tr = 0.004 * osc(u, 7) + 0.003 * osc(u, 11, 0.3);
  bowBody(A, 1, { dy: 0.004 * osc(u, 1), rx: 0.008 * osc(u, 1, 0.25) });
  const anc = anchor(A), line = aimLine(0.01 * osc(u, 2));
  bowAt(A, add(add(anc, line, DRAW), [tr, 0.6 * tr, 0]), line, 0, { pole: [0.5, -0.8, -0.2] });
  A.hand(R, add(anc, [0, 0, -0.004 * osc(u, 1)]), drawPole(1)); A.pull('bow', 1);
});

// a whole shot from the ready: draw, anchor, loose, the hand flying back past the ear; then the next arrow from the
// quiver, nocked, and down to the ready again. pitch: the line of aim (a volley tips it well up). LO: when it's loosed
function shot(A, u, dur, LO, pitch = 0, lean = 0) {
  const up = ease(0.04, LO - 0.12, u) * (1 - ease(LO + 0.1, LO + 0.32, u)); // the bow up and the body side-on
  bowBody(A, up, { lean: lean * up, rx: 0.04 * key(u, [[0, 0], [LO - 0.02, 0], [LO + 0.03, -1], [LO + 0.2, 0], [1, 0]]) });
  const anc = anchor(A), line = aimLine(pitch * up);
  // the bow: up along the line; at the loose it kicks forward and down a touch (the bow hand follows through)
  const kick = key(u, [[0, 0], [LO, 0], [LO + 0.03, 1], [LO + 0.15, 0.3], [1, 0]]);
  const bp = add(lerp(READY_BOW, add(anc, line, DRAW), up), [0.01 * kick, -0.03 * kick, 0.02 * kick]), bd = nrm(lerp(READY_D, line, up));
  bowAt(A, bp, bd, READY_CANT * (1 - up), { pole: [0.5, -0.8, -0.2] });
  // the drawing hand
  const nock = nockAt(bp, bd), past = add(anc, [-0.08, 0.04, -0.15]), q = quiverTop(A), over = add(q, [0.02, 0.05, 0.14]);
  const D = LO - 0.12, NK = Math.min(0.96, LO + 0.43); // full draw by here (then held to the loose); the next arrow on the string by NK
  const ks = [[0, nock], [0.04, nock], [D * 0.55, add(lerp(nock, anc, 0.5), [-0.05, 0, 0])], [D, anc], [LO, anc], [LO + 0.035, past], [LO + 0.09, add(past, [-0.01, 0.03, 0.02])],
    [LO + 0.2, over], [LO + 0.25, q], [LO + 0.3, add(q, [-0.2, 0.0, 0.2])], [LO + 0.37, [-0.26, 1.3, 0.36]], [NK, nock], [1, nock]];
  const pk = key(u, [[0, 0], [0.04, 0], [D, 1], [LO + 0.29, 1], [LO + 0.37, 0], [1, 0]]);
  A.hand(R, key(u, ks), drawPole(pk));
  // the string: on the fingers till the loose, then snapped home; caught again as the next arrow is nocked
  A.pull('bow', u < LO ? 1 : u < NK - 0.03 ? 0 : sm(NK - 0.03, NK + 0.01, u));
  // the arrow: flies from the loose, a new one drawn out of the quiver and carried to the string
  const tf = (u - LO) * dur;
  if (u >= LO && tf < 0.12) {
    const p = add(anc, line, 0.1 + 45 * tf); p[1] += -2 * tf * tf;
    A.place('arrow', p, [-Math.asin(line[1]), Math.atan2(line[0], line[2]), 0]);
  } else if (u >= LO) A.show('arrow', u > LO + 0.24);
}

defineClip('bow_shoot', { name: 'Bow: shoot', cat: 'ranged', dur: 2.0, loop: false, role: 'ranger', props: BOW_PROPS, hands: BOW_HANDS, cam: { yaw: 1.0 }, lockFeet: true,
  events: [{ u: 0.5, ev: 'loose' }], face: [[0, 'Focus', 0.5], [0.35, 'Aim'], [1.05, 'Focus', 0.6]],
  desc: 'Up and side-on, drawn to the jaw, loosed — the hand flicking back past the ear — and the next arrow out of the quiver and on the string.' }, (A, u) => {
  shot(A, u, 2.0, 0.5);
});

defineClip('bow_volley', { name: 'Bow: volley', cat: 'ranged', dur: 2.3, loop: false, role: 'ranger', props: BOW_PROPS, hands: BOW_HANDS, cam: { yaw: 1.1, y: 1.2, dist: 6 }, lockFeet: true,
  events: [{ u: 0.5, ev: 'loose' }], face: [[0, 'Focus', 0.5], [0.4, 'Stern'], [1.3, 'Focus', 0.6]],
  desc: 'Leaning back, the bow raised high to the sky, a long draw, and the arrow sent up to fall on them from above.' }, (A, u) => {
  shot(A, u, 2.3, 0.5, 0.72, 0.14);
});

// three fast shots from full draw, the spares held in the bow hand along the grip (the speed archer's way): loosed,
// the next taken off the bow hand, nocked, drawn short and loosed again
const RAPID_LO = 0.07;
const SPARE = (k) => ({ id: 'arrow#' + k, hand: L, loose: true, off: [0.012 * k - 0.012, -0.03 - 0.01 * k, -0.26] });
defineClip('bow_rapid', { name: 'Bow: rapid fire', cat: 'ranged', dur: 3.0, loop: false, role: 'ranger', props: [ARROW, SPARE(1), SPARE(2), SPARE(3), BOW, QUIVER], hands: BOW_HANDS, cam: { yaw: 1.0 }, lockFeet: true,
  events: [0, 1, 2].map((k) => ({ u: (k + RAPID_LO) / 3, ev: 'loose', n: k + 1 })), face: [[0, 'Aim'], [0.3, 'Stern'], [2.7, 'Aim']],
  desc: 'From full draw, three arrows as fast as the hand can fly, the spares held along the bow: loose, take, nock, draw, loose.' }, (A, u) => {
  const n = Math.min(2, Math.floor(u * 3)), c = u * 3 - n, cd = 1.0, LO = RAPID_LO;
  const kick = key(c, [[0, 0], [LO, 0], [LO + 0.06, 1], [LO + 0.3, 0.2], [0.8, 0], [1, 0]]);
  bowBody(A, 1, { rx: -0.03 * kick, dy: -0.004 * kick });
  const anc = anchor(A), line = aimLine(0.02 * kick), bp = add(add(anc, line, DRAW), [0.01 * kick, -0.04 * kick, 0.02 * kick]);
  bowAt(A, bp, line, 0.12 * kick, { pole: [0.5, -0.8, -0.2] });
  const nock = nockAt(bp, line, 0.14), past = add(anc, [-0.07, 0.04, -0.12]), take = add(add(bp, line, -0.07), [-0.02, -0.06, 0]);
  A.hand(R, key(c, [[0, anc], [LO, anc], [LO + 0.07, past], [0.25, add(lerp(anc, take, 0.4), [-0.1, -0.1, 0])], [0.37, take], [0.4, take], [0.5, nock], [0.53, nock], [0.84, anc], [1, anc]]),
    drawPole(key(c, [[0, 1], [0.15, 1], [0.36, 0.6], [0.5, 0.6], [0.84, 1], [1, 1]])));
  A.pull('bow', c < LO ? 1 : c < 0.5 ? 0 : sm(0.5, 0.53, c));
  for (let k = 1; k <= 3; k++) A.show('arrow#' + k, n < k - 1 || (n === k - 1 && c < 0.37));
  const tf = (c - LO) * cd;
  if (c >= LO && tf < 0.1) { const p = add(anc, line, 0.1 + 45 * tf); A.place('arrow', p, [-Math.asin(line[1]), Math.atan2(line[0], line[2]), 0]); }
  else if (c >= LO) A.show('arrow', c > 0.37);
});

// ---------------------------------------------------------------- the crossbow
// held like a rifle — the right hand on the grip, the left under the fore-stock, the stock at the cheek to aim — and
// spanned with a foot in the stirrup. A bolt of its own lies in the groove (in the right hand's frame, so it stays put)
// (in the trigger fist and pointed along the line of the shot by it — A.aim — with the fore hand put on that line: a
// prop laid between two fists drifts with every reach that falls a little short, and the bolt goes into the ground)
const XB = { id: 'xbow', hand: R }, XBOLT = { id: 'bolt', hand: R, loose: true, off: [0, 0.105, 0.14] };
const XB_PROPS = [XBOLT, XB];
const XB_FEET = (A) => { A.foot(L, [0.15, 0.02, 0.19]); A.foot(R, [-0.13, 0.02, -0.07]); };
const XB_REST_R = [-0.2, 1.0, 0.18], XB_REST_L = [-0.05, 0.95, 0.5];
const xbBody = (A, o = {}) => { A.body({ y: 0.9 + (o.dy || 0), ry: -0.22 - 0.16 * (o.f || 0), rx: 0.05 + 0.04 * (o.f || 0) + (o.rx || 0), z: o.z || 0, hips: 0.25, feet: 0 }); XB_FEET(A); };
// the aim: the butt seated in the right shoulder's pocket (raised towards the eye as far as a shoulder goes, so a big
// cartoon head sights down it rather than the stock running through its jaw), the tiller laid straight ahead of the
// figure — not of the turned torso, or every bolt would go wide to the right. Returns [trigger hand, fore-stock hand,
// the line] in the person's frame. (The prop's butt is 0.21 behind the trigger fist: props.js's crossbow.)
const XB_BUTT = 0.21;
// the crossbow along d, upright (the prod level, the trigger fist's palm in towards the stock)
const xbPoint = (A, d) => A.orient(R, d, nrm(cross(thumbUp(d), d)));
// the fore hand under the tiller, 20 cm ahead of the trigger fist: closed on the stock itself, where the trigger hand's
// wrist really has it (anims.js grip2) — sent to a mark beside where the stock was meant to be, it hung 2–5 cm off it
const XB_FORE = { slide: false, pole: [0.4, -1, 0.2] }, xbFore = (A, w = 1) => A.grip2(L, 'xbow', 0.2, XB_FORE, w);
const xbAim = (A, pitch = 0) => {
  const e = A.face('eyes'), sh = A.toBody([-0.15, 0.46, 0.0]), eye = A.toBody([e[0], e[1], e[2]]);
  const butt = [sh[0] + 0.045, Math.min(eye[1] - 0.07, sh[1] + 0.17), Math.max(sh[2] + 0.07, eye[2] - 0.02)];
  const d = [0, Math.sin(pitch), Math.cos(pitch)];
  return [add(butt, d, XB_BUTT), add(add(butt, d, XB_BUTT + 0.2), [0.02, -0.005, 0], 1), d];
};

defineClip('crossbow_idle', { name: 'Crossbow: ready', cat: 'ranged', dur: 2.4, role: 'crossbowman', props: XB_PROPS, cam: { yaw: 0.9 }, lockFeet: true,
  face: [[0, 'Stern', 0.6]], desc: 'Spanned and loaded, the crossbow held low across the hips, nose down, finger off the trigger.' }, (A, u) => {
  xbBody(A, { dy: 0.005 * osc(u, 2) });
  A.hand(R, add(XB_REST_R, [0, 0.008 * osc(u, 1), 0])); A.hand(L, add(XB_REST_L, [0.004 * osc(u, 1, 0.3), 0.01 * osc(u, 1), 0]));
  xbPoint(A, XB_REST_F); A.pull('xbow', 1); xbFore(A);
});

defineClip('crossbow_aim', { name: 'Crossbow: aim', cat: 'ranged', dur: 2.4, role: 'crossbowman', props: XB_PROPS, cam: { yaw: 1.2 }, lockFeet: true,
  face: [[0, 'Aim']], desc: 'Stock to the cheek, the bolt laid on the mark down the groove, breathing out slow.' }, (A, u) => {
  xbBody(A, { f: 1, dy: 0.004 * osc(u, 1) });
  const [r, l, d] = xbAim(A), b = 0.004 * osc(u, 1);
  A.hand(R, add(r, [0, b, 0]), { pole: [1, -0.6, 0.1] }); A.hand(L, add(l, [0.002 * osc(u, 3), b + 0.002 * osc(u, 5), 0]), { pole: [0.4, -1, 0.2] });
  xbPoint(A, d); A.pull('xbow', 1); xbFore(A);
});

defineClip('crossbow_fire', { name: 'Crossbow: shoot', cat: 'ranged', dur: 1.7, loop: false, role: 'crossbowman', props: XB_PROPS, cam: { yaw: 1.2 }, lockFeet: true,
  events: [{ u: 0.4, ev: 'loose' }], face: [[0, 'Stern', 0.6], [0.3, 'Aim'], [0.75, 'Stern', 0.7]],
  desc: 'Up to the cheek, a breath, the trigger squeezed — the prod slaps forward and the stock kicks into the shoulder — and down again, spent.' }, (A, u) => {
  const LO = 0.4, up = ease(0.04, 0.3, u) * (1 - ease(0.62, 0.96, u));
  const kick = key(u, [[0, 0], [LO, 0], [LO + 0.025, 1], [LO + 0.18, 0.15], [1, 0]]);
  xbBody(A, { f: up, rx: -0.06 * kick, z: -0.02 * kick });
  const [r, l, d0] = xbAim(A, 0.06 * kick);
  const kr = [0, 0.02 * kick, -0.05 * kick], kl = [0, 0.04 * kick, -0.05 * kick];
  A.hand(R, add(lerp(XB_REST_R, r, up), kr), { pole: lerp([0.35, -0.55, -1], [1, -0.6, 0], up) });
  A.hand(L, add(lerp(XB_REST_L, l, up), kl), { pole: [0.3, -1, 0] });
  xbPoint(A, nrm(lerp(XB_REST_F, d0, up))); A.pull('xbow', u < LO ? 1 : 0); xbFore(A);
  const tf = (u - LO) * 1.7;
  if (u >= LO && tf < 0.09) { const d = d0, p = add(add(r, [0, 0.105, 0]), d, 0.14 + 60 * tf); A.place('bolt', p, [-Math.asin(d[1]), Math.atan2(d[0], d[2]), 0]); }
  else if (u >= LO) A.show('bolt', false);
});

// spanning it: nose down, a foot in the stirrup, the string hauled back onto the nut with the left hand, a bolt from the
// belt laid in the groove, and up to the ready. (Held in the right hand alone, turned by the fist: the left is busy.)
const thumbUp = (f) => nrm([-f[0] * f[1], 1 - f[1] * f[1], -f[2] * f[1]]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const XB_REST_F = nrm([XB_REST_L[0] - XB_REST_R[0], XB_REST_L[1] - XB_REST_R[1], XB_REST_L[2] - XB_REST_R[2]]);
defineClip('crossbow_reload', { name: 'Crossbow: span & reload', cat: 'ranged', dur: 3.0, loop: false, role: 'crossbowman', cam: { yaw: 1.3, dist: 5 }, lockFeet: false,
  props: [{ id: 'bolt#g', hand: R, off: [0, 0.105, 0.14] }, { id: 'bolt', hand: L }, { id: 'xbow', hand: R }], hands: { R: 'grip', L: 'claw' },
  events: [{ u: 0.52, ev: 'spanned' }, { u: 0.8, ev: 'loaded' }], face: [[0, 'Stern', 0.6], [0.6, 'Pain', 0.7], [1.6, 'Focus'], [2.6, 'Stern', 0.6]],
  desc: 'Nose to the ground and a boot in the stirrup, the string dragged back onto the nut with a grunt, a bolt from the belt laid in the groove, and up again.' }, (A, u) => {
  const dn = ease(0.03, 0.18, u) * (1 - ease(0.82, 0.98, u)), heave = win(u, 0.3, 0.54, 0.1);
  A.body({ y: 0.9 - 0.15 * dn + 0.04 * heave, ry: -0.22 * (1 - dn) + 0.1 * dn, rx: 0.05 + 0.42 * dn - 0.1 * heave, z: 0.08 * dn, x: 0.02 * dn, hips: 0.25, feet: 0 });
  // the crossbow, in the right fist: from the ready, tipped nose-down with the stirrup on the ground in front
  const f = nrm(lerp(XB_REST_F, [0.0, -0.93, 0.36], dn)), rp = lerp(XB_REST_R, [0.09, 0.62, 0.33], dn), t = thumbUp(f);
  A.hand(R, rp, { pole: [0.35, -0.55, -1] }); A.orient(R, f, nrm(cross(t, f)));
  // a boot in the stirrup (the left foot up and into it, and back)
  const st = add(rp, f, 0.6), inS = ease(0.12, 0.22, u) * (1 - ease(0.8, 0.9, u)), lift = win(u, 0.1, 0.24, 0.08) + win(u, 0.78, 0.92, 0.08);
  A.foot(L, add(lerp([0.15, 0.02, 0.19], [st[0] + 0.02, 0.04, st[2] - 0.02], inS), [0, 0.08 * lift, 0])); A.foot(R, [-0.13, 0.02, -0.07]);
  // the string: grabbed up past the prod, dragged back onto the nut
  const pull = sm(0.3, 0.52, u), S = (k) => add(add(rp, f, XBOW_PROD + (XBOW_NUT - XBOW_PROD) * k), t, 0.11);
  const belt = A.toBody([0.2, 0.05, 0.08]), groove = add(add(rp, f, 0.3), t, 0.13);
  A.hand(L, key(u, [[0, XB_REST_L], [0.1, XB_REST_L], [0.25, add(S(0), [0.02, 0.06, 0.04])], [0.3, S(0)], [0.52, S(1)], [0.56, add(S(1), [0.06, 0.04, 0])], [0.64, belt], [0.68, belt], [0.76, add(groove, [0.03, 0.06, 0.02])], [0.8, groove], [0.86, add(groove, [0.04, 0.04, 0.06])], [0.96, XB_REST_L], [1, XB_REST_L]]), { pole: [0.6, -0.8, -0.2] });
  A.pull('xbow', u < 0.3 ? 0 : pull);
  A.show('bolt', u > 0.66 && u < 0.8); A.show('bolt#g', u >= 0.8);
});

// ---------------------------------------------------------------- thrown
// each from the fighting stance (kit.js stance) with the thing in the right hand, the weight rocked back onto the right
// foot for the wind-up and stepped forward onto the left for the throw, the arm whipping through (the body turning
// first, the hand after) and on across the body. The thrown thing flies off from where the hand let it go.
const fly = (A, id, p0, v, tf, spin = 0, g = 9.8, life = 0.35) => {
  if (tf < 0) return; if (tf > life) { A.show(id, false); return; }
  const p = [p0[0] + v[0] * tf, p0[1] + v[1] * tf - 0.5 * g * tf * tf, p0[2] + v[2] * tf], vy = v[1] - g * tf;
  A.place(id, p, [-Math.atan2(vy, Math.hypot(v[0], v[2])) + spin * tf, Math.atan2(v[0], v[2]), 0]);
};

defineClip('throw_knife', { name: 'Throw a knife', cat: 'ranged', dur: 1.3, loop: false, role: 'rogue', props: ['throwing_knife'], cam: { yaw: 1.1 }, lockFeet: true,
  events: [{ u: 0.44, ev: 'release' }], face: [[0, 'Focus', 0.6], [0.25, 'Snarl', 0.6], [0.7, 'Smug', 0.6]],
  desc: 'The blade cocked back by the ear, a snap of the arm and the wrist, and it spins away — the hand already at the belt for the next.' }, (A, u) => {
  const REL = 0.44, wind = win(u, 0.1, REL - 0.06, 0.12), thr = ease(REL - 0.08, REL + 0.06, u) * (1 - ease(0.6, 0.95, u));
  stance(A, { ry: -0.2 - 0.35 * wind + 0.45 * thr, rx: 0.08 - 0.06 * wind + 0.12 * thr, z: 0.04 * thr - 0.02 * wind, stepL: 0.07 * ease(REL - 0.1, REL, u), lift: 0.05 * win(u, REL - 0.14, REL - 0.02, 0.06) });
  const rest = [-0.25, 1.02, 0.22], cock = [-0.27, 1.6, -0.06], rel = [-0.1, 1.44, 0.52], fol = [0.06, 1.08, 0.42], belt = [-0.24, 0.96, 0.02];
  const p = key(u, [[0, rest], [0.1, rest], [REL - 0.12, cock], [REL - 0.05, [-0.22, 1.64, 0.18]], [REL, rel], [REL + 0.12, fol], [0.68, add(fol, [-0.05, -0.02, 0])], [0.84, belt], [0.88, belt], [1, rest]]);
  const d = keyDir(u, [[0, [0, 0.2, 1]], [0.1, [0, 0.4, 1]], [REL - 0.12, [0, 1, -0.4]], [REL - 0.05, [0, 1, 0.4]], [REL, [0, 0.1, 1]], [REL + 0.12, [0.3, -0.4, 1]], [0.84, [0, -1, 0.3]], [1, [0, 0.2, 1]]]);
  A.hand(R, p, { pole: [0.5, -0.9, -0.6] }); A.aim(R, d, 'w+', false, 1 - ease(REL, REL + 0.08, u) * (1 - ease(0.78, 0.88, u)));
  A.hand(L, key(u, [[0, [0.24, 1.05, 0.22]], [0.1, [0.24, 1.05, 0.22]], [REL - 0.12, [0.24, 1.38, 0.42]], [REL + 0.12, [0.3, 1.02, 0.02]], [0.75, [0.26, 1.02, 0.12]], [1, [0.24, 1.05, 0.22]]]));
  fly(A, 'throwing_knife', rel, [0, 0.6, 14], (u - REL) * 1.3, -28, 9.8, 0.25);
  if (u > REL + 0.2) A.show('throwing_knife', u > 0.86);
});

defineClip('throw_javelin', { name: 'Throw a javelin', cat: 'ranged', dur: 2.0, loop: false, role: 'ranger', props: ['javelin'], cam: { yaw: 1.4, dist: 6.5 }, lockFeet: true,
  events: [{ u: 0.5, ev: 'release' }], face: [[0, 'Focus', 0.6], [0.3, 'Stern'], [0.9, 'Shout', 0.7], [1.3, 'Focus', 0.5]],
  desc: 'Carried at the shoulder, drawn back to arm\'s length as the weight rocks back, a long stride, and whipped over the top with a shout.' }, (A, u) => {
  const REL = 0.5, wind = win(u, 0.14, REL - 0.05, 0.14), thr = ease(REL - 0.09, REL + 0.05, u) * (1 - ease(0.66, 0.98, u));
  const step = ease(0.3, REL - 0.04, u) * (1 - ease(0.72, 0.98, u));
  stance(A, { ry: -0.2 - 0.55 * wind + 0.6 * thr, rx: 0.06 - 0.14 * wind + 0.24 * thr, dy: -0.03 * step, z: -0.04 * wind + 0.1 * thr, stepL: 0.2 * step, lift: 0.1 * win(u, 0.3, REL - 0.06, 0.08) });
  const carry = [-0.22, 1.56, -0.03], back = [-0.32, 1.52, -0.44], over = [-0.18, 1.78, 0.08], rel = [-0.08, 1.7, 0.48], fol = [0.1, 0.9, 0.62], rest = [-0.25, 1.0, 0.16];
  const p = key(u, [[0, carry], [0.12, carry], [REL - 0.1, back], [REL - 0.035, over], [REL, rel], [REL + 0.08, [-0.02, 1.36, 0.66]], [REL + 0.18, fol], [0.78, add(fol, [-0.06, -0.04, -0.06])], [1, rest]]);
  const d = keyDir(u, [[0, [0, 0.15, 1]], [REL - 0.1, [0, 0.28, 1]], [REL, [0, 0.12, 1]], [REL + 0.18, [0.15, -0.35, 1]], [1, [0, -0.3, 1]]]);
  // (once it's gone the hand is let go of the javelin's line: an empty hand follows through as it likes)
  A.hand(R, p, { pole: [0.6, -0.8, -0.4] }); A.aim(R, d, 'w+', false, 1 - ease(REL, REL + 0.08, u));
  // the off arm: reaching out at the mark on the wind-up, then pulled hard down to the hip (torso frame) as the body turns over
  const lt = A.toBody([0.3, 0.14, 0.1]), lr = [0.24, 1.05, 0.2];
  A.hand(L, key(u, [[0, lr], [0.12, lr], [REL - 0.1, [0.28, 1.48, 0.5]], [REL - 0.02, [0.34, 1.25, 0.3]], [REL + 0.14, lt], [0.75, lt], [1, lr]]), { pole: [0.5, -0.6, -0.8] });
  fly(A, 'javelin', add(rel, [0, 0, -0.3]), [0, 4.5, 17], (u - REL) * 2.0, 0, 9.8, 0.45);
  if (u > REL + 0.25) A.show('javelin', false);
});

defineClip('throw_flask', { name: 'Throw a flask', cat: 'ranged', dur: 1.5, loop: false, role: 'rogue', props: ['flask'], cam: { yaw: 1.2, dist: 6 }, lockFeet: true,
  events: [{ u: 0.45, ev: 'release' }], face: [[0, 'Focus', 0.6], [0.3, 'Scheming', 0.6], [0.7, 'Smug', 0.5]],
  desc: 'A potion — or something worse — swung back low and lobbed underarm in a high arc, and another out of the bandolier.' }, (A, u) => {
  const REL = 0.45, wind = win(u, 0.08, REL - 0.08, 0.14), thr = ease(REL - 0.1, REL + 0.05, u) * (1 - ease(0.62, 0.95, u));
  stance(A, { ry: -0.2 - 0.3 * wind + 0.3 * thr, rx: 0.1 + 0.12 * wind - 0.08 * thr, dy: -0.05 * wind, z: -0.03 * wind + 0.06 * thr, stepL: 0.06 * ease(REL - 0.12, REL, u), lift: 0.04 * win(u, REL - 0.16, REL - 0.04, 0.06) });
  const rest = [-0.24, 1.02, 0.24], low = [-0.3, 0.82, -0.28], rel = [-0.12, 1.32, 0.5], fol = [-0.13, 1.5, 0.56], belt = [-0.22, 1.0, 0.04];
  A.hand(R, key(u, [[0, rest], [0.06, rest], [REL - 0.14, low], [REL - 0.06, [-0.28, 0.9, 0.12]], [REL, rel], [REL + 0.12, fol], [0.7, add(fol, [0, -0.1, 0])], [0.86, belt], [0.9, belt], [1, rest]]), { pole: [0.3, -1, -0.3] });
  A.hand(L, key(u, [[0, [0.24, 1.08, 0.24]], [0.08, [0.24, 1.08, 0.24]], [REL - 0.08, [0.28, 1.25, 0.4]], [REL + 0.1, [0.28, 1.0, 0.0]], [1, [0.24, 1.08, 0.24]]]));
  fly(A, 'flask', rel, [0, 4.2, 6], (u - REL) * 1.5, -9, 9.8, 0.5);
  if (u > REL + 0.33) A.show('flask', u > 0.88);
});
