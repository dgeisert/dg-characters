// The authoring kit for the RPG clips (src/rpg/melee.js, ranged.js, magic.js): the anims.js kit, plus the few things
// every fighter shares — a weapon held along its line, a haft in both hands, the fighting stance, a step in.
// Targets are the person's own frame, as everywhere (x their left, y up, z forward, metres at height 1); a weapon's
// line d runs from the pommel (the butt) to the point (the head), and the hand is turned to carry it there.
import { KIT, key, ease, win, sm, osc, cosc, pos, mag, peck, defineClip } from '../anims.js';
export { key, ease, win, sm, osc, cosc, pos, mag, peck, defineClip, KIT };
export const { lerp, clamp, tw, T, elb, arc, STAND, KNEEL1, KNEEL2, KNEEL_FOOT, SQUAT, FALL, UP, DN, FW, BK, INL, INR, CAM_FIGHT, CAM_LOW, CAM_WIDE, CAM_FLOOR_F, CAM_FLOOR_B, PI, TAU } = KIT;
export const L = 'L', R = 'R';
export const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
// a direction from yaw (+ to the left) and pitch (+ up), for keying a blade's line by angle
export const dirOf = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
// keying a line (a direction) as a direction: the keys' directions, interpolated, made unit again
export const keyDir = (u, ks) => nrm(key(u, ks));

// a weapon in hand s at p, its line along d (the thumb's end of the handle towards d, always)
export function wield(A, s, p, d, o) { A.hand(s, p, o); A.aim(s, d, 'w+'); }
// a haft in both hands: the right hand at p (nearer the head), the left gap further back down the line; both thumbs up it.
// The left is closed on the haft itself, where the right hand's wrist really has it (anims.js grip2): put at the right
// hand's target less the gap, its grip sat a hand's breadth off the handle and further as the blow turned the wrist.
// (Where the left arm can't have it there — out of reach, or folded shut under its own shoulder — the right hand brings it over.)
const _G2 = { pole: undefined, slide: false }, _GP = { pole: undefined, lo: 0.1, slide: 'free' }; // (kept: nothing made per frame)
export function wield2(A, p, d, gap = 0.16, oR, oL) {
  const n = nrm(d); A.hand(R, p, oR); A.hand(L, [p[0] - n[0] * gap, p[1] - n[1] * gap, p[2] - n[2] * gap], oL);
  A.aim(R, n, 'w+'); A.aim(L, n, 'w+');
  _G2.pole = oL ? oL.pole : undefined; A.grip2(L, null, -gap, _G2);
}
// a shaft in both hands the other way about: the right hand back at p, the left gap further up towards the head, the
// shaft free to slide through it (a spear, a staff hoisted in both fists). w eases the left hand on and off it.
export function wieldPole(A, p, d, gap = 0.45, oR, oL, w = 1) {
  const n = nrm(d); A.hand(R, p, oR); A.aim(R, n, 'w+');
  if (w >= 1) { A.hand(L, [p[0] + n[0] * gap, p[1] + n[1] * gap, p[2] + n[2] * gap], oL); A.aim(L, n, 'w+'); }
  _GP.pole = oL ? oL.pole : undefined; A.grip2(L, null, gap, _GP, w);
}
// the fighting stance: left foot forward, right back, knees soft, the body turned a little to the right
// (o: dy, rx, ry, rz, x, z, wide — how far the feet are apart — and bob, a 0..1 rise of the heels for a bounce)
export function stance(A, o = {}) {
  const w = o.wide ?? 1;
  A.body({ y: 0.87 + (o.dy || 0), rx: o.rx ?? 0.1, ry: o.ry ?? -0.2, rz: o.rz || 0, x: o.x || 0, z: o.z || 0, feet: o.feet ?? 0.07, hips: o.hips ?? 0.35 });
  A.foot(L, [0.13 + 0.03 * w, 0.02 + (o.lift || 0), 0.17 * w + (o.stepL || 0)]); A.foot(R, [-0.12 - 0.03 * w, 0.02 + (o.liftR || 0), -0.12 * w + (o.stepR || 0)]);
}
// a shield (shield, kite, buckler: gripped behind the middle) in the left fist at p, its face towards face (default
// straight ahead), the grip upright (the knuckles into the boss, the thumb up)
export function shieldAt(A, p, face = [0, 0, 1], o) {
  const f = nrm(face); let pl = [-1 - (-f[0]) * f[0] * -1, 0, 0]; // the palm in, towards the middle, square to the face
  pl = [-1 + f[0] * f[0], f[0] * f[1], f[0] * f[2]]; if (Math.hypot(pl[0], pl[1], pl[2]) < 0.2) pl = [0, -1, 0];
  A.hand(L, p, o); A.orient(L, f, nrm(pl));
}
// the bow arm: the left fist at p, the bow upright (or canted by cant, rad, top to the right), facing the way d
export function bowAt(A, p, d = [0, 0, 1], cant = 0, o) {
  const f = nrm(d), c = Math.cos(cant), s = Math.sin(cant); A.hand(L, p, o); A.orient(L, f, nrm([-c, -s, 0]));
}
