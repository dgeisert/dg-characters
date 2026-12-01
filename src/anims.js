// Rum, Smoke & Lead — the animation library. Clips for everything a person in 1958 Havana might be doing — walking,
// arguing, smoking, dancing the cha-cha, slamming a domino, shaking a daiquiri, drawing a .45, dying in the street —
// all on the shared five-part people rig (people.js: torso, legL, legR, armL, armR).
//
// Clips are written as *targets*: where the hands and feet should be, in the person's own frame (x = their left,
// y up, z forward, metres at height 1). The Poser solves each limb as two bones — upper arm and forearm, thigh and
// shin — bending the elbow or knee to reach, so a hand put at the mouth arrives at the mouth whoever the person is.
// A pole says which way the joint points (knees forward, elbows back-down-out by default; { pole } to override, written
// for the left side and mirrored for the right). Torso-frame targets (Poser.hand(side, p, T)) ride along when the body
// leans or twists.
//
//   import { Animator, CLIPS } from './game/anims.js';
//   const anim = new Animator(person, mat);            // person = makePerson(look, mat)
//   anim.play('smoke_cigar');                           // crossfades (0.25 s) from whatever was playing
//   anim.update(dt);                                    // every frame; anim.done is true when a one-shot has ended
//
// A clip: { id, name, cat, dur (s), loop, desc, role (src/art/roles.js), props, cam, move (m/s of root motion, for
// the game to translate by), fn(A, u, t) } where u is 0..1 through the clip, t is seconds, A the Poser.
// Props (animprops.js) come in by id: 'pistol' (in the right hand), { id: 'glass', hand: 'L' },
// { id: 'broom', hand: 'R', to: 'L' } (held in both, pointing from R to L), { id: 'guitar', torso: [x,y,z] },
// { id: 'chair', at: [x,y,z] } (set dressing, skipped when Animator is made with { sets: false }). On a held prop,
// off / rot place it in the hand (and are what a clip animates); grip: [rx,ry,rz] turns the whole hand frame, so a
// muzzle flash given the same grip stays on the muzzle.
// The gallery for all of it: dev/anims.html.
import { updateAppendages } from './appendages.js';
import * as THREE from './three.js';
import { poseGait, gaitRate, standing, GAIT_STYLES, JOINT, resetJoints, handShape, handFlex, gripPoint, footLevel, SHIN, ANKLE_H, ANKLE_MIN, ANKLE_POINT, BALL_Z, HEEL_Z } from './people.js';
import { buildProp, propKind, holdOf } from './animprops.js';
import { CABIN, wheelPoint } from './cabin.js';
import { EXPR, exprAt, mixExpr } from './expressions.js';

// bone lengths (people.js: arms 0.5 + the hand's centre 0.035 below the wrist, legs 0.88 to the ankle; JOINT splits them)
const ARM_U = 0.5 * JOINT, ARM_L = 0.5 * (1 - JOINT) + 0.035, LEG_U = 0.88 * JOINT, LEG_L = 0.88 * (1 - JOINT);
const ARM = ARM_U + ARM_L, LEG = LEG_U + LEG_L, SHY = 0.46, TAU = Math.PI * 2, PI = Math.PI;
const DOWN = new THREE.Vector3(0, -1, 0), YAX = new THREE.Vector3(0, 1, 0);
const POLE_ARM = [0.35, -0.55, -1], POLE_LEG = [0.12, 0, 1];
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _d = new THREE.Vector3(), _pp = new THREE.Vector3(), _E = new THREE.Vector3(), _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _mb = new THREE.Matrix4(), _qi = new THREE.Quaternion();
// two-bone IK: aim `upper` (pivot at S) and its child `joint` so the end of the lower bone reaches P. pole: which way the
// joint should point; sgn: +1 for a knee (bends shin back), -1 for an elbow (bends forearm forward); tw: forearm roll
// A limb pulled nearly straight is eased the last few per cent (soft IK): a hard clamp at full stretch makes the knee or
// elbow snap the last stretch straight — the bend changes fastest just as it straightens — and the ankle or wrist
// stops by a few millimetres short instead.
function softReach(d, a, b) {
  const L = a + b, ds = L * 0.965; if (d <= ds) return Math.max(d, Math.abs(a - b) + 1e-3);
  return Math.min(ds + (L - ds) * (1 - Math.exp(-(d - ds) / (L - ds))), L - 1e-4);
}
// An elbow's pole lined up with the reach (the hand straight up the line it points along — a glass at the lips with
// the default back-down-out pole, say, or a pole swung round to keep the elbow off the body) says nothing about where
// the elbow goes, and the elbow would flip right round the arm as the hand passes it. There the elbow goes where a
// real one does — for a hand coming up towards the face, chest or the other shoulder, down and a little out in front
// of the body; for a hand back along the pole (behind the hip), out to the side — eased in as the pole and the reach
// line up. (Each is taken square to the reach, so it can't line up with it in turn.) d: the unit reach, k: +1 left.
const _cp = new THREE.Vector3(), _cq = new THREE.Vector3(), _cs = new THREE.Vector3();
function condPole(d, pole, k) {
  const pl = pole.length(); if (pl < 1e-6) return pole;
  const c = pole.dot(d) / pl, w = 1 - sm(0.25, 0.7, Math.sqrt(Math.max(0, 1 - c * c))); if (w <= 0) return pole;
  if (c < 0) _cp.set(0.7 * k, -1, 0.25); else _cp.set(k, 0.15, -0.1);
  _cp.normalize(); _cp.addScaledVector(d, -_cp.dot(d)); const m = _cp.length();
  if (m < 0.45) { _cq.set(k, 0, 0).addScaledVector(d, -d.x * k).normalize(); _cp.normalize().lerp(_cq, 1 - sm(0.15, 0.45, m)); } // (and out, if even that lines up)
  _cp.normalize();
  // the pole as it is, square to the reach, then turned round the reach towards the new one by w (turned, not mixed:
  // a mix of two ways that face apart would pass through no way at all)
  _cq.copy(pole).addScaledVector(d, -pole.dot(d)); if (_cq.lengthSq() < 1e-12) return pole.copy(_cp).multiplyScalar(pl); _cq.normalize();
  _cs.crossVectors(d, _cp); const a = Math.atan2(_cq.dot(_cs), _cq.dot(_cp)) * (1 - w);
  return pole.copy(_cp).multiplyScalar(Math.cos(a)).addScaledVector(_cs, Math.sin(a)).multiplyScalar(pl);
}
function solve2(upper, joint, S, P, a, b, pole, sgn, tw = 0, k = 0) {
  _d.subVectors(P, S); let d = _d.length(); if (d < 1e-5) _d.set(0, -1, 0), d = 1e-5; _d.divideScalar(d);
  d = softReach(d, a, b);
  const ca = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  _pp.set(pole[0], pole[1], pole[2]); if (k) condPole(_d, _pp, k);
  _pp.addScaledVector(_d, -_d.dot(_pp));
  if (_pp.lengthSq() < 1e-8) _pp.set(0, 0, 1).addScaledVector(_d, -_d.z); if (_pp.lengthSq() < 1e-8) _pp.set(1, 0, 0);
  _pp.normalize();
  _E.copy(S).addScaledVector(_d, a * ca).addScaledVector(_pp, a * sa);              // the joint
  _Y.subVectors(S, _E).normalize();                                                // upper bone: local -y towards the joint
  _X.crossVectors(_pp, _d).multiplyScalar(sgn); _X.addScaledVector(_Y, -_X.dot(_Y)).normalize(); // hinge axis
  _Z.crossVectors(_X, _Y);
  upper.quaternion.setFromRotationMatrix(_mb.makeBasis(_X, _Y, _Z)); upper.scale.y = 1;
  // lower bone, in the upper's frame: rotation about the hinge (x) to point at the target
  _v.copy(S).addScaledVector(_d, d).sub(_E).applyQuaternion(_qi.copy(upper.quaternion).invert());
  const th = Math.atan2(-_v.z, -_v.y);
  joint.quaternion.setFromEuler(_e.set(th, 0, 0)); if (tw) joint.quaternion.multiply(_q2.setFromAxisAngle(YAX, tw));
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _e = new THREE.Euler();
const SUPINATE = 1.55, PRONATE = 1.45; // how far a forearm rolls from thumb-up, palm up / palm down (rad)
const _q4 = new THREE.Quaternion(), _q5 = new THREE.Quaternion(), _q6 = new THREE.Quaternion(), _q7 = new THREE.Quaternion(), _G = new THREE.Vector3(), _H = new THREE.Vector3();
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3(), _D = new THREE.Vector3(), _E2 = new THREE.Vector3(), _F = new THREE.Vector3();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const _gz = new THREE.Vector3();
const _rp = new THREE.Vector3(), _rq = new THREE.Quaternion(), _rm = new THREE.Matrix4(), _r1 = new THREE.Vector3(1, 1, 1), _rc = new THREE.Vector3(), _rpp = new THREE.Vector3(), _re = new THREE.Vector3();
// the face points for a figure without a face of its own (the old box people), torso frame (Poser.face)
const FACE0 = { lips: [0, 0.61, 0.1], chin: [0, 0.57, 0.1], nose: [0, 0.65, 0.12], brow: [0, 0.73, 0.1], eyes: [0, 0.69, 0.1],
  cheekL: [0.05, 0.63, 0.08], cheekR: [-0.05, 0.63, 0.08], earL: [0.09, 0.67, 0], earR: [-0.09, 0.67, 0] };
// the middle of a hand (people.js rig.handL / handR: the palm and fingers, not the wrist it hangs from), in the world
function palmOf(hd, out) {
  if (!hd) return null; const m = hd.userData.mesh;
  if (!m) return hd.getWorldPosition(out);
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  m.updateWorldMatrix(true, false); return out.copy(m.geometry.boundingSphere.center).applyMatrix4(m.matrixWorld);
}
// where solve2 would put the joint, without posing anything
const _ed = new THREE.Vector3(), _ep = new THREE.Vector3();
function jointAt(S, P, a, b, pole, out, k = 0) {
  _ed.subVectors(P, S); let d = _ed.length(); if (d < 1e-5) _ed.set(0, -1, 0), d = 1e-5; _ed.divideScalar(d);
  d = softReach(d, a, b);
  const ca = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  _ep.copy(pole); if (k) condPole(_ed, _ep, k); _ep.addScaledVector(_ed, -_ed.dot(_ep));
  if (_ep.lengthSq() < 1e-8) _ep.set(0, 0, 1).addScaledVector(_ed, -_ed.z); if (_ep.lengthSq() < 1e-8) _ep.set(1, 0, 0);
  return out.copy(S).addScaledVector(_ed, a * ca).addScaledVector(_ep.normalize(), a * sa);
}

// ------------------------------------------------------------------ the body's own bulk
// Elbows and hands are kept out of the torso: its cross-sections (torso frame, every 6 cm from the hips to the
// shoulders: half-width, front, back) are measured off the figure's own mesh, so the heavy's belly and the dancer's
// waist each push the arms out as far as they need. An elbow the pole would bury in the chest is swung out towards
// the side (and down, and a little forward) just far enough to clear it; a hand target inside the body (a hand on
// the belly of a man with more belly than the clip was written for) is brought out to the surface.
const BULK = new WeakMap(), BY0 = -0.12, BDY = 0.06, BN = 11, ELBOW_R = 0.035, HAND_R = 0.022;
function bulkOf(torso) {
  const g = torso && torso.geometry, P = g && g.attributes && g.attributes.position; if (!P) return null;
  let B = BULK.get(g); if (B) return B;
  const w = new Float32Array(BN), wa = new Float32Array(BN), f = new Float32Array(BN).fill(-9), b = new Float32Array(BN).fill(9);
  for (let i = 0; i < P.count; i++) {
    const x = Math.abs(P.getX(i)), y = P.getY(i), z = P.getZ(i), j = Math.round((y - BY0) / BDY); if (j < 0 || j >= BN) continue;
    wa[j] = Math.max(wa[j], x); if (Math.abs(z) < 0.07) w[j] = Math.max(w[j], x);  // the width across the flanks
    if (x < 0.07) { f[j] = Math.max(f[j], z); b[j] = Math.min(b[j], z); }          // front and back down the middle
  }
  // (the back is held to a plausible spine: long hair and collars hang behind it; and below the waist a skirt's
  // flare is not the body — the hips are held to a little wider than the waist above them)
  B = []; for (let j = 0; j < BN; j++) B.push([w[j] || wa[j] || 0.15, f[j] > -9 ? f[j] : 0.1, clamp(b[j] < 9 ? b[j] : -0.09, -0.12, -0.06)]);
  const WJ = Math.round((0.12 - BY0) / BDY), W = B[WJ];
  for (let j = 0; j < WJ; j++) { B[j][0] = Math.min(B[j][0], W[0] * 1.25); B[j][1] = Math.min(B[j][1], W[1] * 1.15 + 0.01); }
  BULK.set(g, B); return B;
}
// the section at height y: [half-width, z of the middle, half-depth], or null above the shoulders / below the hips
// (above the shoulders it carries on as the neck — narrowing to it over 15 cm — so an elbow can't slip into the throat
// just because it has risen past the last section)
function section(B, y, m, out) {
  const t = (y - BY0) / BDY, top = BN - 0.5, nk = (t - top) * BDY; if (t < -0.5 || nk > 0.3) return null;
  const j = clamp(Math.floor(t), 0, BN - 2), f = clamp(t - j, 0, 1), A = B[j], C = B[j + 1];
  const fr = A[1] + (C[1] - A[1]) * f, bk = A[2] + (C[2] - A[2]) * f, n = nk > 0 ? sm(0, 0.15, nk) : 0;
  out[0] = (A[0] + (C[0] - A[0]) * f) * (1 - 0.6 * n) + m; out[1] = (fr + bk) / 2; out[2] = (fr - bk) / 2 * (1 - 0.35 * n) + m; return out;
}
const _sec = [0, 0, 0];
// how deep p (torso frame) is in the bulk grown by m: > 0 inside (1 at the core), < 0 outside
function bulkDepth(B, p, m) { const c = section(B, p.y, m, _sec); return c ? 1 - Math.hypot(p.x / c[0], (p.z - c[1]) / c[2]) : -1; }
// move p (torso frame) out to the surface of the bulk grown by m, if it's inside; true if it moved
function bulkPush(B, p, m) {
  const c = section(B, p.y, m, _sec); if (!c) return false;
  const u = p.x / c[0], v = (p.z - c[1]) / c[2], r = Math.hypot(u, v); if (r >= 1) return false;
  if (r < 1e-4) { p.z = c[1] + c[2]; return true; }
  p.x = u / r * c[0]; p.z = c[1] + v / r * c[2]; return true;
}

// ------------------------------------------------------------------ timing helpers for clip authors
export const osc = (u, k = 1, o = 0) => Math.sin(TAU * (u * k + o));            // k whole cycles per clip: loops cleanly
export const cosc = (u, k = 1, o = 0) => Math.cos(TAU * (u * k + o));
export const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// a tap: k smooth presses per clip, down and back up (where max(0, osc) has a corner at each end of the press)
export const peck = (u, k = 1, o = 0) => { const s = Math.max(0, Math.sin(TAU * (u * k + o))); return s * s; };
// a hand's way from a to b bowed out through (towards) m — a quadratic curve — for the moves a straight line would
// make wrong: up from the side to the face, which a real arm makes out and round in front, not up the flank
export const arc = (a, m, b, f) => a.map((x, i) => (1 - f) * (1 - f) * x + 2 * (1 - f) * f * m[i] + f * f * b[i]);
export const win = (u, a, b, e = 0.06) => sm(a, a + e, u) * (1 - sm(b - e, b, u)); // 1 inside [a, b], eased edges
const lerp = (a, b, f) => typeof a === 'number' ? a + (b - a) * f : a.map((x, i) => x + (b[i] - x) * f);
// keyframes [[u, value], ...] (numbers or arrays): a smooth curve through them (a monotone cubic, so it never
// overshoots a key or wanders past a hold). Motion flows through a key that is on the way somewhere and eases in and
// out only where it turns back, holds, starts or ends — the way a real limb moves, rather than stopping dead at
// every key: key(u, [[0, 0], [0.3, 1], [1, 0]])
function slope(ks, j, c) { // the curve's slope at key j (component c, or -1 for a number)
  if (j <= 0 || j >= ks.length - 1) return 0;
  const [ta, a] = ks[j - 1], [tb, b] = ks[j], [tc, d] = ks[j + 1], hp = Math.max(1e-6, tb - ta), hn = Math.max(1e-6, tc - tb);
  const vp = c < 0 ? a : a[c], vb = c < 0 ? b : b[c], vn = c < 0 ? d : d[c], dp = (vb - vp) / hp, dn = (vn - vb) / hn;
  if (dp * dn <= 0) return 0;
  const w1 = 2 * hn + hp, w2 = hn + 2 * hp; return (w1 + w2) / (w1 / dp + w2 / dn);
}
export function key(u, ks) {
  const n = ks.length; if (u <= ks[0][0]) return ks[0][1]; if (u >= ks[n - 1][0]) return ks[n - 1][1];
  let i = 0; while (i < n - 2 && u > ks[i + 1][0]) i++;
  const [t0, v0] = ks[i], [t1, v1] = ks[i + 1], h = Math.max(1e-6, t1 - t0), f = (u - t0) / h, f2 = f * f, f3 = f2 * f;
  const h00 = 2 * f3 - 3 * f2 + 1, h10 = f3 - 2 * f2 + f, h01 = -2 * f3 + 3 * f2, h11 = f3 - f2;
  if (typeof v0 === 'number') return v0 * h00 + v1 * h01 + h * (slope(ks, i, -1) * h10 + slope(ks, i + 1, -1) * h11);
  return v0.map((x, c) => x * h00 + v1[c] * h01 + h * (slope(ks, i, c) * h10 + slope(ks, i + 1, c) * h11));
}
const T = { t: true }; // "this target is in the torso's frame"
const tw = (a, t = false) => ({ tw: a, t });
// elbows a little forward and out from the default back-down-out pole (gestures held up in front of the chest)
const POLE_FWD = [0.6, -0.55, -0.55], elb = (o = {}) => ({ ...o, pole: POLE_FWD });
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
const _W0 = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const _bp = new THREE.Vector3(), _bi = new THREE.Matrix4(), _bt = new THREE.Vector3(), _bE = new THREE.Vector3(), _bm = new THREE.Vector3(), _bo = new THREE.Vector3(), _b0 = new THREE.Vector3(), _bq = new THREE.Vector3();

// ------------------------------------------------------------------ the poser
export class Poser {
  constructor(g, mat) {
    this.g = g; this.mat = mat; this.R = g.userData.rig;
    this.SX = this.R.sx || 0.22; this.HX = this.R.hx || 0.09;
    this.cache = new Map(); this.active = []; this.byId = new Map(); this.free = new Set(); this.rootT = null;
    // the hands (people.js rig.handL / handR): a shape and a wrist bend each, set back to the clip's own every frame
    this.bulk = this.R.handL ? bulkOf(this.R.torso) : null; // (the sculpted figures; the old box people are left be)
    this.hands = !!this.R.handL; this.handDef = { L: { pose: 'open', flex: 0.12, dev: 0 }, R: { pose: 'open', flex: 0.12, dev: 0 } }; this.aims = [];
    this.reaches = [];

  }
  limb(s) { return s === 'L' ? [this.R.armL, this.R.legL, 1, this.R.elbowL, this.R.kneeL] : [this.R.armR, this.R.legR, -1, this.R.elbowR, this.R.kneeR]; }
  pole(o, def, k) { const p = o.pole || def; return [p[0] * k, p[1], p[2]]; }
  // standing at rest: arms hanging, legs straight
  rest() {
    const { torso, legL, legR, armL, armR } = this.R, SX = this.SX, HX = this.HX;
    torso.position.set(0, 0.9, 0); torso.rotation.set(0, 0, 0); torso.scale.set(1, 1, 1);
    for (const [p, x, y] of [[legL, HX, 0.9], [legR, -HX, 0.9], [armL, SX, 1.36], [armR, -SX, 1.36]]) { p.position.set(x, y, 0); p.rotation.set(0, 0, 0); p.scale.set(1, 1, 1); }
    armL.rotation.z = 0.06; armR.rotation.z = -0.06;
    resetJoints(this.R); this.R.elbowL.rotation.x = this.R.elbowR.rotation.x = -0.1;
    if (this.hands) for (const s of ['L', 'R']) { const d = this.handDef[s]; handShape(this.R, s, d.pose); handFlex(this.R, s, d.flex, d.dev); this.R['hand' + s].quaternion.setFromEuler(this.R['hand' + s].rotation); }
    this.aims.length = 0; this.reaches.length = 0;
    torso.updateMatrix();
    this.rootT = null; this.free.clear();
    for (const a of this.active) { a.holder.position.fromArray(a.off); a.holder.rotation.set(a.rot[0], a.rot[1], a.rot[2]); a.holder.scale.setScalar(a.scale); a.obj.visible = true; a.socket.visible = true; }
  }
  // the torso (waist pivot): y height, x/z shift, rx lean forward, ry turn to the left, rz tilt to the right.
  // Shoulders follow; hips follow the turn by `hips`; both feet stay planted where they stood unless moved after.
  body(o = {}) {
    const t = this.R.torso;
    t.position.set(o.x || 0, o.y ?? 0.9, o.z || 0); t.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    t.updateMatrix(); this.shoulders(); this.hips(o.hips ?? 0.35, o.rz || 0);
    const HX = this.HX, fx = o.feet ?? 0;
    this.foot('L', [HX + fx, 0.02, o.fz || 0]); this.foot('R', [-HX - fx, 0.02, o.fz || 0]);
    // arms hang from the moved shoulders, elbows soft
    this.R.armL.rotation.set(0, 0, 0.06); this.R.armR.rotation.set(0, 0, -0.06); this.R.elbowL.rotation.set(-0.1, 0, 0); this.R.elbowR.rotation.set(-0.1, 0, 0);
    return this;
  }
  // nudge the torso on top of whatever pose is there (a walk, say) and re-hang the shoulders
  tweak(o = {}) {
    const t = this.R.torso;
    t.rotation.x += o.rx || 0; t.rotation.y += o.ry || 0; t.rotation.z += o.rz || 0; t.position.y += o.dy || 0; t.position.z += o.dz || 0;
    t.updateMatrix(); this.shoulders(); return this;
  }
  shoulders() {
    const t = this.R.torso;
    for (const s of ['L', 'R']) { const [arm, , k] = this.limb(s); arm.position.copy(_v.set(k * this.SX, SHY, 0).applyMatrix4(t.matrix)); }
  }
  hips(f = 0.35, rz = 0) {
    const t = this.R.torso, a = t.rotation.y * f;
    for (const s of ['L', 'R']) { const [, leg, k] = this.limb(s); leg.position.set(t.position.x + k * this.HX * Math.cos(a), t.position.y - k * this.HX * Math.sin(rz * 0.5), t.position.z - k * this.HX * Math.sin(a)); }
  }
  // put the hand at p (person frame, or torso frame with { t: true }), bending the elbow; { tw } rolls the forearm,
  // { pole: [x,y,z] } says where the elbow goes (written for the left arm; x is mirrored for the right)
  // ({ body: false } lets the arm go through the torso: for the odd pose that has to)
  hand(s, p, o = {}) {
    const [arm, , k, elbow] = this.limb(s), T = this.R.torso;
    _s.set(p[0], p[1], p[2]); if (o.t) _s.applyMatrix4(T.matrix);
    const pole = _bp.fromArray(this.pole(o, POLE_ARM, k));
    // (with no pole from the clip, the elbow follows the hand the way a real one does: back and a little out while the
    // hand is down by the side or at the belly, coming round to down-and-out in front as the hand comes up in front
    // towards the chest, the mouth or the brow)
    if (!o.pole) { _pa.subVectors(_s, arm.position); const dl = _pa.length();
      if (dl > 1e-4) { const r = sm(-0.35, 0.45, (_pa.y + 0.6 * _pa.z) / dl) * sm(0, 0.4, (_pa.z - k * _pa.x) / dl) * (1 - sm(0.8, 0.97, _pa.y / dl)), pl = pole.length(); /* (in front, coming up: not a hand raised out to the side or straight up overhead, whose elbow goes out) */ if (r > 0) pole.lerp(_pb.set(0.7 * k, -1, 0.3).normalize().multiplyScalar(pl), r); } }
    if (this.bulk && o.body !== false) this.clear(k, _w.copy(arm.position), _s, pole);
    solve2(arm, elbow, _w.copy(arm.position), _s, ARM_U, ARM_L, [pole.x, pole.y, pole.z], -1, o.tw || 0, k);
    if (o.pose) this.shape(s, o.pose, o.w ?? 1);
    if (o.flex !== undefined || o.dev !== undefined) this.wrist(s, o.flex ?? 0, o.dev ?? 0);
    if (o.aim) this.aim(s, o.aim, o.axis);
    return this;
  }
  // keep the arm out of the body (see bulkOf): bring the hand target S→P out of the torso, then swing the pole from
  // where the clip asked towards out-down-forward until the elbow and the middle of the forearm clear the bulk
  clear(k, S, P, pole) {
    const T = this.R.torso, B = this.bulk; T.updateMatrix(); _bi.copy(T.matrix).invert();
    _bt.copy(P).applyMatrix4(_bi); if (bulkPush(B, _bt, HAND_R)) P.copy(_bt).applyMatrix4(T.matrix);
    const depth = (pl) => {
      jointAt(S, P, ARM_U, ARM_L, pl, _bE, k); _bt.copy(_bE).applyMatrix4(_bi);
      _bm.copy(_bE).add(P).multiplyScalar(0.5).applyMatrix4(_bi);
      return Math.max(bulkDepth(B, _bt, ELBOW_R), bulkDepth(B, _bm, ELBOW_R * 0.8));
    };
    const d0 = depth(pole); if (d0 <= 0) return;
    _bo.set(k, -0.6, 0.35).normalize().applyQuaternion(T.quaternion); pole.normalize(); _b0.copy(pole);
    const at = (t) => _bq.copy(_b0).lerp(_bo, t);
    let lo = 0, hi = 1;
    // (bisected, then the last step interpolated, so the elbow glides off the body rather than ticking across it)
    // (the first swing that clears it, stepping out from the clip's own pole — so the answer moves smoothly with the
    // pose rather than hopping between far-apart ways out — then bisected and the last step interpolated)
    let dlo = d0, dhi = 1;
    for (let i = 1; i <= 12; i++) { const t = i / 12, dt = depth(at(t)); if (dt <= 0) { hi = t, dhi = dt; break; } lo = t, dlo = dt; }
    if (dhi <= 0) { for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2, dm = depth(at(m)); if (dm > 0) lo = m, dlo = dm; else hi = m, dhi = dm; } hi = lo + (hi - lo) * dlo / Math.max(1e-9, dlo - dhi); }
    else hi = 1;
    // and no further than how deep the elbow went: an arm only grazing the body moves only a little, so the swing
    // grows from nothing as the elbow comes to the body instead of jumping to wherever it is first clear
    // (and hardly at all for an arm near straight: turning its pole only rolls it about itself, hand and all, without
    // moving the elbow off anything)
    const st = S.distanceTo(P) / (ARM_U + ARM_L);
    pole.copy(at(Math.min(hi, d0 / 0.04) * sm(0.985, 0.88, st)));
  }
  // the hand's shape: a HAND_POSES name (open flat spread fist grip point cup pinch vee claw) or { pose: weight };
  // w < 1 blends it over the shape the hand already has (the clip's default, from what it holds)
  shape(s, pose, w = 1) { if (this.hands) handShape(this.R, s, pose, w); return this; }
  // bend the wrist: flex towards the palm (negative: back), dev towards the thumb (negative: towards the little finger)
  wrist(s, flex = 0, dev = 0) { if (this.hands) handFlex(this.R, s, flex, dev); return this; }
  // turn the hand at the wrist so the fingers ('d') or the thumb side ('w', the way a held handle runs) point along
  // dir (person frame, or torso frame with t: true) — a pointing finger at its mark, a blade at a throat, palms out
  aim(s, dir, axis = 'd', t = false, w = 1) { if (this.hands && w > 0.001) this.aims.push({ s, f: dir, axis, t, w: Math.min(1, w) }); return this; }
  // turn the hand so the fingers point along `fingers` and the palm faces `palm` (person frame; torso frame with
  // t: true). w (0..1) eases it in: the hand turns smoothly from where it was towards it, rather than snapping. The roll goes into the forearm, the rest bends the wrist — palms out to stop the traffic, palm up to
  // beckon, palm to the heart. Either may be null to leave it be.
  orient(s, fingers, palm, t = false, w = 1) { if (this.hands && w > 0.001) this.aims.push({ s, f: fingers, p: palm, t, w: Math.min(1, w) }); return this; }
  // put the ankle at p (person frame), bending the knee (forward, or towards { pole }). p is the foot's place: the
  // sole 2 cm under it. A figure with ankles (people.js rig.ankleL / ankleR) stands that foot flat on the ground —
  // its ankle's pivot straight over p — or pitched { pitch } (rad, + toes up); bent past what an ankle will take (a
  // deep squat) the heel comes up and the foot stands on its toes. A shin laid down along the floor (a kneeling back
  // leg, a sprawl) is kept on its own line, as it was written, its foot pointed back along the floor rather than
  // pushed through it. { flat: false }: the foot is left on the shin's line.
  foot(s, p, o = {}) {
    const [, leg, k, , knee] = this.limb(s), pole = this.pole(o, POLE_LEG, k), R = this.R, an = R['ankle' + s];
    solve2(leg, knee, _w.copy(leg.position), _s.set(p[0], p[1], p[2]), LEG_U, LEG_L, pole, 1);
    if (!an || o.flat === false) return this;
    const shinQ = () => _q.copy(leg.quaternion).multiply(knee.quaternion);
    const up = _A.set(0, 1, 0).applyQuaternion(shinQ());
    const wv = sm(0.1, 0.26, up.y); // (stood on till the shin's within ~15° of lying flat — a crouch goes up on its toes; flatter: as written)
    if (wv < 1) { an.rotation.set(0, 0, 0); this.footOff(s); }
    if (wv <= 0) return this;
    const rigid = an.rotation.x, d = LEG_L - SHIN, ux = up.x, uy = up.y, uz = up.z, pitch = o.pitch || 0;
    // where the ankle's pivot goes for the foot pitched pt (+ toes up): on the ground (gq) the foot rocks on its heel
    // (toes up) or the ball of the foot (toes down), which stays where a flat foot's would be; in the air, over p.
    // (The way the foot points: the shin's forward, along the ground.) Blended with the shin's own line by wv. Then
    // how far the ankle is from its limit (≥ 0: it bends that far, the foot stands as asked).
    const gq = sm(0.2, 0.035, p[1]); // (eased off over a good height, so a foot leaving the ground on its toes swings smoothly away)
    const at = (q) => {
      const pt = pitch + q, pz = pt < 0 ? BALL_Z : HEEL_Z, c = Math.cos(pt), sn = Math.sin(pt);
      const dy = d + gq * (-0.02 + ANKLE_H * c - pz * sn - d), df = gq * (pz - (ANKLE_H * sn + pz * c));
      const f = _B.set(0, 0, 1).applyQuaternion(shinQ()); f.y = 0; if (f.lengthSq() < 1e-6) f.set(0, 0, 1); f.normalize();
      _s.set(p[0] + wv * (f.x * df) + d * (1 - wv) * ux, p[1] + wv * dy + d * (1 - wv) * uy, p[2] + wv * (f.z * df) + d * (1 - wv) * uz);
      solve2(leg, knee, _w.copy(leg.position), _s, LEG_U, SHIN, pole, 1);
      footLevel(R, s, pt, 1);
      return this.levelAngle(s) - pt - ANKLE_MIN;
    };
    // the ankle as far up as it goes and still the foot not flat: the toes go down by the rest — on the ground the heel
    // comes up onto the ball of the foot. (One step, not solved to the last: in a deep crouch lifting the heel lets the
    // knee bend on, which asks for more lift again, and chasing that makes the heel snap up; one step stays smooth.)
    const e = at(0); if (e < 0) at(Math.max(-1.2, e));
    if (wv < 1) an.rotation.set(rigid + (an.rotation.x - rigid) * wv, 0, an.rotation.z * wv);
    return this;
  }
  // the ankle's turn (rad, about x) that would stand foot s flat, as its shin hangs now
  levelAngle(s) {
    const R = this.R; _C.set(0, 1, 0).applyQuaternion(_q.copy(R['leg' + s].quaternion).multiply(R['knee' + s].quaternion).invert());
    return Math.atan2(_C.z, _C.y);
  }
  // a foot through the floor (y = 0, the figure's own frame) — on a shin laid near it, or a body laid down by root():
  // pointed (or, failing that, flexed) from where it is only as far as takes its toes and heel out of it
  footOff(s) {
    const R = this.R, an = R['ankle' + s]; if (!an) return;
    const [, leg, , , knee] = this.limb(s), a0 = an.rotation.x, z0 = an.rotation.z;
    leg.updateMatrix(); knee.updateMatrix();
    _m.multiplyMatrices(leg.matrix, knee.matrix);
    const low = (a) => { an.rotation.set(a, 0, z0); an.updateMatrix(); _m2.multiplyMatrices(_m, an.matrix); let y = 9;
      for (const z of [BALL_Z + 0.04, -0.1]) y = Math.min(y, _D.set(0, -ANKLE_H, z).applyMatrix4(_m2).y); return y; };
    if (low(a0) >= -0.005) { an.rotation.set(a0, 0, z0); return; }
    let best = a0, bl = -9;
    for (let i = 1; i <= 12; i++) { const a = a0 + (ANKLE_POINT - a0) * i / 12, l = low(a); if (l >= -0.005) return; if (l > bl) bl = l, best = a; }
    for (let i = 1; i <= 6; i++) { const a = a0 + (ANKLE_MIN - a0) * i / 6, l = low(a); if (l >= -0.005) return; if (l > bl) bl = l, best = a; }
    an.rotation.set(best, 0, z0);
  }
  // set a limb's angles directly: upper rotation (z mirrored for the right side) and the elbow / knee bend
  arm(s, rx, ry = 0, rz = 0, bend = -0.1) { const [a, , k, e] = this.limb(s); a.rotation.set(rx, ry, rz * k); a.scale.y = 1; e.rotation.set(bend, 0, 0); return this; }
  leg(s, rx, ry = 0, rz = 0, bend = 0) { const [, l, k, , kn] = this.limb(s); l.rotation.set(rx, ry, rz * k); l.scale.y = 1; kn.rotation.set(bend, 0, 0); return this; }
  // the shared walk / run cycle (people.js), so clips built on it match the townsfolk stride for stride
  // (style: a people.js GAIT_STYLES name — sway, swagger, march, paseo, limp, stagger — or the figure's own walk)
  walk(ph, v, run = false, style = undefined) { poseGait(this.R, ph, v, run, false, style === undefined ? this.g.userData.gait : style); this.R.torso.updateMatrix(); return this; }
  // a stepping cycle with the feet as targets (sneaks, limps, marches, dance steps): ph advances 2π per stride pair.
  // o: stride (half-length, m), lift, width, y (body height), strideL/R, liftL/R, zL/zR (offsets), arms (swing).
  // Each foot is planted for half the cycle, sliding back under the body at an even speed (so a figure moved along at
  // that speed keeps it still on the ground), then lifted and carried forward. In a clip with root motion (its `move`,
  // m/s) the stride is the one that speed asks for — o.k: how many cycles the clip runs through (2: ph = u·2·TAU);
  // { plant: false } keeps o.stride whatever the clip's speed.
  steps(ph, o = {}, b = {}) {
    const HX = this.HX, c0 = this.clip, lift = o.lift ?? 0.1, w = o.width ?? 0;
    const st = c0 && c0.move && o.plant !== false ? Math.abs(c0.move) * c0.dur / (o.k ?? 2) / 4 : o.stride ?? 0.22;
    const s = Math.sin(ph), c = Math.cos(ph);
    // (the left foot strikes at ph = π/2, furthest forward, as the old sine had it; the right half a cycle on)
    const fz = (f) => { if (f < 0.5) return 1 - 4 * f; const u = 2 * f - 1, u2 = u * u, u3 = u2 * u, M = -2; return (2 * u3 - 3 * u2 + 1) * -1 + (u3 - 2 * u2 + u) * M + (-2 * u3 + 3 * u2) + (u3 - u2) * M; };
    const fl = (f) => (f < 0.5 ? 0 : Math.sin(PI * (2 * f - 1)));
    const pL = ((ph / TAU - 0.25) % 1 + 1) % 1, pR = (pL + 0.5) % 1;
    const sL = o.strideL ?? st, sR = o.strideR ?? st;
    const zL = sL * fz(pL) + (o.zL || 0), zR = sR * fz(pR) + (o.zR || 0);
    const lL = (o.liftL ?? lift) * fl(pL), lR = (o.liftR ?? lift) * fl(pR);
    // the foot rolls heel → flat → toes through the stance and leaves on its toes, flattening through the swing and
    // reaching with the toes up for the next strike (o.roll scales it: 0 for a flat-footed shuffle)
    const roll = (o.roll ?? 1) * Math.min(1, st / 0.2), pf = (f) => roll * (f < 0.5 ? 0.16 * (1 - sm(0, 0.1, f)) - 0.45 * sm(0.28, 0.5, f) ** 1.5 : -0.45 + 0.45 * sm(0.5, 0.75, f) + 0.16 * sm(0.75, 0.97, f));
    // the body no higher than both legs reach (each from where its foot is, lifted or not): one smooth curve, where
    // following only the planted foot made the hips drop a step's worth the instant the feet changed over
    // (to the ankle's pivot, over a flat foot, for a figure with ankles)
    const LA = this.R.ankleL ? LEG_U + SHIN : LEG, up = this.R.ankleL ? LEG_L - SHIN : 0;
    const reach = (z, l) => 0.02 + up + l + Math.sqrt(Math.max(0.04, LA * LA * 0.995 - z * z));
    const ra = reach(zL, lL), rb = reach(zR, lR), y = Math.min(o.y ?? 0.9, (ra + rb - Math.sqrt((ra - rb) * (ra - rb) + 0.0009)) / 2); // (a soft minimum)
    this.body({ ...b, y: y + (b.dy || 0) });
    this.foot('L', [HX + w + (o.xL || 0), 0.02 + lL, zL], { pitch: pf(pL) }); this.foot('R', [-HX - w + (o.xR || 0), 0.02 + lR, zR], { pitch: pf(pR) });
    const amp = o.arms ?? 0.25;
    if (amp) { this.arm('L', amp * s, 0, 0.07, -0.15 - 0.25 * Math.max(0, -s)); this.arm('R', -amp * s, 0, 0.07, -0.15 - 0.25 * Math.max(0, s)); }
    return { s, c, y };
  }
  // where a torso-frame point is in the person's frame
  toBody(p) { return _p.set(p[0], p[1], p[2]).applyMatrix4(this.R.torso.matrix).toArray(); }
  // move the whole body (after posing): x, y, z, rx, ry, rz; pivot [x,y,z] to turn about (default the feet)
  root(o) { this.rootT = o; return this; }

  // ---- props
  use(specs, sets = true) {
    for (const a of this.active) a.socket.visible = false;
    this.active = []; this.byId.clear();
    for (let sp of specs) {
      if (typeof sp === 'string') sp = { id: sp };
      const kind = propKind(sp.id); if (!kind) continue;
      if ((kind === 'set' || kind === 'extra') && !sets && !sp.always) continue;
      let c = this.cache.get(sp.id);
      if (!c) {
        const obj = buildProp(sp.id, this.mat); if (!obj) continue;
        const socket = new THREE.Group(), base = new THREE.Group(), holder = new THREE.Group();
        socket.add(base); base.add(holder); holder.add(obj); this.g.add(socket);
        socket.name = 'prop:' + sp.id; c = { socket, base, holder, obj }; this.cache.set(sp.id, c);
      }
      const mode = sp.hand ? 'hand' : sp.torso ? 'torso' : sp.at ? 'at' : kind === 'hand' ? 'hand' : kind === 'torso' ? 'torso' : 'at';
      const a = { ...c, id: sp.id, mode, side: sp.hand || 'R', to: sp.to, off: sp.off || (mode === 'torso' && Array.isArray(sp.torso) ? sp.torso : mode === 'at' ? sp.at || [0, 0, 0] : [0, 0, 0]), rot: sp.rot || [0, 0, 0], scale: sp.scale || 1, up: sp.up, thumbs: sp.thumbs };
      c.base.quaternion.setFromEuler(_e.set(mode === 'hand' && !sp.to ? PI / 2 : 0, 0, 0));
      if (sp.grip) c.base.quaternion.multiply(_q2.setFromEuler(_e.set(sp.grip[0], sp.grip[1], sp.grip[2])));
      c.socket.position.set(0, 0, 0); c.socket.quaternion.identity();
      // held things sit in the closed fingers (animprops.js HOLD): the prop's contact point at the hand's grip
      a.hold = mode === 'hand' ? holdOf(sp.id) : null; a.kind = kind;
      c.socket.visible = true; this.active.push(a); this.byId.set(sp.id, a);
    }
    const hd = this.handDef; hd.L = { pose: 'open', flex: 0.12, dev: 0 }; hd.R = { pose: 'open', flex: 0.12, dev: 0 };
    for (const a of this.active) {
      if (a.mode !== 'hand') continue;
      // a flash or a flame rides with whatever else is in that hand, so it stays on the muzzle / the wick
      const h = a.hold || (a.kind === 'fx' ? (this.active.find((b) => b !== a && b.mode === 'hand' && b.side === a.side && b.hold) || {}).hold : null);
      const at = h ? h.at : [0, 0, 0], turn = h && h.turn ? (typeof h.turn === 'function' ? h.turn(a.side === 'L' ? 1 : -1) : h.turn) : [0, 0, 0];
      a.obj.quaternion.setFromEuler(_e.set(turn[0], turn[1], turn[2]));
      a.obj.position.set(-at[0], -at[1], -at[2]).applyQuaternion(a.obj.quaternion);
      if (a.hold) { hd[a.side] = { pose: a.hold.pose, flex: 0, dev: 0 }; if (a.to) hd[a.to] = { pose: a.hold.pose, flex: 0, dev: 0 }; }
    }
    if (this.clipHands) for (const s of ['L', 'R']) { const c = this.clipHands[s]; if (c) hd[s] = typeof c === 'string' || !('pose' in c) ? { pose: c, flex: hd[s].flex, dev: 0 } : { ...hd[s], ...c }; }
  }
  P(id) { return this.byId.get(id); }
  show(id, on = true) { const a = this.byId.get(id); if (a) a.obj.visible = on; return this; }
  off(id, p) { const a = this.byId.get(id); if (a) a.holder.position.set(p[0], p[1], p[2]); return this; }
  rot(id, r) { const a = this.byId.get(id); if (a) a.holder.rotation.set(r[0], r[1], r[2]); return this; }
  size(id, s) { const a = this.byId.get(id); if (a) a.holder.scale.setScalar(s); return this; }
  // take a prop out of the hand for this frame and put it at p (person frame): thrown bottles, dealt cards, dice
  place(id, p, r = [0, 0, 0]) { const a = this.byId.get(id); if (!a) return this; this.free.add(id); a.socket.position.set(p[0], p[1], p[2]); a.socket.quaternion.setFromEuler(_e.set(r[0], r[1], r[2])); return this; }
  // a puff of smoke drifting up from p (torso frame with t = true): k runs 0..1 through one exhalation
  smoke(id, p, k, o = {}) {
    const a = this.byId.get(id); if (!a) return this;
    const q = o.t ? this.toBody(p) : p; this.place(id, q);
    a.obj.children.forEach((me, i) => {
      const f = (k - i * 0.09) / 0.62, on = f > 0 && f < 1 && (o.on ?? true);
      me.visible = on; if (!on) return;
      me.position.set(Math.sin(i * 2.1 + f * 3) * 0.06 + (o.dx || 0) * f, f * (o.rise ?? 0.22), 0.04 + f * (o.fwd ?? 0.3) + i * 0.015);
      me.scale.setScalar((0.5 + f * 2.2) * (1 - f * f * 0.7) * (o.size ?? 1));
    });
    return this;
  }
  // a muzzle flash: on for a frame or two, a random roll so successive shots differ
  flash(id, on, seed = 0) { const a = this.byId.get(id); if (!a) return this; a.obj.visible = on; if (on) { a.holder.rotation.z = seed * 2.3; a.holder.scale.setScalar(0.8 + 0.5 * Math.abs(Math.sin(seed * 7.1))); } return this; }

  // apply the root move and put the props where the hands, torso and floor now are
  finish() {
    const R = this.R;
    if (this.hands) this.alignHands();
    if (this.reaches.length) this.solveReaches();
    if (this.rootT) {
      const o = this.rootT, pv = o.pivot || [0, 0, 0];
      _m.makeTranslation((o.x || 0) + pv[0], (o.y || 0) + pv[1], (o.z || 0) + pv[2]);
      _m.multiply(_m2.makeRotationFromEuler(_e.set(o.rx || 0, o.ry || 0, o.rz || 0, o.order || 'YXZ')));
      _m.multiply(_m2.makeTranslation(-pv[0], -pv[1], -pv[2]));
      for (const p of [R.torso, R.legL, R.legR, R.armL, R.armR]) { p.updateMatrix(); _m2.multiplyMatrices(_m, p.matrix); _m2.decompose(p.position, p.quaternion, p.scale); }
      R.torso.updateMatrix();
      if (R.ankleL) { this.footOff('L'); this.footOff('R'); } // (a body laid down or turned over: its feet kept out of the floor)
    }
    this.updateProps();
  }
  // where a hand is (its centre) and how it's turned, in the person's frame
  handAt(side, pos, quat) {
    const [arm, , , el] = this.limb(side), h = this.R['hand' + side];
    arm.updateMatrix(); el.updateMatrix(); _m2.multiplyMatrices(arm.matrix, el.matrix);
    if (!h) { pos.set(0, -ARM_L, 0).applyMatrix4(_m2); quat.copy(arm.quaternion).multiply(el.quaternion); return; }
    // where the fingers close, for the shape the hand has now, and the hand's own turn at the wrist
    h.updateMatrix(); _m2.multiply(h.matrix);
    gripPoint(this.R, side, pos).applyMatrix4(_m2); quat.copy(arm.quaternion).multiply(el.quaternion).multiply(h.quaternion);
  }
  // the hand's frame without its wrist bend (the forearm's), in the person's frame
  forearmQ(side, q) { const [arm, , , el] = this.limb(side); return q.copy(arm.quaternion).multiply(el.quaternion); }
  // turn a hand at the wrist so its local axis `ax` points along `dir` (person frame): the least turn that does it
  turnHand(side, ax, dir, sign = 0) {
    const h = this.R['hand' + side]; this.forearmQ(side, _q);
    const cur = _A.copy(ax).applyQuaternion(_q2.copy(_q).multiply(h.quaternion)), t = _B.copy(dir).normalize();
    if (sign === 0 && cur.dot(t) < 0) t.negate(); else if (sign < 0) t.negate();
    _q3.setFromUnitVectors(cur, t).multiply(_q2);                      // the hand's new turn, person frame
    this.setHandQ(side, _q3);
  }
  // give the hand the turn q (person frame): the roll about the forearm goes into the forearm (the elbow joint's
  // twist), what's left bends the wrist, no further than a wrist will go. A forearm only rolls so far (palm up,
  // supinated, ~90°; palm down, pronated, ~85° from the thumb-up neutral the hinge gives it): past that the roll
  // comes from the shoulder, the whole arm turning about the line from the shoulder to the wrist, so the hand stays
  // where it is and the elbow swings round (in for palms up, out for palms down) as a real one does.
  setHandQ(side, q) {
    const h = this.R['hand' + side], [arm, , k, el] = this.limb(side);
    let rel, tw;
    for (let it = 0; ; it++) {
      this.forearmQ(side, _q); rel = _q4.copy(_q).invert().multiply(q);           // the turn, in the forearm's frame
      tw = _q5.set(0, rel.y, 0, rel.w); if (tw.lengthSq() < 1e-9) tw.identity(); else tw.normalize();
      if (tw.w < 0) tw.set(0, -tw.y, 0, -tw.w);
      // the forearm's whole roll: what the elbow already has (solve2's tw, an earlier aim) and this
      _C.set(0, -1, 0).applyQuaternion(el.quaternion); _q7.setFromAxisAngle(_D.set(1, 0, 0), -Math.atan2(-_C.z, -_C.y)).multiply(el.quaternion);
      const r0 = 2 * Math.atan2(_q7.y, _q7.w), phi = r0 + 2 * Math.atan2(tw.y, tw.w), lo = k > 0 ? -PRONATE : -SUPINATE, hi = k > 0 ? SUPINATE : PRONATE;
      const wrap = (a) => a - TAU * Math.round(a / TAU), ex0 = wrap(phi) - clamp(wrap(phi), lo, hi);
      const ex = Math.sign(ex0) * Math.max(0, Math.abs(ex0) - 0.03);              // (a soft dead zone: no step where it starts)
      if (it === 3 || ex === 0) break;
      arm.updateMatrix(); el.updateMatrix(); _A.set(0, 0, 0).applyMatrix4(h.matrix).applyMatrix4(el.matrix).applyMatrix4(arm.matrix); // the wrist
      const ax = _B.subVectors(_A, arm.position); if (ax.lengthSq() < 1e-6) break; ax.normalize();
      const along = _C.set(0, 1, 0).applyQuaternion(_q).dot(ax);                  // how much of a turn about that line rolls the forearm
      const fa = sm(0.12, 0.32, Math.abs(along)); if (fa <= 0) break;      // (fading out, not cut off, as the line lines up with the forearm)
      // (no further than keeps the elbow out of the body)
      let b = clamp(ex * along, -1.4, 1.4) * fa;
      if (this.bulk) {
        const T = this.R.torso; T.updateMatrix(); _bi.copy(T.matrix).invert();
        const inBody = (a) => { _q7.setFromAxisAngle(ax, a).multiply(arm.quaternion); _bt.copy(el.position).applyQuaternion(_q7).add(arm.position).applyMatrix4(_bi); return bulkDepth(this.bulk, _bt, ELBOW_R) > 0; };
        if (inBody(b)) { let lo = 0, hi = 1; for (let n = 0; n < 10; n++) { const m = (lo + hi) / 2; if (inBody(b * m)) hi = m; else lo = m; } b *= lo; if (Math.abs(b) < 1e-4) break; }
      }
      arm.quaternion.premultiply(_q6.setFromAxisAngle(ax, b));
    }
    const sw = _q6.copy(rel).multiply(_q7.copy(tw).invert());                    // rel = swing · twist
    const ang = 2 * Math.acos(clamp(Math.abs(sw.w), 0, 1)), MAXW = 1.35;
    if (ang > MAXW) sw.slerp(_q7.identity(), 1 - MAXW / ang);
    el.quaternion.multiply(tw);
    h.quaternion.copy(_q7.copy(tw).invert()).multiply(sw).multiply(tw);
  }
  // fingers along f and the palm towards p (either may be null), person frame
  orientHand(side, f, p) {
    const k = side === 'L' ? 1 : -1, n = Math.hypot(1, 0.12);
    this.forearmQ(side, _q); _q2.copy(_q).multiply(this.R['hand' + side].quaternion);
    const D = _A.set(0, -1, 0).applyQuaternion(_q2), N = _B.set(-k / n, 0, 0.12 / n).applyQuaternion(_q2);
    if (f) D.copy(f).normalize();
    if (p) { N.copy(p).addScaledVector(D, -D.dot(p)); if (N.lengthSq() < 1e-8) return; N.normalize(); }
    else { N.addScaledVector(D, -D.dot(N)).normalize(); }
    // the hand's own axes: x = −D × N (W0 in bodies.js hand), y = −D, z = N, mapped from its local ones
    _X.crossVectors(D, N); _mb.makeBasis(_X, D, N);
    _q3.setFromRotationMatrix(_mb);                                              // world-from-(W0, D, N)
    _C.set(0, -1, 0); _F.set(-k / n, 0, 0.12 / n); _E2.crossVectors(_C, _F);
    _q4.setFromRotationMatrix(_mb.makeBasis(_E2, _C, _F)).invert();
    this.setHandQ(side, _q3.multiply(_q4));
  }
  // a point on the face, in the torso's frame: lips, chin, nose, brow, eyes, cheekL / cheekR, earL / earR — where this
  // figure's own face has it (facemesh.js rig.pts: the big cartoon heads put the mouth well above and ahead of where a
  // fixed number would), plus off (metres, torso frame)
  face(name, off = null) {
    const F = this.g.userData.face, root = this.g.userData.head || (F && F.root), P = F && F.pts && F.pts[name];
    const out = P && root ? [root.position.x + P[0] * root.scale.x, root.position.y + P[1] * root.scale.y, root.position.z + P[2] * root.scale.z] : FACE0[name].slice();
    if (off) for (let i = 0; i < 3; i++) out[i] += off[i];
    return out;
  }
  // bring something in hand s to p (torso frame: a face point, A.face) by k (0 where the hand would be, `from`, 1 there):
  // the arm is solved so that the thing's own contact point lands on p — o.prop: the prop in that hand, o.at: the
  // point on it (its own frame: the cigar's mouth end, the glass's rim, the receiver's earpiece); no prop: o.at in the
  // hand's frame from its grip point (fingertips to the lips: [0, -0.07, 0]). from: person frame (o.fromT: torso
  // frame). The rest of o is the hand's (tw, pole, pose); turn the hand with orient / aim as usual (they're kept to)
  // p can also be a point on another prop ({ prop, at, off }: a lighter's flame under the cigar's far end), found once
  // that prop's own hand is placed (reach for it first)
  reach(s, p, k, o = {}) {
    const dyn = Array.isArray(p) ? null : p;
    if (dyn) p = this.face('lips', [0, -0.03, 0.15]); // (a first guess, till it's solved)
    const pB = this.toBody(p), fr = o.from ? (o.fromT ? this.toBody(o.from) : o.from) : pB, ho = { ...o, aim: undefined, t: false };
    this.hand(s, k <= 0.001 ? fr : lerp(fr, pB, k), ho);
    if (k > 0.001) this.reaches.push({ s, p: pB, from: fr, k: Math.min(1, k), o: ho, dyn });
    return this;
  }
  // where a reach's contact point is now (person frame), into out
  contactAt(r, out) {
    const a = r.o.prop ? this.byId.get(r.o.prop) : null, at = r.o.at || [0, 0, 0];
    if (typeof at === 'string') return this.handPoint(r.s, at, out);
    this.handAt(a ? a.side : r.s, _rp, _rq);
    if (!a) return out.set(at[0], at[1], at[2]).applyQuaternion(_rq).add(_rp);
    a.base.updateMatrix(); a.holder.updateMatrix(); a.obj.updateMatrix();
    _rm.compose(_rp, _rq, _r1).multiply(a.base.matrix).multiply(a.holder.matrix).multiply(a.obj.matrix);
    return out.set(at[0], at[1], at[2]).applyMatrix4(_rm);
  }
  // a point on hand s, person frame: 'tips' (the fingertips, the hand open), 'palm' (the middle of the palm's face),
  // 'back' (the back of the hand), 'grip' (where the fingers close)
  handPoint(s, which, out) {
    const h = this.R['hand' + s], m = h && h.userData.mesh;
    if (!m || which === 'grip') { this.handAt(s, out, _rq); return out; }
    const [arm, , k, el] = this.limb(s); arm.updateMatrix(); el.updateMatrix(); h.updateMatrix();
    _rm.multiplyMatrices(arm.matrix, el.matrix).multiply(h.matrix);
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const c = m.geometry.boundingSphere.center; // (half-way down the open hand, from the wrist)
    if (which === 'tips') out.set(c.x * 2, c.y * 2, c.z * 2);
    else out.set(c.x + (which === 'palm' ? -k : k) * 0.016, c.y, c.z); // (the palm faces the body as the arm hangs: −x on the left)
    return out.applyMatrix4(_rm);
  }
  // each reach: find the hand target that puts the contact point on its spot (the hand's turn, the grip and the prop
  // all move it), then blend there from `from` by k
  solveReaches() {
    for (const r of this.reaches) {
      if (r.dyn) { const d = r.dyn; this.contactAt({ s: r.s, o: { prop: d.prop, at: d.at } }, _re); if (d.off) _re.add(_rp.set(d.off[0], d.off[1], d.off[2]).applyQuaternion(this.R.torso.quaternion)); r.p = _re.toArray(); }
      const c = _rc.set(0, 0, 0), P = _rpp.set(r.p[0], r.p[1], r.p[2]);
      for (let i = 0; i < 5; i++) {
        this.hand(r.s, [P.x + c.x, P.y + c.y, P.z + c.z], r.o); this.alignHands();
        const e = this.contactAt(r, _re).sub(P).negate(); c.add(e);
        if (e.lengthSq() < 4e-6) break;
      }
      const T = [P.x + c.x, P.y + c.y, P.z + c.z];
      if (r.k < 1) { this.hand(r.s, lerp(r.from, T, r.k), r.o); this.alignHands(); }
      else { this.hand(r.s, T, r.o); this.alignHands(); }
    }
  }
  alignHands() {
    const R = this.R; R.torso.updateMatrix();
    for (const a of this.aims) {
      const k = a.s === 'L' ? 1 : -1, f = a.f ? _G.set(a.f[0], a.f[1], a.f[2]) : null, p = a.p ? _H.set(a.p[0], a.p[1], a.p[2]) : null;
      if (a.t) { if (f) f.transformDirection(R.torso.matrix); if (p) p.transformDirection(R.torso.matrix); }
      // (a part-weight turn: the whole arm's answer, upper arm roll, forearm roll and wrist, eased from where it was)
      const [arm, , , el] = this.limb(a.s), h = this.R['hand' + a.s], w = a.w ?? 1;
      if (w < 1) { _W0[0].copy(arm.quaternion); _W0[1].copy(el.quaternion); _W0[2].copy(h.quaternion); }
      if (a.p !== undefined) this.orientHand(a.s, f, p);
      else this.turnHand(a.s, a.axis === 'w' ? _D.set(0.12 * k, 0, 1).normalize() : _D.set(0, -1, 0), f, a.axis === 'w' ? 0 : 1);
      if (w < 1) { const e = w * w * (3 - 2 * w); arm.quaternion.copy(_W0[0].slerp(arm.quaternion, e)); el.quaternion.copy(_W0[1].slerp(el.quaternion, e)); h.quaternion.copy(_W0[2].slerp(h.quaternion, e)); }
    }
    // two hands on one thing (a broom, a rifle, the tommy gun): both lay the handle across their fingers. Which way
    // each thumb runs along it is the nearer, unless the prop says ({ thumbs: { L: 1, R: -1 } }, 1 towards the
    // other hand's end): a hand that swaps over mid-clip turns right round in a frame
    for (const a of this.active) {
      if (a.mode !== 'hand' || !a.to || this.free.has(a.id)) continue;
      this.handAt(a.side, _E2, _q); this.handAt(a.to, _F, _q); const d = _F.sub(_E2);
      if (d.lengthSq() < 1e-6) continue;
      for (const s of [a.side, a.to]) { const k = s === 'L' ? 1 : -1; this.turnHand(s, _D.set(0.12 * k, 0, 1).normalize(), d, a.thumbs ? a.thumbs[s] || 0 : 0); }
    }
  }
  updateProps() {
    const R = this.R; R.torso.updateMatrix();
    for (const a of this.active) {
      if (this.free.has(a.id)) continue;
      const s = a.socket;
      if (a.mode === 'hand') {
        this.handAt(a.side, s.position, s.quaternion);
        if (a.to) { // two hands on it: +z runs from this hand towards the other
          this.handAt(a.to, _w, _q);
          _s.set(...(a.up || [0, 1, 0]));
          _m.lookAt(_w, s.position, _s); s.quaternion.setFromRotationMatrix(_m);
        }
      } else if (a.mode === 'torso') { s.position.copy(R.torso.position); s.quaternion.copy(R.torso.quaternion); }
      else { s.position.set(0, 0, 0); s.quaternion.identity(); }
    }
  }
}

// ------------------------------------------------------------------ the animator (what the game uses)
const PARTS = ['torso', 'legL', 'legR', 'armL', 'armR', 'kneeL', 'kneeR', 'elbowL', 'elbowR', 'handL', 'handR', 'ankleL', 'ankleR'];
const infOf = (R, n) => R[n] && R[n].userData.mesh ? R[n].userData.mesh.morphTargetInfluences : null;
// Crossfades blend from the clip that was playing *still playing* (its pose evaluated afresh each frame and its clock
// running on), not from a frozen snapshot of its last frame — so an arm halfway through a gesture carries on moving
// as it hands over, rather than stopping dead and being dragged to the new clip. (A clip changed again mid-fade, which
// can't be followed live, blends from where the figure was.) And in update(), a safety net: if something does make
// a joint jump between two frames — far faster than any arm, leg or body really moves — the jump is eased out over
// a tenth of a second (inertialisation) rather than shown.
const POP = 60, POP_FADE = 0.1; // rad/s that counts as a jump (a fast punch is ~20); s to ease one out
export class Animator {
  constructor(person, mat, o = {}) { this.expr = {}; this.face = person.userData.face || null; this.exKey = null; person.userData.anim = this; this.P = new Poser(person, mat); this.sets = o.sets !== false; this.clip = null; this.id = null; this.t = 0; this.speed = 1; this.fade = 0; this.fadeDur = 0; this.snap = null; this.prev = null; this.last = this.lastRaw = this.raw = null; this.ifade = 0; this.isnap = null; }
  play(id, o = {}) {
    const c = CLIPS[id]; if (!c) throw new Error('anims: no clip ' + id);
    const f = o.fade ?? 0.25;
    if (this.clip && f > 0) {
      const R = this.P.R; this.snap = this.capture(this.snap);
      // follow the old clip live, unless it was itself still fading in (then the snapshot, of the blend, is the start)
      this.prev = this.fade > 0 ? null : { clip: this.clip, t: this.t, hands: this.P.clipHands, hd: { L: { ...this.P.handDef.L }, R: { ...this.P.handDef.R } } }; this.fade = this.fadeDur = f; void R;
    }
    else { this.snap = null; this.prev = null; this.fade = 0; }
    this.id = id; this.clip = c; this.t = o.t ?? 0; this.P.clipHands = c.hands || null; this.P.use(c.props || [], this.sets);
    this.last = this.lastRaw = null; this.ifade = 0;
    this.apply(); return this;
  }
  get done() { return !!this.clip && !this.clip.loop && this.t >= this.clip.dur; }
  uOf(c, t) { return (c.loop ? (((t % c.dur) + c.dur) % c.dur) : clamp(t, 0, c.dur)) / c.dur; }
  get u() { const c = this.clip; return c ? this.uOf(c, this.t) : 0; }
  update(dt) {
    if (!this.clip) return; const d = dt * this.speed; this.t += d; if (this.prev) this.prev.t += d;
    this.fade = Math.max(0, this.fade - Math.abs(d)); if (this.fade <= 0) this.prev = null;
    this.ifade = Math.max(0, this.ifade - Math.abs(dt));
    this.apply();
    const raw = this.raw = this.capture(this.raw);
    // (the safety net: real frame steps only — a figure updated after a long skip, far away, may move as it likes)
    if (dt > 0 && dt < 0.06 && this.lastRaw && this.last) {
      const lim = POP * dt; let jump = false;
      for (let i = 0; i < raw.length && !jump; i++) if (raw[i] && this.lastRaw[i] && raw[i].q.angleTo(this.lastRaw[i].q) > lim) jump = true;
      if (jump) { this.isnap = this.capture(this.isnap, this.last); this.ifade = POP_FADE; }
    }
    if (this.ifade > 0 && this.isnap) this.blend(this.isnap, 1 - this.ifade / POP_FADE);
    this.lastRaw = this.capture(this.lastRaw, raw); this.last = this.capture(this.last);
    if (this.P.g && this.P.g.userData.appendages) updateAppendages(this.P.g, dt); // tails and wings follow the body
  }
  seek(t) { this.t = t; this.last = this.lastRaw = null; this.ifade = 0; this.apply(); }
  // the eyes: the clip's gaze key in force now (GAZE below: { t, to, peek }), the same object for as long as it
  // holds — a talker (lipsync.js Talker.aim) takes a new one as a new look
  gazeNow() {
    const c = this.clip; if (!c) return null;
    const K = gazeOf(c), t = this.uOf(c, this.t) * c.dur; let k = K[0];
    for (const x of K) if (x.t <= t + 1e-6) k = x;
    return k;
  }
  // a gaze target as a world point, into out: a hand (L, R), between them (hands), a prop (prop:id, while it shows), a
  // spot [x, y, z] in the figure's own frame (y up from its feet, z out in front); null for the ways of looking about
  // (around, scan, ahead), which the talker works out itself
  gazePoint(to, out) {
    const P = this.P, R = P.R;
    if (to === 'L' || to === 'R') return palmOf(R['hand' + to], out);
    if (to === 'hands') { if (!palmOf(R.handL, out) || !palmOf(R.handR, _gz)) return null; return out.add(_gz).multiplyScalar(0.5); }
    if (Array.isArray(to)) { P.g.updateWorldMatrix(true, false); return P.g.localToWorld(out.set(to[0], to[1], to[2])); }
    if (typeof to === 'string' && to.startsWith('prop:')) { const a = P.byId.get(to.slice(5)); return a && a.obj.visible ? a.obj.getWorldPosition(out) : null; }
    return null;
  }
  // the pose as it is (or a copy of another capture), into `into` if given
  capture(into, from = null) {
    const R = this.P.R; const out = into || PARTS.map(() => null);
    PARTS.forEach((n, i) => {
      const p = R[n]; if (!p) { out[i] = null; return; }
      const f = from ? from[i] : null; if (from && !f) { out[i] = null; return; }
      const e = out[i] || (out[i] = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), inf: null });
      if (f) { e.p.copy(f.p); e.q.copy(f.q); e.s.copy(f.s); e.inf = f.inf ? f.inf.slice() : null; }
      else { e.p.copy(p.position); e.q.copy(p.quaternion); e.s.copy(p.scale); const inf = infOf(R, n); e.inf = inf ? Array.from(inf) : null; }
    });
    return out;
  }
  // from the captured pose `s` towards the one the rig has now, by w (eased)
  blend(s, w) {
    const R = this.P.R; w = w * w * (3 - 2 * w);
    PARTS.forEach((n, i) => { const p = R[n], e = s[i]; if (!p || !e) return; p.position.lerpVectors(e.p, p.position, w); _q.copy(p.quaternion); p.quaternion.copy(e.q).slerp(_q, w); p.scale.lerpVectors(e.s, p.scale, w);
      const inf = infOf(R, n); if (inf && e.inf) for (let j = 0; j < inf.length; j++) inf[j] = e.inf[j] + (inf[j] - e.inf[j]) * w; });
    this.P.updateProps();
  }
  pose(c, t, hands, hd = null) {
    const P = this.P, u = this.uOf(c, t), ch = P.clipHands, h0 = P.handDef; P.clipHands = hands; if (hd) P.handDef = hd;
    try { P.clip = c; P.rest(); c.fn(P, u, u * c.dur); if (c.handFn) c.handFn(P, u, u * c.dur); P.finish(); } finally { P.clipHands = ch; P.handDef = h0; }
  }
  apply() {
    const c = this.clip; if (!c) return;
    let from = this.snap;
    if (this.prev && this.fade > 0) { try { this.pose(this.prev.clip, this.prev.t, this.prev.hands, this.prev.hd); from = this.snap = this.capture(this.snap); } catch (e) { this.prev = null; } }
    this.pose(c, this.t, c.hands || null);
    if (from && this.fade > 0) this.blend(from, 1 - this.fade / this.fadeDur);
    this.expression();
  }
  // the face: the clip's expression timeline at this moment (crossfading from the last clip's), as anim.expr; shown
  // on the face unless a talker (lipsync.js) is driving it, which then reads anim.expr itself
  expression() {
    if (!this.face) return; // (a crowd figure has no face to show it on, and nobody reads it: skip the work)
    const c = this.clip, fx = (k, cl, t) => (k ? exprAt(k, t, { loop: cl.loop ? cl.dur : 0 }) : {});
    let e = fx(c.face, c, this.t);
    if (this.prev && this.fade > 0 && this.fadeDur > 0) e = mixExpr(fx(this.prev.clip.face, this.prev.clip, this.prev.t), e, 1 - this.fade / this.fadeDur);
    this.expr = e;
    const F = this.face; if (!F || !F.set) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (F._tk && now - F._tk < 250) { this.exKey = null; return; }
    let key = ''; for (const k in e) key += k + (Math.round(e[k] * 100)) + ',';
    if (key === this.exKey) return; this.exKey = key; F.set(e);
  }
}

// ------------------------------------------------------------------ the clips
export const CATEGORIES = [
  ['move', 'On foot'], ['social', 'Social & gestures'], ['street', 'Street life'], ['music', 'Music & dance'],
  ['work', 'Work & trades'], ['lead', 'Lead: guns & blades'], ['brawl', 'Brawls, hits & deaths'], ['ride', 'Vehicles'],
];
export const CLIPS = {};
function def(id, meta, fn) { CLIPS[id] = { id, loop: true, cam: {}, props: [], ...meta, fn }; }
const cyc = (v, run = false, n = 2) => n * TAU / gaitRate(v, run); // seconds for n strides at v m/s
const L = 'L', R = 'R';
const STAND = (A, u, k = 1) => A.body({ y: 0.9 + 0.005 * osc(u, 2 * k), x: 0.012 * osc(u, k), rz: -0.012 * osc(u, k) });
// sitting on a chair or bench (seat top ~0.47): feet planted in front
// sitting on a chair or bench (seat top ~0.47): thighs along the seat, shins down, feet on the floor
const SIT = (A, o = {}) => { A.body({ y: o.y ?? 0.54, z: o.z ?? -0.08, rx: o.rx || 0, ry: o.ry || 0, rz: o.rz || 0, hips: 0 }); A.foot(L, o.fL || [0.13, 0.05, 0.42], { pole: o.pole }); A.foot(R, o.fR || [-0.13, 0.05, 0.42], { pole: o.pole }); };
// kneeling on one knee (left foot forward, right knee down under the hip, shin along the floor) or both
const KNEEL_FOOT = 0.43;
const KNEEL1 = (A, o = {}) => { A.body({ y: o.y ?? 0.53, rx: o.rx || 0, ry: o.ry || 0, z: -0.04 }); A.foot(L, [0.14, 0.03, 0.36]); A.foot(R, [-0.11, 0.06, -KNEEL_FOOT - 0.04]); };
const KNEEL2 = (A, o = {}) => { A.body({ y: o.y ?? 0.53, rx: o.rx || 0, ry: o.ry || 0, z: o.z ?? 0 }); A.foot(L, [0.11, 0.06, -KNEEL_FOOT]); A.foot(R, [-0.11, 0.06, -KNEEL_FOOT]); };
// squatting low (crouch, cover)
const SQUAT = (A, o = {}) => { A.body({ y: o.y ?? 0.52, rx: o.rx ?? 0.35, ry: o.ry || 0, rz: o.rz || 0, z: o.z ?? -0.05, x: o.x || 0 }); A.foot(L, [0.17, 0.02, 0.18]); A.foot(R, [-0.17, 0.02, -0.05]); };
// a lying body: face down (dir 1) or on the back (dir -1); f 0..1 tips it from standing to flat
const FALL = (A, f, dir, o = {}) => A.root({ rx: dir * PI / 2 * f, y: 0.13 * sm(0.6, 1, f), z: o.z || 0, ry: o.ry || 0, pivot: o.pivot });
// the boxer's guard, from the face (fists up in front of the chin and the cheek, never in it), person frame
const GL = (A, u) => { const p = A.toBody(A.face('chin', [0.08, 0.04, 0.13])); p[1] += 0.02 * osc(u, 2); return p; };
const GR = (A, u) => { const p = A.toBody(A.face('chin', [-0.07, 0.01, 0.1])); p[1] += 0.02 * osc(u, 2, 0.5); return p; };
const GUARD = (A, u) => { A.hand(L, GL(A, u), { pole: [0.3, -1, 0] }); A.hand(R, GR(A, u), { pole: [0.3, -1, 0] }); };
// the business ends of the things that go to the face, in each prop's own frame (animprops.js), for A.reach
const CIGAR_END = [0, 0.02, -0.01];     // the cigar's mouth end (0.13 long down +z, the ember at the far end)
const CIGAR_EMBER = [0, 0.02, 0.12];
const GLASS_RIM = [0, 0.104, 0.035];    // the middle of the glass's rim
const BOTTLE_NECK = [0, 0.25, 0.04];    // the bottle's mouth
const LIGHTER_TOP = [0, 0.045, 0.03];
const DICE_AT = [0, 0, 0.037];
const EARPIECE = [0, 0.0, 0.13], MOUTHPIECE = [0, 0.0, -0.05]; // the receiver's two cups
const SIP = [0, -0.014, 0.034]; // where the middle of a glass's rim goes, from the lips (its near edge on the lower lip)
// how the hand turns to hold each up to the face (A.orient, torso frame: fingers, palm)
// (each found by a search over turns for the one that points the thing right with the wrist, forearm and shoulder in
// their range: tools/armcheck.mjs's limits)
const GLASS_F = [1, 0.5, 0.5], GLASS_P = [1, -0.5, -1];  // the glass tipped ~40° to the lips
const BOTTLE_F = [0.5, 1, 0.5], BOTTLE_P = [1, -0.5, -0.5]; // tipped well up for a swig
const LIGHTER_F = [-1, 0, 0.5], LIGHTER_P = [-1, 0, -1];  // upright under the cigar's end
const PHONE_F = [0.5, 1, 0.5], PHONE_P = [1, 0, -0.5];    // fingers up round the receiver, the palm to the cheek: earpiece at the ear, mouthpiece down by the mouth
// both palms on the back of the head, fingers laced (dy: lower, to cradle it lying down)
const HANDS_ON_HEAD = (A, dy = 0) => { for (const [s, k] of [[L, 1], [R, -1]]) A.reach(s, A.face('back', [k * 0.035, 0.03 + dy, -0.006]), 1, { at: 'palm', pole: [1, 0.15, -0.25] }); }; // (HANDS turns them)
const CAM_FIGHT = { yaw: -0.45 }, CAM_SIT = { y: 0.75, dist: 4.2 }, CAM_LOW = { y: 0.6, dist: 4.0 }, CAM_WIDE = { y: 1.0, dist: 6.2 };
const CAM_FLOOR_F = { target: [0, 0.3, 0.85], dist: 4.6, pitch: 0.45 }, CAM_FLOOR_B = { target: [0, 0.3, -0.85], dist: 4.6, pitch: 0.45 };

// ================================================================== ON FOOT
def('idle', { name: 'Idle', cat: 'move', dur: 4, role: 'townsman', desc: 'Standing easy: breathing, the weight drifting from foot to foot.' }, (A, u) => {
  STAND(A, u); A.hand(L, [0.26 + 0.012 * osc(u), 0.84, 0.02 + 0.01 * osc(u, 2)]); A.hand(R, [-0.26 + 0.012 * osc(u), 0.84, 0.02 - 0.01 * osc(u, 2)]);
});
def('idle_pockets', { name: 'Hands in pockets', cat: 'move', dur: 2, role: 'townsman', desc: 'Hands in pockets, tapping a foot. Waiting for somebody late.' }, (A, u) => {
  STAND(A, u, 1); A.hand(L, [0.22, 0.94, 0.03]); A.hand(R, [-0.22, 0.94, 0.03]);
  A.foot(R, [-A.HX - 0.02, 0.02 + 0.045 * Math.max(0, osc(u, 4)), 0.12]);
});
def('idle_heat', { name: 'Wilting in the heat', cat: 'move', dur: 4, role: 'tourist', desc: 'Mops the brow, tugs the collar, fans the face with a hand. August in Havana.' }, (A, u) => {
  A.body({ y: 0.89, rx: 0.06, rz: 0.03 * osc(u) });
  const mop = win(u, 0.04, 0.4, 0.08), across = key(u, [[0, 0.05], [0.12, 0.05], [0.22, -0.06], [0.32, 0.05], [1, 0.05]]); // (the back of the hand wiped across the brow and back)
  A.reach(R, A.face('brow', [across, 0.015, 0.008]), mop, { from: A.toBody([-0.26, -0.06, 0.03]), at: 'back' }); A.orient(R, [1, 0.5, 0], [0, 0, 1], true, mop);
  const fan = win(u, 0.5, 1, 0.1), fanAt = A.toBody(A.face('chin', [0.09 + 0.06 * osc(u, 7) * fan, 0, 0.14])); // up in front of the face, fanning, and down again
  A.hand(L, lerp([0.26, 0.84, 0.03], fanAt, fan), tw(0.6 * osc(u, 7) * fan));
});
def('walk', { name: 'Walk', cat: 'move', dur: cyc(1.35), move: 1.35, role: 'townswoman', desc: 'The shared walk cycle (people.js) at 1.35 m/s.' }, (A, u) => { A.walk(u * 2 * TAU, 1.35); });
def('stroll', { name: 'Paseo', cat: 'move', dur: cyc(0.8), move: 0.8, role: 'oldman', desc: 'An evening stroll on the Prado: slow, hands clasped behind the back, chin up.' }, (A, u) => {
  A.walk(u * 2 * TAU, 0.8).tweak({ rx: -0.05 }); A.hand(L, [0.06, 0.98, -0.17]); A.hand(R, [-0.06, 0.96, -0.18]);
});
def('strut', { name: 'Swagger', cat: 'move', dur: cyc(1.5), move: 1.5, role: 'gangster', desc: 'Shoulders rolling, arms swinging wide: a man who owns the street.' }, (A, u) => {
  const ph = u * 2 * TAU; A.walk(ph, 1.5).tweak({ rz: 0.06 * Math.sin(ph), ry: 0.08 * Math.sin(ph), rx: -0.04 });
  A.R.armL.rotation.x *= 1.5; A.R.armR.rotation.x *= 1.5; A.R.armL.rotation.z += 0.12; A.R.armR.rotation.z -= 0.12;
});
def('sway_walk', { name: 'Hip-sway walk', cat: 'move', dur: cyc(1.1), move: 1.1, role: 'mujer', desc: 'An unhurried walk with a sway of the hips, one hand on the handbag strap.' }, (A, u) => {
  const ph = u * 2 * TAU, st = A.steps(ph, { stride: 0.2, lift: 0.07, width: -0.03, arms: 0.22 }, { rz: 0.07 * Math.sin(ph), x: 0.03 * Math.sin(ph), ry: -0.06 * Math.sin(ph), hips: 1.4 });
  A.hand(R, [-0.2, 1.05, 0.08]); void st;
});
def('jog', { name: 'Jog', cat: 'move', dur: cyc(3.4, true), move: 3.4, role: 'sailor', desc: 'An easy jog: the run cycle, upright.' }, (A, u) => { A.walk(u * 2 * TAU, 3.4, true).tweak({ rx: -0.1 }); });
def('run', { name: 'Run', cat: 'move', dur: cyc(5.5, true), move: 5.5, role: 'townsman', desc: 'The shared run cycle at 5.5 m/s.' }, (A, u) => { A.walk(u * 2 * TAU, 5.5, true); });
def('sprint', { name: 'Sprint', cat: 'move', dur: cyc(8, true), move: 8, role: 'rebel', desc: 'Flat out: leaning in, arms pumping. Running for your life down Obispo.' }, (A, u) => {
  A.walk(u * 2 * TAU, 8, true).tweak({ rx: 0.12 }); for (const a of [A.R.armL, A.R.armR]) a.rotation.x = Math.max(-0.95, a.rotation.x * 1.35); // a bigger back-swing, the forward one held at fist-to-chin
});
// the walk styles (people.js GAIT_STYLES) as clips: the shared walk with each style laid over it, as a figure whose
// g.userData.gait names it walks anywhere in a game
for (const [id, name, v, role, desc] of [
  ['sway', 'Walk: hip sway', 1.1, 'mujer', 'The hips swinging over each standing foot, the feet set down in a line.'],
  ['swagger', 'Walk: swagger', 1.4, 'gangster', 'Shoulders rolling, arms swinging wide, leaning back a touch.'],
  ['march', 'Walk: march', 1.3, 'soldier', 'Knees up, arms swinging stiff and high, fists closed. The gait of cops and soldiers.'],
  ['paseo', 'Walk: paseo', 0.9, 'oldman', 'Hands clasped behind the back, upright, chin up: the evening stroll.'],
  ['limp', 'Walk: limp', 0.8, 'docker', 'The bad right leg barely lifts, and the body drops onto it.'],
  ['stagger', 'Walk: stagger', 0.9, 'sailor', 'Drunk: weaving, the feet going down wherever they land, arms out for balance.'],
]) def('walk_' + id, { name, cat: 'move', dur: cyc(v) * (id === 'stagger' ? 4 : 1), move: v, role, desc: desc + ' (people.js GAIT_STYLES.' + id + ')' }, (A, u) => { A.walk(u * (id === 'stagger' ? 8 : 2) * TAU, v, false, id); });
void GAIT_STYLES;
// standing about: the weight on one leg, then the other (people.js standing — the crowd's idle)
def('stand', { name: 'Standing about', cat: 'move', dur: TAU / 0.41, role: 'townsman', desc: 'Weight resting on one leg, then the other: hips over the standing foot, the free knee eased. The crowd\'s idle.' }, (A, u, t) => {
  standing(A.R, t, 1, 0.035 * Math.sin(u * TAU)); A.R.torso.updateMatrix(); A.shoulders();
});
def('sneak', { name: 'Sneak', cat: 'move', dur: 2.4, move: 0.6, role: 'rebel', desc: 'Crouched and slow, toes first, hands out for balance.' }, (A, u) => {
  const st = A.steps(u * 2 * TAU, { stride: 0.2, lift: 0.08, y: 0.72, width: 0.05, arms: 0 }, { rx: 0.4 });
  A.hand(L, [0.24, 0.98 + 0.02 * st.c, 0.3 - 0.06 * st.s]); A.hand(R, [-0.24, 0.98 - 0.02 * st.c, 0.3 + 0.06 * st.s]);
});
def('limp', { name: 'Limp', cat: 'move', dur: 2.6, move: 0.55, role: 'docker', desc: 'Favouring a bad right leg: it barely lifts and the body drops onto it.' }, (A, u) => {
  const ph = u * 2 * TAU, c = Math.cos(ph);
  A.steps(ph, { stride: 0.17, liftL: 0.11, liftR: 0.025, arms: 0.12 }, { rx: 0.1, rz: 0.09 * Math.max(0, c), dy: -0.05 * Math.max(0, c), x: -0.03 * Math.max(0, c) });
  A.hand(R, [-0.15, 0.78, 0.12]);
});
def('stagger', { name: 'Drunk stagger', cat: 'move', dur: 4, move: 0.6, role: 'sailor', props: ['bottle'], desc: 'Too many mojitos at La Bodeguita. Weaving, over-correcting, bottle held high for balance.' }, (A, u) => {
  const ph = u * 3 * TAU;
  A.steps(ph, { k: 3, stride: 0.16, lift: 0.08, width: 0.06 + 0.04 * osc(u, 1), arms: 0, xL: 0.05 * osc(u, 1, 0.3), xR: 0.05 * osc(u, 1, 0.3) }, { x: 0.1 * osc(u, 1), rz: -0.13 * osc(u, 1, 0.15), ry: 0.15 * osc(u, 2, 0.2), rx: 0.08 + 0.05 * osc(u, 3) });
  A.hand(L, [0.42, 1.05 + 0.08 * osc(u, 1, 0.5), 0.1]); A.hand(R, [-0.34, 1.25 + 0.06 * osc(u, 1), 0.2]);
});
def('march', { name: 'March', cat: 'move', dur: 2, move: 1.2, role: 'soldier', desc: 'Parade step: knees up, arms swinging stiff and high.' }, (A, u) => {
  const st = A.steps(u * 2 * TAU, { stride: 0.25, lift: 0.2, arms: 0 }, { rx: -0.04 });
  A.arm(L, 0.65 * st.s, 0, 0.05); A.arm(R, -0.65 * st.s, 0, 0.05);
});
def('backpedal', { name: 'Back away', cat: 'move', dur: cyc(1, false), move: -1, role: 'townswoman', desc: 'Walking backwards, palms out: "No, no, no…"' }, (A, u) => {
  A.walk((1 - u) * 2 * TAU, 1).tweak({ rx: -0.08 }); A.hand(L, [0.2, 1.3, 0.38]); A.hand(R, [-0.2, 1.3, 0.38]);
});
def('jump', { name: 'Jump', cat: 'move', dur: 1.4, loop: false, role: 'kid', desc: 'Crouch, swing the arms, spring, tuck and land.' }, (A, u) => {
  const cr = key(u, [[0, 0], [0.17, 1], [0.27, 0.15], [0.3, 0], [0.62, 0], [0.68, 0.9], [0.84, 0.25], [1, 0]]);
  const hp = clamp((u - 0.28) / 0.36, 0, 1), air = u > 0.28 && u < 0.64, tuck = air ? Math.sin(hp * PI) : 0;
  A.body({ y: 0.9 - 0.27 * cr, rx: 0.3 * cr - 0.06 * tuck, z: -0.04 * cr });
  if (air) { A.foot(L, [A.HX, 0.02 + 0.32 * tuck, 0.1 * tuck]); A.foot(R, [-A.HX, 0.02 + 0.28 * tuck, 0.04 * tuck]); }
  const hs = key(u, [[0, [0.26, 0.84, 0.02]], [0.17, [0.22, 0.82, -0.38]], [0.235, [0.28, 1.05, 0.45]], [0.3, [0.32, 1.95, 0.22]], [0.5, [0.38, 1.7, 0.2]], [0.68, [0.32, 1.15, 0.38]], [1, [0.26, 0.84, 0.02]]]);
  A.hand(L, hs); A.hand(R, [-hs[0], hs[1], hs[2]]);
  A.root({ y: air ? 4 * hp * (1 - hp) * 0.55 : 0 });
});
def('push_car', { name: 'Push a stalled car', cat: 'move', dur: 2.6, move: 0.5, role: 'mechanic', props: [{ id: 'car', at: [0, 0, 3.15] }], cam: { y: 0.9, dist: 7.5, yaw: 1.5, target: [0, 0.9, 0.8] }, desc: 'Shoulder down, palms on the tailfins, shoving a dead Chevy to a jump start.' }, (A, u) => {
  const st = A.steps(u * 2 * TAU, { stride: 0.28, lift: 0.08, arms: 0, zL: -0.25, zR: -0.25 }, { rx: 0.55, dy: -0.04 });
  A.hand(L, [0.24, 1.04, 0.62 + 0.02 * st.s]); A.hand(R, [-0.24, 1.04, 0.62 - 0.02 * st.s]);
});

// ================================================================== SOCIAL & GESTURES
def('wave', { name: 'Wave', cat: 'social', dur: 1.6, role: 'townswoman', desc: 'A big hello across the plaza.' }, (A, u) => {
  A.body({ y: 0.9, rz: -0.04, ry: 0.05 }); A.hand(R, [-0.42 + 0.1 * osc(u, 2), 1.8, 0.14], { pole: [1, -0.6, 0] }); A.hand(L, [0.26, 0.85, 0.04]);
});
def('beckon', { name: 'Beckon', cat: 'social', dur: 1.3, role: 'gangster', desc: '"Come here." Palm up, two curls of the fingers.' }, (A, u) => {
  STAND(A, u); A.tweak({ rx: 0.04 }); const k = Math.max(0, osc(u, 2));
  A.hand(R, [-0.16, 1.18 + 0.06 * k, 0.42 - 0.12 * k], tw(-1.2)); A.hand(L, [0.24, 0.86, 0.02]);
});
def('point', { name: 'Point', cat: 'social', dur: 2, role: 'police', desc: 'Arm out straight: "You. There." A small jab for emphasis.' }, (A, u) => {
  A.body({ ry: -0.2, rx: 0.03 }); const j = Math.max(0, osc(u, 2)) ** 3;
  A.hand(R, [-0.35, 1.48 + 0.03 * j, 0.55 + 0.05 * j]); A.hand(L, [0.25, 0.86, 0.0]);
});
def('talk', { name: 'Chat', cat: 'social', dur: 3.2, role: 'townsman', desc: 'Easy conversation: the hands do half the talking.' }, (A, u) => {
  A.body({ ry: 0.06 * osc(u, 1), rx: 0.03 + 0.02 * osc(u, 2), x: 0.01 * osc(u, 1) });
  A.hand(L, [0.2 + 0.05 * osc(u, 2, 0.2), 1.08 + 0.07 * Math.max(0, osc(u, 3)), 0.28 + 0.04 * osc(u, 1)], tw(-0.6 + 0.4 * osc(u, 3)));
  A.hand(R, [-0.24 + 0.03 * osc(u, 1, 0.6), 0.9 + 0.12 * Math.max(0, osc(u, 2, 0.4)), 0.12 + 0.12 * Math.max(0, osc(u, 2, 0.4))], tw(0.6));
});
// the other ways of talking (TALK_STYLES below: who talks how). A speaker plays one of these only while a line is
// actually being said (src/game/voice.js speaker), and stands neutral (idle) between lines and while listening.
def('talk_explain', { name: 'Lay it out', cat: 'social', dur: 4, role: 'journalist', desc: 'Measured: palms up, offering one point with the left hand, the next with the right, then both — "so there you have it."' }, (A, u) => {
  const sw = osc(u, 2), both = win(u, 0.72, 0.96, 0.08), oL = Math.max(0, sw) * (1 - both) + both, oR = Math.max(0, -sw) * (1 - both) + both;
  A.body({ y: 0.9 + 0.004 * osc(u, 4), rx: 0.04 + 0.04 * both, ry: 0.07 * sw * (1 - both) });
  A.hand(L, [0.2 + 0.03 * oL, 1.0 + 0.09 * oL, 0.22 + 0.17 * oL]);
  A.hand(R, [-0.2 - 0.03 * oR, 1.0 + 0.09 * oR, 0.22 + 0.17 * oR]);
});
def('talk_animated', { name: 'Hands everywhere', cat: 'social', dur: 2.8, role: 'fruitseller', desc: 'Talking with the whole body: both hands rolling and flicking, a bounce in the knees, and a wide "¡imagínate!" spread.' }, (A, u) => {
  const b = Math.abs(osc(u, 4)), sp = win(u, 0.55, 0.82, 0.08);
  A.body({ y: 0.9 - 0.014 * b, rx: 0.07 + 0.04 * b - 0.06 * sp, ry: 0.12 * osc(u, 2), rz: 0.03 * osc(u, 1, 0.3) });
  const cL = [0.22 + 0.07 * cosc(u, 3), 1.16 + 0.09 * osc(u, 3), 0.3 + 0.05 * osc(u, 3, 0.25)];
  const cR = [-0.21 + 0.06 * cosc(u, 2, 0.4), 1.1 + 0.12 * Math.max(0, osc(u, 4, 0.1)), 0.3 + 0.07 * Math.max(0, osc(u, 4, 0.1))];
  A.hand(L, lerp(cL, [0.45, 1.3, 0.3], sp)); A.hand(R, lerp(cR, [-0.45, 1.3, 0.3], sp));
});
def('talk_reserved', { name: 'Few words', cat: 'social', dur: 3.6, role: 'heavy', desc: 'A man who doesn\'t waste them: one hand in the pocket, the other making small flat beats at the waist, a slight nod.' }, (A, u) => {
  const g = peck(u, 2, 0.1);
  STAND(A, u); A.tweak({ rx: 0.02 + 0.03 * g });
  A.hand(L, [0.22, 0.94, 0.03]);
  A.hand(R, [-0.19 + 0.02 * osc(u, 1), 1.04 + 0.05 * g, 0.26 + 0.08 * g]);
});
def('talk_point', { name: 'Making a point', cat: 'social', dur: 3, role: 'gangster', desc: 'Fist on the hip, the index finger jabbing the air on every word that matters — then raised: "and another thing."' }, (A, u) => {
  const j = peck(u, 3) * (1 - win(u, 0.62, 0.95, 0.08)), up = win(u, 0.62, 0.95, 0.08);
  A.body({ y: 0.9, rx: 0.05 + 0.06 * j - 0.02 * up, ry: -0.08 + 0.04 * osc(u, 1), z: 0.015 * j });
  A.hand(L, [0.25, 0.98, 0.0], { pole: [1, 0, -0.2] });
  A.hand(R, lerp([-0.18, 1.2 + 0.03 * j, 0.36 + 0.1 * j], [-0.22, 1.46, 0.24], up));
});
def('argue', { name: 'Argue', cat: 'social', dur: 2, role: 'heavy', desc: 'Leaning in, both hands chopping the air. The price of sugar, probably.' }, (A, u) => {
  const b = Math.abs(osc(u, 4));
  A.body({ rx: 0.12 + 0.06 * b, ry: 0.15 * osc(u, 2), y: 0.9 - 0.02 * b, z: 0.03 });
  A.hand(R, [-0.2, 1.38 + 0.18 * osc(u, 4), 0.42 + 0.1 * Math.max(0, osc(u, 4))], tw(1.4));
  A.hand(L, [0.24, 1.2 + 0.12 * osc(u, 2, 0.25), 0.35], tw(-0.8));
});
def('laugh', { name: 'Belly laugh', cat: 'social', dur: 2.4, role: 'oldman', desc: 'Head back, hand on the belly, then doubled over slapping a knee.' }, (A, u) => {
  const back = key(u, [[0, 0], [0.15, 1], [0.5, 1], [0.62, -1], [0.85, -1], [1, 0]]), sh = 0.025 * osc(u, 14);
  const dbl = Math.max(0, -back), over = sm(-0.15, -0.6, back); // doubled over: how far, and how far the hand's gone to the knee
  A.body({ rx: -0.16 * back + 0.3 * dbl + sh, y: 0.9 - 0.06 * dbl });
  A.hand(L, [0.08, 0.24, 0.17], T);
  A.hand(R, lerp([-0.28, 0.95 + 0.05 * osc(u, 6), 0.1], [-0.18, 0.62 + 0.06 * (1 - cosc(u, 6)) * 0.5, 0.3], over)); // (a slap: down and up, smoothly)
});
def('shrug', { name: 'Shrug', cat: 'social', dur: 1.8, role: 'townsman', desc: '"¿Qué sé yo?" Shoulders up, palms out, head tipped.' }, (A, u) => {
  const s = key(u, [[0, 0], [0.2, 1], [0.7, 1], [0.9, 0], [1, 0]]);
  A.body({ rz: 0.08 * s, rx: -0.03 * s });
  A.R.armL.position.y += 0.05 * s; A.R.armR.position.y += 0.05 * s;
  A.hand(L, lerp([0.26, 0.84, 0.02], [0.36, 1.15, 0.22], s)); A.hand(R, lerp([-0.26, 0.84, 0.02], [-0.36, 1.15, 0.22], s));
});
def('think', { name: 'Ponder', cat: 'social', dur: 3.5, role: 'journalist', desc: 'Hand on chin, the other arm across the chest. Weighing it up.' }, (A, u) => {
  STAND(A, u); A.tweak({ rz: 0.04, rx: 0.03 }); A.reach(R, A.face('chin', [0, -0.03, 0.004 + 0.004 * osc(u, 2)]), 1, { at: 'grip', pole: [0.05, -1, 0.15] }); // (the chin on the curled fingers, the elbow straight down onto the folded arm) A.hand(L, [-0.1, 0.25, 0.17], T);
});
def('tip_hat', { name: 'Tip the hat', cat: 'social', dur: 2, role: 'hombre', desc: 'Fingers to the brim, a small nod: "Señora."' }, (A, u) => {
  const k = win(u, 0.1, 0.7, 0.15); A.body({ rx: 0.12 * win(u, 0.3, 0.6, 0.1) });
  A.reach(R, A.face('brow', [-0.035, 0.065, 0.075]), k, { from: [-0.26, 0.84, 0.03], at: 'tips', pole: [1, -0.4, 0.3] }); A.orient(R, [0.5, 1, 0.5], [0.5, 0.5, -1], true, k); A.hand(L, [0.26, 0.85, 0.02]); // (fingertips to the front of the brim)
});
def('bow', { name: 'Bow', cat: 'social', dur: 2.4, role: 'waiter', desc: 'A courtly bow from the waist, hand on the heart.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.25, 0], [0.45, 1], [0.7, 1], [0.9, 0], [1, 0]]);
  A.body({ rx: 0.65 * k, z: -0.06 * k }); A.hand(R, [-0.02, 0.36, 0.15], elb(T)); A.hand(L, [0.08, 0.05, -0.18], T);
});
def('salute', { name: 'Salute', cat: 'social', dur: 2.4, role: 'soldier', desc: 'At attention, a crisp salute to the brim.' }, (A, u) => {
  const k = win(u, 0.15, 0.8, 0.08); A.body({ rx: -0.02 }); A.hand(L, [0.23, 0.86, 0.0]);
  A.reach(R, A.face('brow', [-0.07, 0.012, -0.008]), k, { from: arc([-0.23, 0.86, 0.0], [-0.44, 1.2, 0.2], [-0.44, 1.2, 0.2], Math.min(1, k * 1.2)), at: 'tips', pole: [1, 0.1, 0.3] }); // (HANDS turns it) (up and out, the fingertips to the brow over the right eye, and cut down again)
});
def('clap', { name: 'Applaud', cat: 'social', dur: 1, role: 'townswoman', desc: 'Bravo! Quick claps at chest height.' }, (A, u) => {
  STAND(A, u); const o = 0.08 * Math.abs(osc(u, 3)) + 0.03; A.hand(L, [o, 1.3, 0.4]); A.hand(R, [-o, 1.3, 0.4]);
});
def('cheer', { name: 'Cheer', cat: 'social', dur: 1.2, role: 'ballplayer', desc: 'Both fists pumping in the air: Almendares just scored.' }, (A, u) => {
  const b = Math.abs(osc(u, 2)); A.body({ y: 0.9 - 0.06 * (1 - b), rx: -0.06 });
  A.hand(L, [0.32, 1.72 + 0.14 * b, 0.12]); A.hand(R, [-0.32, 1.72 + 0.14 * b, 0.12]);
});
def('cross_arms', { name: 'Arms folded', cat: 'social', dur: 4, role: 'heavy', desc: 'Arms folded, chin up, weight back. Not moving from this doorway.' }, (A, u) => {
  STAND(A, u); A.tweak({ rx: -0.04 }); A.hand(L, [-0.15, 1.16, 0.17], elb()); A.hand(R, [0.15, 1.13, 0.2], elb());
});
def('hands_hips', { name: 'Hands on hips', cat: 'social', dur: 3, role: 'fruitseller', desc: 'Fists on hips, head tilted: "And what time do you call this?"' }, (A, u) => {
  STAND(A, u); A.tweak({ rz: 0.04 * osc(u, 1) }); A.hand(L, [0.25, 0.98, 0.0], { pole: [1, 0, -0.2] }); A.hand(R, [-0.25, 0.98, 0.0], { pole: [1, 0, -0.2] });
});
def('check_watch', { name: 'Check the watch', cat: 'social', dur: 3.2, role: 'gangster', desc: 'Shirt-cuff back, a glance at the wrist, a sigh.' }, (A, u) => {
  const k = win(u, 0.1, 0.7, 0.12); STAND(A, u); A.tweak({ rx: 0.1 * k });
  A.hand(L, lerp([0.26, 0.84, 0.02], [0.06, 1.24, 0.32], k), tw(-1.2 * k)); A.hand(R, lerp([-0.26, 0.84, 0.02], [0.0, 1.2, 0.3], win(u, 0.15, 0.3, 0.06)));
});
def('look_around', { name: 'Look around', cat: 'social', dur: 4, role: 'rebel', desc: 'Nervous glances left and right. Is he being followed?' }, (A, u) => {
  const a = key(u, [[0, 0], [0.12, 0.6], [0.3, 0.6], [0.42, -0.6], [0.62, -0.6], [0.72, 0.2], [0.8, 0.2], [1, 0]]);
  A.body({ ry: a, rx: 0.04, hips: 0.2 }); A.hand(L, [0.24, 0.93, 0.08]); A.hand(R, [-0.24, 0.93, 0.08]);
});
def('whisper', { name: 'Whisper', cat: 'social', dur: 2.6, role: 'mujer', desc: 'Leaning in close, hand cupped: a secret for one ear only.' }, (A, u) => {
  A.body({ rz: 0.14, rx: 0.12, x: 0.03, ry: -0.15 }); A.reach(R, A.face('lips', [-0.05 + 0.005 * osc(u, 5), 0, 0.02]), 1, { at: 'palm', pole: [0.6, -1, 0] }); // (cupped at the corner of the mouth: HANDS) A.hand(L, [0.25, 0.9, 0.05]);
});
def('handshake', { name: 'Handshake', cat: 'social', dur: 1.6, role: 'gangster', desc: 'Hand out, firm grip, three pumps. Deal.' }, (A, u) => {
  A.body({ rx: 0.06 }); A.hand(R, [-0.12, 1.05 + 0.035 * osc(u, 3) * win(u, 0.2, 0.9), 0.48], tw(1.4)); A.hand(L, [0.26, 0.85, 0.02]);
});
def('blow_kiss', { name: 'Blow a kiss', cat: 'social', dur: 2.2, role: 'dancer', desc: 'Fingertips to the lips, then flung out to the crowd.' }, (A, u) => {
  A.body({ rz: -0.04, rx: -0.04 * win(u, 0.4, 0.8) });
  const kiss = win(u, 0.1, 0.45, 0.12), out = key(u, [[0, [-0.26, 0.84, 0.03]], [0.42, [-0.26, 0.84, 0.03]], [0.6, [-0.42, 1.6, 0.55]], [0.8, [-0.42, 1.6, 0.55]], [1, [-0.26, 0.84, 0.03]]]);
  A.reach(R, A.face('lips', [0, 0, 0.004]), kiss, { from: u < 0.42 ? [-0.26, 0.84, 0.03] : out, at: 'grip', ...elb() }); A.orient(R, [0.5, 0.5, -1], [-0.5, -0.5, -1], true, kiss); // (fingertips to the lips, then flung out)
  A.hand(L, [0.27, 0.86, 0.02]);
});
def('finger_wag', { name: 'Wag a finger', cat: 'social', dur: 1.2, role: 'abuela', desc: '"Ni se te ocurra." Finger up, wagging.' }, (A, u) => {
  A.body({ rx: 0.05, rz: -0.03 }); A.hand(R, [-0.17 + 0.06 * osc(u, 3), 1.55, 0.33]); A.hand(L, [0.27, 1.0, -0.03]);
});
def('beg', { name: 'Plead on one knee', cat: 'social', dur: 2, role: 'townsman', cam: CAM_LOW, desc: 'Down on one knee, hands clasped and shaking: "Por favor…"' }, (A, u) => {
  KNEEL1(A, { rx: 0.08 + 0.03 * osc(u, 2) }); const s = 0.03 * osc(u, 4);
  A.hand(L, [0.025, 0.4 + s, 0.3], T); A.hand(R, [-0.025, 0.4 + s, 0.3], T);
});
def('cross_self', { name: 'Sign of the cross', cat: 'social', dur: 3, role: 'abuela', desc: 'Forehead, heart, left shoulder, right. Passing the cathedral.' }, (A, u) => {
  A.body({ rx: 0.06 * win(u, 0.1, 0.9) }); A.hand(L, [0.25, 0.86, 0.03]);
  const brow = win(u, 0.06, 0.36, 0.08); // (the forehead, from the face; then heart, left shoulder, right, the lips)
  A.reach(R, A.face('brow', [0, 0.03, 0.004]), brow, { from: A.toBody(key(u, [[0, [-0.24, -0.05, 0.03]], [0.15, [-0.02, 0.5, 0.2]], [0.3, [-0.02, 0.5, 0.2]], [0.42, [-0.02, 0.3, 0.16]], [0.55, [0.11, 0.45, 0.15]], [0.68, [-0.11, 0.45, 0.15]], [0.78, [-0.02, 0.5, 0.17]], [0.9, [-0.24, -0.05, 0.03]], [1, [-0.24, -0.05, 0.03]]])), at: 'tips', ...elb() });
  A.orient(R, [0.1, 1, 0.1], [0, 0, -1], true, brow);
});
def('facepalm', { name: 'Facepalm', cat: 'social', dur: 2.6, role: 'bartender', desc: 'Hand over the eyes, a slow shake of the head.' }, (A, u) => {
  const k = win(u, 0.1, 0.85, 0.12); A.body({ rx: 0.18 * k, ry: 0.07 * osc(u, 3) * k });
  A.reach(R, A.face('eyes', [0.01, 0, 0.02]), k, { from: [-0.26, 0.84, 0.03], at: 'palm', pole: [0.4, -1, 0.2] }); // (the palm across the eyes: HANDS) A.hand(L, [0.24, 0.9, 0.05]);
});
def('knuckles', { name: 'Fist into palm', cat: 'social', dur: 1.6, role: 'heavy', desc: 'Pounding a fist into an open palm. A warning.' }, (A, u) => {
  const k = Math.max(0, osc(u, 2)); A.body({ rx: 0.08, ry: -0.06 });
  A.hand(L, [0.05, 1.12, 0.3], elb(tw(-1.4))); A.hand(R, [-0.05 + 0.02 * k, 1.16 + 0.12 * k, 0.33 + 0.02 * k], elb());
});

// ================================================================== STREET LIFE
def('smoke_cigar', { name: 'Smoke a cigar', cat: 'street', dur: 6, role: 'hombre', props: ['cigar', 'smoke'], desc: 'A long draw on a Partagás, a pause, a slow plume.' }, (A, u) => {
  STAND(A, u); const k = key(u, [[0, 0], [0.1, 1], [0.32, 1], [0.42, 0], [1, 0]]);
  A.reach(R, A.face('lips'), k, { from: A.toBody([-0.12, 0.2, 0.22]), prop: 'cigar', at: CIGAR_END, ...elb() }); // the cigar's end at the lips (HANDS: held up beside the mouth)
  A.hand(L, [0.26, 0.86, 0.03]); A.tweak({ rx: -0.04 * k });
  A.smoke('smoke', A.face('lips', [0, 0, 0.03]), (u - 0.42) / 0.5, { t: true, on: u > 0.42 });
});
def('light_cigar', { name: 'Light up', cat: 'street', dur: 3, role: 'gangster', props: ['cigar', { id: 'lighter', hand: 'L' }, { id: 'flame', hand: 'L', off: [0, 0.07, 0.03] }, 'smoke'], desc: 'Hands cupped round the flame against the sea breeze, a puff, the lighter snapped shut.' }, (A, u) => {
  const k = win(u, 0.1, 0.75, 0.12); STAND(A, u); A.tweak({ rx: 0.12 * k });
  A.reach(R, A.face('lips'), k, { from: A.toBody([-0.14, 0.2, 0.2]), prop: 'cigar', at: CIGAR_END, ...elb() }); // (the cigar at the lips)
  A.reach(L, { prop: 'cigar', at: CIGAR_EMBER, off: [0, -0.05, 0] }, k, { from: [0.26, 0.86, 0.03], prop: 'lighter', at: LIGHTER_TOP, ...elb() }); A.orient(L, LIGHTER_F, LIGHTER_P, true, k); // (the flame under its far end)
  A.show('flame', u > 0.18 && u < 0.7); A.size('flame', 0.9 + 0.2 * osc(u, 9));
  A.smoke('smoke', A.face('lips', [0, 0, 0.03]), (u - 0.72) / 0.28, { t: true, on: u > 0.72, size: 0.7 });
});
def('drink', { name: 'Sip a mojito', cat: 'street', dur: 4, role: 'townswoman', props: ['glass'], desc: 'Glass up, a sip, a satisfied pause.' }, (A, u) => {
  STAND(A, u); const k = key(u, [[0, 0], [0.15, 1], [0.38, 1], [0.5, 0], [1, 0]]); A.tweak({ rx: -0.1 * k });
  A.reach(R, A.face('lips', SIP), k, { from: A.toBody([-0.16, 0.25, 0.26]), prop: 'glass', at: GLASS_RIM, ...tw(-0.3) }); A.orient(R, GLASS_F, GLASS_P, true, k); A.hand(L, [0.26, 0.85, 0.02]); // (the rim at the lips, tipped)
});
def('toast', { name: 'Toast', cat: 'street', dur: 3.4, role: 'tourist', props: ['glass'], desc: '"¡Salud!" Glass raised high, then a long drink.' }, (A, u) => {
  const up = win(u, 0.08, 0.42, 0.1), dr = win(u, 0.5, 0.85, 0.1);
  A.body({ rx: -0.12 * dr, rz: -0.03 * up });
  if (up > 0.01) A.hand(R, lerp(A.toBody([-0.16, 0.25, 0.26]), [-0.28, 1.85, 0.38], up));
  else { A.reach(R, A.face('lips', SIP), dr, { from: A.toBody([-0.16, 0.25, 0.26]), prop: 'glass', at: GLASS_RIM }); A.orient(R, GLASS_F, GLASS_P, true, dr); } // (a long drink: the rim at the lips)
  A.hand(L, [0.26, 0.86, 0.02]);
});
def('drunk_idle', { name: 'Drunk', cat: 'street', dur: 5, role: 'sailor', props: ['bottle'], desc: 'Swaying on the spot, a swig, nearly going over.' }, (A, u) => {
  const sw = osc(u, 1), sw2 = osc(u, 2, 0.3), dr = win(u, 0.55, 0.8, 0.08);
  A.body({ x: 0.08 * sw, rz: -0.12 * sw, rx: 0.1 + 0.06 * sw2 - 0.25 * dr, ry: 0.12 * sw2, feet: 0.06 });
  A.reach(R, A.face('lips', [0, -0.005, 0.008]), dr, { from: [-0.3, 1.1 + 0.05 * sw, 0.2], prop: 'bottle', at: BOTTLE_NECK }); A.orient(R, BOTTLE_F, BOTTLE_P, true, dr); // (a swig: the neck at the lips, tipped well up)
  A.hand(L, [0.42 + 0.05 * sw, 1.0 + 0.1 * Math.max(0, -sw), 0.06]);
});
def('lean_wall', { name: 'Lean on a wall', cat: 'street', dur: 5, role: 'gangster', props: [{ id: 'wall', at: [0, 0, 0] }, 'cigar', 'smoke'], desc: 'Shoulders to the stucco, ankles crossed, a cigar, watching the street.' }, (A, u) => {
  A.body({ rx: -0.14, z: -0.04, y: 0.88 + 0.004 * osc(u, 2) }); A.foot(L, [0.1, 0.02, 0.24]); A.foot(R, [0.05, 0.02, 0.32]);
  const k = key(u, [[0, 0], [0.12, 1], [0.3, 1], [0.4, 0], [1, 0]]);
  A.hand(L, [0.17, 1.15, 0.2]); A.reach(R, A.face('lips'), k, { from: [-0.08, 1.2, 0.28], prop: 'cigar', at: CIGAR_END, ...elb() }); // (the cigar's end at the lips)
  A.smoke('smoke', A.face('lips', [0, 0, 0.03]), (u - 0.4) / 0.5, { t: true, on: u > 0.4 });
});
def('sit_bench', { name: 'Sit on a bench', cat: 'street', dur: 4, role: 'oldman', cam: CAM_SIT, props: [{ id: 'bench', at: [0, 0, 0] }], desc: 'Watching the world go by on the Prado.' }, (A, u) => {
  SIT(A, { rx: -0.05 + 0.01 * osc(u, 2) }); A.hand(L, [0.2, 0.62, 0.25]); A.hand(R, [-0.2, 0.62, 0.25]);
});
def('sit_crossed', { name: 'Sit, legs crossed', cat: 'street', dur: 4, role: 'mujer', cam: CAM_SIT, props: [{ id: 'bench', at: [0, 0, 0] }], desc: 'Knee over knee, an elbow on the bench back, a foot bobbing to a song in her head.' }, (A, u) => {
  SIT(A, { rx: -0.1, rz: 0.04, fL: [0.11, 0.05, 0.44] }); A.foot(R, [0.13, 0.62 + 0.03 * osc(u, 4), 0.47], { pole: [0.5, 0.5, 1] });
  A.hand(L, [0.45, 0.95, -0.25]); A.hand(R, [0.04, 0.72, 0.3]);
});
def('doze', { name: 'Siesta', cat: 'street', dur: 6, role: 'vendor', cam: CAM_SIT, props: [{ id: 'chair', at: [0, 0, 0] }], desc: 'Slumped in a chair, chin dropping, a start, dropping again.' }, (A, u) => {
  const nod = key(u, [[0, 0.2], [0.55, 0.55], [0.6, 0.05], [0.7, 0.2], [1, 0.2]]);
  SIT(A, { rx: nod, y: 0.53 + 0.008 * osc(u, 3), fL: [0.17, 0.05, 0.66], fR: [-0.17, 0.05, 0.64] }); A.hand(L, [0.06, 0.15, 0.16], T); A.hand(R, [-0.06, 0.15, 0.16], T);
});
def('read_paper', { name: 'Read the paper', cat: 'street', dur: 6, role: 'journalist', cam: CAM_SIT, props: [{ id: 'bench', at: [0, 0, 0] }, { id: 'newspaper', torso: [0, 0.45, 0.36] }], desc: 'Diario de la Marina held wide, a page turned now and then.' }, (A, u) => {
  SIT(A, { rx: 0.04 });
  const turn = win(u, 0.6, 0.8, 0.07), sh = 0.01 * osc(u, 1);
  A.off('newspaper', [0, 0.45 + sh, 0.36]); A.rot('newspaper', [0.1, -0.5 * turn, 0]);
  A.hand(L, [0.22, 0.42 + sh, 0.35], T); A.hand(R, lerp([-0.22, 0.42 + sh, 0.35], [0.1, 0.5, 0.38], turn), T);
});
def('fan_self', { name: 'Fan', cat: 'street', dur: 2, role: 'abuela', props: [{ id: 'fan', scale: 1.5 }], desc: 'The abanico, flicking quick and steady.' }, (A, u) => {
  STAND(A, u); A.hand(R, [-0.12 + 0.05 * osc(u, 4), 0.5, 0.32], tw(0.7 * osc(u, 4), true)); A.hand(L, [0.15, 0.2, 0.17], T);
});
def('dominoes', { name: 'Dominoes', cat: 'street', dur: 3.2, role: 'oldman', cam: { y: 0.75, dist: 4.4, yaw: 0.9 }, props: [{ id: 'chair', at: [0, 0, 0] }, { id: 'table', at: [0, 0, 0] }, { id: 'dominoes', at: [0, 0, 0] }, 'domino'], desc: 'Studying the tiles… then the slam that rattles every glass on the table. ¡Capicúa!' }, (A, u) => {
  const up = key(u, [[0, 0], [0.35, 0], [0.55, 1], [0.62, 1], [0.66, -0.15], [0.75, 0], [1, 0]]), jolt = win(u, 0.63, 0.72, 0.03);
  SIT(A, { rx: 0.2 + 0.1 * up - 0.06 * jolt, y: 0.56 - 0.02 * jolt });
  A.hand(L, [0.18, 0.82, 0.3]); A.hand(R, up > 0 ? lerp([-0.12, 0.83, 0.3], [-0.14, 1.12, 0.36], up) : lerp([-0.12, 0.83, 0.3], [-0.04, 0.8, 0.5], -up / 0.15));
  A.show('domino', u > 0.3 && u < 0.7);
});
def('sweep', { name: 'Sweep', cat: 'street', dur: 1.6, role: 'abuela', props: [{ id: 'broom', hand: 'R', to: 'L', off: [0, 0, -0.35] }], desc: 'Sweeping the doorstep, short brisk strokes.' }, (A, u) => {
  const s = osc(u, 1); A.body({ rx: 0.22, ry: 0.15 * s, x: 0.02 * s, feet: 0.06 });
  A.hand(R, [-0.05 + 0.08 * s, 1.18, 0.22]); A.hand(L, [0.08 + 0.2 * s, 0.86, 0.36]);
});
def('carry_crate', { name: 'Carry a crate', cat: 'street', dur: cyc(1), move: 1, role: 'docker', props: [{ id: 'crate', torso: [0, 0.22, 0.32] }], desc: 'A crate of mangoes hugged to the chest, leaning back against the weight.' }, (A, u) => {
  A.walk(u * 2 * TAU, 1).tweak({ rx: -0.1 }); A.hand(L, [0.21, 0.18, 0.31], T); A.hand(R, [-0.21, 0.18, 0.31], T);
});
def('carry_head', { name: 'Basket on the head', cat: 'street', dur: cyc(0.95), move: 0.95, role: 'fruitseller', props: [{ id: 'basket', torso: [0, 0.82, 0] }], desc: 'A basket of fruit balanced on the head, one hand steadying it, hips swaying.' }, (A, u) => {
  const ph = u * 2 * TAU; A.walk(ph, 0.95).tweak({ rz: 0.05 * Math.sin(ph), rx: -0.06 });
  A.hand(L, [0.2, 0.86, 0.02], T); A.hand(R, [-0.2, 1.0, 0.08]);
});
def('peanuts', { name: '¡Maní!', cat: 'street', dur: 3.4, role: 'vendor', props: [{ id: 'peanut_can', torso: [0, 0.1, 0.2] }, 'cone'], desc: 'The manisero: hand to the mouth for the call, then a paper cone of peanuts held out.' }, (A, u) => {
  const call = win(u, 0.05, 0.42, 0.08), offer = win(u, 0.55, 0.92, 0.08);
  A.body({ rx: -0.12 * call + 0.08 * offer, ry: 0.2 * offer });
  A.reach(L, A.face('lips', [0.05, 0, 0.02]), call, { from: [0.24, 0.92, 0.12], at: 'palm', pole: [1, -1, 0.3] }); // (cupped beside the mouth for the call: HANDS)
  A.hand(R, lerp(A.toBody([-0.05, 0.25, 0.28]), [-0.18, 1.3, 0.55], offer)); A.show('cone', u > 0.45);
});
def('shoeshine', { name: 'Shine shoes', cat: 'street', dur: 1.2, role: 'kid', cam: CAM_LOW, props: [{ id: 'shoebox', at: [0, 0, 0] }], desc: 'Squatting at the box, both hands buffing a customer\'s two-tones.' }, (A, u) => {
  A.body({ y: 0.5, rx: 0.55, z: -0.08, ry: 0.04 * osc(u, 2) }); A.foot(L, [0.2, 0.02, 0.05]); A.foot(R, [-0.2, 0.02, 0.0]);
  const s = osc(u, 3); A.hand(L, [0.06 + 0.08 * s, 0.38, 0.42]); A.hand(R, [-0.06 + 0.08 * s, 0.38, 0.48]);
});
def('photo', { name: 'Take a photo', cat: 'street', dur: 3.4, role: 'tourist', props: [{ id: 'camera', torso: [0, 0.68, 0.19] }], desc: 'The tourist and his Leica: framing the Capitolio, a crouch, click.' }, (A, u) => {
  const c = win(u, 0.35, 0.75, 0.12), clk = win(u, 0.58, 0.62, 0.02);
  A.body({ y: 0.9 - 0.12 * c, rx: 0.04 + 0.1 * c - 0.04 * clk, ry: 0.15 * osc(u, 1) * (1 - c) });
  A.foot(L, [A.HX + 0.03, 0.02, 0.12 * c]); A.foot(R, [-A.HX - 0.03, 0.02, -0.12 * c]);
  const ey = A.face('eyes', [0.03, 0, 0.065]), d = [ey[0], ey[1] - 0.68, ey[2] - 0.19]; A.off('camera', ey); // (the viewfinder at the right eye; the hands either end, as far again)
  A.hand(L, [0.08 + d[0], 0.66 + d[1], 0.2 + d[2]], T); A.hand(R, [-0.08 + d[0], 0.66 + d[1], 0.2 + d[2]], T);
});
def('sleep', { name: 'Sleep in the shade', cat: 'street', dur: 5, role: 'docker', cam: CAM_FLOOR_B, desc: 'Flat on the back under a palm, hands behind the head, chest rising and falling.' }, (A, u) => {
  A.body({ y: 0.9 + 0.006 * osc(u, 2) }); HANDS_ON_HEAD(A, -0.03);
  A.foot(R, [0.04, 0.03, 0.06]); FALL(A, 1, -1);
});
def('pitch', { name: 'Pitch', cat: 'street', dur: 2.2, loop: false, role: 'ballplayer', props: ['ball'], cam: { y: 1.0, dist: 5.4, yaw: 1.2 }, desc: 'Leg kick, stride, and the fastball whipped over the top.' }, (A, u) => {
  const lift = win(u, 0.1, 0.45, 0.12), str = sm(0.42, 0.55, u), rel = 0.6, th = sm(0.45, 0.62, u);
  A.body({ ry: 0.8 * (1 - th) - 0.4 * th * (1 - sm(0.75, 1, u)), rx: 0.35 * th * (1 - sm(0.8, 1, u)), z: 0.15 * str, y: 0.9 - 0.12 * str });
  A.foot(L, lerp([0.15, 0.02, 0.55 * str], [0.12, 0.02 + 0.45 * lift, 0.12 * lift], sm(0, 0.15, lift))); A.foot(R, [-0.12, 0.02, -0.1]);
  const hR = key(u, [[0, A.toBody([-0.02, 0.3, 0.28])], [0.42, A.toBody([-0.02, 0.3, 0.28])], [0.5, [-0.5, 1.35, -0.35]], [0.56, [-0.32, 1.85, 0.0]], [0.62, [-0.05, 1.45, 0.65]], [0.75, [0.18, 0.8, 0.45]], [1, [-0.26, 0.86, 0.02]]]);
  A.hand(R, hR); A.hand(L, key(u, [[0, A.toBody([0.02, 0.3, 0.28])], [0.42, A.toBody([0.02, 0.3, 0.28])], [0.55, [0.45, 1.4, 0.4]], [0.7, [0.2, 0.95, -0.1]], [1, [0.26, 0.86, 0.02]]]));
  if (u > rel) { const f = (u - rel) / (1 - rel); A.place('ball', [-0.05 - 0.1 * f, 1.5 - 0.3 * f, 0.7 + 12 * f]); A.show('ball', f < 0.6); }
});
def('bat', { name: 'Swing the bat', cat: 'street', dur: 2.2, loop: false, role: 'ballplayer', props: [{ id: 'bat', hand: 'R', rot: [-1.2, 0, 0] }], cam: { y: 1.0, dist: 5.2, yaw: 0.2 }, desc: 'Waggle, load, and the swing round through the zone.' }, (A, u) => {
  const sw = sm(0.45, 0.6, u), load = win(u, 0.25, 0.48, 0.1), fol = sm(0.6, 0.8, u);
  A.body({ ry: 0.5 * load - 1.4 * sw + 0.3 * fol * 0, rx: 0.15, z: -0.03, hips: 0.6, feet: 0.12 });
  A.foot(L, [0.22, 0.02 + 0.08 * load, 0.12 + 0.12 * sw]);
  const p = key(u, [[0, [-0.28, 1.52 + 0.03 * osc(u, 3), -0.02]], [0.45, [-0.3, 1.5, -0.12]], [0.53, [-0.12, 1.15, 0.38]], [0.6, [0.2, 1.2, 0.35]], [0.75, [0.3, 1.55, -0.1]], [1, [0.3, 1.55, -0.1]]]);
  A.hand(R, p, { pole: [0.5, -1, -0.15] }); A.hand(L, [p[0] + 0.02, p[1] - 0.06, p[2] + 0.02], { pole: [0.15, -1, 0.35] }); // (the back elbow down and out, the lead arm across the chest, its elbow down)
  A.rot('bat', [-1.2 + 0.9 * sw, 0, 0]);
});
def('fish_cast', { name: 'Cast a line', cat: 'street', dur: 3.6, role: 'oldman', props: [{ id: 'rod', hand: 'L', to: 'R', off: [0, 0, -0.06], thumbs: { L: 1, R: 1 } }], cam: { y: 1.3, dist: 6.5, yaw: 1.3 }, desc: 'Off the Malecón wall: rod back over the shoulder, a whip forward, then the wait.' }, (A, u) => {
  const back = win(u, 0.1, 0.4, 0.12), cast = sm(0.38, 0.48, u) * (1 - sm(0.84, 1, u)); // (and the rod brought back up for the next cast)
  A.body({ rx: 0.1 * cast - 0.1 * back, ry: -0.2 + 0.1 * back, feet: 0.06 }); A.foot(L, [0.14, 0.02, 0.2]);
  // the right hand on the reel, the left at the butt of the rod, a forearm's length further down it: waiting with
  // the rod out over the water and its butt at the belt, up beside the head with the tip back over the shoulder,
  // then whipped forward and down, and the wait
  const hR = key(u, [[0, [-0.15, 1.12, 0.38]], [0.1, [-0.15, 1.12, 0.38]], [0.28, [-0.22, 1.66, 0.06]], [0.37, [-0.23, 1.7, 0.02]], [0.42, [-0.2, 1.5, 0.3]], [0.48, [-0.12, 1.08, 0.46]], [0.84, [-0.12, 1.08, 0.46]], [1, [-0.15, 1.12, 0.38]]]);
  const dir = key(u, [[0, [-0.3, 0.45, 0.85]], [0.1, [-0.3, 0.45, 0.85]], [0.28, [-0.1, 0.8, -0.55]], [0.37, [-0.1, 0.75, -0.62]], [0.42, [-0.15, 0.9, 0.35]], [0.48, [-0.3, 0.15, 0.95]], [0.84, [-0.3, 0.15, 0.95]], [1, [-0.3, 0.45, 0.85]]]); // (the rod's way, butt to tip: a little across to the right, the butt at the belt)
  const dl = Math.hypot(dir[0], dir[1], dir[2]), hL = [hR[0] - 0.3 * dir[0] / dl, hR[1] - 0.3 * dir[1] / dl, hR[2] - 0.3 * dir[2] / dl];
  A.hand(R, hR, { pole: [0.6, -0.7, -0.2] }); A.hand(L, hL, { pole: [0.3, -1, 0.1] });
});

// ================================================================== MUSIC & DANCE
def('salsa', { name: 'Salsa', cat: 'music', dur: 3.2, role: 'dancer', desc: 'The basic: forward on one, back on five, hips loose, arms soft.' }, (A, u) => {
  // 8 counts: L steps forward (1), weight back (2), close (3), hold (4); R steps back (5), weight fwd (6), close (7), hold (8)
  const zL = key(u, [[0, 0], [0.08, 0.26], [0.25, 0.26], [0.33, 0], [1, 0]]), zR = key(u, [[0, 0], [0.5, 0], [0.58, -0.26], [0.75, -0.26], [0.83, 0], [1, 0]]);
  const lL = 0.06 * win(u, 0.0, 0.08, 0.04) + 0.06 * win(u, 0.25, 0.33, 0.04), lR = 0.06 * win(u, 0.5, 0.58, 0.04) + 0.06 * win(u, 0.75, 0.83, 0.04);
  const hip = osc(u, 4, 0.1);
  A.body({ y: 0.88, x: 0.04 * hip, rz: -0.07 * hip, ry: 0.1 * osc(u, 2), z: 0.6 * (zL + zR) / 2, hips: 1.2 });
  A.foot(L, [A.HX + 0.02, 0.02 + lL, zL]); A.foot(R, [-A.HX - 0.02, 0.02 + lR, zR]);
  A.hand(L, [0.3 + 0.04 * hip, 1.22 + 0.05 * osc(u, 4), 0.2]); A.hand(R, [-0.3 + 0.04 * hip, 1.22 + 0.05 * osc(u, 4, 0.5), 0.2]);
});
def('mambo', { name: 'Mambo', cat: 'music', dur: 2.4, role: 'musician', desc: 'Pérez Prado\'s Mambo No. 5: side taps, shoulders shaking, arms up and out. ¡Ugh!' }, (A, u) => {
  const s = osc(u, 2), b = Math.abs(osc(u, 4));
  A.body({ y: 0.86 - 0.04 * b, x: 0.06 * s, rz: -0.06 * s, ry: 0.18 * s, rx: 0.08 });
  A.foot(L, [A.HX + 0.12 * Math.max(0, s), 0.02 + 0.07 * Math.max(0, osc(u, 4)) * (s > 0), 0.05]); A.foot(R, [-A.HX - 0.12 * Math.max(0, -s), 0.02 + 0.07 * Math.max(0, osc(u, 4)) * (s < 0), 0.05]);
  A.hand(L, [0.42, 1.55 + 0.1 * s, 0.25]); A.hand(R, [-0.42, 1.55 - 0.1 * s, 0.25]);
});
def('chacha', { name: 'Cha-cha-chá', cat: 'music', dur: 2.8, role: 'mujer', desc: 'Rock step, then the quick little triple: cha-cha-chá.' }, (A, u) => {
  // beats: 2 rock fwd (L), 3 rock back, 4&1 cha-cha-cha in place
  const zL = key(u, [[0, 0], [0.1, 0.22], [0.22, 0.22], [0.32, 0], [1, 0]]), cha = (k) => 0.05 * win(u, 0.5 + k * 0.12, 0.58 + k * 0.12, 0.03);
  const lL = 0.07 * win(u, 0.0, 0.1, 0.04) + cha(0) + cha(2), lR = 0.07 * win(u, 0.3, 0.4, 0.04) + cha(1);
  const zR = key(u, [[0, 0], [0.3, 0], [0.38, -0.12], [0.48, 0], [1, 0]]), hip = osc(u, 3);
  A.body({ y: 0.88, x: 0.035 * hip, rz: -0.06 * hip, z: 0.5 * (zL + zR) / 2, ry: -0.12 * osc(u, 1), hips: 1.2 });
  A.foot(L, [A.HX + 0.02, 0.02 + lL, zL]); A.foot(R, [-A.HX - 0.02, 0.02 + lR, zR]);
  A.hand(L, [0.36, 1.32 + 0.04 * hip, 0.2]); A.hand(R, [-0.18, 1.08, 0.25]);
});
def('rumba', { name: 'Rumba', cat: 'music', dur: 4, role: 'santera', desc: 'Slow, low and rolling: the hips lead, the arms float.' }, (A, u) => {
  const h = osc(u, 2), h2 = osc(u, 2, 0.25);
  A.body({ y: 0.84, x: 0.07 * h, z: 0.04 * h2, rz: -0.1 * h, rx: 0.12 + 0.05 * h2, ry: 0.1 * osc(u, 1), hips: 1.5, feet: 0.06 });
  A.foot(L, [A.HX + 0.08, 0.02 + 0.04 * Math.max(0, osc(u, 2, 0.5)), 0.1 * h2]);
  A.hand(L, [0.45, 1.25 + 0.15 * osc(u, 1), 0.2 + 0.1 * osc(u, 1, 0.25)], tw(osc(u, 2))); A.hand(R, [-0.45, 1.15 + 0.15 * osc(u, 1, 0.5), 0.15 + 0.1 * osc(u, 1, 0.75)], tw(osc(u, 2, 0.5)));
});
def('conga_line', { name: 'Conga line', cat: 'music', dur: 2.4, move: 0.5, role: 'tourist', desc: 'One, two, three… KICK! Hands on the shoulders of the person in front.' }, (A, u) => {
  // 4 beats: step L, step R, step L, kick R out to the side; then mirrored
  const half = u < 0.5 ? 0 : 1, v = (u % 0.5) * 2, side = half ? R : L, other = half ? L : R, s = half ? -1 : 1;
  const kick = win(v, 0.72, 0.98, 0.08), step = (a) => 0.07 * win(v, a, a + 0.2, 0.06);
  A.body({ y: 0.88 + 0.02 * Math.abs(osc(u, 4)), rz: 0.08 * s * kick, x: 0.03 * s * kick, rx: 0.05 });
  A.foot(side, [s * (A.HX + 0.02), 0.02 + step(0) + step(0.5), 0.04]); A.foot(other, [-s * (A.HX + 0.02) - s * 0.35 * kick, 0.02 + step(0.25) + 0.25 * kick, 0.04]);
  A.hand(L, [0.18, 1.32, 0.48]); A.hand(R, [-0.18, 1.32, 0.48]);
});
def('guitar', { name: 'Strum the guitar', cat: 'music', dur: 1.2, role: 'musician', props: [{ id: 'guitar', torso: [-0.06, 0.24, 0.17], rot: [0, 0, 0.42] }], desc: 'A son montuno on the guitar: right hand strumming, left hand walking the chords.' }, (A, u) => {
  A.body({ y: 0.9 - 0.012 * Math.abs(osc(u, 2)), rx: 0.08, ry: 0.06 * osc(u, 1), rz: 0.02 * osc(u, 2) });
  A.foot(R, [-A.HX - 0.02, 0.02 + 0.04 * Math.max(0, osc(u, 2)), 0.1]);
  A.hand(R, [-0.02, 0.26 + 0.06 * osc(u, 4), 0.27], T); A.hand(L, [0.42, 0.48 + 0.02 * Math.tanh(5 * osc(u, 1)), 0.19], T); // (the chord change a quick slide of the hand, not a jump)
});
def('maracas', { name: 'Maracas', cat: 'music', dur: 1, role: 'musician', props: [{ id: 'maraca#L', hand: 'L' }, { id: 'maraca#R', hand: 'R' }], desc: 'Chk-chk-chk: maracas shaking on the off-beat.' }, (A, u) => {
  const b = Math.abs(osc(u, 2)); A.body({ y: 0.9 - 0.02 * b, rx: 0.06, rz: 0.03 * osc(u, 1) });
  A.hand(L, [0.26, 1.28 + 0.07 * osc(u, 4), 0.32]); A.hand(R, [-0.26, 1.28 + 0.07 * osc(u, 4, 0.5), 0.32]);
});
def('bongos', { name: 'Bongos', cat: 'music', dur: 1, role: 'musician', cam: CAM_SIT, props: [{ id: 'lowstool', at: [0, 0, 0] }, { id: 'bongos', at: [0, 0, 0] }], desc: 'The martillo pattern on the bongos, held between the knees.' }, (A, u) => {
  SIT(A, { rx: 0.25, y: 0.54, fL: [0.26, 0.05, 0.36], fR: [-0.26, 0.05, 0.36], pole: [0.8, 0, 1] });
  const hL = 0.08 * Math.max(0, osc(u, 4)), hR = 0.08 * Math.max(0, osc(u, 4, 0.5));
  A.hand(L, [0.1, 0.71 + hL, 0.28]); A.hand(R, [-0.1, 0.7 + hR, 0.28]);
});
def('conga', { name: 'Conga drum', cat: 'music', dur: 1.2, role: 'musician', props: [{ id: 'conga', at: [0, 0, 0] }], desc: 'Slaps and open tones on the tall drum, the whole body in the groove.' }, (A, u) => {
  const b = Math.abs(osc(u, 2)); A.body({ rx: 0.3, y: 0.9 - 0.03 * b, ry: 0.06 * osc(u, 1), z: -0.04 });
  A.hand(L, [0.06, 0.84 + 0.12 * Math.max(0, osc(u, 3)), 0.36]); A.hand(R, [-0.07, 0.84 + 0.12 * Math.max(0, osc(u, 3, 0.5)), 0.4]);
});
def('trumpet', { name: 'Trumpet', cat: 'music', dur: 3, role: 'musician', props: [{ id: 'trumpet', torso: [0, 0.61, 0.13] }], desc: 'A Cuban trumpet solo: bell up for the high notes, fingers on the valves.' }, (A, u) => {
  const hi = win(u, 0.5, 0.85, 0.12); A.body({ rx: -0.18 * hi + 0.05, rz: 0.03 * osc(u, 2), ry: 0.06 * osc(u, 1) });
  A.rot('trumpet', [-0.15 - 0.25 * hi, 0, 0]);
  const lp = A.face('lips', [0, -0.004, 0.006]), d = [lp[0], lp[1] - 0.61, lp[2] - 0.13]; A.off('trumpet', lp); // (the mouthpiece on the lips; the hands on the valves, as far again)
  A.hand(L, [0.03 + d[0], 0.56 + 0.1 * hi + d[1], 0.33 + d[2]], T); A.hand(R, [-0.02 + d[0], 0.6 + 0.05 * hi + 0.01 * osc(u, 12) + d[1], 0.27 + d[2]], T);
});
def('sing', { name: 'Bolero', cat: 'music', dur: 4, role: 'singer', props: [{ id: 'mic', at: [0, 0, 0] }], desc: 'At the Tropicana microphone: hand on the heart, the other reaching for the back row.' }, (A, u) => {
  const r = win(u, 0.4, 0.9, 0.15); A.body({ rx: 0.04 - 0.08 * r, rz: 0.05 * osc(u, 1), ry: -0.1 * r, z: 0.03 });
  A.hand(L, [0.04, 0.38, 0.16], T); A.hand(R, lerp([-0.25, 0.95, 0.15], [-0.5, 1.55, 0.45], r), tw(1.2 * r));
});

// ================================================================== WORK & TRADES
def('bartender_shake', { name: 'Shake a daiquiri', cat: 'work', dur: 1.2, role: 'bartender', cam: { y: 1.15, dist: 5, yaw: 0.6, pitch: 0.32 }, props: [{ id: 'bar', at: [0, 0, 0] }, 'shaker'], desc: 'El Floridita: the shaker rattling over the shoulder.' }, (A, u) => {
  const s = osc(u, 4); A.body({ rx: 0.02, ry: 0.15, rz: 0.03 * s });
  A.hand(R, [-0.24, 0.44 + 0.07 * s, 0.12], T); A.hand(L, [-0.2, 0.55 + 0.07 * s, 0.14], T); // (beside the head, over the right shoulder, clear of the face)
});
def('bartender_pour', { name: 'Pour', cat: 'work', dur: 3, role: 'bartender', cam: { y: 1.15, dist: 5, yaw: 0.6, pitch: 0.32 }, props: [{ id: 'bar', at: [0, 0, 0] }, { id: 'bar_glass', at: [0, 0, 0] }, 'bottle'], desc: 'Bottle tipped high over the glass, a long stream of Bacardí.' }, (A, u) => {
  const k = win(u, 0.15, 0.8, 0.15); A.body({ rx: 0.12 });
  A.hand(R, lerp([-0.25, 1.15, 0.3], [-0.12, 1.32, 0.4], k), tw(-1.6 * k)); A.hand(L, [0.12, 1.08, 0.45]);
});
def('wipe_bar', { name: 'Wipe the bar', cat: 'work', dur: 1.8, role: 'bartender', cam: { y: 1.15, dist: 5, yaw: 0.6, pitch: 0.32 }, props: [{ id: 'bar', at: [0, 0, 0] }, 'rag'], desc: 'Slow circles with the cloth. Listening to everything.' }, (A, u) => {
  A.body({ rx: 0.22, ry: 0.08 * osc(u, 1) }); A.hand(R, [-0.08 + 0.12 * cosc(u), 1.1, 0.48 + 0.08 * osc(u)]); A.hand(L, [0.22, 1.1, 0.4]);
});
def('waiter', { name: 'Waiter with a tray', cat: 'work', dur: cyc(1.2), move: 1.2, role: 'waiter', props: [{ id: 'tray', torso: [0.26, 0.56, 0.12] }], desc: 'Tray high on the fingertips, the other hand tucked behind. Three mojitos, no spills.' }, (A, u) => {
  A.walk(u * 2 * TAU, 1.2).tweak({ rx: -0.04 }); A.hand(L, [0.26, 0.5, 0.12], { t: true, pole: [0.5, -1, 0.3] }); A.hand(R, [-0.07, 0.04, -0.16], T);
});
def('croupier', { name: 'Deal cards', cat: 'work', dur: 1.5, role: 'croupier', cam: { y: 1.0, dist: 5, yaw: 0.8 }, props: [{ id: 'cardtable', at: [0, 0, 0] }, { id: 'deck', hand: 'L' }, 'card'], desc: 'The Hotel Nacional casino: thumb off the top card, a flick across the felt.' }, (A, u) => {
  A.body({ rx: 0.18, ry: 0.1 * osc(u, 1) });
  A.hand(L, [0.05, 1.0, 0.32]);
  const f = sm(0.25, 0.45, u), back = sm(0.5, 0.9, u);
  A.hand(R, f < 1 ? lerp([0.0, 1.02, 0.34], [-0.2, 0.92, 0.6], f) : lerp([-0.2, 0.92, 0.6], [0.0, 1.02, 0.34], back));
  if (u > 0.4) { const g = sm(0.4, 0.62, u), side = Math.round(osc(Math.floor(u * 7), 1, 0.13) * 2) * 0.15; A.place('card', [-0.2 + side * g, 0.8, 0.6 + 0.45 * g], [0, 4 * g, 0]); }
});
def('dice', { name: 'Roll the dice', cat: 'work', dur: 2.6, loop: false, role: 'gangster', cam: { y: 0.9, dist: 5, yaw: 0.6 }, props: [{ id: 'cardtable', at: [0, 0, 0.2] }, 'dice', { id: 'die#1', at: [0, 0, 0] }, { id: 'die#2', at: [0, 0, 0] }], desc: 'Shake, a blow on the dice for luck, and the throw. Seven, baby.' }, (A, u) => {
  const sh = win(u, 0.05, 0.5, 0.05), blow = win(u, 0.35, 0.5, 0.04), thr = sm(0.5, 0.62, u);
  A.body({ rx: 0.1 + 0.15 * thr, ry: 0.05 });
  const shake = A.toBody([-0.16, 0.38 + 0.05 * osc(u, 8) * (1 - blow), 0.3]), lip = sm(0.33, 0.4, u) * (1 - thr); void sh;
  if (thr > 0.001) A.hand(R, lerp(A.toBody(A.face('lips', [0, -0.01, 0.05])), [-0.1, 1.05, 0.65], thr)); // (… and thrown)
  else A.reach(R, A.face('lips', [0, -0.01, 0.05]), lip, { from: shake, prop: 'dice', at: DICE_AT }); // (shaken, the fist up to the lips for luck, held there)
  A.hand(L, [0.25, 0.95, 0.15]);
  A.show('dice', u < 0.55);
  for (const [i, id] of [[0, 'die#1'], [1, 'die#2']]) {
    const g = sm(0.55, 0.85, u); A.show(id, u > 0.55); A.place(id, [-0.1 + 0.2 * i * g, 0.83 + 0.25 * Math.sin(g * PI) * (1 - g), 0.7 + 0.5 * g + 0.05 * i], [g * 9 + i, g * 7, g * 5 * (i + 1)]);
  }
});
def('count_money', { name: 'Count the take', cat: 'work', dur: 1.2, role: 'gangster', props: [{ id: 'cash', hand: 'L', rot: [0, 0, 1.4] }], desc: 'Thumbing through a roll of pesos. Licks the thumb. Again.' }, (A, u) => {
  STAND(A, u); A.tweak({ rx: 0.12 }); A.hand(L, [0.06, 1.1, 0.3], tw(-0.6)); A.hand(R, [-0.02 - 0.05 * Math.max(0, osc(u, 3)), 1.15, 0.31]);
});
def('phone', { name: 'Telephone call', cat: 'work', dur: 4, role: 'journalist', props: ['handset'], desc: 'Receiver at the ear, pacing, gesturing at someone who can\'t see it.' }, (A, u) => {
  A.body({ ry: 0.25 * osc(u, 1), rz: 0.05, rx: 0.04 });
  A.reach(R, A.face('earR', [-0.035, 0, 0.025]), 1, { prop: 'handset', at: EARPIECE, pole: [1, -0.5, 0] }); A.orient(R, PHONE_F, PHONE_P, true); // (the earpiece at the ear, the mouthpiece down by the mouth)
  A.hand(L, [0.25 + 0.04 * osc(u, 2), 1.05 + 0.1 * Math.max(0, osc(u, 3)), 0.25], tw(-0.6));
});
def('typing', { name: 'Type a story', cat: 'work', dur: 3, role: 'journalist', cam: CAM_SIT, props: [{ id: 'chair', at: [0, 0, 0] }, { id: 'desk', at: [0, 0, 0] }], desc: 'Hunt and peck on the Underwood, then the carriage slammed back. Ding.' }, (A, u) => {
  SIT(A, { rx: 0.18 });
  const ret = win(u, 0.78, 0.92, 0.04);
  A.hand(L, lerp([0.08, 0.92 + 0.03 * peck(u, 9) * (1 - win(u, 0.74, 0.96, 0.04)), 0.38], [0.24, 0.98, 0.52], ret)); A.hand(R, [-0.08, 0.92 + 0.03 * peck(u, 9, 0.5), 0.38]);
});
def('traffic', { name: 'Direct traffic', cat: 'work', dur: 4, role: 'police', props: [{ id: 'traffic', at: [0, 0, 0] }], desc: 'On the drum in the middle of the crossroads: stop that lane, wave this one through.' }, (A, u) => {
  const p = key(u, [[0, 0], [0.15, 1], [0.45, 1], [0.55, 0], [1, 0]]), wv = win(u, 0.55, 0.95, 0.06);
  A.body({ y: 1.12, ry: 0.4 * p - 0.3 * wv, rx: -0.03 }); A.foot(L, [A.HX, 0.24, 0]); A.foot(R, [-A.HX, 0.24, 0]);
  A.root({ y: 0 }); A.hand(L, lerp([0.26, 1.08, 0.02], [0.62, 1.7, 0.15], p), tw(-1.5 * p));
  A.hand(R, lerp([-0.26, 1.08, 0.02], [-0.55, 1.45 + 0.1 * osc(u, 4), 0.35 + 0.2 * osc(u, 4, 0.25)], wv));
});
def('attention', { name: 'Stand guard', cat: 'work', dur: 4, role: 'soldier', props: [{ id: 'rifle', hand: 'R', rot: [PI, 0, 0], off: [0, 0.02, 0.36] }], desc: 'At attention outside the Presidential Palace, rifle grounded at the side.' }, (A, u) => {
  A.body({ y: 0.9 + 0.004 * osc(u, 2), rx: -0.02 }); A.hand(R, [-0.25, 0.86, 0.06]); A.hand(L, [0.24, 0.86, 0.0]);
});
def('patrol', { name: 'Patrol', cat: 'work', dur: 2.2, move: 1.1, role: 'soldier', props: [{ id: 'rifle', hand: 'R', rot: [-2.5, 0, 0], off: [0, 0.0, 0.0] }], desc: 'Rifle slung over the shoulder, the slow beat of a sentry\'s round.' }, (A, u) => {
  const st = A.steps(u * 2 * TAU, { stride: 0.23, lift: 0.1, arms: 0 }, { rx: -0.02 });
  A.hand(R, [-0.2, 0.47, 0.14], T); A.arm(L, 0.4 * st.s, 0, 0.06);
});
def('newsboy', { name: 'Newsboy', cat: 'work', dur: 2.2, role: 'newsboy', props: ['newspaper_folded'], desc: '"¡Extra, extra! ¡Asalto al Palacio!" Paper waved high.' }, (A, u) => {
  const b = Math.abs(osc(u, 2)); A.body({ y: 0.9 - 0.03 * b, rx: -0.1, rz: 0.05 * osc(u, 1) });
  A.hand(R, [-0.3, 1.82 + 0.08 * osc(u, 4), 0.2]); A.hand(L, [0.08, 0.6, 0.17], { t: true, pole: [1, -1, 0.3] });
});
def('mechanic', { name: 'Under the hood', cat: 'work', dur: 2.2, role: 'mechanic', props: [{ id: 'car', at: [0, 0, 2.95], rot: [0, PI, 0] }, 'wrench'], cam: { y: 1.0, dist: 5.4, yaw: 1.3 }, desc: 'Bent over the engine of a \'55 Bel Air, wrenching on something that won\'t budge.' }, (A, u) => {
  const w = osc(u, 2); A.body({ rx: 0.85, z: -0.06, ry: 0.05 * w }); A.foot(L, [0.14, 0.02, 0.0]); A.foot(R, [-0.14, 0.02, -0.06]);
  A.hand(R, [-0.12 + 0.06 * w, 0.95, 0.62], tw(0.8 * w)); A.hand(L, [0.2, 0.98, 0.55]);
});
def('hammer', { name: 'Hammer', cat: 'work', dur: 0.9, role: 'docker', cam: { y: 1.0, dist: 5, yaw: 0.9, pitch: 0.3 }, props: [{ id: 'cover', at: [0, 0, -0.1] }, { id: 'hammer', rot: [-0.4, 0, 0] }], desc: 'Nailing down a crate lid: steady, heavy blows.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.45, 1], [0.6, 0], [1, 0]]); A.body({ rx: 0.4, y: 0.88 - 0.02 * (1 - k) });
  A.hand(R, lerp([-0.12, 0.98, 0.52], [-0.2, 1.5, 0.3], k)); A.hand(L, [0.12, 0.93, 0.5]);
});
def('cut_cane', { name: 'Cut cane', cat: 'work', dur: 1.6, role: 'cutter', cam: { y: 1.1, dist: 5.6, yaw: 0.9 }, props: [{ id: 'cane', at: [0, 0, 0] }, 'machete'], desc: 'The zafra: grab the stalk, and one swing of the machete low and hard.' }, (A, u) => {
  const up = key(u, [[0, 0], [0.4, 1], [0.55, -1], [0.7, -1], [1, 0]]);
  A.body({ rx: 0.35 + 0.15 * Math.max(0, -up), ry: -0.25 * Math.max(0, up) + 0.25 * Math.max(0, -up), y: 0.86, feet: 0.08 }); A.foot(L, [0.16, 0.02, 0.18]);
  A.hand(R, up >= 0 ? lerp([-0.25, 1.0, 0.35], [-0.4, 1.7, -0.05], up) : lerp([-0.25, 1.0, 0.35], [0.1, 0.55, 0.55], -up));
  A.hand(L, [0.18, 1.15 + 0.05 * up, 0.55]);
});
def('roll_cigar', { name: 'Roll cigars', cat: 'work', dur: 1.6, role: 'abuela', cam: CAM_SIT, props: [{ id: 'chair', at: [0, 0, 0] }, { id: 'table', at: [0, 0, 0] }, { id: 'tobacco', at: [0, 0, 0] }], desc: 'At the torcedor\'s bench: rolling the leaf under both palms, smooth and even.' }, (A, u) => {
  SIT(A, { rx: 0.28 }); const r = osc(u, 2); A.hand(L, [0.07, 0.82, 0.38 + 0.05 * r]); A.hand(R, [-0.07, 0.82, 0.38 + 0.05 * r]);
});
def('carry_sack', { name: 'Haul a sack', cat: 'work', dur: cyc(0.9), move: 0.9, role: 'docker', props: [{ id: 'sack', torso: [-0.12, 0.6, -0.02], rot: [0, 0.3, 0.2] }], desc: 'A sack of sugar on the shoulder down the docks: bent under it, one hand steadying.' }, (A, u) => {
  A.walk(u * 2 * TAU, 0.9).tweak({ rx: 0.15, rz: 0.08 }); A.hand(R, [-0.2, 0.68, 0.12], T);
});
def('hang_laundry', { name: 'Hang the washing', cat: 'work', dur: 3.6, role: 'fruitseller', props: [{ id: 'line', at: [0, 0, 0] }], cam: { y: 1.1, dist: 5.6, yaw: 0.6 }, desc: 'Down to the basket, up to the line, pegging out a sheet on the azotea.' }, (A, u) => {
  const down = win(u, 0.0, 0.3, 0.1), up = win(u, 0.4, 0.9, 0.1);
  A.body({ rx: 0.5 * down - 0.08 * up, ry: -0.5 * down, y: 0.9 - 0.12 * down });
  const lL = lerp([0.25, 0.86, 0.03], [0.3, 0.3, 0.35], down), lR = lerp([-0.25, 0.86, 0.03], [0.15, 0.3, 0.38], down);
  A.hand(L, lerp(lL, [0.14, 1.88, 0.28], up), { pole: [0.6, -0.6, -0.3] }); A.hand(R, lerp(lR, [-0.14 + 0.02 * osc(u, 6) * up, 1.88, 0.28], up), { pole: [0.6, -0.6, -0.3] });
});

// ================================================================== LEAD: GUNS & BLADES
const pistolProps = (more = []) => [{ id: 'holster', torso: [-0.23, 0.02, 0.01] }, 'pistol', { id: 'flash', hand: 'R', off: [0, 0.05, 0.3] }, ...more];
def('pistol_ready', { name: 'Pistol at the ready', cat: 'lead', dur: 3, role: 'gangster', props: pistolProps(), desc: 'Gun held low, muzzle down, eyes up. Waiting.' }, (A, u) => {
  A.show('flash', false); A.body({ rx: 0.08, ry: -0.1 + 0.06 * osc(u, 1), feet: 0.05 }); A.foot(L, [0.14, 0.02, 0.14]);
  A.hand(R, [-0.18, 1.0, 0.3]); A.hand(L, [0.2, 0.95, 0.12]);
});
def('draw', { name: 'Quick draw', cat: 'lead', dur: 1.4, loop: false, role: 'hombre', props: pistolProps(), desc: 'Hand to the hip, the .45 out and up on target in half a second.' }, (A, u) => {
  A.show('flash', false); const d = sm(0.2, 0.42, u);
  A.body({ ry: -0.2 * d, rx: 0.06 * d, feet: 0.04 }); A.foot(L, [0.13, 0.02, 0.12 * d]);
  A.hand(R, key(u, [[0, [-0.26, 0.86, 0.03]], [0.15, A.toBody([-0.25, 0.04, 0.05])], [0.22, A.toBody([-0.25, 0.04, 0.05])], [0.42, [-0.05, 1.46, 0.6]], [1, [-0.05, 1.46, 0.6]]]));
  A.hand(L, [0.24, 0.9, 0.1]);
});
def('aim_pistol', { name: 'Aim (one hand)', cat: 'lead', dur: 3, role: 'gangster', props: pistolProps(), desc: 'Arm out, bladed stance, the old-fashioned way.' }, (A, u) => {
  A.show('flash', false); A.body({ ry: -0.35, rx: -0.02, feet: 0.05 }); A.foot(L, [0.14, 0.02, 0.14]);
  A.hand(R, [-0.12 + 0.01 * osc(u, 1), 1.48 + 0.01 * osc(u, 2), 0.6]); A.hand(L, [0.24, 0.92, -0.05]);
});
def('aim_two', { name: 'Aim (two hands)', cat: 'lead', dur: 3, role: 'police', props: pistolProps(), desc: 'Two-handed grip, square on, sweeping slowly across the room.' }, (A, u) => {
  A.show('flash', false); const a = 0.35 * osc(u, 1); A.body({ ry: a, rx: 0.06, hips: 0.3, feet: 0.06 }); A.foot(L, [0.15, 0.02, 0.12]);
  A.hand(R, [-0.02, 0.5, 0.55], T); A.hand(L, [0.02, 0.47, 0.52], T);
});
def('fire_pistol', { name: 'Fire pistol', cat: 'lead', dur: 0.7, role: 'gangster', props: pistolProps(), desc: 'Bang. Muzzle flash, the kick up and back, settle, again.' }, (A, u) => {
  const r = key(u, [[0, 0], [0.06, 1], [0.35, 0.15], [1, 0]]);
  A.body({ ry: -0.3, rx: -0.05 * r, feet: 0.05 }); A.foot(L, [0.14, 0.02, 0.14]);
  A.hand(R, [-0.1, 1.47 + 0.12 * r, 0.6 - 0.08 * r]); A.hand(L, [0.24, 0.92, -0.05]); A.flash('flash', u < 0.08, 1);
});
def('fire_two', { name: 'Fire (two hands)', cat: 'lead', dur: 1.2, role: 'police', props: pistolProps(), desc: 'Double tap from a two-handed grip.' }, (A, u) => {
  const r = key(u, [[0, 0], [0.04, 1], [0.2, 0.2], [0.26, 1], [0.45, 0.1], [1, 0]]);
  A.body({ rx: 0.06 - 0.05 * r, feet: 0.06 }); A.foot(L, [0.15, 0.02, 0.12]);
  A.hand(R, [-0.02, 0.5 + 0.08 * r, 0.55 - 0.05 * r], T); A.hand(L, [0.02, 0.47 + 0.08 * r, 0.52 - 0.05 * r], T);
  A.flash('flash', u < 0.05 || (u > 0.22 && u < 0.27), u < 0.1 ? 1 : 2);
});
def('reload', { name: 'Reload the revolver', cat: 'lead', dur: 2.6, loop: false, role: 'rebel', props: ['revolver'], desc: 'Gun to the chest, cylinder out, shells shaken loose, six fresh rounds thumbed in.' }, (A, u) => {
  const k = win(u, 0.08, 0.9, 0.08); A.body({ rx: 0.18 * k, ry: 0.06 });
  A.hand(R, lerp([-0.18, 1.0, 0.3], [-0.05, 1.18, 0.28], k), tw(-1.2 * k));
  const kl = sm(0.25, 0.75, k); A.hand(L, lerp([0.24, 0.9, 0.05], [0.06 + 0.04 * osc(u, 6) * kl, 1.2 + 0.03 * osc(u, 6, 0.25) * kl, 0.28], kl));
  A.rot('revolver', [0, 0, -0.9 * win(u, 0.2, 0.35, 0.04)]);
});
def('pistol_whip', { name: 'Pistol whip', cat: 'lead', dur: 1.3, loop: false, role: 'heavy', props: ['pistol'], desc: 'Wind up high, and the butt of the gun brought down hard.' }, (A, u) => {
  const up = win(u, 0.0, 0.4, 0.2), hit = sm(0.36, 0.46, u);
  A.body({ rx: 0.35 * hit - 0.08 * up, ry: 0.3 * up - 0.3 * hit, z: 0.08 * hit, feet: 0.06 }); A.foot(L, [0.14, 0.02, 0.2]);
  A.hand(R, key(u, [[0, [-0.18, 1.0, 0.3]], [0.2, [-0.35, 1.9, -0.05]], [0.36, [-0.33, 1.92, -0.02]], [0.41, [-0.15, 1.65, 0.45]], [0.46, [0.0, 1.0, 0.6]], [1, [0.0, 1.0, 0.6]]]), { tw: 1.2, pole: [0.6, -0.6, -0.4] }); A.hand(L, [0.3, 1.15, 0.25]);
});
def('tommy', { name: 'Tommy gun', cat: 'lead', dur: 2, role: 'gangster', props: [{ id: 'tommy', hand: 'R', to: 'L', off: [0, -0.03, 0], thumbs: { L: 1, R: 1 } }, { id: 'flash', hand: 'R', to: 'L', off: [0, 0.04, 0.68] }], desc: 'The Chicago typewriter, sprayed from the hip in a sweeping arc.' }, (A, u) => {
  const sw = osc(u, 1), j = 0.012 * osc(u, 22), fire = win(u, 0.1, 0.9, 0.02);
  A.body({ ry: 0.4 * sw, rx: -0.08 + j * fire * 2, y: 0.88 + j * fire, hips: 0.5, feet: 0.08 }); A.foot(L, [0.16, 0.02, 0.18]);
  A.hand(R, [-0.17, 0.24 + j, 0.16], { t: true, pole: [1, -0.5, -0.3] }); A.hand(L, [-0.05, 0.3 + j, 0.42], T);
  A.flash('flash', fire > 0.5 && (Math.floor(u * 40) % 2 === 0), Math.floor(u * 40));
});
// how far a shouldered rifle's hands come up so its line runs just under the right eye (the clips were written for
// eyes 0.6 up the torso; the cartoon heads have them higher)
const CHEEK = (A) => Math.max(0, A.face('eyes')[1] - 0.115 - 0.5);
const RIFLE = { id: 'rifle', hand: 'R', to: 'L', off: [0, -0.02, 0] }, RIFLE_FLASH = { id: 'flash', hand: 'R', to: 'L', off: [0, 0.06, 0.92] };
def('aim_rifle', { name: 'Aim rifle', cat: 'lead', dur: 3, role: 'rebel', props: [{ ...RIFLE, thumbs: { L: 1, R: -1 } }], desc: 'Stock to the shoulder, cheek to the wood, holding the breath.' }, (A, u) => {
  A.body({ ry: -0.3, rx: 0.08, hips: 0.2, feet: 0.06 }); A.foot(L, [0.16, 0.02, 0.2]);
  const ch = CHEEK(A); // (the rifle up to the cheek: its line just under the right eye, whatever the size of the head)
  A.hand(R, [-0.12, 0.5 + ch + 0.005 * osc(u, 2), 0.22], { t: true, pole: [1, -0.6, 0] }); A.hand(L, [-0.1, 0.5 + ch + 0.005 * osc(u, 2), 0.62], { t: true, pole: [0.3, -1, 0] }); // (the support elbow down under the rifle)
});
def('fire_rifle', { name: 'Fire rifle', cat: 'lead', dur: 1.6, role: 'rebel', props: [{ ...RIFLE, thumbs: { L: 1, R: -1 } }, RIFLE_FLASH], desc: 'Crack — the kick into the shoulder, then the bolt worked for the next round.' }, (A, u) => {
  const r = key(u, [[0, 0], [0.04, 1], [0.25, 0], [1, 0]]), bolt = win(u, 0.35, 0.7, 0.06);
  A.body({ ry: -0.3, rx: 0.08 - 0.08 * r, z: -0.03 * r, hips: 0.2, feet: 0.06 }); A.foot(L, [0.16, 0.02, 0.2]);
  const ch = CHEEK(A);
  A.hand(R, lerp([-0.12, 0.5 + ch + 0.03 * r, 0.22 - 0.03 * r], [-0.14, 0.53 + ch, 0.3 - 0.08 * sm(0.3, 1, bolt)], sm(0, 0.3, bolt)), { t: true, pole: [1, -0.6, 0] }); A.hand(L, [-0.1, 0.5 + ch + 0.08 * r, 0.62 - 0.03 * r], T);
  A.flash('flash', u < 0.05, 3);
});
def('molotov', { name: 'Throw a molotov', cat: 'lead', dur: 2.4, loop: false, role: 'rebel', props: ['molotov', { id: 'flame', hand: 'R', off: [0, 0.29, 0.05] }], cam: { y: 1.1, dist: 6.5, yaw: 1.2 }, desc: 'Lit rag, a run-up step, and the bottle lobbed overarm.' }, (A, u) => {
  const wind = win(u, 0.1, 0.45, 0.15), thr = sm(0.42, 0.55, u), rel = 0.52;
  A.body({ ry: 0.6 * wind - 0.4 * thr * (1 - sm(0.8, 1, u)), rx: -0.12 * wind + 0.3 * thr * (1 - sm(0.8, 1, u)), z: 0.1 * thr, feet: 0.06 });
  A.foot(L, [0.15, 0.02 + 0.06 * wind, 0.3 * thr]);
  A.hand(R, key(u, [[0, [-0.25, 1.0, 0.3]], [0.1, [-0.25, 1.0, 0.3]], [0.3, [-0.38, 1.65, -0.4]], [0.42, [-0.36, 1.7, -0.32]], [0.47, [-0.3, 1.9, 0.05]], [rel, [-0.1, 1.75, 0.5]], [0.8, [0.05, 0.95, 0.45]], [1, [0.05, 0.95, 0.45]]])); // (wound back, over the top in an arc, and through)
  A.hand(L, lerp([0.3, 1.3, 0.4], [0.25, 0.9, -0.1], thr)); A.size('flame', 1 + 0.2 * osc(u, 16));
  if (u > rel) { const f = (u - rel) / (1 - rel), p = [-0.05, 1.8 + 2.2 * f - 4 * f * f, 0.5 + 7 * f]; A.place('molotov', p, [-f * 12, 0, 0]); A.place('flame', [p[0], p[1] + 0.2, p[2]]); A.show('molotov', f < 0.75); A.show('flame', f < 0.75); }
});
def('knife_stab', { name: 'Knife thrust', cat: 'lead', dur: 1.1, role: 'heavy', props: ['knife'], desc: 'Low fighting crouch, a quick thrust and back.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.3, 0], [0.42, 1], [0.6, 0], [1, 0]]);
  A.body({ y: 0.84, rx: 0.25 + 0.1 * k, ry: -0.2 + 0.2 * k, z: 0.06 * k, feet: 0.08 }); A.foot(L, [0.16, 0.02, 0.22]);
  A.hand(R, lerp([-0.2, 1.02, 0.38], [-0.06, 1.15, 0.72], k), { pole: [0.4, -1, -0.3] }); A.hand(L, [0.18, 1.3, 0.34], { pole: [0.3, -1, 0] });
});
def('knife_slash', { name: 'Knife slash', cat: 'lead', dur: 1.3, role: 'heavy', props: ['knife'], desc: 'Backhand and forehand slashes across the body.' }, (A, u) => {
  const s = key(u, [[0, -1], [0.3, -1], [0.42, 1], [0.7, 1], [0.82, -1], [1, -1]]);
  A.body({ y: 0.86, rx: 0.22, ry: -0.35 * s, feet: 0.08 }); A.foot(L, [0.16, 0.02, 0.2]);
  A.hand(R, [-0.1 - 0.35 * s, 1.25 + 0.05 * s, 0.5 - 0.1 * Math.abs(s)], tw(1.6)); A.hand(L, [0.25, 1.3, 0.3]);
});
def('machete_attack', { name: 'Machete chop', cat: 'lead', dur: 1.3, role: 'cutter', props: ['machete'], desc: 'The machete raised overhead and brought down with everything.' }, (A, u) => {
  const up = win(u, 0.0, 0.45, 0.25), dn = sm(0.42, 0.52, u) * (1 - sm(0.75, 1, u));
  A.body({ rx: -0.1 * up + 0.45 * dn, ry: 0.15 * up, z: 0.1 * dn, feet: 0.07 }); A.foot(L, [0.15, 0.02, 0.22]);
  A.hand(R, key(u, [[0, [-0.2, 1.05, 0.35]], [0.36, [-0.15, 2.0, -0.1]], [0.43, [-0.15, 2.0, -0.08]], [0.47, [-0.1, 1.8, 0.45]], [0.52, [-0.02, 0.85, 0.65]], [0.75, [-0.02, 0.85, 0.65]], [1, [-0.2, 1.05, 0.35]]]), { pole: [0.6, -0.6, -0.4] }); A.hand(L, [0.28, 1.2, 0.3]); // (up, then over and down in an arc)
});
def('cover', { name: 'Behind cover', cat: 'lead', dur: 3.6, role: 'police', cam: { y: 0.8, dist: 5, yaw: 1.6 }, props: [{ id: 'cover', at: [0, 0, 0] }, ...pistolProps()], desc: 'Crouched behind the crates, pistol up, leaning out to peek and ducking back.' }, (A, u) => {
  A.show('flash', false); const pk = win(u, 0.3, 0.7, 0.12);
  SQUAT(A, { y: 0.55 + 0.25 * pk, rx: 0.2 - 0.1 * pk, x: -0.06 * pk, rz: 0.18 * pk });
  A.hand(R, lerp([-0.08, 1.15, 0.28], [-0.12, 1.45, 0.62], pk)); A.hand(L, lerp([0.05, 1.1, 0.25], [0.02, 1.42, 0.58], pk));
});
def('blind_fire', { name: 'Blind fire', cat: 'lead', dur: 1.5, role: 'gangster', cam: { y: 0.8, dist: 5, yaw: 1.6 }, props: [{ id: 'cover', at: [0, 0, 0] }, ...pistolProps()], desc: 'Head down, gun hand over the top of the crates, firing wild.' }, (A, u) => {
  SQUAT(A, { y: 0.5, rx: 0.4 }); const r = Math.max(0, osc(u, 3)) ** 4; void r;
  A.hand(R, [-0.05, 1.32 + 0.06 * r, 0.58 - 0.04 * r]); A.hand(L, A.toBody([0.05, 0.6, 0.12]));
  A.flash('flash', r > 0.7, Math.floor(u * 3));
});
def('prone_rifle', { name: 'Prone sniper', cat: 'lead', dur: 3, role: 'rebel', cam: CAM_FLOOR_F, props: [{ id: 'rifle', hand: 'R', to: 'L', off: [0, 0.03, 0] }, { id: 'flash', hand: 'R', to: 'L', off: [0, 0.1, 0.92] }], desc: 'Flat in the sierra grass, rifle out past the head, one patient shot.' }, (A, u) => {
  const r = key(u, [[0, 0], [0.6, 0], [0.62, 1], [0.8, 0], [1, 0]]);
  A.body({ y: 0.9, rx: -0.22 - 0.04 * r }); A.foot(L, [0.24, 0.02, 0.0]); A.foot(R, [-0.2, 0.02, 0.0]);
  A.hand(R, [-0.1, 0.6 - 0.03 * r, 0.24], T); A.hand(L, [-0.07, 1.02, 0.2], T); A.flash('flash', u > 0.6 && u < 0.64, 1);
  FALL(A, 1, 1);
});
def('surrender', { name: 'Hands up', cat: 'lead', dur: 2.4, role: 'croupier', desc: 'Both hands high, palms out, backing off a step. Shaking.' }, (A, u) => {
  const k = 1, sh = 0.012 * osc(u, 9); // (up the whole loop: the crossfade into it is the hands going up)
  A.body({ rx: -0.06 * k, z: -0.05 * k }); A.foot(R, [-A.HX, 0.02, -0.14 * k]);
  A.hand(L, lerp([0.26, 0.86, 0.02], [0.34, 1.86 + sh, 0.08], k), tw(-1.5 * k)); A.hand(R, lerp([-0.26, 0.86, 0.02], [-0.34, 1.86 - sh, 0.08], k), tw(1.5 * k));
});
def('kneel_hands_head', { name: 'Kneel, hands on head', cat: 'lead', dur: 3, role: 'rebel', cam: CAM_LOW, desc: 'On both knees, fingers laced behind the head. Arrested.' }, (A, u) => {
  KNEEL2(A, { rx: 0.06 + 0.02 * osc(u, 1) }); HANDS_ON_HEAD(A);
});
def('frisk', { name: 'Frisk', cat: 'lead', dur: 2.6, role: 'police', desc: 'Patting a suspect down from the shoulders to the ankles.' }, (A, u) => {
  const d = key(u, [[0, 0], [0.8, 1], [1, 0]]), pat = 0.04 * Math.abs(osc(u, 8));
  A.body({ rx: 0.2 + 0.6 * d, y: 0.9 - 0.3 * d, z: -0.1 * d, feet: 0.08 });
  A.hand(L, [0.24, 1.5 - 0.9 * d, 0.48 + pat]); A.hand(R, [-0.24, 1.5 - 0.9 * d, 0.48 + 0.04 - pat]);
});
def('pickpocket', { name: 'Pick a pocket', cat: 'lead', dur: 3, role: 'kid', desc: 'Sidling close in the crowd, two fingers dipping into a back pocket, and away whistling.' }, (A, u) => {
  const dip = win(u, 0.3, 0.6, 0.1);
  A.body({ ry: -0.4 * dip, rx: 0.1 * dip, x: -0.04 * dip, rz: 0.08 * dip }); A.hand(L, [0.25, 0.86, 0.02]);
  A.hand(R, lerp([-0.25, 0.86, 0.02], [-0.42, 0.98, 0.25], dip));
});
def('lockpick', { name: 'Pick a lock', cat: 'lead', dur: 2.4, role: 'rebel', cam: { y: 1.0, dist: 4.4, yaw: 1.62 }, props: [{ id: 'door', at: [0, 0, 0] }], desc: 'Crouched at the keyhole, two picks working, an ear to the door.' }, (A, u) => {
  A.body({ y: 0.72, rx: 0.3, rz: -0.1, ry: 0.08, feet: 0.12 }); A.foot(L, [0.2, 0.02, 0.15]);
  A.hand(R, [-0.3 + 0.01 * osc(u, 7), 1.0 + 0.008 * osc(u, 11), 0.43]); A.hand(L, [-0.24, 0.98, 0.43]);
});

// ================================================================== BRAWLS, HITS & DEATHS
def('guard', { cam: CAM_FIGHT, name: 'Boxing guard', cat: 'brawl', dur: 1, role: 'boxer', desc: 'Kid Gavilán\'s bolo-punch stance: bouncing on the toes, fists up.' }, (A, u) => {
  const b = Math.abs(osc(u, 2)); A.body({ y: 0.88 - 0.035 * b, rx: 0.15, ry: -0.25 + 0.05 * osc(u, 1), feet: 0.07 });
  A.foot(L, [0.16, 0.02 + 0.03 * b, 0.18]); A.foot(R, [-0.14, 0.02 + 0.03 * b, -0.08]); GUARD(A, u);
});
def('jab_cross', { cam: CAM_FIGHT, name: 'Jab, cross', cat: 'brawl', dur: 1.3, role: 'boxer', desc: 'A snapping left jab, then the right cross with the hips behind it.' }, (A, u) => {
  const jab = win(u, 0.12, 0.3, 0.06), cr = win(u, 0.42, 0.62, 0.07);
  A.body({ y: 0.87, rx: 0.15 + 0.06 * cr, ry: -0.25 + 0.15 * jab + 0.55 * cr, z: 0.05 * cr, feet: 0.07 }); A.foot(L, [0.16, 0.02, 0.18]); A.foot(R, [-0.14, 0.02, -0.08]);
  GUARD(A, u);
  A.hand(L, lerp(GL(A, u), [0.08, 1.48, 0.72], jab), { pole: [0.3, -1, 0] }); A.hand(R, lerp(GR(A, u), [0.02, 1.48, 0.72], cr), { pole: [0.3, -1, 0] });
});
def('hook', { cam: CAM_FIGHT, name: 'Hook', cat: 'brawl', dur: 1.2, role: 'heavy', desc: 'A big looping right hook from the shoulder.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.2, -0.4], [0.42, 1], [0.6, 1], [1, 0]]);
  A.body({ y: 0.87, rx: 0.15, ry: -0.25 + 0.7 * k, feet: 0.07 }); A.foot(L, [0.16, 0.02, 0.18]);
  GUARD(A, u); const G = GR(A, u); A.hand(R, key(u, [[0, G], [0.2, [-0.3, 1.42, 0.18]], [0.28, [-0.42, 1.42, 0.3]], [0.35, [-0.22, 1.42, 0.5]], [0.42, [0.07, 1.42, 0.25]], [0.6, [0.07, 1.42, 0.25]], [1, G]]), { pole: lerp([0.3, -1, 0], [1, 0.45, -0.15], clamp(k * 1.5, 0, 1)) }); // (out wide and round in a loop)
});
def('uppercut', { cam: CAM_FIGHT, name: 'Uppercut', cat: 'brawl', dur: 1.2, role: 'boxer', desc: 'Dip low, then drive the fist up under the chin.' }, (A, u) => {
  const dip = win(u, 0.1, 0.38, 0.1), up = win(u, 0.38, 0.62, 0.08);
  A.body({ y: 0.87 - 0.1 * dip + 0.04 * up, rx: 0.15 + 0.12 * dip - 0.12 * up, ry: -0.25 + 0.4 * up, rz: 0.08 * dip, feet: 0.07 }); A.foot(L, [0.16, 0.02, 0.18]);
  GUARD(A, u); const G = GR(A, u);
  A.hand(R, key(u, [[0, G], [0.1, G], [0.3, [-0.15, 1.0, 0.25]], [0.38, [-0.15, 1.0, 0.27]], [0.5, [0.0, 1.6, 0.45]], [0.56, [0.0, 1.6, 0.45]], [0.7, G], [1, G]]), { pole: [0.3, -1, 0] });
});
def('kick', { name: 'Front kick', cat: 'brawl', dur: 1.2, role: 'heavy', desc: 'A stamping front kick to kick a door, or a man, in.' }, (A, u) => {
  const k = win(u, 0.25, 0.55, 0.1), snap = win(u, 0.36, 0.48, 0.04);
  A.body({ rx: 0.1 - 0.3 * k, z: -0.06 * k, feet: 0.04 });
  A.foot(R, lerp(lerp([-A.HX, 0.02, 0], [-0.09, 0.5, 0.22], k), [-0.08, 0.78, 0.72], snap));
  A.hand(L, [0.25, 1.35, 0.3]); A.hand(R, [-0.28, 1.25 + 0.1 * k, 0.15]);
});
def('block', { cam: CAM_FIGHT, name: 'Block', cat: 'brawl', dur: 1.2, role: 'boxer', desc: 'Forearms snapped up over the face, a flinch, peering out.' }, (A, u) => {
  const k = win(u, 0.1, 0.8, 0.06); A.body({ y: 0.87 - 0.05 * k, rx: 0.18 + 0.12 * k, z: -0.04 * k, feet: 0.07 }); A.foot(L, [0.16, 0.02, 0.18]);
  A.hand(L, A.face('brow', [0.06, -0.03, 0.1]), T); A.hand(R, A.face('brow', [-0.06, 0.01, 0.09]), T); // (forearms up in front of the face)
});
def('hit_body', { name: 'Hit: gut', cat: 'brawl', dur: 1.6, loop: false, role: 'townsman', desc: 'Doubled over from a punch to the stomach, a stagger back, straightening up.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.08, 1], [0.5, 0.8], [1, 0]]);
  A.body({ rx: 0.6 * k, z: -0.12 * k, y: 0.9 - 0.12 * k }); A.foot(R, [-A.HX, 0.02, -0.2 * sm(0, 0.2, u) * (1 - sm(0.6, 1, u))]);
  A.hand(L, [0.07, 0.18, 0.17], T); A.hand(R, [-0.07, 0.15, 0.18], T);
});
def('hit_head', { name: 'Hit: jaw', cat: 'brawl', dur: 1.4, loop: false, role: 'heavy', desc: 'Head snapped round by a punch, a reeling step, a hand to the jaw.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.06, 1], [0.4, 0.6], [1, 0]]);
  A.body({ rx: -0.25 * k, ry: 0.5 * k, rz: 0.2 * k, x: 0.06 * k }); A.foot(L, [A.HX + 0.12 * sm(0.05, 0.3, u) * (1 - sm(0.7, 1, u)), 0.02, -0.08 * k]);
  const jaw = sm(0.15, 0.32, u) * (1 - sm(0.78, 0.98, u));
  A.hand(L, [0.45 * k + 0.26 * (1 - k), 1.2 * k + 0.86 * (1 - k), 0.1]); A.reach(R, A.face('cheekR', [-0.01, -0.035, -0.01]), jaw, { from: [-0.26, 0.9, 0.05], at: 'palm' }); A.orient(R, [0, 1, 0], [1, 0, -0.5], true, jaw); // (a hand up to the jaw, and down again)
});
def('shot_hit', { name: 'Hit: shot', cat: 'brawl', dur: 1.8, loop: false, role: 'gangster', desc: 'Jerked back by a bullet in the shoulder, clutching it, staying up.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.05, 1], [0.3, 0.5], [1, 0.35]]);
  A.body({ rx: -0.3 * k + 0.25 * sm(0.3, 1, u), ry: -0.4 * k, z: -0.1 * k, y: 0.9 - 0.06 * sm(0.3, 1, u) }); A.foot(L, [A.HX, 0.02, -0.15 * k]);
  A.hand(L, lerp(lerp([0.26, 0.86, 0.03], [0.3, 1.3, 0.1], sm(0, 0.06, u)), A.toBody([-0.2, 0.42, 0.14]), sm(0.1, 0.25, u))); // (flung up by the hit, then clutching the wound)
  A.hand(R, lerp(lerp([-0.26, 0.86, 0.03], [-0.4, 1.5, 0.1], sm(0, 0.06, u)), [-0.3, 0.95, 0.15], sm(0.2, 0.4, u)));
});
def('death_back', { name: 'Death: thrown back', cat: 'brawl', dur: 2.4, loop: false, role: 'gangster', cam: { target: [0, 0.6, -0.5], dist: 5.4, pitch: 0.35 }, desc: 'Hit in the chest: thrown back, knees going, and down flat on the cobbles.' }, (A, u) => {
  const jolt = key(u, [[0, 0], [0.06, 1], [0.3, 0.6], [0.7, 0]]), knees = sm(0.1, 0.35, u) * (1 - sm(0.5, 0.75, u)), f = sm(0.32, 0.72, u) ** 1.6;
  A.body({ rx: -0.35 * jolt, y: 0.9 - 0.18 * knees, z: -0.05 * knees });
  A.foot(R, [-A.HX - 0.06 * f, 0.02 + 0.2 * sm(0.75, 0.9, u), 0.2 * sm(0.75, 0.9, u)]); A.foot(L, [A.HX + 0.08 * f, 0.02, 0]);
  const arms = sm(0.0, 0.2, u);
  A.hand(L, lerp([0.26, 0.86, 0.03], [0.55, 1.45 + 0.2 * f, 0.1], arms)); A.hand(R, lerp([-0.26, 0.86, 0.03], [-0.62, 1.2 + 0.2 * f, 0.15], arms));
  FALL(A, f, -1, { z: -0.25 * f });
});
def('death_crumple', { name: 'Death: crumple', cat: 'brawl', dur: 3, loop: false, role: 'townsman', cam: { target: [0, 0.5, 0.6], dist: 5.4, pitch: 0.35 }, desc: 'Clutching the stomach, down to the knees, and forward onto the face.' }, (A, u) => {
  const cl = sm(0, 0.12, u), kn = sm(0.15, 0.4, u) * (1 - sm(0.6, 0.85, u)), f = sm(0.45, 0.8, u) ** 1.7;
  A.body({ rx: 0.35 * cl * (1 - f), y: 0.9 - 0.37 * kn, z: 0.02 * kn });
  A.foot(L, lerp([A.HX, 0.02, 0], [0.11, 0.06, -KNEEL_FOOT], kn)); A.foot(R, lerp([-A.HX, 0.02, 0], [-0.11, 0.06, -KNEEL_FOOT], kn));
  A.hand(L, f > 0.2 ? lerp(A.toBody([0.07, 0.18, 0.17]), [0.35, 1.7, 0.2], sm(0.2, 0.8, f)) : A.toBody([0.07, 0.18, 0.17])); A.hand(R, A.toBody([-0.07, 0.15, 0.18]));
  FALL(A, f, 1, { z: 0.4 * kn + 0.2 * f });
});
def('wounded_crawl', { name: 'Wounded crawl', cat: 'brawl', dur: 2.4, move: 0.25, role: 'rebel', cam: CAM_FLOOR_F, desc: 'Face down, dragging forward on the elbows, one leg useless.' }, (A, u) => {
  const s = osc(u, 1); A.body({ y: 0.9, ry: 0.06 * s });
  A.hand(L, [0.24, 1.8 + 0.16 * s, -0.04], { pole: [0.45, 0, 1] }); A.hand(R, [-0.24, 1.8 - 0.16 * s, -0.04], { pole: [0.45, 0, 1] }); A.foot(L, [0.16, 0.18 + 0.14 * Math.max(0, s), -0.04], { pole: [1, 0, -0.4] }); A.foot(R, [-0.14, 0.02, -0.02]);
  FALL(A, 1, 1, { z: 0.03 * s });
});
def('dodge_roll', { name: 'Dive & roll', cat: 'brawl', dur: 1.1, loop: false, move: 1.6, role: 'rebel', cam: { dist: 6.4, yaw: 1.45, target: [0, 0.6, 0] }, desc: 'A dive into a forward roll and back up on the feet.' }, (A, u) => {
  const tuck = win(u, 0.08, 0.88, 0.14), r = sm(0.14, 0.8, u);
  A.body({ y: 0.9 - 0.42 * tuck, rx: 1.1 * tuck, z: 0.05 * tuck });
  A.foot(L, [A.HX, 0.02 + 0.3 * tuck, 0.12 * tuck]); A.foot(R, [-A.HX, 0.02 + 0.3 * tuck, 0.1 * tuck]);
  A.hand(L, A.toBody([0.12, 0.25, 0.2])); A.hand(R, A.toBody([-0.12, 0.25, 0.2]));
  A.root({ rx: TAU * r, pivot: [0, 0.66, 0.25], y: -0.06 * Math.sin(r * PI), z: 1.6 * sm(0, 1, u) - 0.8 });
});

// ================================================================== VEHICLES
// seated in the car's cabin (CABIN, cabin.js: the seat contract a game builds its car to; setCabin() changes it):
// the hips 0.6 up in the person's frame, on the bench; the car is placed round them
// read when posed (not at load), so a game's setCabin() takes effect whenever it's called
const seatRoot = () => [CABIN.hipX, CABIN.hipY - 0.6, CABIN.hipZ];
const CAR_DRIVER = { id: 'car', get at() { const s = seatRoot(); return [-s[0], -s[1], -s[2]]; } }, CAR_PASSENGER = { id: 'car', get at() { const s = seatRoot(); return [s[0], -s[1], -s[2]]; } };
const DRIVE_BODY = (A, o = {}) => {
  A.body({ y: 0.6, z: 0.02, rx: o.rx ?? -0.12, ry: o.ry || 0, rz: o.rz || 0, hips: 0 });
  const S = seatRoot(), fy = CABIN.floorY - S[1] + 0.04, fz = CABIN.pedalZ - S[2]; A.foot(L, [0.14, fy, fz]); A.foot(R, [-0.12, fy, fz]);
};
// a point on the steering wheel's rim (CABIN.wheel), the hand's usual place on it turned a radians, in the person's frame
const WHEEL = (a, side) => { const p = wheelPoint((side === L ? PI - 0.45 : 0.45) + a); const S = seatRoot(); return [p[0] - S[0], p[1] - S[1], p[2] - S[2]]; };
def('drive', { name: 'Drive', cat: 'ride', dur: 4, role: 'hombre', cam: { y: 0.9, dist: 8.6, yaw: 0.75, pitch: 0.22 }, props: [CAR_DRIVER], desc: 'Both hands on the wheel of the convertible, working it through the curves of the Malecón.' }, (A, u) => {
  const st = 0.5 * osc(u, 1); DRIVE_BODY(A, { rz: 0.05 * st }); A.hand(L, WHEEL(st, L)); A.hand(R, WHEEL(st, R));
  const car = A.P('car'); if (car) car.obj.traverse((o) => { if (o.userData.steer) o.rotation.y = st * 0.4; });
});
def('drive_cool', { name: 'Cruise', cat: 'ride', dur: 4, role: 'gangster', cam: { y: 0.9, dist: 8.6, yaw: 0.75, pitch: 0.22 }, props: [CAR_DRIVER], desc: 'One hand on top of the wheel, elbow on the door, nowhere to be.' }, (A, u) => {
  DRIVE_BODY(A, { rx: -0.1, rz: -0.08, ry: 0.06 * osc(u, 1) }); A.hand(R, WHEEL(-PI / 2 + 0.45 + 0.1 * osc(u, 1), L)); A.hand(L, [0.5, 1.02, 0.12]);
});
def('drive_by', { name: 'Shoot from the car', cat: 'ride', dur: 1.6, role: 'gangster', cam: { y: 0.9, dist: 8.6, yaw: -0.75, pitch: 0.22 }, props: [CAR_PASSENGER, 'pistol', { id: 'flash', hand: 'R', off: [0, 0.05, 0.3] }], desc: 'Passenger seat, twisted round, arm out over the door, firing at the curb.' }, (A, u) => {
  const r = key(u, [[0, 0], [0.05, 1], [0.3, 0], [0.5, 0], [0.55, 1], [0.8, 0], [1, 0]]);
  DRIVE_BODY(A, { ry: -0.55, rz: 0.12, rx: 0.06 }); A.hand(R, [-0.7, 1.25 + 0.1 * r, 0.25 - 0.05 * r]); A.hand(L, [-0.32, 1.0, 0.45]);
  A.flash('flash', u < 0.05 || (u > 0.5 && u < 0.55), u < 0.3 ? 1 : 2);
});
def('passenger_wave', { name: 'Passenger waving', cat: 'ride', dur: 1.6, role: 'mujer', cam: { y: 0.9, dist: 8.6, yaw: -0.75, pitch: 0.22 }, props: [CAR_PASSENGER], desc: 'Sitting up on the back of the seat in the carnival parade, waving to the crowd.' }, (A, u) => {
  DRIVE_BODY(A, { ry: -0.25, rz: 0.04 }); A.hand(R, [-0.42 + 0.1 * osc(u, 2), 1.75, 0.2]); A.hand(L, [0.2, 0.75, 0.25]);
});
def('ride_moto', { name: 'Ride a motorcycle', cat: 'ride', dur: 3, role: 'rebel', cam: { y: 0.9, dist: 5.4, yaw: 1.2 }, props: [{ id: 'motorcycle', at: [0, -0.06, 0.12] }], desc: 'Crouched over the tank, leaning through the bends.' }, (A, u) => {
  const lean = 0.18 * osc(u, 1);
  A.body({ y: 0.88, z: -0.12, rx: 0.5, hips: 0 }); A.foot(L, [0.2, 0.42, 0.06]); A.foot(R, [-0.2, 0.42, 0.06]);
  A.hand(L, [0.3, 1.1, 0.62]); A.hand(R, [-0.3, 1.1, 0.62]);
  A.root({ rz: lean, pivot: [0, 0.06, 0] }); const m = A.P('motorcycle'); if (m) { m.socket.rotation.z = lean; m.socket.position.y = 0; }
});
def('pedal', { name: 'Ride a bicycle', cat: 'ride', dur: 1.2, role: 'newsboy', cam: { y: 0.9, dist: 4.8, yaw: 1.3 }, props: [{ id: 'bicycle', at: [0, 0, 0] }], desc: 'Pedalling along the seafront, upright, in no hurry.' }, (A, u) => {
  const c = u * TAU; A.body({ y: 0.84, z: -0.18, rx: 0.35, hips: 0 });
  for (const [s, k] of [[L, 1], [R, -1]]) A.foot(s, [k * A.HX, 0.32 + 0.17 * Math.cos(c + (k > 0 ? 0 : PI)), 0.12 + 0.17 * Math.sin(c + (k > 0 ? 0 : PI))]);
  A.hand(L, [0.24, 1.0, 0.45]); A.hand(R, [-0.24, 1.0, 0.45]);
  const b = A.P('bicycle'); if (b) b.obj.traverse((o) => { if (o.name === 'crank') o.rotation.x = -c; if (o.userData.spin) o.rotation.x = -c * 2.4; });
});

// ================================================================== THE HANDS
// What every clip's hands do, on top of where its fn puts them (the figures' hands are their own part: a shape from
// bodies.js HAND_POSES that blends, and a wrist — people.js handShape / handFlex). `hands` is a clip's resting shape
// for each hand ('fist', or { pose, flex, dev }); anything held sets its own (animprops.js HOLD) unless named here.
// The fns run after the clip's own each frame: shapes that change through the clip, and hands turned to face a
// direction with A.orient(side, fingers, palm) — palms out, palms up, palm to the heart.
const UP = [0, 1, 0], DN = [0, -1, 0], FW = [0, 0, 1], BK = [0, 0, -1], INL = [-1, 0, 0], INR = [1, 0, 0]; // palm in: towards the midline
const loose = { fist: 0.45, open: 0.55 }, runner = { fist: 0.7 };
const HANDS = {
  idle_pockets: { hands: { L: { pose: 'claw', flex: 0.35 }, R: { pose: 'claw', flex: 0.35 } } },
  idle_heat: { hands: { L: 'flat', R: 'flat' }, fn: (A, u) => { A.orient(L, [0, 1, 0.2], [-0.6, 0, 0.8], false, win(u, 0.56, 0.94, 0.06)); A.shape(R, 'open', 1 - win(u, 0.08, 0.44)); } },
  stroll: { hands: { L: 'claw', R: 'cup' } },
  strut: { hands: { L: loose, R: loose } },
  sway_walk: { hands: { R: 'grip', L: { pose: 'open', flex: 0.25 } } },
  jog: { hands: { L: runner, R: runner } }, run: { hands: { L: runner, R: runner } }, sprint: { hands: { L: { pose: { flat: 0.8 }, flex: -0.1 }, R: { pose: { flat: 0.8 }, flex: -0.1 } } },
  sneak: { hands: { L: 'spread', R: 'spread' }, fn: (A) => { A.shape(L, 'flat', 0.5).shape(R, 'flat', 0.5); A.orient(L, [0.3, 0, 1], DN); A.orient(R, [-0.3, 0, 1], DN); } },
  limp: { hands: { R: { pose: 'claw', flex: 0.3 } } },
  stagger: { hands: { L: 'spread' } },
  march: { hands: { L: 'fist', R: 'fist' } },
  backpedal: { hands: { L: 'spread', R: 'spread' }, fn: (A) => { A.shape(L, 'flat', 0.4).shape(R, 'flat', 0.4); A.orient(L, [0.15, 1, 0.1], FW); A.orient(R, [-0.15, 1, 0.1], FW); } },
  jump: { hands: { L: 'spread', R: 'spread' }, fn: (A, u) => { const c = 1 - win(u, 0.25, 0.68, 0.08); A.shape(L, 'open', c).shape(R, 'open', c); } },
  push_car: { hands: { L: 'spread', R: 'spread' }, fn: (A) => { A.orient(L, [0.2, 1, 0.1], FW); A.orient(R, [-0.2, 1, 0.1], FW); } },
  // ---- social
  wave: { hands: { R: 'flat' }, fn: (A, u) => A.orient(R, [-0.35 * osc(u, 2), 1, 0], FW) },
  beckon: { hands: { R: 'flat' }, fn: (A, u) => { const k = Math.max(0, osc(u, 2)); A.shape(R, { flat: 1 - k, claw: k * 0.6, fist: k * 0.4 }); A.orient(R, [0.1, 0.15, 1], UP); } },
  point: { hands: { R: 'point' }, fn: (A) => A.orient(R, [-0.25, 0.2, 1], DN) },
  talk: { hands: { L: { pose: { flat: 0.5 } }, R: { pose: { flat: 0.4 } } }, fn: (A, u) => A.shape(L, 'spread', 0.3 * Math.max(0, osc(u, 3))) },
  talk_explain: { hands: { L: { pose: { open: 0.5, flat: 0.5 } }, R: { pose: { open: 0.5, flat: 0.5 } } }, fn: (A, u) => { const sw = osc(u, 2), both = win(u, 0.72, 0.96, 0.08), oL = Math.max(0, sw) * (1 - both) + both, oR = Math.max(0, -sw) * (1 - both) + both; A.orient(L, [0.35, 0.1, 1], UP, false, 0.35 + 0.6 * oL); A.orient(R, [-0.35, 0.1, 1], UP, false, 0.35 + 0.6 * oR); A.shape(L, 'spread', 0.3 * oL).shape(R, 'spread', 0.3 * oR); } },
  talk_animated: { hands: { L: { pose: { flat: 0.6 } }, R: { pose: { flat: 0.5 } } }, fn: (A, u) => { const sp = win(u, 0.55, 0.82, 0.08); A.shape(L, 'spread', Math.max(0.6 * sp, 0.35 * Math.max(0, osc(u, 3)))).shape(R, 'spread', Math.max(0.6 * sp, 0.3 * Math.max(0, osc(u, 4, 0.1)))); A.orient(L, [0.5, 0.3, 1], [0.2, 0.6, 0.6], false, sp); A.orient(R, [-0.5, 0.3, 1], [-0.2, 0.6, 0.6], false, sp); } },
  talk_reserved: { hands: { L: { pose: 'claw', flex: 0.35 }, R: { pose: { flat: 0.6, open: 0.4 } } }, fn: (A) => A.orient(R, [-0.25, 0, 1], DN, false, 0.7) },
  talk_point: { hands: { L: { pose: 'fist', flex: 0.5 }, R: 'point' }, fn: (A, u) => { const up = win(u, 0.62, 0.95, 0.08); A.orient(R, lerp([-0.2, 0.15, 1], [0.05, 1, 0.15], up), lerp(DN, INR, up)); } },
  argue: { hands: { L: 'flat', R: 'flat' }, fn: (A, u) => A.shape(R, 'spread', 0.5 * Math.max(0, -osc(u, 4))) },
  laugh: { hands: { L: 'flat', R: 'flat' }, fn: (A) => A.orient(L, [-0.7, -0.5, 0], BK, true) },
  shrug: { hands: { L: 'open', R: 'open' }, fn: (A, u) => { const s = key(u, [[0, 0], [0.2, 1], [0.7, 1], [0.9, 0], [1, 0]]); A.shape(L, 'spread', 0.6 * s).shape(R, 'spread', 0.6 * s); A.orient(L, [0.4, 0, 1], UP, false, sm(0.1, 0.6, s)); A.orient(R, [-0.4, 0, 1], UP, false, sm(0.1, 0.6, s)); } },
  think: { hands: { R: { pose: { claw: 0.6, point: 0.4 }, flex: -0.2 }, L: 'cup' } },
  tip_hat: { hands: { R: 'open' }, fn: (A, u) => A.shape(R, 'pinch', win(u, 0.2, 0.65, 0.1)) },
  bow: { hands: { R: 'flat', L: 'open' }, fn: (A) => A.orient(R, [1, 0.3, 0], BK, true) },
  salute: { hands: { R: 'flat', L: 'flat' }, fn: (A, u) => { A.orient(L, DN, INL); A.orient(R, [1, 0.35, 0.1], [0, -0.45, 0.9], true, sm(0.3, 0.9, win(u, 0.15, 0.8, 0.08))); } },
  clap: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [-0.2, 0.6, 1], INL); A.orient(R, [0.2, 0.6, 1], INR); } },
  cheer: { hands: { L: 'fist', R: 'fist' } },
  cross_arms: { hands: { L: 'flat', R: { pose: 'claw' } } },
  hands_hips: { hands: { L: { pose: 'fist', flex: 0.5 }, R: { pose: 'fist', flex: 0.5 } } },
  check_watch: { hands: { R: 'pinch' }, fn: (A, u) => { const k = win(u, 0.1, 0.7, 0.12); A.orient(L, [-1, 0, 0.3], [0, -0.8, 0.6], false, sm(0.2, 0.8, k)); } }, // palm down: the watch is on the back of the wrist
  look_around: { hands: { L: loose, R: loose } },
  whisper: { hands: { R: 'cup' }, fn: (A) => A.orient(R, UP, [1, 0, 0.5], true) },
  handshake: { hands: { R: { pose: { grip: 0.7, flat: 0.3 } } }, fn: (A) => A.orient(R, [0.15, -0.15, 1], INR) },
  blow_kiss: { hands: { R: 'open' }, fn: (A, u) => { const p = win(u, 0.15, 0.48, 0.08), f = win(u, 0.5, 0.85, 0.08), out = key(u, [[0, 0], [0.45, 0], [0.6, 1], [0.8, 1], [1, 0]]); A.shape(R, 'pinch', p); A.shape(R, 'spread', f); A.orient(R, [-0.7, 0.35, 0.6], [0.3, 1, 0.1], false, sm(0.1, 0.6, out)); } }, // palm up and open to the crowd for the whole reach, out and back: never palm-down on the raised arm
  finger_wag: { hands: { R: 'point', L: { pose: 'fist', flex: 0.5 } }, fn: (A, u) => A.orient(R, [0.35 * osc(u, 3), 1, 0.1], FW) },
  beg: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [0, 1, 0.5], INL, true); A.orient(R, [0, 1, 0.5], INR, true); } },
  cross_self: { hands: { R: 'pinch' } },
  facepalm: { hands: { R: 'flat' }, fn: (A, u) => { A.orient(R, [0.5, 1, 0], BK, true, sm(0.3, 0.9, win(u, 0.1, 0.85, 0.12))); } },
  knuckles: { hands: { L: 'flat', R: 'fist' }, fn: (A) => A.orient(L, [-0.4, 0, 1], UP) },
  // ---- street
  smoke_cigar: { fn: (A, u) => A.orient(R, [0.25, 1, 0.1], BK, true, sm(0.15, 0.85, key(u, [[0, 0], [0.1, 1], [0.32, 1], [0.42, 0], [1, 0]]))) },
  light_cigar: { hands: { L: 'fist' }, fn: (A, u) => { A.shape(L, 'cup', 0.35 * win(u, 0.15, 0.72, 0.06)); A.orient(R, [0.25, 1, 0.1], BK, true, sm(0.15, 0.85, win(u, 0.1, 0.75, 0.12))); } },
  drunk_idle: { hands: { L: 'spread' } },
  lean_wall: { hands: { L: { pose: 'claw', flex: 0.2 } }, fn: (A, u) => A.orient(R, [0.25, 1, 0.1], BK, true, sm(0.15, 0.85, key(u, [[0, 0], [0.12, 1], [0.3, 1], [0.4, 0], [1, 0]]))) },
  sit_bench: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [0, -0.4, 1], DN); A.orient(R, [0, -0.4, 1], DN); } },
  sit_crossed: { hands: { L: 'flat', R: 'open' }, fn: (A) => A.orient(L, [0.2, -0.3, -1], DN) },
  doze: { hands: { L: 'claw', R: 'open' } },
  read_paper: { hands: { L: 'pinch', R: 'pinch' } },
  fan_self: { hands: { L: 'flat' }, fn: (A) => A.orient(L, [-1, 0.2, 0], BK, true) },
  dominoes: { hands: { L: 'flat' }, fn: (A, u) => { A.orient(L, [-0.3, -0.2, 1], DN); A.shape(R, 'flat', 1 - win(u, 0.27, 0.73, 0.06)); } },
  carry_crate: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [-0.6, 0.3, 0.6], UP, true); A.orient(R, [0.6, 0.3, 0.6], UP, true); } },
  carry_head: { hands: { L: { pose: 'flat', flex: 0.3 } }, fn: (A) => A.orient(L, [0.15, 1, 0], [-1, 0.3, 0], true) }, // palm to the basket's rim
  peanuts: { hands: { L: 'cup' }, fn: (A, u) => { A.orient(L, [0, 1, 0.2], [-1, 0, 0.3], true, sm(0.15, 0.85, win(u, 0.05, 0.42, 0.08))); A.shape(R, 'open', 1 - sm(0.42, 0.5, u) + sm(0.94, 1, u)); } },
  shoeshine: { hands: { L: 'claw', R: 'claw' }, fn: (A) => { A.orient(L, [0, -0.3, 1], DN); A.orient(R, [0, -0.3, 1], DN); } },
  photo: { hands: { L: 'cup', R: { pose: { cup: 0.6, point: 0.4 } } } },
  sleep: { hands: { L: 'open', R: 'open' }, fn: (A) => { A.orient(L, [-1, 0.4, 0], FW, true); A.orient(R, [1, 0.4, 0], FW, true); } }, // palms cradling the back of the head
  pitch: { hands: { L: 'cup' }, fn: (A, u) => { if (u > 0.6) A.shape(R, 'spread', sm(0.6, 0.7, u)); } },
  bat: { hands: { L: 'grip' } },
  // ---- music
  salsa: { hands: { L: { pose: { flat: 0.5 }, flex: -0.2 }, R: { pose: { flat: 0.5 }, flex: -0.2 } }, fn: (A) => { A.orient(L, [0.6, 0, 1], DN); A.orient(R, [-0.6, 0, 1], DN); } },
  mambo: { hands: { L: 'spread', R: 'spread' }, fn: (A) => { A.orient(L, [0.5, 1, 0], FW); A.orient(R, [-0.5, 1, 0], FW); } },
  chacha: { hands: { L: { pose: 'flat', flex: -0.3 }, R: { pose: { flat: 0.5 }, flex: 0.2 } }, fn: (A) => A.orient(L, [0.9, 0.3, 0.3], DN) },
  rumba: { hands: { L: { pose: { flat: 0.6 }, flex: -0.3 }, R: { pose: { flat: 0.6 }, flex: -0.3 } } },
  conga_line: { hands: { L: 'claw', R: 'claw' }, fn: (A) => { A.orient(L, [-0.1, -0.3, 1], DN); A.orient(R, [0.1, -0.3, 1], DN); } },
  guitar: { hands: { R: 'pinch', L: 'claw' } },
  bongos: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [-0.4, -0.2, 1], DN); A.orient(R, [0.4, -0.2, 1], DN); } },
  conga: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [-0.3, -0.4, 1], DN); A.orient(R, [0.3, -0.4, 1], DN); } },
  trumpet: { hands: { L: 'grip', R: 'claw' } },
  sing: { hands: { L: 'flat', R: 'spread' }, fn: (A, u) => { A.orient(L, [-1, 0.3, 0], BK, true); const r = win(u, 0.4, 0.9, 0.15); A.shape(R, 'open', 1 - r); A.orient(R, [-0.75, 0.3, 0.55], [0.3, 1, 0.1], false, sm(0.05, 0.5, r)); } }, // palm up, fingers out to the side, all the way up and back down
  // ---- work
  bartender_shake: { hands: { L: 'cup' } },
  bartender_pour: { hands: { L: 'cup' } },
  wipe_bar: { hands: { L: 'flat' }, fn: (A) => A.orient(L, [-0.3, 0, 1], DN) },
  waiter: { hands: { L: { pose: 'spread', flex: -0.7 }, R: 'flat' }, fn: (A) => { A.orient(L, [0.3, 0, -1], UP, true); A.orient(R, [1, 0, 0], BK, true); } }, // the tray on the upturned palm
  croupier: { hands: { R: 'pinch' } },
  dice: { hands: { L: 'flat' }, fn: (A, u) => { A.orient(L, [-0.3, -0.2, 1], DN); if (u > 0.55) A.shape(R, 'spread', sm(0.55, 0.62, u)); } },
  count_money: { hands: { R: 'pinch' } },
  phone: { hands: { L: { pose: { flat: 0.5 } } } },
  typing: { hands: { L: { pose: { claw: 0.5, point: 0.5 } }, R: { pose: { claw: 0.5, point: 0.5 } } }, fn: (A) => { A.orient(L, [-0.1, -0.3, 1], DN); A.orient(R, [0.1, -0.3, 1], DN); } },
  traffic: { hands: { L: 'flat', R: 'flat' }, fn: (A, u) => { const p = key(u, [[0, 0], [0.15, 1], [0.45, 1], [0.55, 0], [1, 0]]); A.orient(L, [0.2, 1, 0], [0.6, 0, 0.8], false, sm(0.2, 0.8, p)); A.orient(R, [-0.5, 0.2, 1], [0.4 * osc(u, 4, 0.25), 0, 1], false, sm(0.1, 0.6, win(u, 0.55, 0.95, 0.06))); } },
  attention: { hands: { L: 'flat' }, fn: (A) => A.orient(L, DN, INL) },
  patrol: { hands: { L: loose } },
  newsboy: { hands: { L: 'cup' }, fn: (A) => A.orient(L, UP, [-1, 0, 0.4], true) },
  mechanic: { hands: { L: 'spread' }, fn: (A) => A.orient(L, [0.1, -0.2, 1], DN) },
  hammer: { hands: { L: 'pinch' } },
  cut_cane: { hands: { L: 'grip' } },
  roll_cigar: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [-0.2, -0.2, 1], DN); A.orient(R, [0.2, -0.2, 1], DN); } },
  carry_sack: { hands: { R: 'claw' } },
  hang_laundry: { hands: { L: 'pinch', R: 'pinch' } },
  // ---- lead
  pistol_ready: { hands: { L: loose } }, draw: { hands: { L: loose } }, aim_pistol: { hands: { L: 'fist' } }, fire_pistol: { hands: { L: 'fist' } },
  aim_two: { hands: { L: 'cup' } }, fire_two: { hands: { L: 'cup' } }, cover: { hands: { L: 'cup' } },
  reload: { hands: { L: 'pinch' } }, pistol_whip: { hands: { L: 'claw' } },
  molotov: { hands: { L: 'spread' } },
  knife_stab: { hands: { L: 'claw' }, fn: (A) => A.aim(R, [0.05, 0.25, 1], 'w') }, // the blade (out of the thumb side of the fist) leads the thrust
  knife_slash: { hands: { L: 'claw' } }, machete_attack: { hands: { L: 'claw' } },
  blind_fire: { hands: { L: 'flat' }, fn: (A) => { A.reach(L, A.face('crown', [0.03, 0.01, 0]), 1, { at: 'palm', pole: [1, 0.2, -0.3] }); A.orient(L, [-0.5, 0, 1], DN, true); } }, // the free hand keeping the hat (and the head) down
  surrender: { hands: { L: 'spread', R: 'spread' }, fn: (A, u) => { const k = 1; A.orient(L, [0.1, 1, 0], FW, false, sm(0.3, 0.8, k)); A.orient(R, [-0.1, 1, 0], FW, false, sm(0.3, 0.8, k)); } },
  kneel_hands_head: { hands: { L: 'claw', R: 'claw' }, fn: (A) => { A.orient(L, [-1, 0.2, 0], DN, true); A.orient(R, [1, 0.2, 0], DN, true); } },
  frisk: { hands: { L: 'flat', R: 'flat' }, fn: (A) => { A.orient(L, [-0.1, 1, 0], FW); A.orient(R, [0.1, 1, 0], FW); } },
  pickpocket: { hands: { R: 'open' }, fn: (A, u) => A.shape(R, 'vee', win(u, 0.3, 0.6, 0.1)) },
  lockpick: { hands: { L: 'pinch', R: 'pinch' } },
  // ---- brawl
  guard: { hands: { L: 'fist', R: 'fist' } }, jab_cross: { hands: { L: 'fist', R: 'fist' } }, hook: { hands: { L: 'fist', R: 'fist' } },
  uppercut: { hands: { L: 'fist', R: 'fist' } }, kick: { hands: { L: 'fist', R: 'fist' } }, block: { hands: { L: 'fist', R: 'fist' } },
  hit_body: { hands: { L: 'claw', R: 'claw' } },
  hit_head: { hands: { L: 'spread', R: 'cup' } },
  shot_hit: { hands: { L: 'claw', R: 'spread' } },
  death_back: { hands: { L: 'spread', R: 'spread' }, fn: (A, u) => { const r = sm(0.7, 1, u); A.shape(L, 'open', r).shape(R, 'open', r); } },
  death_crumple: { hands: { L: 'claw', R: 'claw' }, fn: (A, u) => A.shape(L, 'spread', sm(0.5, 0.8, u)) },
  wounded_crawl: { hands: { L: 'claw', R: 'claw' }, fn: (A) => { A.orient(L, [-0.15, 1, 0], FW, true); A.orient(R, [0.15, 1, 0], FW, true); } }, // (the torso's frame before the fall: up is ahead, forward is the ground)
  dodge_roll: { hands: { L: 'fist', R: 'fist' } },
  // ---- vehicles: hands round the wheel, along its rim
  drive: { hands: { L: 'grip', R: 'grip' }, fn: (A, u) => { const st = 0.5 * osc(u, 1); for (const s of [L, R]) { const a = WHEEL(st - 0.05, s), b = WHEEL(st + 0.05, s); A.aim(s, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], 'w'); } } },
  drive_cool: { hands: { R: 'grip', L: { pose: 'open', flex: 0.4 } }, fn: (A, u) => { const t = -PI / 2 + 0.45 + 0.1 * osc(u, 1), a = WHEEL(t - 0.05, L), b = WHEEL(t + 0.05, L); A.aim(R, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], 'w'); } },
  drive_by: { hands: { L: 'flat' }, fn: (A) => A.orient(L, [-0.4, 0, 1], DN) },
  passenger_wave: { hands: { R: 'flat', L: 'open' }, fn: (A, u) => A.orient(R, [-0.35 * osc(u, 2), 1, 0], FW) },
  ride_moto: { hands: { L: 'grip', R: 'grip' }, fn: (A) => { A.aim(L, [1, 0, 0], 'w'); A.aim(R, [1, 0, 0], 'w'); } },
  pedal: { hands: { L: 'grip', R: 'grip' }, fn: (A) => { A.aim(L, [1, 0, 0], 'w'); A.aim(R, [1, 0, 0], 'w'); } },
};
for (const [id, h] of Object.entries(HANDS)) { const c = CLIPS[id]; if (!c) throw new Error('anims: HANDS for no clip ' + id); if (h.hands) c.hands = h.hands; if (h.fn) c.handFn = h.fn; }

// ================================================================== THE FACES
// Each clip's expression timeline (expressions.js): keys [seconds into the clip, expression, weight?];
// the face eases into each in turn and holds it to the next, and a looping clip's timeline wraps round with it. The
// Animator works out the blend every frame (anim.expr): a face nobody is talking through shows it directly, and a
// talker (lipsync.js) shows it whenever it isn't saying a line of its own. Crossfading clips crossfade
// their faces too.
const FACES = {
  // ---- on foot
  idle: [[0, 'Neutral'], [2.6, 'Warm', 0.6], [3.6, 'Neutral']],
  idle_pockets: [[0, 'Weary', 0.7], [1.2, 'Curious', 0.6]],
  idle_heat: [[0, 'Weary'], [0.5, 'Pain', 0.4], [1.8, 'Weary'], [2.4, 'Smile', 0.5], [3.6, 'Weary']],
  walk: [[0, 'Neutral']], stroll: [[0, 'Warm']], strut: [[0, 'Smug']], sway_walk: [[0, 'Flirt', 0.6]],
  jog: [[0, 'Focus', 0.5]], run: [[0, 'Focus']], sprint: [[0, 'Afraid']],
  sneak: [[0, 'Focus'], [1.6, 'Worried', 0.6]],
  limp: [[0, 'Pain', 0.5], [1.2, 'Pain'], [1.7, 'Pain', 0.5]],
  stagger: [[0, 'Laugh', 0.6], [1.4, 'Sleep', 0.5], [2.4, 'Surprise', 0.7], [2.9, 'Laugh', 0.6]],
  march: [[0, 'Stern']],
  backpedal: [[0, 'Worried'], [1.2, 'Afraid']],
  jump: [[0, 'Focus'], [0.45, 'Excited'], [1.1, 'Smile']],
  push_car: [[0, 'Pain', 0.6], [1.3, 'Focus']],
  // ---- social & gestures
  wave: [[0, 'Smile'], [0.4, 'Excited', 0.6]],
  beckon: [[0, 'Curious', 0.6], [0.6, 'Smile', 0.6]],
  point: [[0, 'Stern'], [1.0, 'Angry', 0.7], [1.5, 'Stern']],
  talk: [[0, 'Warm'], [1.1, 'Curious', 0.6], [2.2, 'Smile']],
  talk_explain: [[0, 'Warm'], [1.4, 'Curious', 0.7], [2.8, 'Thinking', 0.5]],
  talk_animated: [[0, 'Excited', 0.6], [1.5, 'Curious'], [2.2, 'Smile']],
  talk_reserved: [[0, 'Neutral'], [1.6, 'Stern', 0.5], [2.8, 'Neutral']],
  talk_point: [[0, 'Stern', 0.6], [1.8, 'Scheming', 0.6]],
  argue: [[0, 'Angry'], [0.6, 'Shout', 0.7], [1.2, 'Angry']],
  laugh: [[0, 'Laugh']],
  shrug: [[0, 'Neutral'], [0.3, 'Curious'], [1.3, 'Smug', 0.5]],
  think: [[0, 'Thinking'], [2.6, 'Curious', 0.6]],
  tip_hat: [[0, 'Neutral'], [0.5, 'Warm'], [1.5, 'Neutral']],
  bow: [[0, 'Warm'], [0.7, 'Demure'], [1.8, 'Smile']],
  salute: [[0, 'Stern']],
  clap: [[0, 'Excited', 0.7]], cheer: [[0, 'Excited']],
  cross_arms: [[0, 'Stern'], [2.6, 'Smug', 0.6], [3.6, 'Stern']],
  hands_hips: [[0, 'Stern'], [1.2, 'Angry', 0.6]],
  check_watch: [[0, 'Neutral'], [0.9, 'Curious'], [1.8, 'Weary']],
  look_around: [[0, 'Worried'], [1.5, 'Afraid', 0.6], [2.5, 'Worried']],
  whisper: [[0, 'Scheming']],
  handshake: [[0, 'Smile']],
  blow_kiss: [[0, 'Flirt'], [0.5, 'Pucker'], [1.2, 'Wink']],
  finger_wag: [[0, 'Stern']],
  beg: [[0, 'Pleading']],
  cross_self: [[0, 'Solemn'], [2.6, 'Neutral']],
  facepalm: [[0, 'Weary'], [0.6, 'Disgust', 0.6], [2.0, 'Weary']],
  knuckles: [[0, 'Stern'], [0.6, 'Angry']],
  // ---- street life
  smoke_cigar: [[0, 'Neutral'], [0.9, 'Pucker', 0.6], [2.4, 'Smug'], [5.2, 'Neutral']],
  light_cigar: [[0, 'Focus'], [1.5, 'Pucker', 0.6], [2.3, 'Smug']],
  drink: [[0, 'Neutral'], [0.9, 'Pucker', 0.5], [1.7, 'Smile']],
  toast: [[0, 'Excited'], [1.6, 'Pucker', 0.5], [2.9, 'Smile']],
  drunk_idle: [[0, 'Laugh', 0.5], [1.5, 'Sleep', 0.5], [2.6, 'Pucker', 0.4], [3.4, 'Surprise', 0.6], [4.0, 'Laugh', 0.5]],
  lean_wall: [[0, 'Smug'], [2.0, 'Pucker', 0.4], [3.0, 'Smug']],
  sit_bench: [[0, 'Warm']], sit_crossed: [[0, 'Smile', 0.6], [2.0, 'Flirt', 0.5]],
  doze: [[0, 'Sleep'], [3.6, 'Surprise', 0.6], [4.2, 'Weary'], [4.8, 'Sleep']],
  read_paper: [[0, 'Thinking', 0.6], [3.4, 'Curious', 0.5], [4.6, 'Thinking', 0.6]],
  fan_self: [[0, 'Weary', 0.6]],
  dominoes: [[0, 'Thinking'], [1.9, 'Shout', 0.8], [2.3, 'Laugh'], [2.9, 'Thinking']],
  sweep: [[0, 'Focus', 0.4]],
  carry_crate: [[0, 'Focus', 0.6]], carry_head: [[0, 'Smile', 0.6]],
  peanuts: [[0, 'Smile'], [0.2, 'Shout', 0.8], [1.4, 'Smile']],
  shoeshine: [[0, 'Focus']],
  photo: [[0, 'Curious'], [1.2, 'Focus'], [1.7, 'Aim'], [2.2, 'Excited'], [2.7, 'Curious']],
  sleep: [[0, 'Sleep']],
  pitch: [[0, 'Focus'], [0.95, 'Shout', 0.8], [1.5, 'Focus', 0.6]],
  bat: [[0, 'Focus'], [1.0, 'Shout', 0.7], [1.5, 'Excited']],
  fish_cast: [[0, 'Focus'], [1.35, 'Excited', 0.5], [1.9, 'Weary', 0.6]],
  // ---- music & dance
  salsa: [[0, 'Smile']], mambo: [[0, 'Excited'], [1.8, 'Shout', 0.6], [2.2, 'Excited']], chacha: [[0, 'Smile']], rumba: [[0, 'Flirt']],
  conga_line: [[0, 'Smile'], [1.7, 'Laugh'], [2.2, 'Smile']],
  guitar: [[0, 'Warm']], maracas: [[0, 'Smile']], bongos: [[0, 'Focus', 0.5]], conga: [[0, 'Excited', 0.7]],
  trumpet: [[0, 'Blow', 0.8], [1.4, 'Blow']],
  sing: [[0, 'Sing'], [2.2, 'Pleading'], [3.2, 'Sing']],
  // ---- work & trades
  bartender_shake: [[0, 'Smile']], bartender_pour: [[0, 'Focus'], [2.2, 'Smile']],
  wipe_bar: [[0, 'Neutral'], [1.0, 'Curious', 0.5]], waiter: [[0, 'Smile']], croupier: [[0, 'Neutral']],
  dice: [[0, 'Excited', 0.6], [0.85, 'Pucker'], [1.3, 'Shout', 0.6], [1.7, 'Excited']],
  count_money: [[0, 'Smug']],
  phone: [[0, 'Neutral'], [1.3, 'Stern'], [2.4, 'Angry', 0.7], [3.4, 'Weary']],
  typing: [[0, 'Focus'], [2.25, 'Smug'], [2.85, 'Focus']],
  traffic: [[0, 'Stern']], attention: [[0, 'Stern']], patrol: [[0, 'Stern', 0.5]],
  newsboy: [[0, 'Shout'], [1.4, 'Excited']],
  mechanic: [[0, 'Focus'], [1.1, 'Pain', 0.6]], hammer: [[0, 'Focus']],
  cut_cane: [[0, 'Focus'], [0.7, 'Pain', 0.5], [1.1, 'Focus']],
  roll_cigar: [[0, 'Focus', 0.6]], carry_sack: [[0, 'Pain', 0.5]], hang_laundry: [[0, 'Neutral'], [1.8, 'Smile', 0.5]],
  // ---- lead
  pistol_ready: [[0, 'Focus']],
  draw: [[0, 'Stern'], [0.4, 'Angry']],
  aim_pistol: [[0, 'Focus']], aim_two: [[0, 'Focus']],
  fire_pistol: [[0, 'Flinch'], [0.15, 'Focus']],
  fire_two: [[0, 'Flinch'], [0.12, 'Focus'], [0.26, 'Flinch'], [0.4, 'Focus']],
  reload: [[0, 'Focus']],
  pistol_whip: [[0, 'Angry'], [0.45, 'Shout'], [0.85, 'Angry']],
  tommy: [[0, 'Shout']],
  aim_rifle: [[0, 'Aim']],
  fire_rifle: [[0, 'Flinch'], [0.2, 'Aim'], [0.55, 'Focus'], [1.2, 'Aim']],
  molotov: [[0, 'Angry'], [1.0, 'Shout'], [1.6, 'Focus']],
  knife_stab: [[0, 'Angry']], knife_slash: [[0, 'Angry']],
  machete_attack: [[0, 'Angry'], [0.5, 'Shout'], [0.9, 'Angry']],
  cover: [[0, 'Afraid', 0.7], [1.1, 'Focus'], [2.5, 'Afraid', 0.7]],
  blind_fire: [[0, 'Afraid'], [0.33, 'Flinch'], [0.5, 'Afraid'], [0.83, 'Flinch'], [1.0, 'Afraid'], [1.33, 'Flinch']],
  prone_rifle: [[0, 'Aim'], [1.8, 'Flinch'], [2.1, 'Focus'], [2.6, 'Aim']],
  surrender: [[0, 'Afraid']],
  kneel_hands_head: [[0, 'Afraid'], [1.5, 'Sad']],
  frisk: [[0, 'Stern']],
  pickpocket: [[0, 'Neutral'], [0.85, 'Focus'], [1.8, 'Pucker', 0.7], [2.7, 'Smug']],
  lockpick: [[0, 'Focus']],
  // ---- brawls, hits & deaths
  guard: [[0, 'Focus']],
  jab_cross: [[0, 'Focus'], [0.15, 'Angry', 0.6], [0.5, 'Shout', 0.6], [0.85, 'Focus']],
  hook: [[0, 'Focus'], [0.42, 'Shout', 0.7], [0.8, 'Focus']],
  uppercut: [[0, 'Focus'], [0.42, 'Shout', 0.7], [0.8, 'Focus']],
  kick: [[0, 'Angry'], [0.4, 'Shout', 0.7], [0.75, 'Angry']],
  block: [[0, 'Flinch'], [0.6, 'Afraid', 0.7]],
  hit_body: [[0, 'Pain'], [1.0, 'Pain', 0.6], [1.3, 'Angry', 0.5]],
  hit_head: [[0, 'Pain'], [0.45, 'Disgust', 0.7], [1.1, 'Angry', 0.5]],
  shot_hit: [[0, 'Surprise'], [0.12, 'Pain'], [1.2, 'Angry', 0.6]],
  death_back: [[0, 'Surprise'], [0.15, 'Pain'], [1.5, 'Dead']],
  death_crumple: [[0, 'Pain'], [1.8, 'Dead']],
  wounded_crawl: [[0, 'Pain']],
  dodge_roll: [[0, 'Focus'], [0.3, 'Flinch'], [0.9, 'Focus']],
  // ---- vehicles
  drive: [[0, 'Focus', 0.4]], drive_cool: [[0, 'Smug']],
  drive_by: [[0, 'Angry'], [0.5, 'Shout', 0.6], [1.1, 'Angry']],
  passenger_wave: [[0, 'Excited'], [0.8, 'Laugh', 0.7]],
  ride_moto: [[0, 'Focus']], pedal: [[0, 'Warm']],
};
for (const [id, k] of Object.entries(FACES)) {
  const c = CLIPS[id]; if (!c) throw new Error('anims: FACES for no clip ' + id);
  for (const [t, n] of k) { if (!EXPR[n]) throw new Error(`anims: FACES ${id}: no expression ${n}`); if (t > c.dur + 1e-6) throw new Error(`anims: FACES ${id}: key at ${t} s is past the clip (${c.dur.toFixed(2)} s)`); }
  c.face = k;
}

// ================================================================== THE EYES
// Where each clip's eyes go (lipsync.js Talker.aim shows it on the live faces: the hero and the named
// cast) — the eyes, the head turning a little with them: keys [seconds into the clip, target], each held until the next,
// wrapping round with a looping clip.
// A target is
//   'L' / 'R' / 'hands'   a hand (what's in it: the cigar, the glass, the deck), or between the two
//   'prop:id'             one of the clip's props (the card being dealt, the dice rolling), while it shows
//   [x, y, z]             a spot in the figure's own frame (y up from its feet, z out in front): the table, the floor
//   'around'              looking about the place, a glance held 2–5 s, now and then just ahead (lipsync.js WANDER)
//   'scan'                on the move: mostly the way they're going, short looks aside
//   'ahead'               straight out in front of the face
// and 'around+R' (or +L, +hands) looks about with now and then a glance down at that hand. A spot, a glance about and
// ahead are fixed in the world when they're taken (the eyes stay on them as the body moves); a hand or a prop is
// followed. A clip not listed looks by its category (GAZE_BY_CAT), else around. Whenever someone is looking at you
// (src/game/director.js), that wins.
const GAZE_BY_CAT = { move: 'scan', ride: 'scan', lead: 'ahead', brawl: 'ahead' };
const GROUND = (z = 1.2, x = 0) => [x, 0, z]; // the ground in front of them
const GAZE = {
  // ---- on foot
  idle: [[0, 'around']], idle_pockets: [[0, 'around']], idle_heat: [[0, 'around']], // (standing about: category move, but going nowhere)
  sneak: [[0, 'around']], stagger: [[0, 'around']], backpedal: [[0, 'ahead']], push_car: [[0, 'ahead']], march: [[0, 'ahead']],
  // ---- social & gestures
  wave: [[0, 'ahead']], beckon: [[0, 'ahead']], point: [[0, 'ahead']], argue: [[0, 'ahead']], salute: [[0, 'ahead']],
  tip_hat: [[0, 'ahead']], blow_kiss: [[0, 'ahead']], finger_wag: [[0, 'ahead']], beg: [[0, 'ahead']], hands_hips: [[0, 'ahead']],
  clap: [[0, 'ahead']], cheer: [[0, 'ahead']],
  think: [[0, [0.8, 2.3, 3]], [1.8, 'around']],                       // up and away, weighing it, then back
  check_watch: [[0, 'around'], [0.45, 'L'], [2.1, 'around']],               // down at the wrist while it's up
  look_around: [[0, [3.4, 1.6, 3.4]], [1.3, [-3.4, 1.6, 3.4]], [2.55, [1.2, 1.6, 4.5]], [3.3, 'ahead']], // (the eyes a beat ahead of the body)
  handshake: [[0, 'R'], [0.45, 'ahead']],                                   // the hand, then the face
  bow: [[0, 'ahead'], [0.6, GROUND(1.2)], [1.6, 'ahead']],
  cross_self: [[0, [0, 3.5, 3]], [2.4, 'ahead']],                       // eyes to heaven
  facepalm: [[0, GROUND(1.0)]],
  knuckles: [[0, 'hands'], [1.0, 'ahead']],
  // ---- street life
  smoke_cigar: [[0, 'R'], [0.5, 'ahead'], [2.4, 'around'], [5.4, 'R']],     // a look at the cigar, the draw, the plume and a look round, the ash
  light_cigar: [[0, 'L'], [2.3, 'around']],                                 // on the flame till it's lit
  drink: [[0, 'R'], [0.5, 'ahead'], [1.9, 'R'], [2.5, 'around']],           // the glass, the sip, a satisfied look at it, then about
  toast: [[0, 'ahead'], [0.4, 'R'], [1.3, 'ahead']],                        // the company, the glass raised, the company
  read_paper: [[0, 'L'], [1.1, 'hands'], [2.2, 'R'], [4.8, 'around'], [5.5, 'L']], // down the columns, the page turned, a look up
  dominoes: [[0, 'L'], [0.7, [0, 0.78, 0.6]], [1.5, 'R'], [2.3, 'around'], [2.9, 'L']], // his tiles, the table, the slam, the faces round it
  sweep: [[0, GROUND(0.9, 0.1)]],
  shoeshine: [[0, 'hands']],
  photo: [[0, 'around'], [0.9, 'hands'], [1.3, [0, 1.6, 12]], [2.6, 'around']], // the camera, through it, then about
  pitch: [[0, 'ahead']], bat: [[0, 'ahead']],
  fish_cast: [[0, [0, 0.3, 14]]],                                       // out on the water where the float is
  doze: [[0, GROUND(1.2)]], sleep: [[0, 'ahead']],
  // ---- music & dance
  guitar: [[0, 'around+L']], bongos: [[0, 'around+hands']], conga: [[0, 'around+hands']], trumpet: [[0, 'ahead']],
  // ---- work & trades
  bartender_pour: [[0, 'R'], [0.5, 'L'], [2.5, 'around']],                  // the bottle, the glass filling, then the bar
  wipe_bar: [[0, 'around+R']],                                              // listening to everything
  croupier: [[0, 'L'], [0.6, 'prop:card'], [1.2, 'L']],                    // thumb off the top card, follow it across the felt
  dice: [[0, 'R'], [0.85, 'ahead'], [1.4, 'prop:die#1']],                   // the shake, the blow for luck, where they land
  count_money: [[0, 'L']],
  typing: [[0, 'hands'], [1.2, [0, 1.05, 0.5]], [2.0, 'hands'], [2.3, 'L'], [2.8, 'hands']], // the keys, the page, the carriage return
  attention: [[0, 'ahead']],
  mechanic: [[0, 'hands']], hammer: [[0, 'L']], cut_cane: [[0, 'L']], roll_cigar: [[0, 'hands']], 
  hang_laundry: [[0, 'hands'], [1.3, [0, 1.85, 0.9]], [3.3, 'hands']],      // the basket, the line (too high overhead to look straight up at), the basket
  // ---- lead
  reload: [[0, 'R'], [0.6, 'hands'], [2.3, 'ahead']],
  lockpick: [[0, 'hands']], frisk: [[0, 'hands']],
  pickpocket: [[0, 'around'], [1.0, 'R'], [1.7, 'around']],                // a quick look at the fingers in the pocket
  cover: [[0, 'around']],
  kneel_hands_head: [[0, GROUND(1.5)]],
  // ---- vehicles
  passenger_wave: [[0, 'around']],
  // ---- indoors (src/occupants.js)
  sit_dine: [[0, 'R'], [0.55, 'ahead'], [1.5, 'R'], [2.2, 'around'], [3.2, 'R']], // the fork loaded, across the table chewing, the plate, the room
  sit_drink: [[0, 'R'], [0.5, 'ahead'], [2.0, 'around'], [4.0, 'R']],
  sit_write: [[0, 'R']], cook: [[0, 'R']], listen: [[0, 'scan']],
};
const GAZE_ELSEWHERE = new Set(['sit_dine', 'sit_drink', 'sit_write', 'cook', 'listen']); // (clips defined in src/occupants.js)
const GAZE_TO = new Set(['L', 'R', 'hands', 'around', 'scan', 'ahead']);
for (const [id, K] of Object.entries(GAZE)) {
  const c = CLIPS[id]; if (!c && !GAZE_ELSEWHERE.has(id)) throw new Error('anims: GAZE for no clip ' + id);
  for (const [t, to] of K) {
    const base = typeof to === 'string' ? to.split('+')[0] : to;
    if (!Array.isArray(base) && !GAZE_TO.has(base) && !String(base).startsWith('prop:')) throw new Error(`anims: GAZE ${id}: no target ${to}`);
    if (c && t > c.dur + 1e-6) throw new Error(`anims: GAZE ${id}: key at ${t} s is past the clip (${c.dur.toFixed(2)} s)`);
  }
}
// a clip's gaze keys, made once: [{ t, to, peek }]
export function gazeOf(c) {
  if (!c._gaze) c._gaze = (GAZE[c.id] || [[0, GAZE_BY_CAT[c.cat] || 'around']]).map(([t, to]) => {
    let peek = null; if (typeof to === 'string' && to.includes('+')) [to, peek] = to.split('+');
    return { t, to, peek };
  });
  return c._gaze;
}

// every clip, in catalogue order, and the ones in a category
export const CLIP_IDS = Object.keys(CLIPS);
// ================================================================== WHO TALKS HOW
// The talking clips. Each speaker keeps one (seeded by who they are, leaning on their side of the city), plays it only
// while a line of theirs is being said, and goes back to standing neutral (idle) when it ends. CAST entries (and any
// speaker object) can name their own with `talk`.
export const TALK_STYLES = ['talk', 'talk_explain', 'talk_animated', 'talk_reserved', 'talk_point'];
const TALK_BY_SIDE = {
  barrio: ['talk', 'talk_animated', 'talk_animated', 'talk_explain'], docks: ['talk_reserved', 'talk_animated', 'talk'],
  movement: ['talk_explain', 'talk_explain', 'talk_point', 'talk'], casinos: ['talk_point', 'talk_reserved', 'talk_explain'],
  police: ['talk_reserved', 'talk_reserved', 'talk_point'], magpies: ['talk_point', 'talk_animated', 'talk'],
};
export function talkStyle(key, side = null, own = null) {
  if (own && CLIPS[own]) return own;
  const s = String(key ?? ''); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  const pool = TALK_BY_SIDE[side] || TALK_STYLES;
  return pool[(h >>> 0) % pool.length];
}

export const clipsIn = (cat) => CLIP_IDS.filter((id) => CLIPS[id].cat === cat);
