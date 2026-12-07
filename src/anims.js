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
// the game to translate by), lockFeet (its feet stand: the Animator's footLock and ground take them), fn(A, u, t) }
// where u is 0..1 through the clip, t is seconds, A the Poser.
// Props (animprops.js) come in by id: 'pistol' (in the right hand), { id: 'glass', hand: 'L' },
// { id: 'broom', hand: 'R', to: 'L' } (held in both, pointing from R to L), { id: 'guitar', torso: [x,y,z] },
// { id: 'chair', at: [x,y,z] } (set dressing, skipped when Animator is made with { sets: false }). On a held prop,
// off / rot place it in the hand (and are what a clip animates); grip: [rx,ry,rz] turns the whole hand frame, so a
// muzzle flash given the same grip stays on the muzzle.
// The gallery for all of it: dev/anims.html.
import { updateAppendages } from './appendages.js';
import * as THREE from './three.js';
import { poseGait, gaitRate, gaitIO, standing, GAIT_STYLES, JOINT, resetJoints, handShape, handFlex, gripPoint, footLevel, SHIN, ANKLE_H, ANKLE_MIN, ANKLE_MAX, ANKLE_POINT, BALL_Z, HEEL_Z } from './people.js';
import { buildProp, propKind, holdOf } from './animprops.js';
import { CABIN, wheelPoint } from './cabin.js';
import { EXPR, exprAt, mixExpr } from './expressions.js';
import { MOCAP, mocapAt } from './mocap.js';
import { SEAT_Y } from './seats.js';
import { PopFilter } from './popfilter.js';

// bone lengths (people.js: arms 0.5 + the hand's centre 0.035 below the wrist, legs 0.88 to the ankle; JOINT splits them)
const ARM_U = 0.5 * JOINT, ARM_L = 0.5 * (1 - JOINT) + 0.035, LEG_U = 0.88 * JOINT, LEG_L = 0.88 * (1 - JOINT);
const ARM = ARM_U + ARM_L, LEG = LEG_U + LEG_L, SHY = 0.46, TAU = Math.PI * 2, PI = Math.PI;
const DOWN = new THREE.Vector3(0, -1, 0), YAX = new THREE.Vector3(0, 1, 0);
const POLE_ARM = [0.35, -0.55, -1], POLE_LEG = [0.12, 0, 1];
// (the sat hips' height over the underside of the thighs, figure units: SIT's 0.54 less the thigh — measured on the
// sculpted figures; and the size of figure the sitting clips sit right for, on a seat at SEAT_Y: a human's median)
const SIT_UNDER = 0.408, SIT_REF = 0.88;
// SIT_TK: that human's thighDepth (figure units)
const SIT_TK = 0.119;
const SIT_SLACK = 0.05;
// how far the back of the thigh is behind the bone (figure units, measured off the thigh's own mesh, halfway down it):
// sat, that's how far under the hips the thigh meets the seat
function thighDepth(R) {
  const kl = -(R.kneeL ? R.kneeL.position.y : 0.44); let t = 0;
  for (const m of R.legL.children) { if (!m.isMesh) continue; const P = m.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y < -0.25 * kl && y > -0.75 * kl) t = Math.max(t, -P.getZ(i)); } }
  return t || SIT_TK;
} // (how far sat hips can rise over feet left on the floor, the knee opening: past it the feet come up)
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
const _gp = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gQ = new THREE.Quaternion(), _gd = new THREE.Vector3(), _go = new THREE.Vector3(), _gx = new THREE.Vector3(), _gf = new THREE.Vector3(), _gF = new THREE.Vector3(), _gb = new THREE.Vector3(), _gT = new THREE.Vector3(), _gR = new THREE.Vector3(), _gm = new THREE.Matrix4(), _gm2 = new THREE.Matrix4(), _ga3 = [0, 0, 0], _gt3 = [0, 0, 0], _gd3 = [0, 0, 0], _GD = [0, 0, 1], _GO = { lo: 0, hi: 0, pole: undefined, pose: undefined, sign: undefined, slide: undefined, off: undefined, turn: undefined, tw: undefined, body: undefined, play: undefined };
// a held thing's ends along its own +z (the way a handle is built: animprops.js), found once from its geometry
const _hb = new THREE.Box3(), _hv = new THREE.Vector3(), _hm = new THREE.Matrix4();
export function haftEnds(obj) {
  let E = obj.userData.haftEnds; if (E) return E;
  let z0 = Infinity, z1 = -Infinity;
  const walk = (o, M) => { const g = o.geometry, pos = g && g.attributes && g.attributes.position; if (o.isMesh && pos) for (let i = 0, n = pos.count; i < n; i += 1 + (n > 3000 ? 3 : 0)) { _hv.fromBufferAttribute(pos, i).applyMatrix4(M); if (Math.abs(_hv.x) < 0.035 && Math.abs(_hv.y) < 0.035) { if (_hv.z < z0) z0 = _hv.z; if (_hv.z > z1) z1 = _hv.z; } }
    for (const ch of o.children) { ch.updateMatrix(); walk(ch, new THREE.Matrix4().multiplyMatrices(M, ch.matrix)); } };
  walk(obj, new THREE.Matrix4());
  return obj.userData.haftEnds = E = isFinite(z0) ? [z0, z1] : [-Infinity, Infinity];
}
const _rp = new THREE.Vector3(), _rq = new THREE.Quaternion(), _rm = new THREE.Matrix4(), _r1 = new THREE.Vector3(1, 1, 1), _rc = new THREE.Vector3(), _rpp = new THREE.Vector3(), _re = new THREE.Vector3();
// the face points for a figure without a face of its own (the old box people), torso frame (Poser.face)
const FACE0 = { lips: [0, 0.61, 0.1], chin: [0, 0.57, 0.1], nose: [0, 0.65, 0.12], brow: [0, 0.73, 0.1], eyes: [0, 0.69, 0.1],
  cheekL: [0.05, 0.63, 0.08], cheekR: [-0.05, 0.63, 0.08], earL: [0.09, 0.67, 0], earR: [-0.09, 0.67, 0], back: [0, 0.69, -0.1], crown: [0, 0.8, 0] };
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
  // (and closed off at either end — the top of the neck, the bottom of the hips — rather than cut square: an elbow
  // rising out past the end slides out of it instead of being inside one frame and nowhere the next)
  const cap = Math.max(1e-3, sm(0.3, 0.2, nk) * sm(-0.5, -0.2, t));
  out[0] = ((A[0] + (C[0] - A[0]) * f) * (1 - 0.6 * n) + m) * cap; out[1] = (fr + bk) / 2; out[2] = ((fr - bk) / 2 * (1 - 0.35 * n) + m) * cap; return out;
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
// eases are minimum-jerk (the quintic 6t⁵ − 15t⁴ + 10t³): a reach or a turn that starts and stops with no jolt, its
// speed and its acceleration both rising from and falling back to nothing — the way motion-captured limbs move (a
// smoothstep's acceleration jumps at each end, which reads as a robotic snap at the start and finish of every move)
export const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
// max(0, x) and |x| without the corner at 0 (exact past ±e): a half-wave of a sine, or a bounce, that rounds off where
// it meets the floor instead of hitting it — a limb never changes speed in an instant
export const pos = (x, e = 0.12) => x * sm(-e, e, x);
export const mag = (x, e = 0.12) => x * (2 * sm(-e, e, x) - 1);
// a tap: k smooth presses per clip, down and back up (where max(0, osc) has a corner at each end of the press)
export const peck = (u, k = 1, o = 0) => { const s = Math.max(0, Math.sin(TAU * (u * k + o))); return s * s; };
// a hand's way from a to b bowed out through (towards) m — a quadratic curve — for the moves a straight line would
// make wrong: up from the side to the face, which a real arm makes out and round in front, not up the flank
export const arc = (a, m, b, f) => a.map((x, i) => (1 - f) * (1 - f) * x + 2 * (1 - f) * f * m[i] + f * f * b[i]);
// A move takes time: no real limb gets from one place to another in less than about a seventh of a second, however
// sharply it's done, and an ease written as a sliver of a long clip (win's e, an sm over a few hundredths of u) snaps
// like a cut. So the eases a clip times by u are each at least MIN_EASE long (s, at the clip's own length — the
// Poser's `dur`, which the Animator sets from the clip as it poses it), widened about their middles, never across the
// ends of the clip (so a loop still meets itself). sm itself stays exact: it is used for distances and angles as well
// as for time. (Called from outside a clip being posed — armpose, a game's own code — a clip is taken to be 1 s long.)
const MIN_EASE = 0.14;
let POSING = null; // the Poser posing a clip just now (Animator.pose sets and restores it), whose `dur` the eases read
const wide = (c, h, lo = 0, hi = 1) => Math.max(h, Math.min(MIN_EASE / (POSING ? POSING.dur : 1) / 2, c - lo, hi - c)); // a half-width
export const ease = (a, b, u) => { const c = (a + b) / 2, h = (b - a) / 2, w = Math.sign(h || 1) * wide(c, Math.abs(h)); return sm(c - w, c + w, u); };
export const win = (u, a, b, e = 0.06) => { // 1 inside [a, b], eased edges
  const ca = a + e / 2, cb = b - e / 2, ha = wide(ca, e / 2), hb = wide(cb, e / 2);
  return sm(ca - ha, ca + ha, u) * (1 - sm(cb - hb, cb + hb, u));
};
const lerp = (a, b, f) => typeof a === 'number' ? a + (b - a) * f : a.map((x, i) => x + (b[i] - x) * f);
// keyframes [[u, value], ...] (numbers or arrays): a smooth curve through them (a monotone curve, so it never
// overshoots a key or wanders past a hold). Motion flows through a key that is on the way somewhere and eases in and
// out only where it turns back, holds, starts or ends — the way a real limb moves, rather than stopping dead at
// every key: key(u, [[0, 0], [0.3, 1], [1, 0]]). The curve is a quintic through each key's value, slope and
// acceleration, the acceleration shared by the two pieces that meet there, so it changes smoothly through a key
// instead of jumping (a cubic's does: the jolt at every key that keyed animation has and motion capture doesn't).
// (Allocation-free but for the array an array-valued key returns, which a clip may keep: only the four slopes and two
// accelerations the piece u is in needs are worked out, from the keys either side — most keyframe lists are written
// inline in the clip, a new array every frame, so there is nothing to cache them against.)
const kv = (ks, j, c) => c < 0 ? ks[j][1] : ks[j][1][c];
function slope(ks, j, c) { // the curve's slope at key j (component c, or -1 for a number)
  if (j <= 0 || j >= ks.length - 1) return 0;
  const hp = Math.max(1e-6, ks[j][0] - ks[j - 1][0]), hn = Math.max(1e-6, ks[j + 1][0] - ks[j][0]);
  const vb = kv(ks, j, c), dp = (vb - kv(ks, j - 1, c)) / hp, dn = (kv(ks, j + 1, c) - vb) / hn;
  if (dp * dn <= 0) return 0;
  const w1 = 2 * hn + hp, w2 = hn + 2 * hp; return (w1 + w2) / (w1 / dp + w2 / dn);
}
// the acceleration at key j (mp, m, mn: the slopes at j − 1, j, j + 1): the mean of what the cubic through its
// neighbours would have on either side, held to what each side's own move can take (none beside a hold, so a hold
// stays a hold), and none at the first and last key
function accel(ks, j, c, mp, m, mn) {
  if (j <= 0 || j >= ks.length - 1) return 0;
  const hp = Math.max(1e-6, ks[j][0] - ks[j - 1][0]), hn = Math.max(1e-6, ks[j + 1][0] - ks[j][0]);
  const dp = (kv(ks, j, c) - kv(ks, j - 1, c)) / hp, dn = (kv(ks, j + 1, c) - kv(ks, j, c)) / hn;
  const ap = (2 * mp + 4 * m - 6 * dp) / hp, an = (6 * dn - 4 * m - 2 * mn) / hn, cap = 6 * Math.min(Math.abs(dp) / hp, Math.abs(dn) / hn);
  return clamp((ap + an) / 2, -cap, cap);
}
// one component of piece i at f (the quintic Hermite basis: values, slopes × h, accelerations × h²)
function keyAt(ks, i, c, f, h) {
  const f2 = f * f, f3 = f2 * f, g = 1 - f;
  const p1 = f3 * (10 - 15 * f + 6 * f2), p0 = 1 - p1, s0 = f * g * g * g * (1 + 3 * f), s1 = -f3 * (4 - 7 * f + 3 * f2), a0 = 0.5 * f2 * g * g * g, a1 = 0.5 * f3 * g * g;
  const mA = slope(ks, i - 1, c), m0 = slope(ks, i, c), m1 = slope(ks, i + 1, c), mB = slope(ks, i + 2, c);
  return kv(ks, i, c) * p0 + kv(ks, i + 1, c) * p1 + h * (m0 * s0 + m1 * s1) + h * h * (accel(ks, i, c, mA, m0, m1) * a0 + accel(ks, i + 1, c, m0, m1, mB) * a1);
}
export function key(u, ks) {
  const n = ks.length; if (u <= ks[0][0]) return ks[0][1]; if (u >= ks[n - 1][0]) return ks[n - 1][1];
  let lo = 0, hi = n - 2; while (lo < hi) { const m = (lo + hi) >> 1; if (u > ks[m + 1][0]) lo = m + 1; else hi = m; } // (the piece u is in)
  const i = lo, h = Math.max(1e-6, ks[i + 1][0] - ks[i][0]), f = (u - ks[i][0]) / h, v0 = ks[i][1];
  if (typeof v0 === 'number') return keyAt(ks, i, -1, f, h);
  const out = new Array(v0.length); for (let c = 0; c < v0.length; c++) out[c] = keyAt(ks, i, c, f, h);
  return out;
}
const T = { t: true }; // "this target is in the torso's frame"
const tw = (a, t = false) => ({ tw: a, t });
// elbows a little forward and out from the default back-down-out pole (gestures held up in front of the chest)
const POLE_FWD = [0.6, -0.55, -0.55], elb = (o = {}) => ({ ...o, pole: POLE_FWD });
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
const _W0 = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()], _W1 = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const _bp = new THREE.Vector3(), _bi = new THREE.Matrix4(), _bt = new THREE.Vector3(), _bE = new THREE.Vector3(), _bm = new THREE.Vector3(), _bo = new THREE.Vector3(), _b0 = new THREE.Vector3(), _bq = new THREE.Vector3();

// ------------------------------------------------------------------ the poser
// (Nothing below makes garbage as it poses: the targets and options it hands itself are scratch, never kept past the
// call, and the records it keeps for a frame — aims, reaches — are pooled. What it hands back to clip code — face(),
// toBody(), key()'s arrays — is always fresh, since clips hold on to them.)
const NO = Object.freeze({}), ZERO3 = Object.freeze([0, 0, 0]); // (no options / no offset: defaults that aren't a new object every call)
const SIDES = ['L', 'R'], OTHER = { L: 'R', R: 'L' };
const NM = { L: { hand: 'handL', ankle: 'ankleL', leg: 'legL', knee: 'kneeL', arm: 'armL', elbow: 'elbowL' }, R: { hand: 'handR', ankle: 'ankleR', leg: 'legR', knee: 'kneeR', arm: 'armR', elbow: 'elbowR' } };
const ROOT_PARTS = ['torso', 'legL', 'legR', 'armL', 'armR'], REST_LIMBS = ['legL', 'legR', 'armL', 'armR'];
// mirroring: the parts swapped side for side (true: hung from the figure itself, so where they hang swaps too)
const MIRROR = [['legL', 'legR', true], ['armL', 'armR', true], ['kneeL', 'kneeR', false], ['elbowL', 'elbowR', false], ['handL', 'handR', false], ['ankleL', 'ankleR', false]];
const SOLE_X = [-0.055, 0, 0.055], SOLE_Z = [BALL_Z + 0.04, -0.1], SIT_FL = [0.13, 0.05, 0.42], SIT_FR = [-0.13, 0.05, 0.42], LIPS_GUESS = [0, -0.03, 0.15];
const _a3 = [0, 0, 0], _b3 = [0, 0, 0], _fp3 = [0, 0, 0], _pl3 = [0, 0, 0], _lp3 = [0, 0, 0], _ra3 = [0, 0, 0], _sm3 = [0, 0, 0];
const _SW = new Float64Array(16), _FO = { pole: undefined, pitch: 0 }, _BO = { x: 0, y: 0.9, z: 0, rx: 0, ry: 0, rz: 0, hips: 0.35, feet: 0, fz: 0 };
const _mq = new THREE.Quaternion(), _mv = new THREE.Vector3(), _eX = new THREE.Euler(0, 0, 0, 'XYZ');
const set3 = (o, x, y, z) => { o[0] = x; o[1] = y; o[2] = z; return o; };
const lerp3 = (a, b, f, o) => { o[0] = a[0] + (b[0] - a[0]) * f; o[1] = a[1] + (b[1] - a[1]) * f; o[2] = a[2] + (b[2] - a[2]) * f; return o; };
const wrapA = (a) => a - TAU * Math.round(a / TAU);
// a turn seen in the mirror (x → −x): about the mirrored axis, the other way
const mirrorQ = (q) => q.set(q.x, -q.y, -q.z, q.w);
// (Poser.steps: where a foot is along its stride at f, the fraction through its own cycle — planted the first half,
// sliding back at an even speed, then carried forward — how high it is lifted, and its pitch, heel → flat → toes)
function stepZ(f) { if (f < 0.5) return 1 - 4 * f; const u = 2 * f - 1, u2 = u * u, u3 = u2 * u, M = -2; return (2 * u3 - 3 * u2 + 1) * -1 + (u3 - 2 * u2 + u) * M + (-2 * u3 + 3 * u2) + (u3 - u2) * M; }
const stepLift = (f) => (f < 0.5 ? 0 : Math.sin(PI * (2 * f - 1)));
const stepPitch = (roll, f) => roll * (f < 0.5 ? 0.16 * (1 - sm(0, 0.1, f)) - 0.45 * sm(0.28, 0.5, f) ** 1.5 : -0.45 + 0.45 * sm(0.5, 0.75, f) + 0.16 * sm(0.75, 0.97, f));
const stepReach = (LA, up, z, l) => 0.02 + up + l + Math.sqrt(Math.max(0.04, LA * LA * 0.995 - z * z));
export class Poser {
  constructor(g, mat) {
    this.g = g; this.mat = mat; this.R = g.userData.rig;
    this.SX = this.R.sx || 0.22; this.HX = this.R.hx || 0.09;
    this.cache = new Map(); this.rootT = null;
    // the hands (people.js rig.handL / handR): a shape and a wrist bend each, set back to the clip's own every frame
    this.bulk = this.R.handL ? bulkOf(this.R.torso) : null; // (the sculpted figures; the old box people are left be)
    this.hands = !!this.R.handL; this.aims = []; this.reaches = []; this.grips = []; this._aimPool = []; this._reachPool = []; this._gripPool = [];
    // sitting on a real seat (Animator.seat sets these before each pose; Poser.sit reads them): lift — how far the
    // hips go up (down, for the big) so they land on the seat whatever the figure's size; now — the clip's time, for
    // the swing of a dangling foot. sat: this pose was sat.
    this.lift = 0; this.now = 0; this.sat = false;
    // the clip being posed (the Animator sets these): dur, its length (what win() and ease() time their eases by);
    // mirror, played left for right; lod, how much work to do (0 all of it; 1 or more: the arms not kept out of the
    // body, no shoulder roll to turn a hand, reaches found in two steps rather than five); stripRoot, root()'s travel
    // and turn left out of the pose (the Animator's rootMotion). gph: the stride's phase if the clip walked (walk,
    // steps), the left heel striking at gL — the Animator's footsteps.
    this.dur = 1; this.mirror = false; this.lod = 0; this.stripRoot = false; this.gph = null; this.gL = 0; this.clip = null; this.clipHands = null; this.loco = null;
    // plant: what the clip just posed says of each foot ({ L, R }: stance, x, zp — the flat foot's place, figure frame —
    // sw, the swing's fraction or -1, z1, where it lands), from walk() and steps(); null for anything else. (The
    // Animator's feet: ground and footLock.) _gio: the gait's (people.js gaitIO), carrying locomote()'s planted feet.
    this.plant = null; this._gio = gaitIO(); this._sio = { L: { stance: false, x: 0, zp: 0, sw: -1, z1: 0 }, R: { stance: false, x: 0, zp: 0, sw: -1, z1: 0 } };
    this._onHandle = false; this._hl = { L: { x: 0, y: 0, z: 0, o: NO, ok: false, q: new THREE.Quaternion() }, R: { x: 0, y: 0, z: 0, o: NO, ok: false, q: new THREE.Quaternion() } }; this._ge = [0, 0, 0]; this._gc = [0, 0, 0]; this.give = [0, 0, 0]; this._gv = 0;
    this.deferProps = false; this._ft = { s: 'L', leg: null, knee: null, pole: null, p: null, wv: 1, ux: 0, uy: 1, uz: 0, d: 0, pitch: 0, gq: 1 }; this._wa = 0.5; this._wm = 0.5; this._cd = 0.5;
    const R = this.R; this.limbs = { L: [R.armL, R.legL, 1, R.elbowL, R.kneeL], R: [R.armR, R.legR, -1, R.elbowR, R.kneeR] };
    this.useSet(this.propSet([]));
  }
  limb(s) { return this.limbs[s]; } // [arm, leg, k (+1 left), elbow, knee] — the same array every time: don't change it
  pole(o, def, k) { const p = o.pole || def; return [p[0] * k, p[1], p[2]]; }
  poleInto(o, def, k, out) { const p = o.pole || def; return set3(out, p[0] * k, p[1], p[2]); }
  // standing at rest: arms hanging, legs straight
  rest() {
    const R = this.R, torso = R.torso, SX = this.SX, HX = this.HX;
    torso.position.set(0, 0.9, 0); torso.rotation.set(0, 0, 0); torso.scale.set(1, 1, 1);
    R.legL.position.set(HX, 0.9, 0); R.legR.position.set(-HX, 0.9, 0); R.armL.position.set(SX, 1.36, 0); R.armR.position.set(-SX, 1.36, 0);
    for (let i = 0; i < 4; i++) { const p = R[REST_LIMBS[i]]; p.rotation.set(0, 0, 0); p.scale.set(1, 1, 1); }
    R.armL.rotation.z = 0.06; R.armR.rotation.z = -0.06;
    resetJoints(R); R.elbowL.rotation.x = R.elbowR.rotation.x = -0.1;
    if (this.hands) for (let i = 0; i < 2; i++) { const s = SIDES[i], d = this.handDef[s], h = R[NM[s].hand]; handShape(R, s, d.pose); handFlex(R, s, d.flex, d.dev); h.quaternion.setFromEuler(h.rotation); }
    this.aims.length = 0; this.reaches.length = 0; this.grips.length = 0; this._hl.L.ok = this._hl.R.ok = false; this.sat = false; this.gph = null; this.plant = null;
    torso.updateMatrix();
    this.rootT = null; this.free.clear(); this.set.mirror = this.mirror;
    for (const a of this.active) { this.applyHold(a); a.holder.position.fromArray(a.off); a.holder.rotation.set(a.rot[0], a.rot[1], a.rot[2]); a.holder.scale.setScalar(a.scale); a.obj.visible = true; a.socket.visible = true; }
  }
  // sitting (thighs along the seat, shins down, feet on the floor). The clips are written for a seat top at SEAT_Y on
  // a figure of height 1; on a real seat (Animator: this.lift) a short figure's hips come up to the seat, and what the
  // legs can't make up by opening the knee a little (SIT_SLACK) lifts the feet off the floor: they hang, toes down,
  // swinging a little. Short legs (legLen) reach as far down as they go, and hang if that isn't the floor. Short-legged folk (people.js standOn) aren't dropped to the floor while sat.
  sit(o = NO) {
    this.sat = true;
    const y0 = o.y ?? 0.54, y = y0 + this.lift, LL = this.g.userData.legLen || 1, ph = this.now * 2.3, B = _BO;
    B.x = 0; B.y = y; B.z = o.z ?? -0.08; B.rx = o.rx || 0; B.ry = o.ry || 0; B.rz = o.rz || 0; B.hips = 0; B.feet = 0; B.fz = 0;
    this.body(B);
    for (let i = 0; i < 2; i++) {
      const s = SIDES[i], f = i ? o.fR || SIT_FR : o.fL || SIT_FL, a = i ? 2.2 : 0, H = this.limbs[s][1].position;
      // how far down this leg puts its foot with the thigh along the seat (the clip's drop, the knee opened a little,
      // the leg's own length): past that the foot hangs instead, pulled in under the knee, toes down, swinging
      const reach = (y0 - f[1] + SIT_SLACK) * LL, hang = (y - f[1]) - reach, d = clamp(hang / 0.06, 0, 1);
      const fy = Math.max(f[1], y - reach), fz = H.z + (f[2] - H.z) * LL - 0.08 * d * LL + 0.035 * d * Math.sin(ph + a);
      // (the solve is for a full-length leg, drawn legLen long: aim where the drawn foot lands at (fy, fz))
      _FO.pole = o.pole; _FO.pitch = -0.5 * d;
      this.foot(s, set3(_fp3, f[0], H.y + (fy - H.y) / LL, H.z + (fz - H.z) / LL), _FO);
    }
    return this;
  }
  // the torso (waist pivot): y height, x/z shift, rx lean forward, ry turn to the left, rz tilt to the right.
  // Shoulders follow; hips follow the turn by `hips`; both feet stay planted where they stood unless moved after.
  body(o = NO) {
    const t = this.R.torso;
    t.position.set(o.x || 0, o.y ?? 0.9, o.z || 0); t.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    t.updateMatrix(); this.shoulders(); this.hips(o.hips ?? 0.35, o.rz || 0);
    const HX = this.HX, fx = o.feet ?? 0, fz = o.fz || 0;
    this.foot('L', set3(_a3, HX + fx, 0.02, fz)); this.foot('R', set3(_b3, -HX - fx, 0.02, fz));
    // arms hang from the moved shoulders, elbows soft
    this.R.armL.rotation.set(0, 0, 0.06); this.R.armR.rotation.set(0, 0, -0.06); this.R.elbowL.rotation.set(-0.1, 0, 0); this.R.elbowR.rotation.set(-0.1, 0, 0);
    return this;
  }
  // nudge the torso on top of whatever pose is there (a walk, say) and re-hang the shoulders
  tweak(o = NO) {
    const t = this.R.torso;
    t.rotation.x += o.rx || 0; t.rotation.y += o.ry || 0; t.rotation.z += o.rz || 0; t.position.y += o.dy || 0; t.position.z += o.dz || 0;
    t.updateMatrix(); this.shoulders(); return this;
  }
  shoulders() {
    const t = this.R.torso; this.R.armL.position.set(this.SX, SHY, 0).applyMatrix4(t.matrix); this.R.armR.position.set(-this.SX, SHY, 0).applyMatrix4(t.matrix);
  }
  hips(f = 0.35, rz = 0) {
    const t = this.R.torso, a = t.rotation.y * f, HX = this.HX, c = Math.cos(a), sn = Math.sin(a), dz = Math.sin(rz * 0.5);
    this.R.legL.position.set(t.position.x + HX * c, t.position.y - HX * dz, t.position.z - HX * sn);
    this.R.legR.position.set(t.position.x - HX * c, t.position.y + HX * dz, t.position.z + HX * sn);
  }
  // put the hand at p (person frame, or torso frame with { t: true }), bending the elbow; { tw } rolls the forearm,
  // { pole: [x,y,z] } says where the elbow goes (written for the left arm; x is mirrored for the right)
  // ({ body: false } lets the arm go through the torso: for the odd pose that has to)
  hand(s, p, o = NO) { return this.handX(s, p, o, false); }
  // (rch: the options are a reach's, whose target is already in the person's frame and whose aim is the reach's own)
  handX(s, p, o, rch) {
    const L = this.limbs[s], arm = L[0], k = L[2], elbow = L[3], T = this.R.torso;
    _s.set(p[0], p[1], p[2]); if (o.t && !rch) _s.applyMatrix4(T.matrix);
    if (!rch) { const r = this._hl[s], h = this.R[NM[s].hand]; r.x = _s.x; r.y = _s.y; r.z = _s.z; r.o = o; r.ok = true; if (h) r.q.copy(h.quaternion); } // (where the clip put it: a hand that must give for the other — solveGrips — gives from here)
    const pl = o.pole || POLE_ARM, pole = _bp.set(pl[0] * k, pl[1], pl[2]);
    // (with no pole from the clip, the elbow follows the hand the way a real one does: back and a little out while the
    // hand is down by the side or at the belly, coming round to down-and-out in front as the hand comes up in front
    // towards the chest, the mouth or the brow)
    if (!o.pole) { _pa.subVectors(_s, arm.position); const dl = _pa.length();
      if (dl > 1e-4) { const r = sm(-0.35, 0.45, (_pa.y + 0.6 * _pa.z) / dl) * sm(0, 0.4, (_pa.z - k * _pa.x) / dl) * (1 - sm(0.8, 0.97, _pa.y / dl)), pll = pole.length(); /* (in front, coming up: not a hand raised out to the side or straight up overhead, whose elbow goes out) */ if (r > 0) pole.lerp(_pb.set(0.7 * k, -1, 0.3).normalize().multiplyScalar(pll), r); } }
    if (this.bulk && o.body !== false && !(this.lod > 0)) this.clear(k, _w.copy(arm.position), _s, pole);
    solve2(arm, elbow, _w.copy(arm.position), _s, ARM_U, ARM_L, set3(_pl3, pole.x, pole.y, pole.z), -1, o.tw || 0, k);
    if (o.pose) this.shape(s, o.pose, o.w ?? 1);
    if (o.flex !== undefined || o.dev !== undefined) this.wrist(s, o.flex ?? 0, o.dev ?? 0);
    if (o.aim && !rch) this.aim(s, o.aim, o.axis);
    return this;
  }
  // keep the arm out of the body (see bulkOf): bring the hand target S→P out of the torso, then swing the pole from
  // where the clip asked towards out-down-forward until the elbow and the middle of the forearm clear the bulk
  clear(k, S, P, pole) {
    const T = this.R.torso, B = this.bulk; T.updateMatrix(); _bi.copy(T.matrix).invert();
    _bt.copy(P).applyMatrix4(_bi); if (!this._onHandle && bulkPush(B, _bt, HAND_R)) P.copy(_bt).applyMatrix4(T.matrix); // (a hand on a handle goes where the handle is: pushed off it, it and the push only fight. The elbow still clears.)
    this.clearDepth(k, S, P, pole); const d0 = this._cd; if (d0 <= 0) return;
    _bo.set(k, -0.6, 0.35).normalize().applyQuaternion(T.quaternion); pole.normalize(); _b0.copy(pole);
    // how far to swing: how much of the way out from the clip's own pole is still in the body — each step counted in
    // as it nears the body's surface rather than all at once, so the swing grows and shrinks smoothly with the pose
    // (finding the first step that clears jumps whenever another way out opens up or closes, and the elbow with it)
    const N = 16; let hi = 0;
    for (let i = 1; i <= N; i++) { this.clearDepth(k, S, P, _bq.copy(_b0).lerp(_bo, i / N)); hi += sm(-0.04, 0.04, this._cd); }
    hi = Math.min(1, (hi + 0.5 * sm(-0.04, 0.04, d0)) / N + 0.03);
    // and no further than how deep the elbow went: an arm only grazing the body moves only a little, so the swing
    // grows from nothing as the elbow comes to the body instead of jumping to wherever it is first clear
    // (and hardly at all for an arm near straight: turning its pole only rolls it about itself, hand and all, without
    // moving the elbow off anything)
    const st = S.distanceTo(P) / (ARM_U + ARM_L);
    pole.copy(_bq.copy(_b0).lerp(_bo, sm(0, 0.12, d0) * hi * sm(0.985, 0.88, st)));
  }
  // how deep the elbow and the middle of the forearm go into the bulk with the pole pl (_bi: the torso's inverse), into
  // this._cd (a field, not a return: called sixteen times an arm, and a number handed back is a new object each time)
  clearDepth(k, S, P, pl) {
    jointAt(S, P, ARM_U, ARM_L, pl, _bE, k); _bt.copy(_bE).applyMatrix4(_bi);
    _bm.copy(_bE).add(P).multiplyScalar(0.5).applyMatrix4(_bi);
    this._cd = Math.max(bulkDepth(this.bulk, _bt, ELBOW_R), bulkDepth(this.bulk, _bm, ELBOW_R * 0.8));
  }
  // the hand's shape: a HAND_POSES name (open flat spread fist grip point cup pinch vee claw) or { pose: weight };
  // w < 1 blends it over the shape the hand already has (the clip's default, from what it holds)
  shape(s, pose, w = 1) { if (this.hands) handShape(this.R, s, pose, w); return this; }
  // bend the wrist: flex towards the palm (negative: back), dev towards the thumb (negative: towards the little finger)
  wrist(s, flex = 0, dev = 0) { if (this.hands) handFlex(this.R, s, flex, dev); return this; }
  // (the turns asked of the hands this frame, done in finish: records pooled, the arrays they point at the clip's own)
  pushAim(s, f, p, axis, t, w) {
    const i = this.aims.length, r = this._aimPool[i] || (this._aimPool[i] = { s: 'L', f: null, p: undefined, axis: 'd', t: false, w: 1 });
    r.s = s; r.f = f; r.p = p; r.axis = axis; r.t = t; r.w = w; this.aims.push(r);
  }
  // turn the hand at the wrist so the fingers ('d') or the thumb side ('w', the way a held handle runs) point along
  // dir ('w' takes whichever end of the handle is nearer; 'w+' the thumb's end, always: a blade that must not swap ends)
  // dir (person frame, or torso frame with t: true) — a pointing finger at its mark, a blade at a throat, palms out
  aim(s, dir, axis = 'd', t = false, w = 1) { if (this.hands && w > 0.001) this.pushAim(s, dir, undefined, axis, t, Math.min(1, w)); return this; }
  // turn the hand so the fingers point along `fingers` and the palm faces `palm` (person frame; torso frame with
  // t: true). w (0..1) eases it in: the hand turns smoothly from where it was towards it, rather than snapping. The roll goes into the forearm, the rest bends the wrist — palms out to stop the traffic, palm up to
  // beckon, palm to the heart. Either may be null to leave it be.
  orient(s, fingers, palm, t = false, w = 1) { if (this.hands && w > 0.001) this.pushAim(s, fingers, palm, 'd', t, Math.min(1, w)); return this; }
  // put the ankle at p (person frame), bending the knee (forward, or towards { pole }). p is the foot's place: the
  // sole 2 cm under it. A figure with ankles (people.js rig.ankleL / ankleR) stands that foot flat on the ground —
  // its ankle's pivot straight over p — or pitched { pitch } (rad, + toes up); bent past what an ankle will take (a
  // deep squat) the heel comes up and the foot stands on its toes. A shin laid down along the floor (a kneeling back
  // leg, a sprawl) is kept on its own line, as it was written, its foot pointed back along the floor rather than
  // pushed through it. { flat: false }: the foot is left on the shin's line.
  foot(s, p, o = NO) {
    const L = this.limbs[s], leg = L[1], k = L[2], knee = L[4], an = this.R[NM[s].ankle], pole = this.poleInto(o, POLE_LEG, k, _lp3);
    solve2(leg, knee, _w.copy(leg.position), _s.set(p[0], p[1], p[2]), LEG_U, LEG_L, pole, 1);
    if (!an || o.flat === false) return this;
    const up = _A.set(0, 1, 0).applyQuaternion(_q.copy(leg.quaternion).multiply(knee.quaternion));
    const wv = sm(0.1, 0.26, up.y); // (stood on till the shin's within ~15° of lying flat — a crouch goes up on its toes; flatter: as written)
    if (wv < 1) { an.rotation.set(0, 0, 0); this.footOff(s); }
    if (wv <= 0) return this;
    // where the ankle's pivot goes for the foot pitched pt (+ toes up): on the ground (gq) the foot rocks on its heel
    // (toes up) or the ball of the foot (toes down), which stays where a flat foot's would be; in the air, over p.
    // (The way the foot points: the shin's forward, along the ground.) Blended with the shin's own line by wv. Then
    // how far the ankle is from its limit (≥ 0: it bends that far, the foot stands as asked). — footAt
    const F = this._ft, rigid = an.rotation.x; F.s = s; F.leg = leg; F.knee = knee; F.pole = pole; F.p = p; F.wv = wv; F.ux = up.x; F.uy = up.y; F.uz = up.z;
    F.d = LEG_L - SHIN; F.pitch = o.pitch || 0;
    F.gq = sm(0.2, 0.035, p[1]); // (eased off over a good height, so a foot leaving the ground on its toes swings smoothly away)
    // the ankle as far up as it goes and still the foot not flat: the toes go down by the rest — on the ground the heel
    // comes up onto the ball of the foot. (One step, not solved to the last: in a deep crouch lifting the heel lets the
    // knee bend on, which asks for more lift again, and chasing that makes the heel snap up; one step stays smooth.)
    // (the second pass always made — with no lift when the ankle has room — so nothing changes as it runs out of room)
    const e = this.footAt(0); this.footAt(clamp(e, -1.2, 0));
    if (wv < 1) an.rotation.set(rigid + (an.rotation.x - rigid) * wv, 0, an.rotation.z * wv);
    return this;
  }
  footAt(q) {
    const F = this._ft, pt = F.pitch + q, pz = pt < 0 ? BALL_Z : HEEL_Z, c = Math.cos(pt), sn = Math.sin(pt), d = F.d, gq = F.gq, wv = F.wv, p = F.p;
    const dy = d + gq * (-0.02 + ANKLE_H * c - pz * sn - d), df = gq * (pz - (ANKLE_H * sn + pz * c));
    const f = _B.set(0, 0, 1).applyQuaternion(_q.copy(F.leg.quaternion).multiply(F.knee.quaternion)); f.y = 0; if (f.lengthSq() < 1e-6) f.set(0, 0, 1); f.normalize();
    _s.set(p[0] + wv * (f.x * df) + d * (1 - wv) * F.ux, p[1] + wv * dy + d * (1 - wv) * F.uy, p[2] + wv * (f.z * df) + d * (1 - wv) * F.uz);
    solve2(F.leg, F.knee, _w.copy(F.leg.position), _s, LEG_U, SHIN, F.pole, 1);
    footLevel(this.R, F.s, pt, 1);
    return this.levelAngle(F.s) - pt - ANKLE_MIN;
  }
  // the ankle's turn (rad, about x) that would stand foot s flat, as its shin hangs now
  levelAngle(s) {
    const L = this.limbs[s]; _C.set(0, 1, 0).applyQuaternion(_q.copy(L[1].quaternion).multiply(L[4].quaternion).invert());
    // (round from the middle of the ankle's range, and faded out where up lies along the hinge, as footLevel — and,
    // as footLevel's, as the turn nears half round from that middle, where it wraps from one end to the other)
    const AC = (ANKLE_MIN + ANKLE_MAX) / 2, d = Math.atan2(_C.z, _C.y) - AC, dw = Math.atan2(Math.sin(d), Math.cos(d));
    return (AC + dw) * sm(0.12, 0.4, Math.hypot(_C.y, _C.z)) * sm(PI, PI - 0.5, Math.abs(dw));
  }
  // a foot through the floor (y = 0, the figure's own frame) — on a shin laid near it, or a body laid down by root():
  // pointed (or, failing that, flexed) from where it is only as far as takes its toes and heel out of it
  footOff(s) {
    const an = this.R[NM[s].ankle]; if (!an) return;
    const L = this.limbs[s], leg = L[1], knee = L[4], a0 = an.rotation.x, z0 = an.rotation.z;
    leg.updateMatrix(); knee.updateMatrix();
    _m.multiplyMatrices(leg.matrix, knee.matrix);
    if (this.soleLow(an, a0, z0) >= -0.005) { an.rotation.set(a0, 0, z0); return; }
    // the nearest turn each way — pointed, or flexed — that takes the foot out of the floor (found between scan steps,
    // so it moves smoothly as the leg does), or failing that the one that gets it furthest out; and the two blended
    // by which is the nearer, over a band, so a foot never flips from pointed to flexed between one frame and the next
    this.soleWay(an, a0, z0, ANKLE_POINT, 12); const aP = this._wa, mP = this._wm;
    this.soleWay(an, a0, z0, ANKLE_MIN, 6); const aF = this._wa, mF = this._wm;
    const cP = Math.abs(aP - a0) + 40 * mP, cF = Math.abs(aF - a0) + 40 * mF, B = 1 + Math.min(cP, cF) * sm(0.01, 0, Math.min(mP, mF)), w = sm(-B, B, cF - cP);
    an.rotation.set(aF + (aP - aF) * w, 0, z0);
  }
  // the lowest point of the sole (its edges too: a foot rolled on its side) with the ankle turned a (_m: leg × knee)
  soleLow(an, a, z0) {
    an.rotation.set(a, 0, z0); an.updateMatrix(); _m2.multiplyMatrices(_m, an.matrix); let y = 9;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) y = Math.min(y, _D.set(SOLE_X[j], -ANKLE_H, SOLE_Z[i]).applyMatrix4(_m2).y);
    return y;
  }
  // from a0 towards `to` in n steps: the first turn out of the floor (this._wa, this._wm = 0), or the best (and how far short)
  // (the best is taken from a parabola through the best step and the steps either side: the step that's best changes
  // as the leg moves, and between neighbours the parabola's top moves smoothly where the step itself jumped)
  soleWay(an, a0, z0, to, n) {
    const Y = _SW; let pa = a0, pl = Y[0] = this.soleLow(an, a0, z0), bi = 0, bl = pl;
    for (let i = 1; i <= n; i++) { const a = a0 + (to - a0) * i / n, l = Y[i] = this.soleLow(an, a, z0);
      if (l >= -0.005) { const f = (-0.005 - pl) / Math.max(1e-6, l - pl); this._wa = pa + (a - pa) * clamp(f, 0, 1); this._wm = 0; return; }
      if (l > bl) bl = l, bi = i; pa = a; pl = l; }
    let dl = 0;
    if (bi > 0 && bi < n) { const ym = Y[bi - 1], yp = Y[bi + 1], cv = ym - 2 * bl + yp; if (cv < -1e-9) { dl = clamp(0.5 * (ym - yp) / cv, -0.5, 0.5); bl -= 0.25 * (ym - yp) * dl; } }
    this._wa = a0 + (to - a0) * (bi + dl) / n; this._wm = -0.005 - bl;
  }
  // set a limb's angles directly: upper rotation (z mirrored for the right side) and the elbow / knee bend
  arm(s, rx, ry = 0, rz = 0, bend = -0.1) { const L = this.limbs[s]; L[0].rotation.set(rx, ry, rz * L[2]); L[0].scale.y = 1; L[3].rotation.set(bend, 0, 0); return this; }
  leg(s, rx, ry = 0, rz = 0, bend = 0) { const L = this.limbs[s]; L[1].rotation.set(rx, ry, rz * L[2]); L[1].scale.y = 1; L[4].rotation.set(bend, 0, 0); return this; }
  // the shared walk / run cycle (people.js), so clips built on it match the townsfolk stride for stride
  // (style: a people.js GAIT_STYLES name — sway, swagger, march, paseo, limp, stagger — or the figure's own walk)
  // (the left heel strikes at ph = 3π/2: the Animator's footsteps)
  // (as locomote(): the planted foot carried back by the ground covered since it came down, so a change of speed
  // mid-step doesn't slide it — people.js footAt — a clip's own walk, on its fixed speed, posed exactly as ever)
  walk(ph, v, run = false, style = undefined) {
    const io = this._gio; io.integ = this.clip === LOCOMOTE;
    poseGait(this.R, ph, v, run, false, style === undefined ? this.g.userData.gait : style, io); this.R.torso.updateMatrix(); this.gph = ph; this.gL = 1.5 * PI; this.plant = io; return this;
  }
  // a stepping cycle with the feet as targets (sneaks, limps, marches, dance steps): ph advances 2π per stride pair.
  // o: stride (half-length, m), lift, width, y (body height), strideL/R, liftL/R, zL/zR (offsets), arms (swing).
  // Each foot is planted for half the cycle, sliding back under the body at an even speed (so a figure moved along at
  // that speed keeps it still on the ground), then lifted and carried forward. In a clip with root motion (its `move`,
  // m/s) the stride is the one that speed asks for — o.k: how many cycles the clip runs through (2: ph = u·2·TAU);
  // { plant: false } keeps o.stride whatever the clip's speed.
  steps(ph, o = NO, b = NO) {
    const HX = this.HX, c0 = this.clip, lift = o.lift ?? 0.1, w = o.width ?? 0;
    const st = c0 && c0.move && o.plant !== false ? Math.abs(c0.move) * c0.dur / (o.k ?? 2) / 4 : o.stride ?? 0.22;
    const s = Math.sin(ph), c = Math.cos(ph);
    // (the left foot strikes at ph = π/2, furthest forward, as the old sine had it; the right half a cycle on)
    const pL = ((ph / TAU - 0.25) % 1 + 1) % 1, pR = (pL + 0.5) % 1;
    const sL = o.strideL ?? st, sR = o.strideR ?? st;
    const zL = sL * stepZ(pL) + (o.zL || 0), zR = sR * stepZ(pR) + (o.zR || 0);
    const lL = (o.liftL ?? lift) * stepLift(pL), lR = (o.liftR ?? lift) * stepLift(pR);
    // the foot rolls heel → flat → toes through the stance and leaves on its toes, flattening through the swing and
    // reaching with the toes up for the next strike (o.roll scales it: 0 for a flat-footed shuffle)
    const roll = (o.roll ?? 1) * Math.min(1, st / 0.2);
    // the body no higher than both legs reach (each from where its foot is, lifted or not): one smooth curve, where
    // following only the planted foot made the hips drop a step's worth the instant the feet changed over
    // (to the ankle's pivot, over a flat foot, for a figure with ankles)
    const LA = this.R.ankleL ? LEG_U + SHIN : LEG, up = this.R.ankleL ? LEG_L - SHIN : 0;
    const ra = stepReach(LA, up, zL, lL), rb = stepReach(LA, up, zR, lR), y = Math.min(o.y ?? 0.9, (ra + rb - Math.sqrt((ra - rb) * (ra - rb) + 0.0009)) / 2); // (a soft minimum)
    const B = _BO; B.x = b.x || 0; B.y = y + (b.dy || 0); B.z = b.z || 0; B.rx = b.rx || 0; B.ry = b.ry || 0; B.rz = b.rz || 0; B.hips = b.hips ?? 0.35; B.feet = b.feet ?? 0; B.fz = b.fz || 0;
    this.body(B);
    _FO.pole = undefined; _FO.pitch = stepPitch(roll, pL); this.foot('L', set3(_a3, HX + w + (o.xL || 0), 0.02 + lL, zL), _FO);
    _FO.pitch = stepPitch(roll, pR); this.foot('R', set3(_b3, -HX - w + (o.xR || 0), 0.02 + lR, zR), _FO);
    const amp = o.arms ?? 0.25;
    if (amp) { this.arm('L', amp * s, 0, 0.07, -0.15 - 0.25 * Math.max(0, -s)); this.arm('R', -amp * s, 0, 0.07, -0.15 - 0.25 * Math.max(0, s)); }
    this.gph = ph; this.gL = PI / 2;
    const io = this._sio, A = io.L, Bf = io.R;
    A.stance = pL < 0.5; A.x = HX + w + (o.xL || 0); A.zp = zL; A.sw = pL < 0.5 ? -1 : 2 * pL - 1; A.z1 = sL + (o.zL || 0);
    Bf.stance = pR < 0.5; Bf.x = -HX - w + (o.xR || 0); Bf.zp = zR; Bf.sw = pR < 0.5 ? -1 : 2 * pR - 1; Bf.z1 = sR + (o.zR || 0);
    this.plant = io;
    return { s, c, y };
  }
  // where a torso-frame point is in the person's frame (a fresh array: toBodyInto puts it in one of yours)
  toBody(p) { return this.toBodyInto(p, [0, 0, 0]); }
  toBodyInto(p, out) { _p.set(p[0], p[1], p[2]).applyMatrix4(this.R.torso.matrix); return set3(out, _p.x, _p.y, _p.z); }
  // move the whole body (after posing): x, y, z, rx, ry, rz; pivot [x,y,z] to turn about (default the feet)
  root(o) { this.rootT = o; return this; }

  // ---- props
  // A clip's props as a set — what is held where, and the hands' shapes for them — built once per clip (the Animator
  // keeps them) and swapped in to pose that clip (useSet), so a clip fading out keeps its own props, posed as it poses
  // them, while the one fading in has its own. The props themselves are made once per id (this.cache) and shared: a
  // prop both clips hold is one prop, not two.
  propSet(specs, sets = true, hands = null) {
    const S = { active: [], byId: new Map(), free: new Set(), hd: null, mirror: false };
    for (let sp of specs) {
      if (typeof sp === 'string') sp = { id: sp };
      const kind = propKind(sp.id); if (!kind) continue;
      if ((kind === 'set' || kind === 'extra') && !sets && !sp.always) continue;
      let c = this.cache.get(sp.id);
      if (!c) {
        const obj = buildProp(sp.id, this.mat); if (!obj) continue;
        const socket = new THREE.Group(), base = new THREE.Group(), holder = new THREE.Group();
        socket.add(base); base.add(holder); holder.add(obj); this.g.add(socket); socket.visible = false;
        socket.name = 'prop:' + sp.id; c = { socket, base, holder, obj }; this.cache.set(sp.id, c);
      }
      const mode = sp.hand ? 'hand' : sp.torso ? 'torso' : sp.at ? 'at' : kind === 'hand' ? 'hand' : kind === 'torso' ? 'torso' : 'at';
      const a = { ...c, id: sp.id, mode, side: sp.hand || 'R', to: sp.to, off: sp.off || (mode === 'torso' && Array.isArray(sp.torso) ? sp.torso : mode === 'at' ? sp.at || [0, 0, 0] : [0, 0, 0]), rot: sp.rot || [0, 0, 0], scale: sp.scale || 1, up: sp.up, thumbs: sp.thumbs, free2: !!sp.loose, follow: c.obj.userData.follow || null, pull: 0, baseQ: new THREE.Quaternion(), objQ: new THREE.Quaternion(), objP: new THREE.Vector3() };
      a.baseQ.setFromEuler(_eX.set(mode === 'hand' && !sp.to ? PI / 2 : 0, 0, 0));
      if (sp.grip) a.baseQ.multiply(_q2.setFromEuler(_eX.set(sp.grip[0], sp.grip[1], sp.grip[2])));
      // held things sit in the closed fingers (animprops.js HOLD): the prop's contact point at the hand's grip
      a.hold = mode === 'hand' ? holdOf(sp.id) : null; a.kind = kind;
      S.active.push(a); S.byId.set(sp.id, a);
    }
    const hd = S.hd = { L: { pose: 'open', flex: 0.12, dev: 0 }, R: { pose: 'open', flex: 0.12, dev: 0 } };
    for (const a of S.active) {
      if (a.mode !== 'hand') continue;
      // a flash or a flame rides with whatever else is in that hand, so it stays on the muzzle / the wick
      const h = a.hold || (a.kind === 'fx' ? (S.active.find((b) => b !== a && b.mode === 'hand' && b.side === a.side && b.hold) || {}).hold : null);
      const at = h ? h.at : [0, 0, 0], turn = h && h.turn ? (typeof h.turn === 'function' ? h.turn(a.side === 'L' ? 1 : -1) : h.turn) : [0, 0, 0];
      a.objQ.setFromEuler(_eX.set(turn[0], turn[1], turn[2]));
      a.objP.set(-at[0], -at[1], -at[2]).applyQuaternion(a.objQ);
      if (a.hold) { hd[a.side] = { pose: a.hold.pose, flex: 0, dev: 0 }; if (a.to) hd[a.to] = { pose: a.hold.pose, flex: 0, dev: 0 }; }
    }
    if (hands) for (const s of SIDES) { const c = hands[s]; if (c) hd[s] = typeof c === 'string' || !('pose' in c) ? { pose: c, flex: hd[s].flex, dev: 0 } : { ...hd[s], ...c }; }
    return S;
  }
  useSet(S) { this.set = S; this.active = S.active; this.byId = S.byId; this.free = S.free; this.handDef = S.hd; return this; }
  applyHold(a) { a.base.quaternion.copy(a.baseQ); a.obj.quaternion.copy(a.objQ); a.obj.position.copy(a.objP); }
  // hold these props (and put away the ones held before): for a Poser posed by hand (armpose's weapons)
  use(specs, sets = true) {
    const S = this.propSet(specs, sets, this.clipHands);
    for (const a of this.active) if (!S.byId.has(a.id)) a.socket.visible = false;
    this.useSet(S);
    for (const a of S.active) { this.applyHold(a); a.socket.position.set(0, 0, 0); a.socket.quaternion.identity(); a.socket.scale.set(1, 1, 1); a.socket.visible = true; }
  }
  P(id) { return this.byId.get(id); }
  show(id, on = true) { const a = this.byId.get(id); if (a) a.obj.visible = on; return this; }
  off(id, p) { const a = this.byId.get(id); if (a) a.holder.position.set(p[0], p[1], p[2]); return this; }
  rot(id, r) { const a = this.byId.get(id); if (a) a.holder.rotation.set(r[0], r[1], r[2]); return this; }
  size(id, s) { const a = this.byId.get(id); if (a) a.holder.scale.setScalar(s); return this; }
  // how far a prop's moving part is drawn to the hand (0..1): a bowstring to the fingers (the prop's userData.follow reads it)
  pull(id, k) { const a = this.byId.get(id); if (a) a.pull = k; return this; }
  // take a prop out of the hand for this frame and put it at p (person frame): thrown bottles, dealt cards, dice
  place(id, p, r = ZERO3) { const a = this.byId.get(id); if (!a) return this; this.free.add(id); a.socket.position.set(p[0], p[1], p[2]); a.socket.quaternion.setFromEuler(_e.set(r[0], r[1], r[2])); a.socket.scale.set(1, 1, 1); return this; }
  // a puff of smoke drifting up from p (torso frame with t = true): k runs 0..1 through one exhalation
  smoke(id, p, k, o = NO) {
    const a = this.byId.get(id); if (!a) return this;
    this.place(id, o.t ? this.toBodyInto(p, _sm3) : p);
    const ch = a.obj.children;
    for (let i = 0; i < ch.length; i++) {
      const me = ch[i], f = (k - i * 0.09) / 0.62, on = f > 0 && f < 1 && (o.on ?? true);
      me.visible = on; if (!on) continue;
      me.position.set(Math.sin(i * 2.1 + f * 3) * 0.06 + (o.dx || 0) * f, f * (o.rise ?? 0.22), 0.04 + f * (o.fwd ?? 0.3) + i * 0.015);
      me.scale.setScalar((0.5 + f * 2.2) * (1 - f * f * 0.7) * (o.size ?? 1));
    }
    return this;
  }
  // a muzzle flash: on for a frame or two, a random roll so successive shots differ
  flash(id, on, seed = 0) { const a = this.byId.get(id); if (!a) return this; a.obj.visible = on; if (on) { a.holder.rotation.z = seed * 2.3; a.holder.scale.setScalar(0.8 + 0.5 * Math.abs(Math.sin(seed * 7.1))); } return this; }

  // apply the root move and put the props where the hands, torso and floor now are
  finish() {
    const R = this.R;
    if (this.hands) this.alignHands();
    if (this.reaches.length) this.solveReaches();
    if (this.grips.length) this.solveGrips();
    if (this.rootT) {
      // (stripRoot: the travel and the turn left to the game, which moves the figure by the Animator's rootDelta)
      const o = this.rootT, pv = o.pivot || ZERO3, k = this.stripRoot ? 0 : 1;
      _m.makeTranslation((o.x || 0) * k + pv[0], (o.y || 0) + pv[1], (o.z || 0) * k + pv[2]);
      _m.multiply(_m2.makeRotationFromEuler(_e.set(o.rx || 0, (o.ry || 0) * k, o.rz || 0, o.order || 'YXZ')));
      _m.multiply(_m2.makeTranslation(-pv[0], -pv[1], -pv[2]));
      for (let i = 0; i < 5; i++) { const p = R[ROOT_PARTS[i]]; p.updateMatrix(); _m2.multiplyMatrices(_m, p.matrix); _m2.decompose(p.position, p.quaternion, p.scale); }
      R.torso.updateMatrix();
      if (R.ankleL) { this.footOff('L'); this.footOff('R'); } // (a body laid down or turned over: its feet kept out of the floor)
    }
    if (this.mirror) this.mirrorPose();
    if (!this.deferProps) this.updateProps();
  }
  // Mirroring, for any clip (Animator.play(id, { mirror: true })): the finished pose seen in a mirror down the
  // figure's middle — every turn and place reflected (x → −x) and the left and right limbs swapped, so the targets,
  // the elbows' and knees' ways, the hands' turns and shapes, the torso's lean and twist, root() and the props all
  // come out the other way round without a clip knowing. Props in the hand go to the other hand and are themselves
  // mirrored (a negative scale on their socket); ones put down (place) are reflected where they lie.
  mirrorPose() {
    const R = this.R, T = R.torso;
    T.position.x = -T.position.x; mirrorQ(T.quaternion); T.updateMatrix();
    for (let i = 0; i < MIRROR.length; i++) {
      const M = MIRROR[i], A = R[M[0]], B = R[M[1]]; if (!A || !B) continue;
      _mq.copy(A.quaternion); A.quaternion.copy(B.quaternion); mirrorQ(A.quaternion); B.quaternion.copy(_mq); mirrorQ(B.quaternion);
      if (M[2]) { _mv.copy(A.position); A.position.set(-B.position.x, B.position.y, B.position.z); B.position.set(-_mv.x, _mv.y, _mv.z); }
      _mv.copy(A.scale); A.scale.copy(B.scale); B.scale.copy(_mv);
    }
    if (this.hands) { const a = R.handL.userData.mesh, b = R.handR.userData.mesh, ia = a && a.morphTargetInfluences, ib = b && b.morphTargetInfluences;
      if (ia && ib) for (let j = 0, n = Math.min(ia.length, ib.length); j < n; j++) { const x = ia[j]; ia[j] = ib[j]; ib[j] = x; } }
    for (const a of this.active) if (this.free.has(a.id)) { const s = a.socket; s.position.x = -s.position.x; mirrorQ(s.quaternion); s.scale.set(-1, 1, 1); }
  }
  // where a hand is (its centre) and how it's turned, in the person's frame
  handAt(side, pos, quat) {
    const L = this.limbs[side], arm = L[0], el = L[3], h = this.R[NM[side].hand];
    arm.updateMatrix(); el.updateMatrix(); _m2.multiplyMatrices(arm.matrix, el.matrix);
    if (!h) { pos.set(0, -ARM_L, 0).applyMatrix4(_m2); quat.copy(arm.quaternion).multiply(el.quaternion); return; }
    // where the fingers close, for the shape the hand has now, and the hand's own turn at the wrist
    h.updateMatrix(); _m2.multiply(h.matrix);
    gripPoint(this.R, side, pos).applyMatrix4(_m2); quat.copy(arm.quaternion).multiply(el.quaternion).multiply(h.quaternion);
  }
  // the hand's frame without its wrist bend (the forearm's), in the person's frame
  forearmQ(side, q) { const L = this.limbs[side]; return q.copy(L[0].quaternion).multiply(L[3].quaternion); }
  // turn a hand at the wrist so its local axis `ax` points along `dir` (person frame): the least turn that does it
  turnHand(side, ax, dir, sign = 0) {
    const h = this.R[NM[side].hand]; this.forearmQ(side, _q);
    const cur = _A.copy(ax).applyQuaternion(_q2.copy(_q).multiply(h.quaternion)), t = _B.copy(dir).normalize();
    if (sign === 0 && cur.dot(t) < 0) t.negate(); else if (sign < 0) t.negate();
    _q3.setFromUnitVectors(cur, t).multiply(_q2);                      // the hand's new turn, person frame
    this.setHandQ(side, _q3);
  }
  // give the hand the turn q (person frame): the roll about the forearm goes into the forearm (the elbow joint's
  // twist), what's left bends the wrist, no further than a wrist will go. A forearm only rolls so far (palm up,
  // supinated, ~90°; palm down, pronated, ~85° from the thumb-up neutral the hinge gives it): past that the roll
  // comes from the shoulder, the whole arm turning about the line from the shoulder to the wrist, so the hand stays
  // where it is and the elbow swings round (in for palms up, out for palms down) as a real one does. (Not at lod ≥ 1:
  // the forearm takes what it can and the wrist the rest.)
  setHandQ(side, q) {
    const h = this.R[NM[side].hand], L = this.limbs[side], arm = L[0], k = L[2], el = L[3];
    let rel, tw;
    for (let it = 0; ; it++) {
      this.forearmQ(side, _q); rel = _q4.copy(_q).invert().multiply(q);           // the turn, in the forearm's frame
      tw = _q5.set(0, rel.y, 0, rel.w); if (tw.lengthSq() < 1e-9) tw.identity(); else tw.normalize();
      if (tw.w < 0) tw.set(0, -tw.y, 0, -tw.w);
      // the forearm's whole roll: what the elbow already has (solve2's tw, an earlier aim) and this
      _C.set(0, -1, 0).applyQuaternion(el.quaternion); _q7.setFromAxisAngle(_D.set(1, 0, 0), -Math.atan2(-_C.z, -_C.y)).multiply(el.quaternion);
      const r0 = 2 * Math.atan2(_q7.y, _q7.w), phi = r0 + 2 * Math.atan2(tw.y, tw.w), lo = k > 0 ? -PRONATE : -SUPINATE, hi = k > 0 ? SUPINATE : PRONATE;
      // (a roll of half a turn could as well go either way: towards there the upper arm's share eases out, so the
      // elbow doesn't swing from one side of the arm to the other as the answer flips round)
      const wp = wrapA(phi), ex0 = (wp - clamp(wp, lo, hi)) * sm(PI - 0.05, PI - 0.7, Math.abs(wp));
      const ex = Math.sign(ex0) * Math.max(0, Math.abs(ex0) - 0.03);              // (a soft dead zone: no step where it starts)
      if (it === 3 || ex === 0 || this.lod > 0 || this._onHandle) break; // (nor for a hand on a handle — gripAt: the elbow stays where the reach put it, and the forearm takes the roll)
      arm.updateMatrix(); el.updateMatrix(); _A.set(0, 0, 0).applyMatrix4(h.matrix).applyMatrix4(el.matrix).applyMatrix4(arm.matrix); // the wrist
      const ax = _B.subVectors(_A, arm.position); if (ax.lengthSq() < 1e-6) break; ax.normalize();
      const along = _C.set(0, 1, 0).applyQuaternion(_q).dot(ax);                  // how much of a turn about that line rolls the forearm
      const fa = sm(0.12, 0.32, Math.abs(along)); if (fa <= 0) break;      // (fading out, not cut off, as the line lines up with the forearm)
      // (no further than keeps the elbow out of the body)
      let b = clamp(ex * along, -1.4, 1.4) * fa;
      if (this.bulk) {
        const T = this.R.torso; T.updateMatrix(); _bi.copy(T.matrix).invert();
        if (this.elbowIn(arm, el, ax, b)) { let lo2 = 0, hi2 = 1; for (let n = 0; n < 10; n++) { const m = (lo2 + hi2) / 2; if (this.elbowIn(arm, el, ax, b * m)) hi2 = m; else lo2 = m; } b *= lo2; if (Math.abs(b) < 1e-4) break; }
      }
      arm.quaternion.premultiply(_q6.setFromAxisAngle(ax, b));
    }
    const sw = _q6.copy(rel).multiply(_q7.copy(tw).invert());                    // rel = swing · twist
    const ang = 2 * Math.acos(clamp(Math.abs(sw.w), 0, 1)), MAXW = 1.35;
    if (ang > MAXW) sw.slerp(_q7.identity(), 1 - MAXW / ang);
    el.quaternion.multiply(tw);
    h.quaternion.copy(_q7.copy(tw).invert()).multiply(sw).multiply(tw);
  }
  // is the elbow in the body with the whole arm turned a about ax (_bi: the torso's inverse)
  elbowIn(arm, el, ax, a) { _q7.setFromAxisAngle(ax, a).multiply(arm.quaternion); _bt.copy(el.position).applyQuaternion(_q7).add(arm.position).applyMatrix4(_bi); return bulkDepth(this.bulk, _bt, ELBOW_R) > 0; }
  // fingers along f and the palm towards p (either may be null), person frame
  orientHand(side, f, p) {
    const k = side === 'L' ? 1 : -1, n = Math.hypot(1, 0.12);
    this.forearmQ(side, _q); _q2.copy(_q).multiply(this.R[NM[side].hand].quaternion);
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
  // fixed number would), plus off (metres, torso frame). A fresh array; faceInto puts it in one of yours.
  face(name, off = null) { return this.faceInto(name, off, [0, 0, 0]); }
  faceInto(name, off, out) {
    const F = this.g.userData.face, root = this.g.userData.head || (F && F.root), P = F && F.pts && F.pts[name];
    if (P && root) set3(out, root.position.x + P[0] * root.scale.x, root.position.y + P[1] * root.scale.y, root.position.z + P[2] * root.scale.z);
    else { const Q = FACE0[name]; set3(out, Q[0], Q[1], Q[2]); }
    if (off) { out[0] += off[0]; out[1] += off[1]; out[2] += off[2]; }
    return out;
  }
  // bring something in hand s to p (torso frame: a face point, A.face) by k (0 where the hand would be, `from`, 1 there):
  // the arm is solved so that the thing's own contact point lands on p — o.prop: the prop in that hand, o.at: the
  // point on it (its own frame: the cigar's mouth end, the glass's rim, the receiver's earpiece); no prop: o.at in the
  // hand's frame from its grip point (fingertips to the lips: [0, -0.07, 0]). from: person frame (o.fromT: torso
  // frame). The rest of o is the hand's (tw, pole, pose); turn the hand with orient / aim as usual (they're kept to)
  // p can also be a point on another prop ({ prop, at, off }: a lighter's flame under the cigar's far end), found once
  // that prop's own hand is placed (reach for it first)
  reach(s, p, k, o = NO) {
    const dyn = Array.isArray(p) ? null : p, n = this.reaches.length;
    const r = this._reachPool[n] || (this._reachPool[n] = { s: 'L', p: [0, 0, 0], from: [0, 0, 0], k: 0, o: NO, dyn: null });
    this.toBodyInto(dyn ? this.faceInto('lips', LIPS_GUESS, r.p) : p, r.p); // (a dynamic one's first guess, till it's solved)
    if (o.from) { if (o.fromT) this.toBodyInto(o.from, r.from); else set3(r.from, o.from[0], o.from[1], o.from[2]); } else set3(r.from, r.p[0], r.p[1], r.p[2]);
    this.handX(s, k <= 0.001 ? r.from : lerp3(r.from, r.p, k, _ra3), o, true);
    if (k > 0.001) { r.s = s; r.k = Math.min(1, k); r.o = o; r.dyn = dyn; this.reaches.push(r); }
    return this;
  }
  // where a reach's contact point is now (person frame), into out
  contactAt(r, out) { return this.contactPt(r.s, r.o.prop, r.o.at, out); }
  contactPt(s, prop, at, out) {
    const a = prop ? this.byId.get(prop) : null; at = at || ZERO3;
    if (typeof at === 'string') return this.handPoint(s, at, out);
    this.handAt(a ? a.side : s, _rp, _rq);
    if (!a) return out.set(at[0], at[1], at[2]).applyQuaternion(_rq).add(_rp);
    a.base.updateMatrix(); a.holder.updateMatrix(); a.obj.updateMatrix();
    _rm.compose(_rp, _rq, _r1).multiply(a.base.matrix).multiply(a.holder.matrix).multiply(a.obj.matrix);
    return out.set(at[0], at[1], at[2]).applyMatrix4(_rm);
  }
  // a point on hand s, person frame: 'tips' (the fingertips, the hand open), 'palm' (the middle of the palm's face),
  // 'back' (the back of the hand), 'grip' (where the fingers close)
  handPoint(s, which, out) {
    const h = this.R[NM[s].hand], m = h && h.userData.mesh;
    if (!m || which === 'grip') { this.handAt(s, out, _rq); return out; }
    const L = this.limbs[s], arm = L[0], k = L[2], el = L[3]; arm.updateMatrix(); el.updateMatrix(); h.updateMatrix();
    _rm.multiplyMatrices(arm.matrix, el.matrix).multiply(h.matrix);
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const c = m.geometry.boundingSphere.center; // (half-way down the open hand, from the wrist)
    if (which === 'tips') out.set(c.x * 2, c.y * 2, c.z * 2);
    else out.set(c.x + (which === 'palm' ? -k : k) * 0.016, c.y, c.z); // (the palm faces the body as the arm hangs: −x on the left)
    return out.applyMatrix4(_rm);
  }
  // ------------------------------------------------------------ a second hand on what the other one holds
  // A.hand puts the *middle* of a hand at a point; what holds a thing is the hand's grip — where its fingers close,
  // a few centimetres off the middle and to a different side on each hand — and a held thing lies through the grip of
  // the hand that has it, turned as that hand's wrist could manage. So a second hand sent to "the first hand's target
  // plus so far along the line" closes on air beside the handle. These put the grip itself on the handle as it lies.
  //
  // gripAt: hand s's grip on p (person frame), the fist turned so the handle it closes on runs along d (sign 1: the
  // thumb's end towards d; -1 away; 0 whichever is nearer). o: the hand's (pole, pose, tw). Returns how far short it
  // fell (m): 0 unless the arm can't get there. ref (a Vector3, person frame): the knuckles' way of another hand on
  // the same handle, to lie alongside.
  gripAt(s, p, d = null, o = NO, sign = 1, ref = null) {
    const k = s === 'L' ? 1 : -1, N = this.lod > 0 ? 2 : 4, h = this.R[NM[s].hand], H = this._hl[s], A0 = this.limbs[s][0].position; let cx = 0, cy = 0, cz = 0, e = 0; const sg = sign;
    this._onHandle = true;
    for (let i = 0; i < N; i++) { // (a fixed count, run right through: stopped early, the answer steps as the count changes)
      this.handX(s, set3(_ga3, p[0] + cx, p[1] + cy, p[2] + cz), o, true);
      if (d && h && i > 0) this.setHandQ(s, _gQ); // (the turn settled on the first pass, kept: found afresh each pass, it and the reach chase each other)
      else if (d && h) {
        // the fist's turn: the least that lays the handle along d, from the wrist as the clip left it (as A.aim's is:
        // the least roll of the forearm, so the least call on the shoulder to make up what a forearm can't) — settled on
        // this first pass, where the hand's middle is at the mark, and held to: found afresh as the reach is
        // corrected, the turn and the reach chase each other round the handle
        if (H.ok) h.quaternion.copy(H.q);
        this.turnHand(s, _D.set(0.12 * k, 0, 1).normalize(), _gd.set(d[0], d[1], d[2]), sg);
        this.forearmQ(s, _gQ).multiply(h.quaternion);
      }
      this.handAt(s, _gp, _gq);
      const ex = p[0] - _gp.x, ey = p[1] - _gp.y, ez = p[2] - _gp.z; e = Math.hypot(ex, ey, ez);
      cx += ex; cy += ey; cz += ez;
      const cl = Math.hypot(cx, cy, cz); if (cl > 0.16) { cx *= 0.16 / cl; cy *= 0.16 / cl; cz *= 0.16 / cl; } // (out of reach: no further than a grip's offset can ever need)
    }
    this._onHandle = false; set3(this._ge, p[0] - _gp.x, p[1] - _gp.y, p[2] - _gp.z); set3(this._gc, _ga3[0], _ga3[1], _ga3[2]);
    return e;
  }
  // t kept within lo..hi, each limit come up against softly (W wide): a hand sliding along a shaft that met its stop
  // dead would jolt
  slideClamp(t, lo = -Infinity, hi = Infinity) {
    const W = 0.04; if (lo > hi) return 0.5 * (lo + hi);
    if (lo > -Infinity) t = Math.max(lo, 0.5 * (t + lo + Math.sqrt((t - lo) * (t - lo) + W * W)) - 0.5 * W * Math.exp(-Math.max(0, t - lo) / W));
    if (hi < Infinity) t = Math.min(hi, 0.5 * (t + hi - Math.sqrt((t - hi) * (t - hi) + W * W)) + 0.5 * W * Math.exp(-Math.max(0, hi - t) / W));
    return t;
  }
  // a prop's own frame in the person's, as it lies in the hand that holds it right now (into out, a Matrix4)
  heldFrame(a, out) {
    this.handAt(a.side, _rp, _rq); a.base.updateMatrix(); a.holder.updateMatrix(); a.obj.updateMatrix();
    return out.compose(_rp, _rq, _r1).multiply(a.base.matrix).multiply(a.holder.matrix).multiply(a.obj.matrix);
  }
  // …and as its socket has it (after updateProps, or laid along a line by whoever poses it: armpose's blows)
  laidFrame(a, out) { a.socket.updateMatrix(); a.base.updateMatrix(); a.holder.updateMatrix(); a.obj.updateMatrix(); return out.copy(a.socket.matrix).multiply(a.base.matrix).multiply(a.holder.matrix).multiply(a.obj.matrix); }
  // hand s's grip on a handle: the line through O (person frame) along the unit d, t metres along it. o: the hand's
  // (pole, pose), and sign (the thumb's way: 1 along d, the default), slide (false: t exactly, reach or no — a hilt;
  // 'free': always abreast of where the hand got to — a shaft that runs through the fist), lo / hi
  // (how far the hand may slide, metres along from O), off ([x, y, z] added, person frame: a palm under a stock rather
  // than round it). Returns how far short it fell.
  gripLine(s, O, d, t, o = NO, ref = null) {
    const f = o.off, lo = o.lo ?? -Infinity, hi = o.hi ?? Infinity, dd = o.turn === false ? null : d, sg = o.sign ?? 1;
    t = this.slideClamp(t, lo, hi);
    set3(_gt3, O[0] + d[0] * t + (f ? f[0] : 0), O[1] + d[1] * t + (f ? f[1] : 0), O[2] + d[2] * t + (f ? f[2] : 0));
    // sliding: the hand is sent to its mark as any hand is, and closes on the handle abreast of where it got to. (An
    // arm's reach runs out smoothly; worked out instead as the stretch of the line the arm can reach, the answer whips
    // along the handle wherever the line only grazes that reach — and a spear held out to one side grazes it all the time.)
    if (o.slide !== false) {
      const k = s === 'L' ? 1 : -1, h = this.R[NM[s].hand], H = this._hl[s];
      // (…its mark brought in to where the arm still has a little bend: the handle may lie a hand's breadth further
      // out than the hand's middle, and at full stretch an elbow has no way to point)
      const A0 = this.limbs[s][0].position, RM = (ARM_U + ARM_L) * 0.86; let tx = _gt3[0] - A0.x, ty = _gt3[1] - A0.y, tz = _gt3[2] - A0.z; const tl = Math.hypot(tx, ty, tz);
      if (tl > RM) { const a = (ARM_U + ARM_L) * 0.045, q = (RM + a * (1 - Math.exp(-(tl - RM) / a))) / tl; tx *= q; ty *= q; tz *= q; }
      this._onHandle = true; this.handX(s, set3(_ga3, A0.x + tx, A0.y + ty, A0.z + tz), o, true);
      if (dd && h) { if (H.ok) h.quaternion.copy(H.q); this.turnHand(s, _D.set(0.12 * k, 0, 1).normalize(), _gd.set(d[0], d[1], d[2]), sg); }
      this.handAt(s, _gp, _gq); this._onHandle = false;
      t = this.slideClamp(t + ((_gp.x - _gt3[0]) * d[0] + (_gp.y - _gt3[1]) * d[1] + (_gp.z - _gt3[2]) * d[2]) * (o.slide === 'free' ? 1 : sm(0, 0.04, Math.max(0, tl - RM))), lo, hi); // (within easy reach: where it was asked, to the millimetre)
      set3(_gt3, O[0] + d[0] * t + (f ? f[0] : 0), O[1] + d[1] * t + (f ? f[1] : 0), O[2] + d[2] * t + (f ? f[2] : 0));
    }
    return this.gripAt(s, _gt3, dd, o, sg, ref);
  }
  // hand s closes on prop id — the one the other hand holds — z metres along it from where that hand has it (the
  // prop's +z: towards its business end; − towards the butt): a second hand on a hilt, a haft, a shaft. Solved in
  // finish, once the holding hand has its turn, so the fist lands on the handle as it really lies. o: as gripLine
  // (lo / hi from the holding hand too). w (0..1) eases it in from wherever the clip put the hand (A.hand, first).
  // id null: whatever the other hand holds. The hand closes as the holding hand's has (o.pose for another shape).
  grip2(s, id, z, o = NO, w = 1) {
    if (w <= 0.001) return this;
    const n = this.grips.length, g = this._gripPool[n] || (this._gripPool[n] = { s: 'L', id: '', z: 0, o: NO, w: 1 });
    g.s = s; g.id = id; g.z = z; g.o = o; g.w = Math.min(1, w); this.grips.push(g); return this;
  }
  // After gripAt / gripLine for hand s: how far the *handle* would have to come for that hand to have it properly, into
  // this.give (person frame), and its length — nothing while the hand is on it with room to spare. Two things ask for
  // it: the hand fell short (out of reach, and nowhere left to slide), and the hand is in so close under its own
  // shoulder that the arm is folded shut (no good way for the elbow to turn: it flips round the arm from one frame to
  // the next). Both hands on one thing is the thing to keep: the hand that has it brings it over (solveGrips; armpose).
  giveOf(s) {
    this._gv = 0;
    const S = this.limbs[s][0].position, c = this._gc, e = this._ge, G = this.give;
    let x = c[0] - S.x, y = c[1] - S.y, z = c[2] - S.z; const dist = Math.hypot(x, y, z) || 1e-6, n = Math.max(0, 0.275 - dist), push = n * n / (n + 0.02) * 1.15 / dist;
    x = x * push - e[0]; y = y * push - e[1]; z = z * push - e[2];
    const l = Math.hypot(x, y, z), k = l > 0.14 ? 0.14 / l : 1;
    set3(G, x * k, y * k, z * k); return this._gv = l * k;
  }
  // the middle of hand s as the arm has it (the end of the reach: what A.hand's mark is for), person frame
  handMid(s, out) { const L = this.limbs[s], arm = L[0], el = L[3]; arm.updateMatrix(); el.updateMatrix(); return out.set(0, -ARM_L, 0).applyMatrix4(_m2.multiplyMatrices(arm.matrix, el.matrix)); }
  // where to send the holding hand hs so that the handle comes over by this.give (after giveOf): from its own mark
  // (x, y, z) — or, where that mark was beyond its own reach, from the end of that reach: a mark 10 cm past the reach
  // brought 6 cm nearer moves the hand not at all. (Eased from the one to the other as the give grows from nothing,
  // so there is no step where it starts.) Into out ([x, y, z]).
  giveTo(hs, x, y, z, out, w = 1) {
    const G = this.give, S = this.limbs[hs][0].position, dx = x - S.x, dy = y - S.y, dz = z - S.z, d = Math.hypot(dx, dy, dz), RM = (ARM_U + ARM_L) * 0.985;
    const k = d > RM ? (1 - RM / d) * sm(0, 0.02, this._gv) : 0;
    return set3(out, x + G[0] * w - dx * k, y + G[1] * w - dy * k, z + G[2] * w - dz * k);
  }
  solveGrips() {
    for (const g of this.grips) {
      let a = g.id ? this.byId.get(g.id) : null;
      if (!g.id) for (const b of this.active) if (b.mode === 'hand' && b.hold && b.side !== g.s && !b.to && b.kind !== 'fx') { a = b; break; } // (no id: whatever the other hand holds)
      if (!a || a.mode !== 'hand' || a.side === g.s || this.free.has(a.id)) continue;
      const L = this.limbs[g.s], arm = L[0], el = L[3], h = this.R[NM[g.s].hand], w = g.w, hh = this.R[NM[a.side].hand];
      if (!g.o.pose && a.hold) this.shape(g.s, a.hold.pose, w); // (closed round it, as the hand that has it is)
      if (w < 1) { _W1[0].copy(arm.quaternion); _W1[1].copy(el.quaternion); if (h) _W1[2].copy(h.quaternion); } // (not _W0: alignHands' own, and it runs below)
      // the handle's ends (the prop's own, half a fist in from each), from where the holding hand has it
      const E = haftEnds(a.obj);
      for (let pass = 0; pass < 2; pass++) {
        // (where along it the holding hand is: its grip, in the prop's own frame — a clip may slide or turn the thing in the fist: off, rot)
        this.heldFrame(a, _gm); this.handAt(a.side, _gp, _gq); const zh = _gp.applyMatrix4(_gm2.copy(_gm).invert()).z;
        const lo = Math.max(g.o.lo ?? -Infinity, E[0] + 0.04 - zh), hi = Math.min(g.o.hi ?? Infinity, E[1] - 0.04 - zh);
        _go.set(0, 0, zh).applyMatrix4(_gm); _gx.set(0, 0, 1).transformDirection(_gm);
        if (hh) { this.forearmQ(a.side, _gq); _gR.set(0, -1, 0).applyQuaternion(_gq.multiply(hh.quaternion)); }
        _GO.lo = lo; _GO.hi = Math.max(lo, hi); _GO.pole = g.o.pole; _GO.pose = g.o.pose; _GO.sign = g.o.sign; _GO.slide = g.o.slide; _GO.off = g.o.off; _GO.turn = g.o.turn; _GO.tw = g.o.tw; _GO.body = g.o.body; _GO.play = g.o.play;
        this.gripLine(g.s, set3(_gd3, _go.x, _go.y, _go.z), _gx.toArray(_GD), g.z, _GO, hh ? _gR : null);
        // (the holding hand gives, once: brought over by what the other lacked, its own turn asked for again)
        const r = this._hl[a.side]; if (pass || !r.ok || g.o.give === false || this.giveOf(g.s) < 5e-4 || this.lod > 0) break;
        // (from the wrist as the clip had it: the turns asked of a hand are the least from where it is, so asked again of a hand already turned they come out another way round the handle)
        this.giveTo(a.side, r.x, r.y, r.z, _gt3, w); if (hh) hh.quaternion.copy(r.q); this.handX(a.side, _gt3, r.o, true); this.alignHands();
      }
      if (w < 1) { const e = w * w * (3 - 2 * w); arm.quaternion.copy(_W1[0].slerp(arm.quaternion, e)); el.quaternion.copy(_W1[1].slerp(el.quaternion, e)); if (h) h.quaternion.copy(_W1[2].slerp(h.quaternion, e)); }
    }
  }
  // each reach: find the hand target that puts the contact point on its spot (the hand's turn, the grip and the prop
  // all move it), then blend there from `from` by k
  solveReaches() {
    const N = this.lod > 0 ? 2 : 5;
    for (const r of this.reaches) {
      if (r.dyn) { const d = r.dyn; this.contactPt(r.s, d.prop, d.at, _re); if (d.off) _re.add(_rp.set(d.off[0], d.off[1], d.off[2]).applyQuaternion(this.R.torso.quaternion)); set3(r.p, _re.x, _re.y, _re.z); }
      const c = _rc.set(0, 0, 0), P = _rpp.set(r.p[0], r.p[1], r.p[2]);
      for (let i = 0; i < N; i++) {
        this.handX(r.s, set3(_ra3, P.x + c.x, P.y + c.y, P.z + c.z), r.o, true); this.alignHands();
        const e = this.contactPt(r.s, r.o.prop, r.o.at, _re).sub(P).negate(); c.add(e);
        if (e.lengthSq() < 4e-6) break;
      }
      set3(_ra3, P.x + c.x, P.y + c.y, P.z + c.z); if (r.k < 1) lerp3(r.from, _ra3, r.k, _ra3);
      this.handX(r.s, _ra3, r.o, true); this.alignHands();
    }
  }
  alignHands() {
    const R = this.R; R.torso.updateMatrix();
    for (const a of this.aims) {
      const k = a.s === 'L' ? 1 : -1, f = a.f ? _G.set(a.f[0], a.f[1], a.f[2]) : null, p = a.p ? _H.set(a.p[0], a.p[1], a.p[2]) : null;
      if (a.t) { if (f) f.transformDirection(R.torso.matrix); if (p) p.transformDirection(R.torso.matrix); }
      // (a part-weight turn: the whole arm's answer, upper arm roll, forearm roll and wrist, eased from where it was)
      const L = this.limbs[a.s], arm = L[0], el = L[3], h = R[NM[a.s].hand], w = a.w ?? 1;
      if (w < 1) { _W0[0].copy(arm.quaternion); _W0[1].copy(el.quaternion); _W0[2].copy(h.quaternion); }
      if (a.p !== undefined) this.orientHand(a.s, f, p);
      else { const wa = a.axis === 'w' || a.axis === 'w+'; this.turnHand(a.s, wa ? _D.set(0.12 * k, 0, 1).normalize() : _D.set(0, -1, 0), f, a.axis === 'w' ? 0 : 1); }
      if (w < 1) { const e = w * w * (3 - 2 * w); arm.quaternion.copy(_W0[0].slerp(arm.quaternion, e)); el.quaternion.copy(_W0[1].slerp(el.quaternion, e)); h.quaternion.copy(_W0[2].slerp(h.quaternion, e)); }
    }
    // two hands on one thing (a broom, a rifle, the tommy gun): both lay the handle across their fingers. Which way
    // each thumb runs along it is the nearer, unless the prop says ({ thumbs: { L: 1, R: -1 } }, 1 towards the
    // other hand's end): a hand that swaps over mid-clip turns right round in a frame
    for (const a of this.active) {
      if (a.mode !== 'hand' || !a.to || a.free2 || this.free.has(a.id)) continue;
      this.handAt(a.side, _E2, _q); this.handAt(a.to, _F, _q); const d = _F.sub(_E2);
      if (d.lengthSq() < 1e-6) continue;
      for (let i = 0; i < 2; i++) { const s = i ? a.to : a.side, k = s === 'L' ? 1 : -1; this.turnHand(s, _D.set(0.12 * k, 0, 1).normalize(), d, a.thumbs ? a.thumbs[s] || 0 : 0); }
    }
  }
  // put a set's props (this clip's, by default) where the hands, torso and floor now are; skip: ids someone else places
  // (a mirrored set's held props go in the other hand, and are mirrored themselves)
  updateProps(S = this.set, skip = null) {
    const R = this.R, m = S.mirror; R.torso.updateMatrix();
    for (const a of S.active) {
      if (S.free.has(a.id) || (skip && skip.has(a.id))) continue;
      const s = a.socket;
      if (a.mode === 'hand') {
        this.handAt(m ? OTHER[a.side] : a.side, s.position, s.quaternion);
        if (a.to) { // two hands on it: +z runs from this hand towards the other
          this.handAt(m ? OTHER[a.to] : a.to, _w, _q);
          const u = a.up; _s.set(u ? u[0] * (m ? -1 : 1) : 0, u ? u[1] : 1, u ? u[2] : 0);
          _m.lookAt(_w, s.position, _s); s.quaternion.setFromRotationMatrix(_m);
        }
      } else if (a.mode === 'torso') { s.position.copy(R.torso.position); s.quaternion.copy(R.torso.quaternion); }
      else { s.position.set(0, 0, 0); s.quaternion.identity(); }
      s.scale.set(m ? -1 : 1, 1, 1);
      if (a.follow) a.follow(this, a, m); // (a prop with moving parts: a bowstring drawn to the hand — animprops registerProps)
    }
  }
}

// ------------------------------------------------------------------ the animator (what the game uses)
//   const anim = new Animator(person, mat, { sets: false });
//   anim.play('drink', { fade: 0.25, t: 0, mirror: false });   // mirror: the clip played left for right
//   anim.update(dt);  anim.done;  anim.seek(t);  anim.expr      // as ever
//   anim.locomote(speed, { run, style, turnRate });             // walking/running at any speed, every frame you like
//   anim.layer('smoke', 'smoke_cigar', { mask: 'armR', weight: 1, fade: 0.3, mirror });  // over whatever plays
//   anim.layer('smoke', null, { fade: 0.3 });                   // and off again
//   anim.on('footstep', (e) => …);  anim.events                 // clip events, and the feet coming down
//   anim.rootDelta  { x, z, ry }                                // how far the figure went this update
//   anim.lod = 0 | 1 | 2;  anim.lodStep = 3;  anim.faceLod      // cheaper far away
//   anim.popCount, anim.pops                                    // how often the safety net has fired
//   anim.footLock = true;  anim.ground = (x, z) => y;           // the feet on the world (below); groundNormal(x, z, out)
//
// Crossfades blend from the clip that was playing *still playing* (its pose evaluated afresh each frame and its clock
// running on), not from a frozen snapshot of its last frame — so an arm halfway through a gesture carries on moving
// as it hands over, rather than stopping dead and being dragged to the new clip. (A clip changed again mid-fade, which
// can't be followed live, blends from where the figure was.) The old clip's props stay in its hands, posed as it
// poses them, till the fade is done (a glass doesn't vanish mid-gesture; one the new clip also holds is the same glass,
// not two; one in a hand the new clip fills is put away halfway). Blending each joint's turn halfway between two poses
// doesn't put a hand or a foot halfway between where each clip had it — a planted foot slides, two hands on one thing
// drift apart — so after the turns are blended each arm and leg is bent and swung (the least it takes, its elbow or
// knee kept on the blended side) to put its end where the two clips' ends blend to. And in update(), a safety net
// (popfilter.js): if something does make a joint jump between two frames — far faster than any arm, leg or body
// really moves — the jump is eased out over a tenth of a second (inertialisation) rather than shown, and counted
// (anim.popCount; tools/motioncheck.mjs lists the clips that trip it).
//
// Root motion: anim.rootDelta is how far the figure went over this update, in its own frame (x its left, z forward,
// metres at height 1 — times the figure's scale; ry its turn to the left, rad): the clip's `move` (blended through a
// crossfade), the locomotion's speed and turnRate, and how far root() moved the body since the last update. A game that
// moves its figures by it — and sets anim.rootMotion = true, so root()'s travel and turn are taken out of the pose
// rather than shown twice — does each frame:
//   anim.update(dt); const d = anim.rootDelta, s = g.scale.x;
//   g.position.add(_v.set(d.x * s, 0, d.z * s).applyQuaternion(g.quaternion)); g.rotation.y += d.ry;
// (Without rootMotion the pose keeps root()'s travel as it always has: move the figure by `move` alone, as before.)
//
// Events: a clip's meta may carry events: [{ u, ev, ...data }] (u: 0..1 through it). Each fires once as the clip's
// time passes it — every time round a loop, at any speed, backwards too, never on a seek — through anim.on(ev, fn)
// (fn(e, anim, layerName); '*' for all) and into anim.events (this update's, cleared at the next). 'footstep'
// ({ side }) fires by itself as each heel comes down in anything walking (walk, steps, locomote). A blow's moment of
// contact is the use: def('punch_bag', { …, events: [{ u: HIT_U.punch, ev: 'hit' }] }, …) (armpose.js HIT_U says
// when its blows land) and the game deals the damage in anim.on('hit', …) instead of timing it itself.
//
// Feet (Animator.feet; off unless set, and then nothing about the pose changes): anim.footLock = true holds each
// planted foot where it came down in the world — and to its heading — while it stands, whatever the game does with the
// figure meanwhile (turning on the spot, a turn the gait wasn't told of, slower or faster than the stride, a strafe):
// the leg is bent to it again each update (the hips sinking a little if it's held off to the side of a straight leg),
// the hold let go over the start of the swing; a hold the leg can't keep is slid, never popped. anim.ground = (x, z)
// => y (world; anim.groundNormal(x, z, out) too if the game has it, else it's found from ground's slope) stands the
// feet on the ground under them — a planted foot at the height where it came down, a swinging one from the ground it
// left to where it lands and over the higher, each stood to the slope (pitched and rolled within the ankle's range) —
// and drops the hips by the lower foot, so the legs reach down a slope or a step. Both read the figure's world matrix
// each update, taken as moved on by this update's rootDelta (anim.lockAhead = false: as it is, for a game that places
// its figure before update()). For what walks (locomote, walk and steps clips) and clips flagged { lockFeet: true }
// (idle, stand); not clips moved by root(); eased in and out over 0.2 s. Skipped at lod ≥ 1. No allocation.
// (Separately, and always: locomote()'s planted foot is carried back by the ground actually covered since it came
// down, so a change of speed mid-step doesn't slide it — people.js footAt; a clip's own walk is posed as ever.)
const PARTS = ['torso', 'legL', 'legR', 'armL', 'armR', 'kneeL', 'kneeR', 'elbowL', 'elbowR', 'handL', 'handR', 'ankleL', 'ankleR'];
const POP = 60, POP_FADE = 0.1; // rad/s that counts as a jump (a fast punch is ~20); s to ease one out
// the four limbs whose ends a crossfade keeps on course: upper, joint, end, how far down the joint the end is on a
// figure without that part (the old box people), and the way the joint bends (−1 an elbow, forward; +1 a knee, back)
const LIMB4 = [['armL', 'elbowL', 'handL', ARM_L, -1], ['armR', 'elbowR', 'handR', ARM_L, -1], ['legL', 'kneeL', 'ankleL', LEG_L, 1], ['legR', 'kneeR', 'ankleR', LEG_L, 1]];
// A pose kept as numbers (capture, the crossfade's snapshot, a layer's pose): for each part its place, turn and scale,
// then the hands' shapes, then the four limbs' ends and joints (a flag last: 1 if they were taken)
function layoutOf(R) {
  const L = { parts: [], at: {}, ent: {}, n: 0, eff: 0 }; let o = 0;
  for (const n of PARTS) { const p = R[n]; L.at[n] = -1; if (!p) continue; L.at[n] = o; const m = p.userData.mesh, inf = m && m.morphTargetInfluences, e = { n, p, o, io: 0, m: inf ? inf.length : 0 }; L.parts.push(e); L.ent[n] = e; o += 10; }
  for (const e of L.parts) if (e.m) { e.io = o; o += e.m; }
  L.eff = o; o += 25; L.n = o; return L;
}
// layers' masks: the parts a layer poses ('torso' its turn, the shoulders re-hung from it; an arm or a leg the whole
// limb, hand and shape included; 'head' the face's expression and the eyes' gaze), and the names that stand for several
const MASKS = { upper: ['torso', 'armL', 'armR', 'head'], arms: ['armL', 'armR'], legs: ['legL', 'legR'], lower: ['legL', 'legR'], full: ['torso', 'armL', 'armR', 'legL', 'legR', 'head'] };
const MASK_PARTS = ['torso', 'armL', 'armR', 'legL', 'legR', 'head'];
function maskOf(m) {
  const M = { torso: false, armL: false, armR: false, legL: false, legR: false, head: false, parts: false };
  const add = (n) => { if (MASKS[n]) { for (const x of MASKS[n]) add(x); return; } if (!MASK_PARTS.includes(n)) throw new Error('anims: no mask part ' + n); M[n] = true; if (n !== 'head') M.parts = true; };
  for (const n of Array.isArray(m) ? m : [m]) add(n);
  return M;
}
const FOOT = [Object.freeze({ ev: 'footstep', side: 'L' }), Object.freeze({ ev: 'footstep', side: 'R' })];
const EMPTY = Object.freeze({}), EXO = new WeakMap(), MGAZE = new WeakMap();
const flipTo = (to) => to === 'L' ? 'R' : to === 'R' ? 'L' : Array.isArray(to) ? [-to[0], to[1], to[2]] : to;
// a gaze key seen in the mirror (the same object for as long as the key holds, as gazeNow promises)
function mirrorGaze(k) { if (!k) return k; let m = MGAZE.get(k); if (!m) MGAZE.set(k, m = { t: k.t, to: flipTo(k.to), peek: flipTo(k.peek) }); return m; }
// did a phase going from a by d (|d| < π) pass s (mod 2π)? (the end counts, the start doesn't: each strike once)
function crossed(a, d, s) { if (d > 0) { const x = ((s - a) % TAU + TAU) % TAU; return x > 0 && x <= d; } const x = ((a - s) % TAU + TAU) % TAU; return x > 0 && x <= -d; }
// Locomotion as a clip of its own (Animator.locomote): the shared walk / run (people.js poseGait) at whatever speed
// the game asks, its phase run on by the gait's own rate (gaitRate) so a speed change never jumps the stride, leant
// into a turn as a runner is (the lean of a body going round a bend at v with turnRate ω: atan(v·ω / g))
const _LT = { rx: 0, ry: 0, rz: 0, dy: 0, dz: 0 };
export const LOCOMOTE = { id: 'locomote', name: 'Locomotion', cat: 'move', loop: true, dur: 1, props: [], cam: {}, desc: 'The shared walk and run at any speed (Animator.locomote).',
  fn(A) { const L = A.loco; if (!L) return; A.walk(L.ph, L.v, L.run, L.style); if (L.lean || L.twist) { _LT.rz = L.lean; _LT.ry = L.twist; A.tweak(_LT); } } };
// ---- the feet on the world (Animator.feet): each foot's record from frame to frame — on: planted and held; ax ay az:
// where it was planted (world: ay the ground's height there); nx ny nz: the ground's normal there; cx cz: the
// correction it was last shown with (figure frame); rx rz rw: that correction as it lifted, and how much of it is
// left, eased out over the start of the swing; h0: the ground it lifted from; hy, tw: this frame's ground height under
// it (figure frame) and how much it stands to the slope; y0: the figure's heading as it was planted, cy (ry: as it
// lifted) how far the foot is turned back against the figure's turn since, to keep its own heading in the world
const footState = () => ({ on: false, ax: 0, ay: 0, az: 0, nx: 0, ny: 1, nz: 0, cx: 0, cz: 0, rx: 0, rz: 0, rw: 0, h0: 0, h0ok: false, hy: 0, tw: 0, ex: 0, ey: 0, ez: 0, y0: 0, cy: 0, ry: 0 });
// (what the clip just posed says of a foot, mirrored if it was: Poser.plant, or for a clip without one its ankle)
const plantSnap = () => ({ stance: false, x: 0, zp: 0, sw: -1, z1: 0 });
const LOCK_REL = 0.15, LOCK_MAX = 0.3, LOCK_YAW = 1.0, LOCK_DROP = 0.06, FEET_IN = 0.2, GROUND_E = 0.05;
const _fM = new THREE.Matrix4(), _fMi = new THREE.Matrix4(), _fT = new THREE.Matrix4(), _fv = new THREE.Vector3(), _fw = new THREE.Vector3(), _fn = new THREE.Vector3();
const _fA = [new THREE.Vector3(), new THREE.Vector3()], _fTg = [new THREE.Vector3(), new THREE.Vector3()], _fq = new THREE.Quaternion(), _fq2 = new THREE.Quaternion(), _fe = new THREE.Euler(), _ff = new THREE.Vector3(), _fs = new THREE.Vector3(), _fel = new THREE.Vector3();
// min(a, b) and min(x, 0) rounded off over e (exact past it): a soft minimum that is 0 for both feet on level ground
const softMin = (a, b, e) => a - pos(a - b, e);
let ANIMS = 0; // (figures made so far: which frame each far-off one poses on is staggered by it)
const _x1 = new THREE.Vector3(), _x2 = new THREE.Vector3(), _x3 = new THREE.Vector3(), _y1 = new THREE.Vector3(), _y2 = new THREE.Vector3(), _y3 = new THREE.Vector3(), _yq = new THREE.Quaternion(), _qe = new THREE.Quaternion(), _qa = new THREE.Quaternion();
const _lqB = new THREE.Quaternion(), _lqL = new THREE.Quaternion(), _lqF = new THREE.Quaternion(), _dB = new THREE.Quaternion(), _dL = new THREE.Quaternion(), _lpB = new THREE.Vector3(), _lpL = new THREE.Vector3(), _lp = new THREE.Vector3(), _lq = new THREE.Quaternion();
const XAX = new THREE.Vector3(1, 0, 0);
// bend the joint (about its hinge, the joint's x: elbows and knees only bend one way) and then swing the upper bone,
// each the least it takes, so the end (el, in the joint's frame) comes to T (the figure's frame)
function bendTo(up, jt, el, T) {
  const e = _y1.copy(jt.position), l = _y2.copy(el).applyQuaternion(jt.quaternion);
  const a2 = e.lengthSq(), b2 = l.lengthSq(), a = Math.sqrt(a2), b = Math.sqrt(b2), S = up.position;
  // (near straight, a hair's change of reach takes a big change of bend — the elbow or knee would whip round for a
  // millimetre at the hand — so there the bend is left be, eased off over the last few per cent, and only the swing
  // brings the end round)
  const d0 = Math.sqrt(a2 + b2 + 2 * e.dot(l)), d1 = _y3.subVectors(T, S).length(), st = 1 - sm(0.93, 0.985, Math.max(d0, d1) / (a + b));
  const dT = clamp(d0 + (d1 - d0) * st, Math.min(d0, Math.abs(a - b) + 1e-3), Math.max(d0, (a + b) * 0.999)); // (never more bend than it has, for a limb already straighter)
  // |e + Rx(δ)·l|² = dT²: e·Rx(δ)l = K + A cos δ + B sin δ
  const want = (dT * dT - a2 - b2) / 2, K = e.x * l.x, A = e.y * l.y + e.z * l.z, B = e.z * l.y - e.y * l.z, M = Math.hypot(A, B);
  if (M > 1e-6) {
    const ph = Math.atan2(B, A), ac = Math.acos(clamp((want - K) / M, -1, 1)), d1 = wrapA(ph + ac), d2 = wrapA(ph - ac);
    // (of the two, the nearer: the bend as it is answers δ = 0, so the nearer keeps the joint on the side it bends —
    // the other root folds it through straight and out the far side)
    jt.quaternion.premultiply(_yq.setFromAxisAngle(XAX, Math.abs(d1) < Math.abs(d2) ? d1 : d2));
  }
  jt.updateMatrix(); up.updateMatrix();
  const W = _y2.copy(el).applyMatrix4(jt.matrix).applyMatrix4(up.matrix).sub(S), Tt = _y3.subVectors(T, S);
  if (W.lengthSq() > 1e-10 && Tt.lengthSq() > 1e-10) up.quaternion.premultiply(_yq.setFromUnitVectors(W.normalize(), Tt.normalize()));
}
export class Animator {
  constructor(person, mat, o = {}) {
    this.expr = {}; this.face = person.userData.face || null; person.userData.anim = this; this.P = new Poser(person, mat); this.sets = o.sets !== false;
    this.clip = null; this.id = null; this.t = 0; this.speed = 1; this.fade = 0; this.fadeDur = 0; this.prev = null; this.mirror = false; this.sitW = 0; this.sitW0 = 0;
    // level of detail (far-off figures): lod 1 poses cheaper (Poser.lod); lod 2 also poses only every lodStep-th update
    // (the time they skipped run on in one step, the clock, events and root motion every update still) and leaves the
    // face alone, as faceLod does at any lod
    this.lod = 0; this.lodStep = 3; this.faceLod = false; this._lodI = ANIMS++; this._lodDt = 0;
    this.rootMotion = false; this.rootDelta = { x: 0, z: 0, ry: 0 }; this._root = { x: 0, z: 0, ry: 0, on: false }; this._wrap = false;
    this.events = []; this._on = new Map(); this.layers = []; this.loco = null; this._gph = null;
    // the feet (feet() below): footLock — a planted foot held where it came down in the world; ground(x, z) → y (world)
    // and groundNormal(x, z, out) (optional) — the feet on the ground under them; lockAhead — the figure's matrix
    // taken as it will be once moved by this update's rootDelta
    this.footLock = false; this.ground = null; this.groundNormal = null; this.lockAhead = true;
    this._fk = [footState(), footState()]; this._pk = [plantSnap(), plantSnap()]; this._pkE = false; this._few = 0; this._fon = false;
    this.L = layoutOf(this.P.R); this.snap = new Float64Array(this.L.n); this.cur = new Float64Array(this.L.n); this.base = new Float64Array(this.L.n); this.lay = new Float64Array(this.L.n); this.hasSnap = false;
    this.pop = new PopFilter(PARTS, { rate: POP, fade: POP_FADE, all: true });
    this.psets = new Map(); this.cs = this.P.set;
    this._ex0 = {}; this._exA = {}; this._exB = {}; this._exN = []; this._exV = [];
  }
  // how often the safety net has fired (all joints; pops: by joint) — anim.pop.resetCounts() to start counting again
  get popCount() { return this.pop.count; }
  get pops() { return this.pop.counts; }
  // a clip's prop set, made once (per sets: whether the set dressing comes too)
  setOf(c) { let e = this.psets.get(c); if (!e) this.psets.set(c, e = [null, null]); const i = this.sets ? 1 : 0; return e[i] || (e[i] = this.P.propSet(c.props || [], this.sets, c.hands || null)); }
  play(id, o = {}) {
    const c = CLIPS[id]; if (!c) throw new Error('anims: no clip ' + id);
    return this.start(c, o);
  }
  start(c, o = {}) {
    const f = o.fade ?? 0.25, old = this.cs, oldPrev = this.prev;
    if (this.clip && f > 0) {
      this.grab(this.snap, true); this.hasSnap = true; this.sitW0 = this.sitW;
      // follow the old clip live, unless it was itself still fading in (then the snapshot, of the blend, is the start:
      // its props still ride the hands till the fade is done)
      this.prev = { clip: this.clip, t: this.t, set: old, mirror: this.mirror, live: !(this.fade > 0) }; this.fade = this.fadeDur = f;
    } else { this.prev = null; this.fade = 0; this.hasSnap = false; }
    this.clip = c; this.id = c.id; this.t = o.t ?? 0; this.mirror = !!o.mirror; this.cs = this.setOf(c);
    this.P.clipHands = c.hands || null; this.P.useSet(this.cs);
    // (what is no longer shown — the clip that was fading out before, or on a cut everything — put away)
    if (oldPrev) this.stow(oldPrev.set);
    if (!this.prev && old) this.stow(old);
    this.pop.reset(); this._gph = null; this._root.on = false;
    if (c === LOCOMOTE) { const io = this.P._gio; io.L.on = io.R.on = false; if (o.plant) this.plantFeet(o.plant === 'step'); } // (a fresh stride: the feet placed as the gait has them, or — plant — from where they stand)
    this.apply(0); return this;
  }
  // hide a set's props, but for those something still showing holds (the clip now, the one fading out, a layer)
  stow(S) { for (const a of S.active) if (!this.shows(a.id)) a.socket.visible = false; }
  shows(id) {
    if (this.cs.byId.has(id) || (this.prev && this.fade > 0 && this.prev.set.byId.has(id))) return true;
    for (const Ly of this.layers) if (Ly.set.byId.has(id)) return true;
    return false;
  }
  get done() { return !!this.clip && !this.clip.loop && this.t >= this.clip.dur; }
  uOf(c, t) { return (c.loop ? (((t % c.dur) + c.dur) % c.dur) : clamp(t, 0, c.dur)) / c.dur; }
  get u() { const c = this.clip; return c ? this.uOf(c, this.t) : 0; }
  // locomotion: walk (or run) at speed m/s, from whatever was playing (the normal fade, o.fade) — call it every frame
  // with the speed the figure is going, which changes the stride smoothly. o.run (true, or 0..1: at least that much
  // run), o.style (a GAIT_STYLES name; the figure's own walk if left out, null for the plain one), o.turnRate (rad/s,
  // + to the left: the body leans into the turn, and it's in rootDelta.ry). play() leaves it.
  // Setting off (only as the locomotion starts): o.ph, the stride's phase to start on (rad: 2π × 0.34 is the left
  // foot just leaving the ground, 2π × 0.84 the right), and o.plant: true, the stride begun with each foot where it
  // stands now — the foot the phase has planted stays there on the ground as the body leaves (carried back by the
  // ground covered), the other lifts from where it stood — rather than both drawn across the floor to where the gait
  // would have had them. With plant and no ph, the phase is chosen: the foot standing further back steps first (the
  // front one is where a stride's planted foot starts; the back one would be left behind, out of the leg's reach).
  // For a figure setting off from standing whose speed the game eases up from 0, with a short fade or none.
  locomote(speed, o = {}) {
    const L = this.loco || (this.loco = { v: 0, run: false, style: undefined, turnRate: 0, lean: 0, twist: 0, ph: 0 });
    L.v = Math.max(0, speed || 0); L.run = o.run ?? false; L.style = o.style; L.turnRate = o.turnRate || 0;
    if (this.clip !== LOCOMOTE) { if (o.ph !== undefined) L.ph = o.ph; this.start(LOCOMOTE, { fade: o.fade ?? 0.25, plant: o.plant ? (o.ph === undefined ? 'step' : true) : false }); }
    return this;
  }
  // (locomote's plant: the gait's own records of its feet — people.js footAt — seeded with the ankles as they're posed
  // now, each as a planted foot at its place in the stride's phase)
  plantFeet(step = false) {
    const P = this.P, R = P.R, io = P._gio, L = this.loco; if (!L) return;
    for (let i = 0; i < 2; i++) {
      const D = LIMB4[2 + i], up = R[D[0]], jt = R[D[1]], en = R[D[2]], S = io[SIDES[i]]; up.updateMatrix(); jt.updateMatrix();
      if (en) _fv.copy(en.position); else _fv.set(0, -D[3], 0);
      _fv.applyMatrix4(jt.matrix).applyMatrix4(up.matrix);
      S.on = S.st = true; S.z = _fv.z; S.zl = NaN;
    }
    if (step) L.ph = TAU * (io.L.z <= io.R.z ? 0.34 : 0.84); // (the back foot just leaving the ground)
    for (let i = 0; i < 2; i++) { const u = L.ph / TAU + 0.25 + 0.5 * i; io[SIDES[i]].u = u - Math.floor(u); }
  }
  get locomoting() { return this.clip === LOCOMOTE; }
  // Layers: a clip laid over whatever is playing, on the parts its mask names (mask: a list of 'torso', 'armL', 'armR',
  // 'legL', 'legR', 'head', or 'upper' (torso, arms, head), 'arms', 'armL', 'armR', 'legs', 'head', 'full'), by weight
  // (0..1), faded in and out over fade (s), played mirrored if asked — walking along smoking a cigar:
  // anim.play('walk'); anim.layer('smoke', 'smoke_cigar', { mask: 'armR' }). The layer's arms move with the body they're
  // laid on (a hand at the lips stays at the lips as the walk bobs and sways); a torso in the mask turns the body and
  // the shoulders are hung again from where it now is. Its props come with it in the hands it has; what the clip
  // underneath held there is put away. A one-shot layer fades itself out at its end. anim.layer(name, null, { fade })
  // takes it off.
  layer(name, id, o = {}) {
    let Ly = null; for (const x of this.layers) if (x.name === name) Ly = x;
    if (id == null) { if (Ly) { Ly.target = 0; Ly.fadeT = o.fade ?? Ly.fadeT; if (!(Ly.fadeT > 0)) this.dropLayer(Ly); } return this; }
    const c = CLIPS[id]; if (!c) throw new Error('anims: no clip ' + id);
    if (!Ly) { Ly = { name, clip: null, t: 0, w: 0, target: 1, fadeT: 0.25, mirror: false, M: null, set: null }; this.layers.push(Ly); }
    if (Ly.clip !== c) { const was = Ly.set; Ly.clip = c; Ly.t = o.t ?? 0; Ly.set = this.setOf(c); if (was) this.stow(was); } else if (o.t !== undefined) Ly.t = o.t;
    Ly.M = maskOf(o.mask ?? 'upper'); Ly.mirror = !!o.mirror; Ly.target = clamp(o.weight ?? 1, 0, 1); Ly.fadeT = o.fade ?? 0.25;
    if (!(Ly.fadeT > 0)) Ly.w = Ly.target;
    return this;
  }
  dropLayer(Ly) { const i = this.layers.indexOf(Ly); if (i >= 0) this.layers.splice(i, 1); this.stow(Ly.set); }
  on(ev, fn) { let H = this._on.get(ev); if (!H) this._on.set(ev, H = new Set()); H.add(fn); return this; }
  off(ev, fn) { const H = this._on.get(ev); if (H) { if (fn) H.delete(fn); else H.clear(); } return this; }
  emit(e, layer = null) {
    this.events.push(e);
    const H = this._on.get(e.ev), A = this._on.get('*');
    if (H) for (const fn of H) fn(e, this, layer);
    if (A) for (const fn of A) fn(e, this, layer);
  }
  // the clip's events between its times t0 and t1 (either way round; every pass round a loop)
  fire(c, t0, t1, layer) {
    const E = c.events; if (!E || !E.length || t0 === t1) return;
    const D = c.dur || 1;
    if (c.loop) {
      const u0 = t0 / D, u1 = t1 / D;
      for (const e of E) { let n = t1 > t0 ? Math.ceil(u1 - e.u) - Math.ceil(u0 - e.u) : Math.floor(u0 - e.u) - Math.floor(u1 - e.u); n = Math.min(n, 4); while (n-- > 0) this.emit(e, layer); }
    } else {
      const a = clamp(t0, 0, D) / D, b = clamp(t1, 0, D) / D; if (a === b) return;
      for (const e of E) if (b > a ? (e.u >= a && e.u < b) || (b >= 1 && e.u >= 1 && a < 1) : e.u <= a && e.u > b) this.emit(e, layer);
    }
  }
  // how far a clip's own travel (move, m/s; the locomotion's speed) takes it as its clock goes t0 → t1
  travel(c, t0, t1) {
    const v = c === LOCOMOTE ? (this.loco ? this.loco.v : 0) : c.move || 0; if (!v) return 0;
    return v * (c.loop ? t1 - t0 : clamp(t1, 0, c.dur) - clamp(t0, 0, c.dur));
  }
  update(dt) {
    if (!this.clip) return;
    this.events.length = 0; const rd = this.rootDelta; rd.x = rd.z = rd.ry = 0;
    const c = this.clip, d = dt * this.speed, t0 = this.t, pv = this.prev; this.t += d; if (pv) pv.t += d;
    if (c.loop && Math.floor(t0 / c.dur) !== Math.floor(this.t / c.dur)) this._wrap = true;
    this.fade = Math.max(0, this.fade - Math.abs(d));
    const k = pv && this.fade > 0 && this.fadeDur > 0 ? 1 - this.fade / this.fadeDur : 1, w = k * k * (3 - 2 * k);
    // the root's travel (blended through a fade as the poses are)
    rd.z = w * this.travel(c, t0, this.t) + (k < 1 ? (1 - w) * this.travel(pv.clip, pv.t - d, pv.t) : 0);
    // the locomotion's stride runs on at the gait's own rate (while it's shown); its lean eases into a turn
    const L = this.loco, lw = c === LOCOMOTE ? w : k < 1 && pv.clip === LOCOMOTE ? 1 - w : 0;
    if (L && lw > 0) {
      L.ph = (L.ph + gaitRate(L.v, L.run) * d) % (8 * TAU);
      const f = 1 - Math.exp(-Math.abs(dt) / 0.15);
      L.lean += (-0.8 * clamp(Math.atan(L.v * L.turnRate / 9.81), -0.45, 0.45) - L.lean) * f; L.twist += (clamp(0.12 * L.turnRate, -0.2, 0.2) - L.twist) * f;
      rd.ry += L.turnRate * d * lw;
    }
    this.fire(c, t0, this.t, null);
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const Ly = this.layers[i], lt = Ly.t; Ly.t += d;
      if (!Ly.clip.loop && Ly.target > 0 && Ly.t >= Ly.clip.dur - Ly.fadeT) Ly.target = 0; // (a one-shot layer fades out by its end)
      const r = Ly.fadeT > 0 ? Math.abs(dt) / Ly.fadeT : 1;
      Ly.w = Ly.w < Ly.target ? Math.min(Ly.target, Ly.w + r) : Math.max(Ly.target, Ly.w - r);
      this.fire(Ly.clip, lt, Ly.t, Ly.name);
      if (Ly.w <= 0 && Ly.target <= 0) this.dropLayer(Ly);
    }
    if (this.fade <= 0 && pv) { this.prev = null; this.stow(pv.set); }
    // far off (lod 2): posed only every lodStep-th update, the time between run on in one step
    let pdt = dt;
    if (this.lod >= 2) { this._lodDt += dt; if ((++this._lodI) % Math.max(1, this.lodStep | 0) !== 0) return; pdt = this._lodDt; }
    this._lodDt = 0;
    this.apply(pdt);
    if (this.feet(pdt)) this.placeProps(); // (ground, footLock: the legs and hips moved, and what the hands hold with them)
    // (the safety net: real frame steps only — a figure updated after a long skip, far away, may move as it likes)
    if (this.pop.apply(this.P.R, pdt, pdt > 0 && pdt < 0.06)) this.placeProps();
    if (this.P.g && this.P.g.userData.appendages) updateAppendages(this.P.g, pdt); // tails and wings follow the body
  }
  // ---- the feet on the world: footLock and ground (README: Feet). After the clip (and its crossfade and layers) is
  // posed, and before the safety net, each leg is bent again — bendTo, the least it takes, its foot's own turn kept —
  // to put its ankle (1) where its foot was planted in the world, if footLock: recorded as the foot comes down (the
  // footstep; a standing clip's feet as they stand), held while it stands, the correction eased out over the start of
  // its swing, slid (never popped) when it would be more than LOCK_MAX or more than the leg reaches; and (2) on the
  // ground: a planted foot at the height where it came down, a swinging one between the ground it left and where it
  // will land and clear of the higher, stood to the slope (pitched and rolled, within what an ankle takes); the hips
  // dropped by the lower foot's (rounded off), so the legs reach down a slope or a step. Only for what walks
  // (locomote, walk and steps clips) and clips flagged { lockFeet: true } (idle, stand), not ones moved by root();
  // faded in and out over FEET_IN as that changes. Skipped at lod ≥ 1 (and its records dropped). The figure's world
  // matrix is read each update (updateWorldMatrix) and, with lockAhead, moved on by this update's rootDelta as a game
  // that moves its figure by it will — a game that places its figure some other way places it before update() and
  // sets lockAhead = false. No allocation; ground() is called about twice a foot per frame (once a planted foot has
  // its height and slope, not at all for it).
  feetReset() { for (let i = 0; i < 2; i++) { const K = this._fk[i]; K.on = false; K.rw = 0; K.h0ok = false; K.cx = K.cz = K.cy = 0; } this._few = 0; this._fon = false; }
  snapPlant(c) {
    const P = this.P, R = P.R, pl = P.plant, m = this.mirror;
    this._pkE = !P.rootT && (c === LOCOMOTE || !!pl || !!c.lockFeet);
    for (let i = 0; i < 2; i++) {
      const I = this._pk[i];
      if (pl) { const S = pl[SIDES[m ? 1 - i : i]]; I.stance = S.stance; I.x = m ? -S.x : S.x; I.zp = S.zp; I.sw = S.sw; I.z1 = S.z1; continue; }
      // (any other clip: its ankle as it stands, planted while it's down near the floor)
      const D = LIMB4[2 + i], up = R[D[0]], jt = R[D[1]], en = R[D[2]]; up.updateMatrix(); jt.updateMatrix();
      if (en) _fv.copy(en.position); else _fv.set(0, -D[3], 0);
      _fv.applyMatrix4(jt.matrix).applyMatrix4(up.matrix);
      I.stance = _fv.y < (en ? ANKLE_H : 0) + 0.035; I.x = _fv.x; I.zp = _fv.z; I.sw = -1; I.z1 = _fv.z;
    }
  }
  // the ground's normal at (x, z), world, into out (from groundNormal, or the ground's slope either side)
  groundN(x, z, out) {
    if (this.groundNormal) { this.groundNormal(x, z, out); if (out.lengthSq() > 1e-12) return out.normalize(); }
    const G = this.ground, e = GROUND_E; return out.set(-(G(x + e, z) - G(x - e, z)) / (2 * e), 1, -(G(x, z + e) - G(x, z - e)) / (2 * e)).normalize();
  }
  feet(dt) {
    const G = this.ground, lock = !!this.footLock, c = this.clip;
    if (!(G || lock) || this.lod >= 1 || !c) { if (this._fon) this.feetReset(); return false; }
    // (eased in and out as the clip comes to walk or stops, and as ground or footLock is first set: FEET_IN)
    const tgt = this._pkE ? 1 : 0; if (!this._fon) { this._few = dt === 0 ? tgt : 0; this._fon = true; } else if (dt === 0) this._few = tgt;
    else this._few = tgt > this._few ? Math.min(tgt, this._few + Math.abs(dt) / FEET_IN) : Math.max(tgt, this._few - Math.abs(dt) / FEET_IN);
    const ew = this._few * this._few * (3 - 2 * this._few), F = this._fk;
    if (ew <= 0) { for (let i = 0; i < 2; i++) { const K = F[i]; K.on = false; K.rw = 0; K.h0ok = false; K.cx = K.cz = K.cy = 0; } return false; }
    const P = this.P, R = P.R, g = P.g, rd = this.rootDelta;
    g.updateWorldMatrix(true, false); _fM.copy(g.matrixWorld);
    if (this.lockAhead) { if (rd.x || rd.z) _fM.multiply(_fT.makeTranslation(rd.x, 0, rd.z)); if (rd.ry) _fM.multiply(_fT.makeRotationY(rd.ry)); }
    _fMi.copy(_fM).invert();
    const adt = Math.abs(dt), e = _fM.elements, yaw = Math.atan2(e[8], e[10]); // (the figure's heading in the world)
    for (let i = 0; i < 2; i++) {
      const K = F[i], I = this._pk[i];
      if (K.rw > 0) K.rw = Math.max(0, K.rw - adt / LOCK_REL);
      const rk = K.rw * K.rw * (3 - 2 * K.rw); let cx = K.rx * rk, cz = K.rz * rk, cy = K.ry * rk, hy = 0, tw = 0;
      if (I.stance) {
        if (!K.on) { // the foot comes down: planted where it's shown
          K.on = true; _fv.set(I.x + cx, 0, I.zp + cz).applyMatrix4(_fM); K.ax = _fv.x; K.az = _fv.z;
          if (G) { K.ay = G(_fv.x, _fv.z); this.groundN(_fv.x, _fv.z, _fn); K.nx = _fn.x; K.ny = _fn.y; K.nz = _fn.z; } else K.ay = _fv.y;
          K.rw = 0; K.h0ok = false; K.y0 = yaw + cy;
        }
        _fv.set(K.ax, K.ay, K.az).applyMatrix4(_fMi); // (where it was planted, in the figure's frame now)
        if (lock) { cx = _fv.x - I.x; cz = _fv.z - I.zp; const dy = wrapA(K.y0 - yaw); cy = clamp(dy, -LOCK_YAW, LOCK_YAW); if (cy !== dy) K.y0 = yaw + cy; } else { cx = cz = cy = 0; }
        // (more than LOCK_MAX from where the clip has it — the figure carried off, turned right round — slid along)
        const cl = Math.hypot(cx, cz);
        if (cl > LOCK_MAX) { const k = LOCK_MAX / cl; cx *= k; cz *= k; this.slideAnchor(K, I, cx, cz); }
        if (G) { hy = _fv.y; tw = 1; _fn.set(K.nx, K.ny, K.nz); }
      } else {
        if (K.on) { K.on = false; K.rx = K.cx; K.rz = K.cz; K.ry = K.cy; K.rw = 1; cx = K.rx; cz = K.rz; cy = K.ry; K.h0 = K.ay; K.h0ok = !!G; }
        if (G) {
          _fv.set(I.x + cx, 0, I.zp + cz).applyMatrix4(_fM); let hw;
          if (I.sw >= 0) { // (a swing: from the ground it left to the ground it will land on, clear of the higher)
            _fw.set(I.x, 0, I.z1).applyMatrix4(_fM); const h1 = G(_fw.x, _fw.z), h0 = K.h0ok ? K.h0 : G(_fv.x, _fv.z), sw = I.sw, sn = Math.sin(PI * sw);
            const base = h0 + (h1 - h0) * sm(0, 1, sw); hw = base + (Math.max(h0, h1) - base) * sn; tw = 1 - sn;
          } else { hw = G(_fv.x, _fv.z); tw = 1; }
          this.groundN(_fv.x, _fv.z, _fn); _fv.y = hw; _fv.applyMatrix4(_fMi); hy = _fv.y;
        }
      }
      K.cx = cx; K.cz = cz; K.cy = cy; K.hy = hy; K.tw = tw;
      if (G) { _fn.transformDirection(_fMi); K.ex = _fn.x; K.ey = _fn.y; K.ez = _fn.z; } // (the ground's normal, figure frame)
    }
    // each ankle as posed, before anything moves, and where it's to go: on the ground under it (standing to a slope,
    // its pivot up by as much as tipping the sole about the point under it takes), held where it was planted — the
    // way the foot rolls off its heel or onto its toes turned with it as the foot keeps its heading
    for (let i = 0; i < 2; i++) {
      const K = F[i], I = this._pk[i], D = LIMB4[2 + i], up = R[D[0]], jt = R[D[1]], en = R[D[2]], A = _fA[i], T = _fTg[i]; up.updateMatrix(); jt.updateMatrix();
      if (en) A.copy(en.position); else A.set(0, -D[3], 0); A.applyMatrix4(jt.matrix).applyMatrix4(up.matrix);
      const nyl = Math.max(0.5, K.ey || 1), lift = en && G ? ANKLE_H * (1 / nyl - 1) * K.tw : 0, ty = K.cy * ew;
      T.set(A.x + K.cx * ew, A.y + (K.hy + lift) * ew, A.z + K.cz * ew);
      if (ty) { const rx = A.x - I.x, rz = A.z - I.zp, c = Math.cos(ty), sn = Math.sin(ty); T.x += rx * c + rz * sn - rx; T.z += -rx * sn + rz * c - rz; }
    }
    // the hips down by the lower foot's ground (rounded off; not up: the figure stands where the game put it), and by
    // as much more (up to LOCK_DROP) as a held foot needs to stay in the leg's reach — the gait's planted leg is near
    // straight, and a foot held off to the side of it when the figure turns would otherwise be slid
    let drop = G ? -pos(-softMin(F[0].hy, F[1].hy, 0.03), 0.02) * ew : 0;
    if (lock) {
      let need = -1;
      for (let i = 0; i < 2; i++) { const K = F[i]; if (!(K.cx || K.cz)) continue; const D = LIMB4[2 + i], up = R[D[0]], jt = R[D[1]], en = R[D[2]], T = _fTg[i], S = up.position;
        const Lm = 0.985 * (jt.position.length() + (en ? en.position.length() : D[3])), h2 = (T.x - S.x) ** 2 + (T.z - S.z) ** 2;
        const n = h2 < Lm * Lm ? S.y + drop - (T.y + Math.sqrt(Lm * Lm - h2)) : LOCK_DROP; need = need < 0 ? n : need + pos(n - need, 0.01); }
      if (need > -1) drop -= softMin(pos(need, 0.01), LOCK_DROP, 0.01);
    }
    if (drop !== 0) { for (let i = 0; i < 5; i++) R[ROOT_PARTS[i]].position.y += drop; R.torso.updateMatrix(); }
    let any = drop !== 0;
    for (let i = 0; i < 2; i++) {
      const K = F[i], I = this._pk[i], D = LIMB4[2 + i], up = R[D[0]], jt = R[D[1]], en = R[D[2]], T = _fTg[i];
      // (no further than the leg reaches even so: a planted foot the leg can't keep is slid towards where the clip has it)
      if (lock && (K.cx || K.cz)) {
        const a = jt.position.length(), b = en ? en.position.length() : D[3], Lm = 0.995 * (a + b), S = up.position;
        const vx = T.x - S.x, vy = T.y - S.y, vz = T.z - S.z, d2 = vx * vx + vy * vy + vz * vz;
        if (d2 > Lm * Lm) {
          const qx = K.cx * ew, qz = K.cz * ew, ux = vx - qx, uz = vz - qz, q2 = qx * qx + qz * qz, uq = ux * qx + uz * qz, u2 = ux * ux + vy * vy + uz * uz;
          const disc = uq * uq - q2 * (u2 - Lm * Lm), t = q2 > 1e-12 && disc >= 0 && u2 < Lm * Lm ? clamp((-uq + Math.sqrt(disc)) / q2, 0, 1) : 0;
          T.x -= qx * (1 - t); T.z -= qz * (1 - t); K.cx *= t; K.cz *= t; if (K.on) this.slideAnchor(K, I, K.cx, K.cz);
        }
      }
      if (T.distanceToSquared(_fA[i]) < 1e-12 && drop === 0 && K.cy === 0) continue;
      // (the leg solved again to it — the knee kept the way it pointed, the thigh's own forward its pole — and the
      // foot turned back as it was in the figure's frame; planted, turned back against the figure's turn too, so it
      // keeps its heading in the world, the knee half way round with it)
      const ty = K.cy * ew;
      if (en) { _qe.copy(up.quaternion).multiply(jt.quaternion).multiply(en.quaternion); if (ty) _qe.premultiply(_fq2.setFromAxisAngle(YAX, ty)); }
      _ff.set(0, 0, 1).applyQuaternion(up.quaternion); if (ty) _ff.applyAxisAngle(YAX, 0.5 * ty); set3(_pl3, _ff.x, _ff.y, _ff.z);
      solve2(up, jt, _fel.copy(up.position), T, jt.position.length(), en ? en.position.length() : D[3], _pl3, 1);
      if (en) en.quaternion.copy(_qa.copy(up.quaternion).multiply(jt.quaternion).invert().multiply(_qe));
      any = true;
      // the foot stood to the slope: pitched (toes up a rise ahead) and rolled, as far as an ankle goes
      if (en && G && K.tw > 0) {
        _fq.copy(up.quaternion).multiply(jt.quaternion).multiply(en.quaternion);
        _ff.set(0, 0, 1).applyQuaternion(_fq); _ff.y = 0; _fs.set(1, 0, 0).applyQuaternion(_fq); _fs.y = 0;
        if (_ff.lengthSq() < 1e-6 || _fs.lengthSq() < 1e-6) continue;
        _ff.normalize(); _fs.normalize(); _fn.set(K.ex, K.ey, K.ez);
        const k = K.tw * ew, pt = Math.atan2(-_fn.dot(_ff), _fn.y) * k, rl = Math.atan2(-_fn.dot(_fs), _fn.y) * k;
        if (Math.abs(pt) + Math.abs(rl) < 1e-7) continue;
        _fe.setFromQuaternion(en.quaternion); const ex = _fe.x, ez = _fe.z;
        en.rotation.set(clamp(ex - pt, Math.min(ex, ANKLE_MIN), Math.max(ex, ANKLE_MAX)), _fe.y, clamp(ez + rl, Math.min(ez, -0.3), Math.max(ez, 0.3)));
      }
    }
    return any;
  }
  // a planted foot's anchor moved to where it's now shown (the correction cx, cz from the clip's place for it)
  slideAnchor(K, I, cx, cz) { _fw.set(I.x + cx, 0, I.zp + cz).applyMatrix4(_fM); K.ax = _fw.x; K.az = _fw.z; K.cx = cx; K.cz = cz; }
  seek(t) { this.t = t; this.pop.reset(); this._gph = null; this._root.on = false; const io = this.P._gio; io.L.on = io.R.on = false; this.feetReset(); this.apply(0); }
  // the eyes: the clip's gaze key in force now (GAZE below: { t, to, peek }), the same object for as long as it
  // holds — a talker (lipsync.js Talker.aim) takes a new one as a new look (a head layer's, if one is on; mirrored
  // with the clip)
  gazeNow() {
    let c = this.clip; if (!c) return null; let t = this.t, m = this.mirror;
    for (const Ly of this.layers) if (Ly.M.head && Ly.w >= 0.5) { c = Ly.clip; t = Ly.t; m = Ly.mirror; }
    const K = gazeOf(c), tt = this.uOf(c, t) * c.dur; let k = K[0];
    for (const x of K) if (x.t <= tt + 1e-6) k = x;
    return m ? mirrorGaze(k) : k;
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
  // the pose as it is, into buf (a Float64Array of this.L.n; a new one if not given); eff: the limbs' ends too
  capture(buf = null, eff = false) { return this.grab(buf || new Float64Array(this.L.n), eff); }
  grab(buf, eff = false) {
    const PP = this.L.parts;
    for (let i = 0; i < PP.length; i++) {
      const e = PP[i], p = e.p, o = e.o, a = p.position, q = p.quaternion, s = p.scale;
      buf[o] = a.x; buf[o + 1] = a.y; buf[o + 2] = a.z; buf[o + 3] = q.x; buf[o + 4] = q.y; buf[o + 5] = q.z; buf[o + 6] = q.w; buf[o + 7] = s.x; buf[o + 8] = s.y; buf[o + 9] = s.z;
      if (e.m) { const inf = p.userData.mesh.morphTargetInfluences; for (let j = 0; j < e.m; j++) buf[e.io + j] = inf[j] || 0; }
    }
    if (eff) this.effectors(buf); else buf[this.L.eff + 24] = 0;
    return buf;
  }
  // put a captured pose back on the rig
  put(buf) {
    const PP = this.L.parts;
    for (let i = 0; i < PP.length; i++) {
      const e = PP[i], p = e.p, o = e.o;
      p.position.set(buf[o], buf[o + 1], buf[o + 2]); p.quaternion.set(buf[o + 3], buf[o + 4], buf[o + 5], buf[o + 6]); p.scale.set(buf[o + 7], buf[o + 8], buf[o + 9]);
      if (e.m) { const inf = p.userData.mesh.morphTargetInfluences; for (let j = 0; j < e.m; j++) inf[j] = buf[e.io + j]; }
    }
  }
  // from the captured pose `buf` towards the one the rig has now, by w (eased)
  blend(buf, w) { w = w * w * (3 - 2 * w); this.mix(buf, w); this.placeProps(); }
  mix(buf, w) {
    const PP = this.L.parts;
    for (let i = 0; i < PP.length; i++) {
      const e = PP[i], p = e.p, o = e.o, a = p.position, s = p.scale;
      a.set(buf[o] + (a.x - buf[o]) * w, buf[o + 1] + (a.y - buf[o + 1]) * w, buf[o + 2] + (a.z - buf[o + 2]) * w);
      _q.set(buf[o + 3], buf[o + 4], buf[o + 5], buf[o + 6]).slerp(p.quaternion, w); p.quaternion.copy(_q);
      s.set(buf[o + 7] + (s.x - buf[o + 7]) * w, buf[o + 8] + (s.y - buf[o + 8]) * w, buf[o + 9] + (s.z - buf[o + 9]) * w);
      if (e.m) { const inf = p.userData.mesh.morphTargetInfluences; for (let j = 0; j < e.m; j++) inf[j] = buf[e.io + j] + (inf[j] - buf[e.io + j]) * w; }
    }
  }
  // where each limb's end (wrist, ankle) and joint (elbow, knee) is now, figure frame, into buf
  effectors(buf) {
    const R = this.P.R, o = this.L.eff;
    for (let j = 0; j < 4; j++) {
      const D = LIMB4[j], up = R[D[0]], jt = R[D[1]], en = R[D[2]], b = o + 6 * j; up.updateMatrix(); jt.updateMatrix();
      _x1.copy(jt.position).applyMatrix4(up.matrix); buf[b + 3] = _x1.x; buf[b + 4] = _x1.y; buf[b + 5] = _x1.z;
      if (en) _x1.copy(en.position); else _x1.set(0, -D[3], 0);
      _x1.applyMatrix4(jt.matrix).applyMatrix4(up.matrix); buf[b] = _x1.x; buf[b + 1] = _x1.y; buf[b + 2] = _x1.z;
    }
    buf[o + 24] = 1;
  }
  // after a crossfade's blend (w: the eased weight of B): each limb's end put where the two clips' ends blend to —
  // its own turn (a foot's, a hand's and what it holds) kept as the blend had it. (An arm's correction is eased off
  // as it grows past a hand's breadth or so: where two clips have a hand far apart, the turned joints went round the
  // body between them and the straight line between the two would cut through it.)
  fixLimbs(A, B, w) {
    const o = this.L.eff; if (!A[o + 24] || !B[o + 24]) return;
    const R = this.P.R;
    for (let j = 0; j < 4; j++) {
      const D = LIMB4[j], up = R[D[0]], jt = R[D[1]], en = R[D[2]], b = o + 6 * j;
      _x1.set(A[b] + (B[b] - A[b]) * w, A[b + 1] + (B[b + 1] - A[b + 1]) * w, A[b + 2] + (B[b + 2] - A[b + 2]) * w);
      up.updateMatrix(); jt.updateMatrix();
      if (en) _x2.copy(en.position); else _x2.set(0, -D[3], 0);
      _x3.copy(_x2).applyMatrix4(jt.matrix).applyMatrix4(up.matrix);
      const err = _x3.distanceTo(_x1); if (err < 1e-5) continue;
      if (D[4] < 0) { const f = 1 - sm(0.12, 0.3, err); if (f <= 0) continue; _x1.sub(_x3).multiplyScalar(f).add(_x3); }
      if (en) _qe.copy(up.quaternion).multiply(jt.quaternion).multiply(en.quaternion);
      bendTo(up, jt, _x2, _x1);
      if (en) en.quaternion.copy(_qa.copy(up.quaternion).multiply(jt.quaternion).invert().multiply(_qe));
    }
  }
  pose(c, t, S, mirror = false) {
    const P = this.P, u = this.uOf(c, t), was = POSING; P.useSet(S); P.clipHands = c.hands || null; P.mirror = mirror; P.dur = c.dur || 1; P.deferProps = true; POSING = P;
    try { P.clip = c; P.rest(); c.fn(P, u, u * c.dur); if (c.handFn) c.handFn(P, u, u * c.dur); P.finish(); } finally { POSING = was; P.deferProps = false; }
  }
  apply(dt = 0) {
    const c = this.clip; if (!c) return;
    const P = this.P; P.lod = this.lod; P.stripRoot = this.rootMotion; P.loco = this.loco;
    this.seat();
    const pv = this.prev, fading = this.fade > 0 && this.hasSnap; let ps = this.sitW0;
    if (fading && pv && pv.live) { try { this.pose(pv.clip, pv.t, pv.set, pv.mirror); this.grab(this.snap, true); ps = P.sat ? 1 : 0; } catch (e) { pv.live = false; } }
    this.pose(c, this.t, this.cs, this.mirror);
    if ((this.ground || this.footLock) && this.lod < 1) this.snapPlant(c);
    this.track(dt);
    const cs = P.sat ? 1 : 0, k = fading ? 1 - this.fade / this.fadeDur : 1;
    this.sitW = ps + (cs - ps) * k; P.g.userData.sitW = this.sets ? 0 : this.sitW; // (people.js standOn)
    if (fading) { const w = k * k * (3 - 2 * k); this.effectors(this.cur); this.mix(this.snap, w); this.fixLimbs(this.snap, this.cur, w); }
    if (this.layers.length) this.applyLayers();
    P.useSet(this.cs); P.clip = c; P.mirror = this.mirror; P.clipHands = c.hands || null;
    this.placeProps();
    this.expression();
  }
  // what the clip just posed tells the game: a heel coming down (its walk's phase passing a strike), and root()'s travel
  track(dt) {
    const P = this.P, ph = P.gph;
    if (ph !== null && this._gph !== null && dt !== 0) {
      const d = wrapA(ph - this._gph);
      if (d !== 0 && Math.abs(d) < PI - 0.01) for (let i = 0; i < 2; i++) if (crossed(this._gph, d, P.gL + i * PI)) this.emit(FOOT[this.mirror ? 1 - i : i]);
    }
    this._gph = ph;
    const r = P.rootT, m = this.mirror ? -1 : 1, x = r ? (r.x || 0) * m : 0, z = r ? r.z || 0 : 0, ry = r ? (r.ry || 0) * m : 0, R0 = this._root, rd = this.rootDelta;
    if (R0.on && dt !== 0 && !this._wrap) { rd.x += x - R0.x; rd.z += z - R0.z; rd.ry += ry - R0.ry; } // (not across a loop's seam: that's the clip starting again)
    R0.x = x; R0.z = z; R0.ry = ry; R0.on = true; this._wrap = false;
  }
  // the layers, each over the pose so far: its clip posed on its own, then laid on by its mask and weight
  applyLayers() {
    for (const Ly of this.layers) {
      if (Ly.w <= 0 || !Ly.M.parts) continue;
      this.grab(this.base);
      try { this.pose(Ly.clip, Ly.t, Ly.set, Ly.mirror); } catch (e) { this.put(this.base); Ly.target = 0; Ly.w = 0; continue; }
      this.grab(this.lay); this.put(this.base);
      const w = Ly.w * Ly.w * (3 - 2 * Ly.w); this.mixLayer(this.base, this.lay, w, Ly.M);
    }
  }
  // the rig holds B (the pose underneath); lay La's masked parts on it by w. The torso keeps B's place (the hips and
  // legs hang from it) and turns towards La's if it's in the mask; arms ride the torso — B's turned with it, La's
  // carried from La's torso onto this one — so each hangs from its shoulder wherever the body has gone.
  mixLayer(B, La, w, M) {
    const R = this.P.R, at = this.L.at, T = R.torso, to = at.torso;
    _lqB.set(B[to + 3], B[to + 4], B[to + 5], B[to + 6]); _lqL.set(La[to + 3], La[to + 4], La[to + 5], La[to + 6]);
    _lpB.set(B[to], B[to + 1], B[to + 2]); _lpL.set(La[to], La[to + 1], La[to + 2]);
    _lqF.copy(_lqB); if (M.torso) _lqF.slerp(_lqL, w);
    T.quaternion.copy(_lqF); T.updateMatrix();
    _dB.copy(_lqF).multiply(_lqB.invert()); _dL.copy(_lqF).multiply(_lqL.invert()); // (B's torso → this one; La's → this one)
    for (let i = 0; i < 2; i++) {
      const s = SIDES[i], arm = R[NM[s].arm], ao = at[NM[s].arm];
      _lp.set(B[ao], B[ao + 1], B[ao + 2]).sub(_lpB).applyQuaternion(_dB).add(_lpB); _lq.set(B[ao + 3], B[ao + 4], B[ao + 5], B[ao + 6]).premultiply(_dB);
      if (M[NM[s].arm]) {
        _x1.set(La[ao], La[ao + 1], La[ao + 2]).sub(_lpL).applyQuaternion(_dL).add(_lpB); _yq.set(La[ao + 3], La[ao + 4], La[ao + 5], La[ao + 6]).premultiply(_dL);
        _lp.lerp(_x1, w); _lq.slerp(_yq, w);
        this.mixPart(B, La, w, NM[s].elbow); this.mixPart(B, La, w, NM[s].hand);
      }
      arm.position.copy(_lp); arm.quaternion.copy(_lq);
      if (M[NM[s].leg]) { this.mixPart(B, La, w, NM[s].leg, true); this.mixPart(B, La, w, NM[s].knee); this.mixPart(B, La, w, NM[s].ankle); }
    }
  }
  // one part from B towards La by w (its place too if pl), its shape with it
  mixPart(B, La, w, n, pl = false) {
    const p = this.P.R[n], o = this.L.at[n]; if (!p || o < 0) return;
    if (pl) p.position.set(B[o] + (La[o] - B[o]) * w, B[o + 1] + (La[o + 1] - B[o + 1]) * w, B[o + 2] + (La[o + 2] - B[o + 2]) * w);
    _q.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]).slerp(_yq.set(La[o + 3], La[o + 4], La[o + 5], La[o + 6]), w); p.quaternion.copy(_q);
    const e = this.L.ent[n];
    if (e.m) { const inf = p.userData.mesh.morphTargetInfluences; for (let j = 0; j < e.m; j++) inf[j] = B[e.io + j] + (La[e.io + j] - B[e.io + j]) * w; }
  }
  // every prop shown put where the pose now has it: the clip fading out's (those the new clip doesn't hold too), the
  // clip's own, each layer's (in the hands its mask gives it, once it's half in; what the clip held there put away)
  placeProps() {
    const P = this.P, pv = this.prev, cs = this.cs;
    if (pv && this.fade > 0) {
      P.updateProps(pv.set, cs.byId);
      const k = this.fadeDur > 0 ? 1 - this.fade / this.fadeDur : 1;
      if (k > 0.5) for (const a of pv.set.active) if (!cs.byId.has(a.id) && a.mode === 'hand' && this.holds(cs, pv.set.mirror ? OTHER[a.side] : a.side)) a.socket.visible = false;
    }
    P.updateProps(cs);
    for (const Ly of this.layers) {
      const S = Ly.set, M = Ly.M, on = Ly.w >= 0.5 && M.parts;
      P.updateProps(S, cs.byId);
      for (const a of S.active) if (!cs.byId.has(a.id) && !(on && this.inMask(a, S.mirror, M))) a.socket.visible = false;
      if (on) for (const a of cs.active) if (a.mode === 'hand' && M[NM[cs.mirror ? OTHER[a.side] : a.side].arm] && !S.byId.has(a.id)) a.socket.visible = false;
    }
  }
  // does set S hold something in hand `side` (as shown)
  holds(S, side) { for (const b of S.active) if (b.mode === 'hand' && ((S.mirror ? OTHER[b.side] : b.side) === side || (b.to && (S.mirror ? OTHER[b.to] : b.to) === side))) return true; return false; }
  inMask(a, m, M) {
    if (a.mode === 'hand') return M[NM[m ? OTHER[a.side] : a.side].arm] && (!a.to || M[NM[m ? OTHER[a.to] : a.to].arm]);
    return a.mode === 'torso' && M.torso;
  }
  // where a sitting pose puts the hips and feet (Poser.sit). Only on a real seat (sets: false — the furniture's own, at
  // SEAT_Y in the world, or g.userData.seatY for a taller one): the animation sets' benches and chairs are drawn in
  // the figure's own frame and scale with it. Everyone's thighs come to rest where a human of the usual size's do
  // (SIT_REF; the thicker the thigh, the higher the hips — thighDepth): a smaller figure comes up to the seat, a bigger one down onto it; feet that then can't reach the
  // floor, or legs too short to (legLen), hang.
  seat() {
    const P = this.P, U = P.g.userData; P.now = this.t;
    if (this.sets || U.seated) { P.lift = 0; return; }
    if (U.sitTk === undefined) U.sitTk = thighDepth(P.R);
    P.lift = (SIT_UNDER * SIT_REF + (U.seatY ?? SEAT_Y) - SEAT_Y) / (P.g.scale.y || 1) - SIT_UNDER + (U.sitTk - SIT_TK);
  }
  exprOf(c, t) {
    if (!c.face) return null; let o = EXO.get(c); if (!o) EXO.set(c, o = { loop: c.loop ? c.dur : 0 });
    return exprAt(c.face, t, o);
  }
  // the face: the clip's expression timeline at this moment (crossfading from the last clip's; a head layer's laid
  // over it), as anim.expr; shown on the face unless a talker (lipsync.js) is driving it, which then reads anim.expr
  // itself. (Not at lod 2 or with faceLod: a face too far off to read isn't worked out or re-morphed.)
  expression() {
    if (!this.face || this.lod >= 2 || this.faceLod) return; // (a crowd figure has no face to show it on, and nobody reads it: skip the work)
    const c = this.clip, pv = this.prev; let e = this.exprOf(c, this.t);
    if (pv && this.fade > 0 && this.fadeDur > 0) { const a = this.exprOf(pv.clip, pv.t); if (a || e) e = mixExpr(a || EMPTY, e || EMPTY, 1 - this.fade / this.fadeDur, this._exA); }
    for (const Ly of this.layers) if (Ly.M.head && Ly.w > 0 && Ly.clip.face) { const b = this.exprOf(Ly.clip, Ly.t), w = Ly.w * Ly.w * (3 - 2 * Ly.w); e = mixExpr(e || EMPTY, b, w, e === this._exA ? this._exB : this._exA); }
    const E = this.expr = e || this._ex0;
    const F = this.face; if (!F || !F.set) return;
    if (F._tk && (typeof performance !== 'undefined' ? performance.now() : Date.now()) - F._tk < 250) { this._exN.length = 0; return; }
    // (set on the face only when it has changed, to a hundredth: compared key by key, no string made)
    const N = this._exN, V = this._exV, n0 = N.length; let n = 0, same = true;
    for (const kk in E) { const v = Math.round(E[kk] * 100); if (same && (N[n] !== kk || V[n] !== v)) same = false; N[n] = kk; V[n] = v; n++; }
    if (same && n === n0) return; N.length = n; V.length = n; F.set(E);
  }
}

// ------------------------------------------------------------------ motion capture
// A take from mocap.js played on the rig: the torso where the take's hips went (turned as its chest was), the hip
// pivots along its hip line, each hand where the take's was from its shoulder (in the torso's frame, so a figure with
// broader shoulders keeps the take's reach), its elbows and knees bent the way the take's were, the feet set down where
// its feet were (pitched as they were in the air; stood flat when down, as any clip's), and the hands turned as its
// hands were. Every number comes off a smooth curve through the take's frames, so it moves as the actor did.
const _mc = new Float32Array(64), HEAD_PTS = [['crown', [0, 0.05, 0]], ['brow', [0, 0.06, -0.02]], ['back', [0, 0.03, 0]], ['back', [0, -0.06, 0]], ['brow', null], ['chin', null], ['earL', null], ['earR', null]];
// (each side's numbers in a take's frame: hand, elbow's pole, foot, knee's pole, foot pitch, fingers' way, palm's way)
const MC_SIDES = [['L', 1, 9, 15, 27, 21, 33, 35, 41], ['R', -1, 12, 18, 30, 24, 34, 38, 44]];
const _mh3 = [0, 0, 0], _mp3 = [0, 0, 0], _mf3 = [0, 0, 0], _MH = { t: true, pole: _mp3 }, _MF = { pole: _mp3 }, _MO = [[[0, 0, 0], [0, 0, 0]], [[0, 0, 0], [0, 0, 0]]];
const _MB = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, hips: 0 };
const mcBody = (c, lift) => { _MB.x = c[0]; _MB.y = c[1] + lift; _MB.z = c[2]; _MB.rx = c[3]; _MB.ry = c[4]; _MB.rz = c[5]; return _MB; };
export function mocapPose(A, take, t, o = NO) {
  const tk = typeof take === 'string' ? MOCAP[take] : take, c = mocapAt(tk, t, _mc), R = A.R, HX = A.HX, SX = A.SX;
  A.body(mcBody(c, 0));
  // (the figure's own head, bigger than the actor's, kept out of the floor — tumbling, diving, lying: the body lifted
  // by as much as the lowest of the crown, the back of the head and the chin would sink, eased in rather than clamped;
  // a soft minimum over them all — a hard one turns a corner each time another point becomes the lowest)
  const K = 0.015; let sum = 0;
  for (let i = 0; i < HEAD_PTS.length; i++) sum += Math.exp(-A.toBodyInto(A.faceInto(HEAD_PTS[i][0], HEAD_PTS[i][1], _mh3), _mh3)[1] / K);
  // (and the trunk, deeper than the actor's: the lowest point round each of its sections — bulkOf — as it lies now)
  if (A.bulk) { const e = R.torso.matrix.elements, m10 = e[1], m11 = e[5], m12 = e[9], ty = e[13];
    for (let j = 0; j < BN; j++) { const y = BY0 + j * BDY, s = section(A.bulk, y, 0, _sec); if (!s) continue;
      sum += Math.exp(-(ty + m11 * y + m12 * s[1] - Math.hypot(m10 * s[0], m12 * s[2])) / K); } }
  const low = -K * Math.log(sum);
  const lift = pos(0.035 - low, 0.03);
  if (lift > 1e-4) A.body(mcBody(c, lift));
  const y = c[1] + (lift > 1e-4 ? lift : 0);
  R.legL.position.set(c[0] + HX * c[6], y + HX * c[7], c[2] + HX * c[8]); R.legR.position.set(c[0] - HX * c[6], y - HX * c[7], c[2] - HX * c[8]);
  for (let i = 0; i < 2; i++) {
    const S = MC_SIDES[i], s = S[0], k = S[1], h = S[2], p = S[3], f = S[4], kn = S[5], pt = S[6], d = S[7], n = S[8];
    // (the leg straight to the take's foot, and the foot pitched as the take's was: the take knows how its feet stood)
    // (a figure with ankles: thigh and shin solved to the ankle itself — the take's ankle, as high over the floor as
    // this figure's own ankle stands — and the foot pitched as the take's was; the take knows how its feet stood)
    const nm = NM[s], knee = R[nm.knee];
    if (R[nm.ankle]) { const leg = R[nm.leg]; R[nm.ankle].rotation.set(0, 0, 0);
      const pl = set3(_mp3, k * c[kn], c[kn + 1], c[kn + 2]), ay = c[f + 1] - 0.02 + ANKLE_H, gq = sm(0.2, 0.035, c[f + 1]);
      // (a foot on the ground pitched as the take's was rocks on its heel (toes up) or the ball of the foot (toes
      // down), which stays where a flat foot's would be, as Poser.foot's does: the ankle goes up over it — turned
      // about the ankle instead, a foot pitched toes down put its toes into the floor, which footOff then had to
      // turn back out, flipping it from pointed to flexed in a frame as the shin swung)
      const p0 = c[pt]; let pz = p0 < 0 ? BALL_Z : HEEL_Z;
      solve2(leg, knee, _w.copy(leg.position), _s.set(c[f], ay + gq * (ANKLE_H * (Math.cos(p0) - 1) - pz * Math.sin(p0)), c[f + 2]), LEG_U, SHIN, pl, 1);
      // (crouched past what the ankle bends — the figure's shin is longer than the actor's — the heel comes up onto
      // the ball of the foot, by as much as the ankle is short, eased in, rather than the toes going into the floor)
      // (standing on it, that is: not a shin laid along the floor, kneeling, nor a foot off the ground)
      _q.copy(leg.quaternion).multiply(knee.quaternion);
      const sy = _A.set(0, 1, 0).applyQuaternion(_q).y, fw = _B.set(0, 0, 1).applyQuaternion(_q); fw.y = 0; if (fw.lengthSq() < 1e-6) fw.set(0, 0, 1); fw.normalize();
      // (and only for a shin leaning in the foot's own plane: one rolled over sideways — sat on the floor with the legs
      // splayed — has up along the ankle's hinge, where no pitch stands the foot, and the lift came and went in a frame)
      const ux = Math.abs(_D.set(0, 1, 0).applyQuaternion(_q3.copy(_q).invert()).x);
      const short = pos(p0 + ANKLE_MIN - A.levelAngle(s), 0.06) * sm(0.25, 0.05, c[f + 1]) * sm(0.12, 0.35, sy) * sm(0.6, 0.3, ux);
      // (the foot's pitch in all, and the ankle over the point it rocks on — along the way the foot points, too —
      // solved again whether or not the heel came up, so nothing changes as it starts to)
      const p1 = p0 - short, cp = Math.cos(p1), sp = Math.sin(p1); pz = p1 < 0 ? BALL_Z : HEEL_Z;
      const df = gq * (pz - (ANKLE_H * sp + pz * cp));
      solve2(leg, knee, _w.copy(leg.position), _s.set(c[f], ay + gq * (ANKLE_H * (cp - 1) - pz * sp), c[f + 2]), LEG_U, SHIN, pl, 1);
      // (a shin lying near along the floor — sat with the legs splayed, kneeling — has no flat for its foot to stand
      // on: as Poser.foot, the foot is eased onto the shin's own line as the shin lies down, rather than held flexed
      // to the end of its range into the floor, for footOff to turn back out)
      footLevel(R, s, p1, sm(0.1, 0.26, sy)); A.footOff(s); } // (and kneeling or lying, pointed out of the floor as far as it has to be)
    else { set3(_mp3, c[kn], c[kn + 1], c[kn + 2]); A.foot(s, set3(_mf3, c[f], c[f + 1], c[f + 2]), _MF); }
    if (o.hands === false) continue;
    set3(_mp3, c[p], c[p + 1], c[p + 2]); A.hand(s, set3(_mh3, k * SX + c[h], SHY + c[h + 1], c[h + 2]), _MH);
    if (o.turn !== false) A.orient(s, set3(_MO[i][0], c[d], c[d + 1], c[d + 2]), set3(_MO[i][1], c[n], c[n + 1], c[n + 2]));
  }
  return A;
}
const MC = (take) => (A, u, t) => mocapPose(A, take, t);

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
// sitting on a chair or bench (seat top SEAT_Y): thighs along the seat, shins down, feet on the floor (Poser.sit)
const SIT = (A, o = {}) => A.sit(o);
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
def('idle', { name: 'Idle', cat: 'move', dur: 4, role: 'townsman', lockFeet: true, desc: 'Standing easy: breathing, the weight drifting from foot to foot.' }, (A, u) => {
  STAND(A, u); A.hand(L, [0.26 + 0.012 * osc(u), 0.84, 0.02 + 0.01 * osc(u, 2)]); A.hand(R, [-0.26 + 0.012 * osc(u), 0.84, 0.02 - 0.01 * osc(u, 2)]);
});
def('idle_pockets', { name: 'Hands in pockets', cat: 'move', dur: 2, role: 'townsman', desc: 'Hands in pockets, tapping a foot. Waiting for somebody late.' }, (A, u) => {
  STAND(A, u, 1); A.hand(L, [0.22, 0.94, 0.03]); A.hand(R, [-0.22, 0.94, 0.03]);
  A.foot(R, [-A.HX - 0.02, 0.02 + 0.045 * pos(osc(u, 4)), 0.12]);
});
def('idle_heat', { name: 'Wilting in the heat', cat: 'move', dur: 4, role: 'tourist', desc: 'Mops the brow, tugs the collar, fans the face with a hand. August in Havana.' }, (A, u) => {
  A.body({ y: 0.89, rx: 0.06, rz: 0.03 * osc(u) });
  const mop = win(u, 0.04, 0.4, 0.08), across = key(u, [[0, 0.05], [0.12, 0.05], [0.22, -0.06], [0.32, 0.05], [1, 0.05]]); // (the back of the hand wiped across the brow and back)
  A.reach(R, A.face('brow', [across, 0.015, 0.008]), mop, { from: A.toBody([-0.26, -0.06, 0.03]), at: 'back', pole: [1, -0.2, 0.2] }); // (the elbow out to the side all the way up: left to itself it swung from behind the arm round to in front as the hand came up past the hip)
  A.orient(R, [1, 0.5, 0], [0, 0, 1], true, win(u, 0.1, 0.36, 0.06)); // (the hand turned once it's up by the brow: turned on the way up, the forearm can flip as the turn passes half round)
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
  A.walk(u * 2 * TAU, 8, true).tweak({ rx: 0.12 }); for (const a of [A.R.armL, A.R.armR]) a.rotation.x = pos(a.rotation.x * 1.35 + 0.95, 0.2) - 0.95; // a bigger back-swing, the forward one held at fist-to-chin (eased into the stop, not cut off at it)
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
def('stand', { name: 'Standing about', cat: 'move', dur: TAU / 0.41, role: 'townsman', lockFeet: true, desc: 'Weight resting on one leg, then the other: hips over the standing foot, the free knee eased. The crowd\'s idle.' }, (A, u, t) => {
  standing(A.R, t, 1, 0.035 * Math.sin(u * TAU)); A.R.torso.updateMatrix(); A.shoulders();
});
def('sneak', { name: 'Sneak', cat: 'move', dur: 2.4, move: 0.6, role: 'rebel', desc: 'Crouched and slow, toes first, hands out for balance.' }, (A, u) => {
  const st = A.steps(u * 2 * TAU, { stride: 0.2, lift: 0.08, y: 0.72, width: 0.05, arms: 0 }, { rx: 0.4 });
  A.hand(L, [0.24, 0.98 + 0.02 * st.c, 0.3 - 0.06 * st.s]); A.hand(R, [-0.24, 0.98 - 0.02 * st.c, 0.3 + 0.06 * st.s]);
});
def('limp', { name: 'Limp', cat: 'move', dur: 2.6, move: 0.55, role: 'docker', desc: 'Favouring a bad right leg: it barely lifts and the body drops onto it.' }, (A, u) => {
  const ph = u * 2 * TAU, c = Math.cos(ph);
  A.steps(ph, { stride: 0.17, liftL: 0.11, liftR: 0.025, arms: 0.12 }, { rx: 0.1, rz: 0.09 * pos(c), dy: -0.05 * pos(c), x: -0.03 * pos(c) });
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
def('jump', { name: 'Jump', cat: 'move', dur: MOCAP.jump.dur, loop: false, role: 'kid', desc: 'Crouch, swing the arms, spring, tuck and land. (Motion-captured.)' }, MC('jump'));
def('push_car', { name: 'Push a stalled car', cat: 'move', dur: 2.6, move: 0.5, role: 'mechanic', props: [{ id: 'car', at: [0, 0, 3.15] }], cam: { y: 0.9, dist: 7.5, yaw: 1.5, target: [0, 0.9, 0.8] }, desc: 'Shoulder down, palms on the tailfins, shoving a dead Chevy to a jump start.' }, (A, u) => {
  const st = A.steps(u * 2 * TAU, { stride: 0.28, lift: 0.08, arms: 0, zL: -0.25, zR: -0.25 }, { rx: 0.55, dy: -0.04 });
  A.hand(L, [0.24, 1.04, 0.62 + 0.02 * st.s]); A.hand(R, [-0.24, 1.04, 0.62 - 0.02 * st.s]);
});

// ================================================================== SOCIAL & GESTURES
def('wave', { name: 'Wave', cat: 'social', dur: 1.6, role: 'townswoman', desc: 'A big hello across the plaza.' }, (A, u) => {
  A.body({ y: 0.9, rz: -0.04, ry: 0.05 }); A.hand(R, [-0.42 + 0.1 * osc(u, 2), 1.8, 0.14], { pole: [1, -0.6, 0] }); A.hand(L, [0.26, 0.85, 0.04]);
});
def('beckon', { name: 'Beckon', cat: 'social', dur: 1.3, role: 'gangster', desc: '"Come here." Palm up, two curls of the fingers.' }, (A, u) => {
  STAND(A, u); A.tweak({ rx: 0.04 }); const k = pos(osc(u, 2, 0.125)); // (the loop starts mid-curl, not as one begins)
  A.hand(R, [-0.16, 1.18 + 0.06 * k, 0.42 - 0.12 * k], tw(-1.2)); A.hand(L, [0.24, 0.86, 0.02]);
});
def('point', { name: 'Point', cat: 'social', dur: 2, role: 'police', desc: 'Arm out straight: "You. There." A small jab for emphasis.' }, (A, u) => {
  A.body({ ry: -0.2, rx: 0.03 }); const j = pos(osc(u, 2)) ** 3;
  A.hand(R, [-0.35, 1.48 + 0.03 * j, 0.55 + 0.05 * j]); A.hand(L, [0.25, 0.86, 0.0]);
});
def('talk', { name: 'Chat', cat: 'social', dur: 3.2, role: 'townsman', desc: 'Easy conversation: the hands do half the talking.' }, (A, u) => {
  A.body({ ry: 0.06 * osc(u, 1), rx: 0.03 + 0.02 * osc(u, 2), x: 0.01 * osc(u, 1) });
  A.hand(L, [0.2 + 0.05 * osc(u, 2, 0.2), 1.08 + 0.07 * pos(osc(u, 3)), 0.28 + 0.04 * osc(u, 1)], tw(-0.6 + 0.4 * osc(u, 3)));
  A.hand(R, [-0.24 + 0.03 * osc(u, 1, 0.6), 0.9 + 0.12 * pos(osc(u, 2, 0.4)), 0.12 + 0.12 * pos(osc(u, 2, 0.4))], tw(0.6));
});
// the other ways of talking (TALK_STYLES below: who talks how). A speaker plays one of these only while a line is
// actually being said (src/game/voice.js speaker), and stands neutral (idle) between lines and while listening.
def('talk_explain', { name: 'Lay it out', cat: 'social', dur: 4, role: 'journalist', desc: 'Measured: palms up, offering one point with the left hand, the next with the right, then both — "so there you have it."' }, (A, u) => {
  const sw = osc(u, 2), both = win(u, 0.72, 0.96, 0.08), oL = pos(sw) * (1 - both) + both, oR = pos(-sw) * (1 - both) + both;
  A.body({ y: 0.9 + 0.004 * osc(u, 4), rx: 0.04 + 0.04 * both, ry: 0.07 * sw * (1 - both) });
  A.hand(L, [0.2 + 0.03 * oL, 1.0 + 0.09 * oL, 0.22 + 0.17 * oL]);
  A.hand(R, [-0.2 - 0.03 * oR, 1.0 + 0.09 * oR, 0.22 + 0.17 * oR]);
});
def('talk_animated', { name: 'Hands everywhere', cat: 'social', dur: 2.8, role: 'fruitseller', desc: 'Talking with the whole body: both hands rolling and flicking, a bounce in the knees, and a wide "¡imagínate!" spread.' }, (A, u) => {
  const b = mag(osc(u, 4)), sp = win(u, 0.55, 0.82, 0.08);
  A.body({ y: 0.9 - 0.014 * b, rx: 0.07 + 0.04 * b - 0.06 * sp, ry: 0.12 * osc(u, 2), rz: 0.03 * osc(u, 1, 0.3) });
  const cL = [0.22 + 0.07 * cosc(u, 3), 1.16 + 0.09 * osc(u, 3), 0.3 + 0.05 * osc(u, 3, 0.25)];
  const cR = [-0.21 + 0.06 * cosc(u, 2, 0.4), 1.1 + 0.12 * pos(osc(u, 4, 0.1)), 0.3 + 0.07 * pos(osc(u, 4, 0.1))];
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
  const b = mag(osc(u, 4, 0.125)); // (everything a 32nd of the clip on, so the loop starts between chops)
  A.body({ rx: 0.12 + 0.06 * b, ry: 0.15 * osc(u, 2, 0.0625), y: 0.9 - 0.02 * b, z: 0.03 });
  A.hand(R, [-0.2, 1.38 + 0.18 * osc(u, 4, 0.125), 0.42 + 0.1 * pos(osc(u, 4, 0.125))], tw(1.4));
  A.hand(L, [0.24, 1.2 + 0.12 * osc(u, 2, 0.3125), 0.35], tw(-0.8));
});
def('laugh', { name: 'Belly laugh', cat: 'social', dur: 2.4, role: 'oldman', desc: 'Head back, hand on the belly, then doubled over slapping a knee.' }, (A, u) => {
  const back = key(u, [[0, 0], [0.15, 1], [0.5, 1], [0.62, -1], [0.85, -1], [1, 0]]), sh = 0.025 * osc(u, 14);
  const dbl = pos(-back), over = sm(0.15, -0.85, back); // doubled over: how far, and how far the hand's gone to the knee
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
  const k = win(u, 0.12, 0.8, 0.14); A.body({ rx: -0.02 }); A.hand(L, [0.23, 0.86, 0.0]);
  A.reach(R, A.face('brow', [-0.07, 0.012, -0.008]), k, { from: arc([-0.23, 0.86, 0.0], [-0.34, 1.15, 0.32], [-0.34, 1.15, 0.32], k), at: 'tips', pole: [1, 0.1, 0.3] }); // (HANDS turns it) (up and out, the fingertips to the brow over the right eye, and cut down again) (the way round out in front rather than out to the side, where the reach ran along the elbow's pole and swung it round)
});
def('clap', { name: 'Applaud', cat: 'social', dur: 1, role: 'townswoman', desc: 'Bravo! Quick claps at chest height.' }, (A, u) => {
  STAND(A, u); const o = 0.08 * mag(osc(u, 3)) + 0.03; A.hand(L, [o, 1.3, 0.4]); A.hand(R, [-o, 1.3, 0.4]);
});
def('cheer', { name: 'Cheer', cat: 'social', dur: 1.2, role: 'ballplayer', desc: 'Both fists pumping in the air: Almendares just scored.' }, (A, u) => {
  const b = mag(osc(u, 2)); A.body({ y: 0.9 - 0.06 * (1 - b), rx: -0.06 });
  A.hand(L, [0.32, 1.72 + 0.14 * b, 0.12]); A.hand(R, [-0.32, 1.72 + 0.14 * b, 0.12]);
});
def('excited', { name: 'Overjoyed', cat: 'social', dur: MOCAP.excited.dur, role: 'ballplayer', desc: 'Can\'t keep still: fists up, bouncing, turning to tell everyone. (Motion-captured.)' }, MC('excited'));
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
  const k = pos(osc(u, 2, 0.125)); A.body({ rx: 0.08, ry: -0.06 }); // (the loop starts mid-pound, not as the fist lands)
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
  // (raised from the chest and back, then a long drink: the rim at the lips — one reach throughout, whose start is
  // where the raise has the glass, so there's no step where one gives way to the other)
  A.reach(R, A.face('lips', SIP), dr, { from: lerp(A.toBody([-0.16, 0.25, 0.26]), [-0.28, 1.85, 0.38], up), prop: 'glass', at: GLASS_RIM }); A.orient(R, GLASS_F, GLASS_P, true, dr);
  A.hand(L, [0.26, 0.86, 0.02]);
});
def('drunk_idle', { name: 'Drunk', cat: 'street', dur: 5, role: 'sailor', props: ['bottle'], desc: 'Swaying on the spot, a swig, nearly going over.' }, (A, u) => {
  const sw = osc(u, 1), sw2 = osc(u, 2, 0.3), dr = win(u, 0.55, 0.8, 0.08);
  A.body({ x: 0.08 * sw, rz: -0.12 * sw, rx: 0.1 + 0.06 * sw2 - 0.25 * dr, ry: 0.12 * sw2, feet: 0.06 });
  A.reach(R, A.face('lips', [0, -0.005, 0.008]), dr, { from: [-0.3, 1.1 + 0.05 * sw, 0.2], prop: 'bottle', at: BOTTLE_NECK }); A.orient(R, BOTTLE_F, BOTTLE_P, true, dr); // (a swig: the neck at the lips, tipped well up)
  A.hand(L, [0.42 + 0.05 * sw, 1.0 + 0.1 * pos(-sw), 0.06]);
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
  // (the tile hand: up from its tiles, held, then slammed down and forward onto the table in one move and back — one
  // keyed path, not two lines meeting at a corner — its elbow kept down and out to the side, so it can't swing round)
  const rest = [-0.12, 0.83, 0.3], high = [-0.14, 1.12, 0.36];
  A.hand(L, [0.18, 0.82, 0.3]); A.hand(R, key(u, [[0, rest], [0.35, rest], [0.55, high], [0.62, high], [0.66, [-0.04, 0.8, 0.5]], [0.75, rest], [1, rest]]), { pole: [0.5, -1, -0.2] });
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
// a path through points P (arrays) at s = 0 … P.length − 1: a Catmull-Rom curve, so a hand sweeping round an arc keeps
// its speed through each point on the way (key() eases each component to a stop wherever it turns back)
const thru = (P, s) => {
  const n = P.length - 1, i = clamp(Math.floor(s), 0, n - 1), f = clamp(s - i, 0, 1), a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n, i + 2)], f2 = f * f, f3 = f2 * f;
  return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f3));
};
def('pitch', { name: 'Pitch', cat: 'street', dur: 2.2, loop: false, role: 'ballplayer', props: ['ball'], cam: { y: 1.0, dist: 5.4, yaw: 1.2 }, desc: 'Leg kick, stride, and the fastball whipped over the top.' }, (A, u) => {
  const lift = win(u, 0.1, 0.45, 0.12), str = ease(0.42, 0.55, u), rel = 0.6, th = ease(0.45, 0.62, u);
  A.body({ ry: 0.8 * (1 - th) - 0.4 * th * (1 - ease(0.75, 1, u)), rx: 0.35 * th * (1 - ease(0.8, 1, u)), z: 0.15 * str, y: 0.9 - 0.12 * str });
  A.foot(L, lerp([0.15, 0.02, 0.55 * str], [0.12, 0.02 + 0.45 * lift, 0.12 * lift], sm(0, 0.15, lift))); A.foot(R, [-0.12, 0.02, -0.1]);
  // (the throwing hand's arm circle as one curve — out of the glove, down round the side (not past the shoulder),
  // back, cocked high, over the top to the release and through across the body — gathering speed all the way to the
  // release rather than stopping and starting at each point on it; then back to the side. Its elbow kept up and out,
  // as a pitcher's is: left to itself it flipped round as the hand went back past the hip)
  const s = key(u, [[0.42, 0], [0.48, 1], [0.53, 2], [0.57, 3], [rel, 4], [0.72, 5]]);
  const hR = lerp(thru([A.toBody([-0.02, 0.3, 0.28]), [-0.38, 0.95, 0.1], [-0.5, 1.3, -0.3], [-0.35, 1.8, -0.05], [-0.05, 1.5, 0.6], [0.18, 0.8, 0.45]], s), [-0.26, 0.86, 0.02], ease(0.75, 1, u));
  A.hand(R, hR, { pole: [0.6, 0.3, 0] }); A.hand(L, key(u, [[0, A.toBody([0.02, 0.3, 0.28])], [0.42, A.toBody([0.02, 0.3, 0.28])], [0.55, [0.45, 1.4, 0.4]], [0.7, [0.2, 0.95, -0.1]], [1, [0.26, 0.86, 0.02]]]), { pole: [1, -0.6, 0] }); // (the glove arm pulled in, its elbow down and out)
  if (u > rel) { const f = (u - rel) / (1 - rel); A.place('ball', [-0.05 - 0.1 * f, 1.5 - 0.3 * f, 0.7 + 12 * f]); A.show('ball', f < 0.6); }
});
def('bat', { name: 'Swing the bat', cat: 'street', dur: 2.2, loop: false, role: 'ballplayer', props: [{ id: 'bat', hand: 'R', rot: [-1.2, 0, 0] }], cam: { y: 1.0, dist: 5.2, yaw: 0.2 }, desc: 'Waggle, load, and the swing round through the zone.' }, (A, u) => {
  const sw = ease(0.45, 0.6, u), load = win(u, 0.25, 0.48, 0.1), ry = 0.5 * load - 1.4 * sw;
  A.body({ ry, rx: 0.15, z: -0.03, hips: 0.6, feet: 0.12 });
  A.foot(L, [0.22, 0.02 + 0.08 * load, 0.12 + 0.12 * sw]);
  // (the hands: waggling back by the shoulder, then one sweep — down into the zone, out through it with the arms
  // extended, and round and up into the follow-through — keeping on through each point rather than stopping at it)
  const p0 = key(u, [[0, [-0.28, 1.52 + 0.03 * osc(u, 3), -0.02]], [0.45, [-0.3, 1.5, -0.12]], [1, [-0.3, 1.5, -0.12]]]);
  const p = thru([p0, [-0.15, 1.12, 0.45], [0.15, 1.1, 0.55], [0.35, 1.4, 0.1], [0.3, 1.55, -0.1]], key(u, [[0.45, 0], [0.52, 1], [0.565, 2], [0.64, 3], [0.76, 4]]));
  // (the elbows' ways turn with the shoulders through the swing — fixed, the lead elbow swung round the arm as the
  // shoulders came round past it: the back elbow down and tucked behind, the lead elbow down and out in front)
  const turn = (q, k) => { const c = Math.cos(ry), s = Math.sin(ry), x = k * q[0]; return [k * (x * c + q[2] * s), q[1], -x * s + q[2] * c]; };
  // (the lead elbow's way tips further down as the swing comes through: the lead hand's reach sweeps round through
  // the out-in-front way, and an elbow way the reach passes through has the elbow swung right round the arm in a frame)
  const ld = ease(0.5, 0.54, u);
  A.hand(R, p, { pole: turn([0.3, -0.6, -0.3], -1) }); A.hand(L, [p[0] + 0.02, p[1] - 0.06, p[2] + 0.02], { pole: turn([0.6 - 0.15 * ld, -0.6 - 0.4 * ld, 0.3 - 0.15 * ld], 1) });
  A.rot('bat', [-1.2 + 0.9 * sw, 0, 0]);
});
def('fish_cast', { name: 'Cast a line', cat: 'street', dur: 3.6, role: 'oldman', props: [{ id: 'rod', hand: 'L', to: 'R', off: [0, 0, -0.06], thumbs: { L: 1, R: 1 } }], cam: { y: 1.3, dist: 6.5, yaw: 1.3 }, desc: 'Off the Malecón wall: rod back over the shoulder, a whip forward, then the wait.' }, (A, u) => {
  const back = win(u, 0.1, 0.4, 0.12), cast = ease(0.38, 0.48, u) * (1 - ease(0.84, 1, u)); // (and the rod brought back up for the next cast)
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
  const s = osc(u, 2, 0.125), b = mag(osc(u, 4, 0.25)), tap = pos(osc(u, 4, 0.25)); // (the loop starts between taps)
  A.body({ y: 0.86 - 0.04 * b, x: 0.06 * s, rz: -0.06 * s, ry: 0.18 * s, rx: 0.08 });
  A.foot(L, [A.HX + 0.12 * pos(s), 0.02 + 0.07 * tap * sm(-0.12, 0.12, s), 0.05]); A.foot(R, [-A.HX - 0.12 * pos(-s), 0.02 + 0.07 * tap * sm(0.12, -0.12, s), 0.05]);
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
  A.foot(L, [A.HX + 0.08, 0.02 + 0.04 * pos(osc(u, 2, 0.5)), 0.1 * h2]);
  A.hand(L, [0.45, 1.25 + 0.15 * osc(u, 1), 0.2 + 0.1 * osc(u, 1, 0.25)], tw(osc(u, 2))); A.hand(R, [-0.45, 1.15 + 0.15 * osc(u, 1, 0.5), 0.15 + 0.1 * osc(u, 1, 0.75)], tw(osc(u, 2, 0.5)));
});
def('conga_line', { name: 'Conga line', cat: 'music', dur: 2.4, move: 0.5, role: 'tourist', desc: 'One, two, three… KICK! Hands on the shoulders of the person in front.' }, (A, u) => {
  // 4 beats: step L, step R, step L, kick R out to the side; then mirrored
  const half = u < 0.5 ? 0 : 1, v = (u % 0.5) * 2, side = half ? R : L, other = half ? L : R, s = half ? -1 : 1;
  const kick = win(v, 0.72, 0.98, 0.08), step = (a) => 0.07 * win(v, a, a + 0.2, 0.06);
  A.body({ y: 0.88 + 0.02 * mag(osc(u, 4)), rz: 0.08 * s * kick, x: 0.03 * s * kick, rx: 0.05 });
  A.foot(side, [s * (A.HX + 0.02), 0.02 + step(0) + step(0.5), 0.04]); A.foot(other, [-s * (A.HX + 0.02) - s * 0.35 * kick, 0.02 + step(0.25) + 0.25 * kick, 0.04]);
  A.hand(L, [0.18, 1.32, 0.48]); A.hand(R, [-0.18, 1.32, 0.48]);
});
def('guitar', { name: 'Strum the guitar', cat: 'music', dur: 1.2, role: 'musician', props: [{ id: 'guitar', torso: [-0.06, 0.24, 0.17], rot: [0, 0, 0.42] }], desc: 'A son montuno on the guitar: right hand strumming, left hand walking the chords.' }, (A, u) => {
  A.body({ y: 0.9 - 0.012 * mag(osc(u, 2)), rx: 0.08, ry: 0.06 * osc(u, 1), rz: 0.02 * osc(u, 2) });
  A.foot(R, [-A.HX - 0.02, 0.02 + 0.04 * pos(osc(u, 2)), 0.1]);
  A.hand(R, [-0.02, 0.26 + 0.06 * osc(u, 4), 0.27], T); A.hand(L, [0.42, 0.48 + 0.02 * Math.tanh(5 * osc(u, 1)), 0.19], T); // (the chord change a quick slide of the hand, not a jump)
});
def('maracas', { name: 'Maracas', cat: 'music', dur: 1, role: 'musician', props: [{ id: 'maraca#L', hand: 'L' }, { id: 'maraca#R', hand: 'R' }], desc: 'Chk-chk-chk: maracas shaking on the off-beat.' }, (A, u) => {
  const b = mag(osc(u, 2)); A.body({ y: 0.9 - 0.02 * b, rx: 0.06, rz: 0.03 * osc(u, 1) });
  A.hand(L, [0.26, 1.28 + 0.07 * osc(u, 4), 0.32]); A.hand(R, [-0.26, 1.28 + 0.07 * osc(u, 4, 0.5), 0.32]);
});
def('bongos', { name: 'Bongos', cat: 'music', dur: 1, role: 'musician', cam: CAM_SIT, props: [{ id: 'lowstool', at: [0, 0, 0] }, { id: 'bongos', at: [0, 0, 0] }], desc: 'The martillo pattern on the bongos, held between the knees.' }, (A, u) => {
  SIT(A, { rx: 0.25, y: 0.54, fL: [0.26, 0.05, 0.36], fR: [-0.26, 0.05, 0.36], pole: [0.8, 0, 1] });
  const hL = 0.08 * pos(osc(u, 4, 0.25)), hR = 0.08 * pos(osc(u, 4, 0.75)); // (the loop starts between strikes)
  A.hand(L, [0.1, 0.71 + hL, 0.28]); A.hand(R, [-0.1, 0.7 + hR, 0.28]);
});
def('conga', { name: 'Conga drum', cat: 'music', dur: 1.2, role: 'musician', props: [{ id: 'conga', at: [0, 0, 0] }], desc: 'Slaps and open tones on the tall drum, the whole body in the groove.' }, (A, u) => {
  const b = mag(osc(u, 2)); A.body({ rx: 0.3, y: 0.9 - 0.03 * b, ry: 0.06 * osc(u, 1), z: -0.04 });
  A.hand(L, [0.06, 0.84 + 0.12 * pos(osc(u, 3)), 0.36]); A.hand(R, [-0.07, 0.84 + 0.12 * pos(osc(u, 3, 0.5)), 0.4]);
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
  const f = ease(0.25, 0.45, u), back = ease(0.5, 0.9, u);
  A.hand(R, f < 1 ? lerp([0.0, 1.02, 0.34], [-0.2, 0.92, 0.6], f) : lerp([-0.2, 0.92, 0.6], [0.0, 1.02, 0.34], back));
  if (u > 0.4) { const g = ease(0.4, 0.62, u), side = Math.round(osc(Math.floor(u * 7), 1, 0.13) * 2) * 0.15; A.place('card', [-0.2 + side * g, 0.8, 0.6 + 0.45 * g], [0, 4 * g, 0]); }
});
def('dice', { name: 'Roll the dice', cat: 'work', dur: 2.6, loop: false, role: 'gangster', cam: { y: 0.9, dist: 5, yaw: 0.6 }, props: [{ id: 'cardtable', at: [0, 0, 0.2] }, 'dice', { id: 'die#1', at: [0, 0, 0] }, { id: 'die#2', at: [0, 0, 0] }], desc: 'Shake, a blow on the dice for luck, and the throw. Seven, baby.' }, (A, u) => {
  const sh = win(u, 0.05, 0.5, 0.05), blow = win(u, 0.35, 0.5, 0.04), thr = ease(0.5, 0.62, u);
  A.body({ rx: 0.1 + 0.15 * thr, ry: 0.05 });
  const shake = A.toBody([-0.16, 0.38 + 0.05 * osc(u, 8) * (1 - blow), 0.3]), lip = ease(0.33, 0.4, u) * (1 - thr); void sh;
  // (shaken, the fist up to the lips for luck, held there … and thrown: the same reach let go towards the table, so the
  // hand leaves the lips from where the dice were held to them)
  if (thr > 0.001) A.reach(R, A.face('lips', [0, -0.01, 0.05]), 1 - thr, { from: [-0.1, 1.05, 0.65], prop: 'dice', at: DICE_AT });
  else A.reach(R, A.face('lips', [0, -0.01, 0.05]), lip, { from: shake, prop: 'dice', at: DICE_AT });
  A.hand(L, [0.25, 0.95, 0.15]);
  A.show('dice', u < 0.55);
  for (const [i, id] of [[0, 'die#1'], [1, 'die#2']]) {
    const g = ease(0.55, 0.85, u); A.show(id, u > 0.55); A.place(id, [-0.1 + 0.2 * i * g, 0.83 + 0.25 * Math.sin(g * PI) * (1 - g), 0.7 + 0.5 * g + 0.05 * i], [g * 9 + i, g * 7, g * 5 * (i + 1)]);
  }
});
def('count_money', { name: 'Count the take', cat: 'work', dur: 1.2, role: 'gangster', props: [{ id: 'cash', hand: 'L', rot: [0, 0, 1.4] }], desc: 'Thumbing through a roll of pesos. Licks the thumb. Again.' }, (A, u) => {
  STAND(A, u); A.tweak({ rx: 0.12 }); A.hand(L, [0.06, 1.1, 0.3], tw(-0.6)); A.hand(R, [-0.02 - 0.05 * pos(osc(u, 3, 0.125)), 1.15, 0.31]); // (the loop starts mid-flick)
});
def('phone', { name: 'Telephone call', cat: 'work', dur: 4, role: 'journalist', props: ['handset'], desc: 'Receiver at the ear, pacing, gesturing at someone who can\'t see it.' }, (A, u) => {
  A.body({ ry: 0.25 * osc(u, 1), rz: 0.05, rx: 0.04 });
  A.reach(R, A.face('earR', [-0.035, 0, 0.025]), 1, { prop: 'handset', at: EARPIECE, pole: [1, -0.5, 0] }); A.orient(R, PHONE_F, PHONE_P, true); // (the earpiece at the ear, the mouthpiece down by the mouth)
  A.hand(L, [0.25 + 0.04 * osc(u, 2), 1.05 + 0.1 * pos(osc(u, 3)), 0.25], tw(-0.6));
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
  const b = mag(osc(u, 2)); A.body({ y: 0.9 - 0.03 * b, rx: -0.1, rz: 0.05 * osc(u, 1) });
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
  A.body({ rx: 0.35 + 0.15 * pos(-up), ry: -0.25 * pos(up) + 0.25 * pos(-up), y: 0.86, feet: 0.08 }); A.foot(L, [0.16, 0.02, 0.18]);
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
  A.show('flash', false); const d = ease(0.2, 0.42, u);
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
  const r = key(u, [[0, 0], [0.08, 0], [0.14, 1], [0.43, 0.15], [1, 0]]); // (the shot a little into the loop, so it doesn't jolt across the seam)
  A.body({ ry: -0.3, rx: -0.05 * r, feet: 0.05 }); A.foot(L, [0.14, 0.02, 0.14]);
  A.hand(R, [-0.1, 1.47 + 0.12 * r, 0.6 - 0.08 * r]); A.hand(L, [0.24, 0.92, -0.05]); A.flash('flash', u >= 0.08 && u < 0.16, 1);
});
def('fire_two', { name: 'Fire (two hands)', cat: 'lead', dur: 1.2, role: 'police', props: pistolProps(), desc: 'Double tap from a two-handed grip.' }, (A, u) => {
  const r = key(u, [[0, 0], [0.04, 1], [0.2, 0.2], [0.26, 1], [0.45, 0.1], [1, 0]]);
  A.body({ rx: 0.06 - 0.05 * r, feet: 0.06 }); A.foot(L, [0.15, 0.02, 0.12]);
  A.hand(R, [-0.02, 0.5 + 0.08 * r, 0.55 - 0.05 * r], T); A.hand(L, [0.02, 0.47 + 0.08 * r, 0.52 - 0.05 * r], T);
  A.flash('flash', u < 0.05 || (u > 0.22 && u < 0.27), u < 0.1 ? 1 : 2);
});
def('reload', { name: 'Reload the revolver', cat: 'lead', dur: 2.6, loop: false, role: 'rebel', props: ['revolver'], desc: 'Gun to the chest, cylinder out, shells shaken loose, six fresh rounds thumbed in.' }, (A, u) => {
  const k = win(u, 0.06, 0.9, 0.14); A.body({ rx: 0.18 * k, ry: 0.06 });
  A.hand(R, lerp([-0.18, 1.0, 0.3], [-0.05, 1.18, 0.28], k), tw(-1.2 * k));
  const kl = sm(0.25, 0.75, k); A.hand(L, lerp([0.24, 0.9, 0.05], [0.06 + 0.04 * osc(u, 6) * kl, 1.2 + 0.03 * osc(u, 6, 0.25) * kl, 0.28], kl));
  A.rot('revolver', [0, 0, -0.9 * win(u, 0.2, 0.35, 0.04)]);
});
def('pistol_whip', { name: 'Pistol whip', cat: 'lead', dur: 1.3, loop: false, role: 'heavy', props: ['pistol'], desc: 'Wind up high, and the butt of the gun brought down hard.' }, (A, u) => {
  const up = win(u, 0.0, 0.4, 0.2), hit = ease(0.35, 0.49, u);
  A.body({ rx: 0.35 * hit - 0.08 * up, ry: 0.3 * up - 0.3 * hit, z: 0.08 * hit, feet: 0.06 }); A.foot(L, [0.14, 0.02, 0.2]);
  A.hand(R, key(u, [[0, [-0.18, 1.0, 0.3]], [0.2, [-0.35, 1.9, -0.05]], [0.35, [-0.33, 1.92, -0.02]], [0.41, [-0.15, 1.65, 0.45]], [0.49, [0.0, 1.0, 0.6]], [1, [0.0, 1.0, 0.6]]]), { tw: 1.2, pole: [0.6, -0.6, -0.4] }); A.hand(L, [0.3, 1.15, 0.25]);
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
  const wind = win(u, 0.1, 0.45, 0.15), thr = ease(0.42, 0.55, u), rel = 0.52;
  A.body({ ry: 0.6 * wind - 0.4 * thr * (1 - ease(0.8, 1, u)), rx: -0.12 * wind + 0.3 * thr * (1 - ease(0.8, 1, u)), z: 0.1 * thr, feet: 0.06 });
  A.foot(L, [0.15, 0.02 + 0.06 * wind, 0.3 * thr]);
  A.hand(R, key(u, [[0, [-0.25, 1.0, 0.3]], [0.1, [-0.25, 1.0, 0.3]], [0.2, [-0.48, 1.25, 0.05]], [0.3, [-0.38, 1.65, -0.4]], [0.42, [-0.36, 1.7, -0.32]], [0.47, [-0.3, 1.9, 0.05]], [rel, [-0.1, 1.75, 0.5]], [0.8, [0.05, 0.95, 0.45]], [1, [0.05, 0.95, 0.45]]]), { pole: [0.6, 0.3, 0.3] }); // (wound back out round the side — a straight line back ran the hand through the shoulder, and the folded elbow dropped — over the top in an arc, and through; the elbow up and out all the way, as a thrower's is, not left to swing in behind the back)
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
  A.hand(R, [-0.1 - 0.35 * s, 1.25 + 0.05 * s, 0.5 - 0.1 * mag(s)], tw(1.6)); A.hand(L, [0.25, 1.3, 0.3]);
});
def('machete_attack', { name: 'Machete chop', cat: 'lead', dur: 1.3, role: 'cutter', props: ['machete'], desc: 'The machete raised overhead and brought down with everything.' }, (A, u) => {
  const up = win(u, 0.0, 0.45, 0.25), dn = ease(0.41, 0.55, u) * (1 - ease(0.75, 1, u));
  A.body({ rx: -0.1 * up + 0.45 * dn, ry: 0.15 * up, z: 0.1 * dn, feet: 0.07 }); A.foot(L, [0.15, 0.02, 0.22]);
  A.hand(R, key(u, [[0, [-0.2, 1.05, 0.35]], [0.35, [-0.15, 2.0, -0.1]], [0.41, [-0.15, 2.0, -0.08]], [0.47, [-0.1, 1.8, 0.45]], [0.55, [-0.02, 0.85, 0.65]], [0.75, [-0.02, 0.85, 0.65]], [1, [-0.2, 1.05, 0.35]]]), { pole: [0.6, -0.6, -0.4] }); A.hand(L, [0.28, 1.2, 0.3]); // (up, then over and down in an arc)
});
def('cover', { name: 'Behind cover', cat: 'lead', dur: 3.6, role: 'police', cam: { y: 0.8, dist: 5, yaw: 1.6 }, props: [{ id: 'cover', at: [0, 0, 0] }, ...pistolProps()], desc: 'Crouched behind the crates, pistol up, leaning out to peek and ducking back.' }, (A, u) => {
  A.show('flash', false); const pk = win(u, 0.3, 0.7, 0.12);
  SQUAT(A, { y: 0.55 + 0.25 * pk, rx: 0.2 - 0.1 * pk, x: -0.06 * pk, rz: 0.18 * pk });
  A.hand(R, lerp([-0.08, 1.15, 0.28], [-0.12, 1.45, 0.62], pk)); A.hand(L, lerp([0.05, 1.1, 0.25], [0.02, 1.42, 0.58], pk));
});
def('blind_fire', { name: 'Blind fire', cat: 'lead', dur: 1.5, role: 'gangster', cam: { y: 0.8, dist: 5, yaw: 1.6 }, props: [{ id: 'cover', at: [0, 0, 0] }, ...pistolProps()], desc: 'Head down, gun hand over the top of the crates, firing wild.' }, (A, u) => {
  SQUAT(A, { y: 0.5, rx: 0.4 }); const r = pos(osc(u, 3)) ** 4; void r;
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
  const d = key(u, [[0, 0], [0.8, 1], [1, 0]]), pat = 0.04 * mag(osc(u, 8));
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
  const b = mag(osc(u, 2)); A.body({ y: 0.88 - 0.035 * b, rx: 0.15, ry: -0.25 + 0.05 * osc(u, 1), feet: 0.07 });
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
def('block', { cam: CAM_FIGHT, name: 'Block', cat: 'brawl', dur: MOCAP.block.dur, role: 'boxer', desc: 'Guard up, forearms snapped in over the face, a flinch, and back to the guard. (Motion-captured.)' }, MC('block'));
def('drop_kick', { cam: CAM_FIGHT, name: 'Drop kick', cat: 'brawl', dur: MOCAP.drop_kick.dur, loop: false, role: 'heavy', desc: 'A run-up hop, both feet launched into him, and down hard on the ground. (Motion-captured.)' }, MC('drop_kick'));
def('knee_combo', { cam: CAM_WIDE, name: 'Flying knee', cat: 'brawl', dur: MOCAP.knee_combo.dur, loop: false, move: MOCAP.knee_combo.move, role: 'boxer', desc: 'A leaping knee, and on top of him on the ground with the fists. (Motion-captured.)' }, MC('knee_combo'));
def('hit_body', { name: 'Hit: gut', cat: 'brawl', dur: 1.6, loop: false, role: 'townsman', desc: 'Doubled over from a punch to the stomach, a stagger back, straightening up.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.08, 1], [0.5, 0.8], [1, 0]]);
  A.body({ rx: 0.6 * k, z: -0.12 * k, y: 0.9 - 0.12 * k }); A.foot(R, [-A.HX, 0.02, -0.2 * ease(0, 0.2, u) * (1 - ease(0.6, 1, u))]);
  A.hand(L, [0.07, 0.18, 0.17], T); A.hand(R, [-0.07, 0.15, 0.18], T);
});
def('hit_head', { name: 'Hit: jaw', cat: 'brawl', dur: 1.4, loop: false, role: 'heavy', desc: 'Head snapped round by a punch, a reeling step, a hand to the jaw.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.06, 1], [0.4, 0.6], [1, 0]]);
  A.body({ rx: -0.25 * k, ry: 0.5 * k, rz: 0.2 * k, x: 0.06 * k }); A.foot(L, [A.HX + 0.12 * ease(0.05, 0.3, u) * (1 - ease(0.7, 1, u)), 0.02, -0.08 * k]);
  const jaw = ease(0.15, 0.32, u) * (1 - ease(0.78, 0.98, u));
  A.hand(L, [0.45 * k + 0.26 * (1 - k), 1.2 * k + 0.86 * (1 - k), 0.1]); A.reach(R, A.face('cheekR', [-0.01, -0.035, -0.01]), jaw, { from: [-0.26, 0.9, 0.05], at: 'palm' }); A.orient(R, [0, 1, 0], [1, 0, -0.5], true, jaw); // (a hand up to the jaw, and down again)
});
def('shot_hit', { name: 'Hit: shot', cat: 'brawl', dur: 1.8, loop: false, role: 'gangster', desc: 'Jerked back by a bullet in the shoulder, clutching it, staying up.' }, (A, u) => {
  const k = key(u, [[0, 0], [0.05, 1], [0.3, 0.5], [1, 0.35]]);
  A.body({ rx: -0.3 * k + 0.25 * ease(0.3, 1, u), ry: -0.4 * k, z: -0.1 * k, y: 0.9 - 0.06 * ease(0.3, 1, u) }); A.foot(L, [A.HX, 0.02, -0.15 * k]);
  A.hand(L, lerp(lerp([0.26, 0.86, 0.03], [0.3, 1.3, 0.1], ease(0, 0.06, u)), A.toBody([-0.2, 0.42, 0.14]), ease(0.1, 0.25, u))); // (flung up by the hit, then clutching the wound)
  A.hand(R, lerp(lerp([-0.26, 0.86, 0.03], [-0.4, 1.5, 0.1], ease(0, 0.06, u)), [-0.3, 0.95, 0.15], ease(0.2, 0.4, u)));
});
def('death_back', { name: 'Death: thrown back', cat: 'brawl', dur: 2.4, loop: false, role: 'gangster', cam: { target: [0, 0.6, -0.5], dist: 5.4, pitch: 0.35 }, desc: 'Hit in the chest: thrown back, knees going, and down flat on the cobbles.' }, (A, u) => {
  const jolt = key(u, [[0, 0], [0.06, 1], [0.3, 0.6], [0.7, 0]]), knees = ease(0.1, 0.35, u) * (1 - ease(0.5, 0.75, u)), f = ease(0.32, 0.72, u) ** 1.6;
  A.body({ rx: -0.35 * jolt, y: 0.9 - 0.18 * knees, z: -0.05 * knees });
  A.foot(R, [-A.HX - 0.06 * f, 0.02 + 0.2 * ease(0.75, 0.9, u), 0.2 * ease(0.75, 0.9, u)]); A.foot(L, [A.HX + 0.08 * f, 0.02, 0]);
  const arms = ease(0.0, 0.2, u);
  A.hand(L, lerp([0.26, 0.86, 0.03], [0.55, 1.45 + 0.2 * f, 0.1], arms)); A.hand(R, lerp([-0.26, 0.86, 0.03], [-0.62, 1.2 + 0.2 * f, 0.15], arms));
  FALL(A, f, -1, { z: -0.25 * f });
});
def('death_crumple', { name: 'Death: crumple', cat: 'brawl', dur: 3, loop: false, role: 'townsman', cam: { target: [0, 0.5, 0.6], dist: 5.4, pitch: 0.35 }, desc: 'Clutching the stomach, down to the knees, and forward onto the face.' }, (A, u) => {
  const cl = ease(0, 0.12, u), kn = ease(0.15, 0.4, u) * (1 - ease(0.6, 0.85, u)), f = ease(0.45, 0.8, u) ** 1.7;
  A.body({ rx: 0.35 * cl * (1 - f), y: 0.9 - 0.37 * kn, z: 0.02 * kn });
  A.foot(L, lerp([A.HX, 0.02, 0], [0.11, 0.06, -KNEEL_FOOT], kn)); A.foot(R, lerp([-A.HX, 0.02, 0], [-0.11, 0.06, -KNEEL_FOOT], kn));
  A.hand(L, lerp(A.toBody([0.07, 0.18, 0.17]), [0.35, 1.7, 0.2], sm(0.2, 0.8, f)), { pole: [1, 0, 0.3] }); A.hand(R, A.toBody([-0.07, 0.15, 0.18])); // (the left arm flung out ahead to meet the ground, its elbow out to the side: left to itself it swung round the arm as the hand passed the shoulder)
  FALL(A, f, 1, { z: 0.4 * kn + 0.2 * f });
});
def('wounded_crawl', { name: 'Wounded crawl', cat: 'brawl', dur: 2.4, move: 0.25, role: 'rebel', cam: CAM_FLOOR_F, desc: 'Face down, dragging forward on the elbows, one leg useless.' }, (A, u) => {
  const s = osc(u, 1); A.body({ y: 0.9, ry: 0.06 * s });
  A.hand(L, [0.24, 1.8 + 0.16 * s, -0.04], { pole: [0.45, 0, 1] }); A.hand(R, [-0.24, 1.8 - 0.16 * s, -0.04], { pole: [0.45, 0, 1] }); A.foot(L, [0.16, 0.18 + 0.14 * pos(s), -0.04], { pole: [1, 0, -0.4] }); A.foot(R, [-0.14, 0.02, -0.02]);
  FALL(A, 1, 1, { z: 0.03 * s });
});
def('dodge_roll', { name: 'Dive & roll', cat: 'brawl', dur: MOCAP.dodge_roll.dur, loop: false, move: MOCAP.dodge_roll.move, role: 'rebel', cam: { dist: 6.4, yaw: 1.45, target: [0, 0.6, 0] }, desc: 'At a sprint, a dive into a forward roll and back up on the feet. (Motion-captured.)' }, MC('dodge_roll'));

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
  jump: { hands: { L: 'open', R: 'open' } },
  push_car: { hands: { L: 'spread', R: 'spread' }, fn: (A) => { A.orient(L, [0.2, 1, 0.1], FW); A.orient(R, [-0.2, 1, 0.1], FW); } },
  // ---- social
  wave: { hands: { R: 'flat' }, fn: (A, u) => A.orient(R, [-0.35 * osc(u, 2), 1, 0], FW) },
  beckon: { hands: { R: 'flat' }, fn: (A, u) => { const k = pos(osc(u, 2, 0.125)); A.shape(R, { flat: 1 - k, claw: k * 0.6, fist: k * 0.4 }); A.orient(R, [0.1, 0.15, 1], UP); } },
  point: { hands: { R: 'point' }, fn: (A) => A.orient(R, [-0.25, 0.2, 1], DN) },
  talk: { hands: { L: { pose: { flat: 0.5 } }, R: { pose: { flat: 0.4 } } }, fn: (A, u) => A.shape(L, 'spread', 0.3 * pos(osc(u, 3))) },
  talk_explain: { hands: { L: { pose: { open: 0.5, flat: 0.5 } }, R: { pose: { open: 0.5, flat: 0.5 } } }, fn: (A, u) => { const sw = osc(u, 2), both = win(u, 0.72, 0.96, 0.08), oL = pos(sw) * (1 - both) + both, oR = pos(-sw) * (1 - both) + both; A.orient(L, [0.35, 0.1, 1], UP, false, 0.35 + 0.6 * oL); A.orient(R, [-0.35, 0.1, 1], UP, false, 0.35 + 0.6 * oR); A.shape(L, 'spread', 0.3 * oL).shape(R, 'spread', 0.3 * oR); } },
  talk_animated: { hands: { L: { pose: { flat: 0.6 } }, R: { pose: { flat: 0.5 } } }, fn: (A, u) => { const sp = win(u, 0.55, 0.82, 0.08); A.shape(L, 'spread', Math.max(0.6 * sp, 0.35 * pos(osc(u, 3)))).shape(R, 'spread', Math.max(0.6 * sp, 0.3 * pos(osc(u, 4, 0.1)))); A.orient(L, [0.5, 0.3, 1], [0.2, 0.6, 0.6], false, sp); A.orient(R, [-0.5, 0.3, 1], [-0.2, 0.6, 0.6], false, sp); } },
  talk_reserved: { hands: { L: { pose: 'claw', flex: 0.35 }, R: { pose: { flat: 0.6, open: 0.4 } } }, fn: (A) => A.orient(R, [-0.25, 0, 1], DN, false, 0.7) },
  talk_point: { hands: { L: { pose: 'fist', flex: 0.5 }, R: 'point' }, fn: (A, u) => { const up = win(u, 0.62, 0.95, 0.08); A.orient(R, lerp([-0.2, 0.15, 1], [0.05, 1, 0.15], up), lerp(DN, INR, up)); } },
  argue: { hands: { L: 'flat', R: 'flat' }, fn: (A, u) => A.shape(R, 'spread', 0.5 * pos(-osc(u, 4, 0.125))) },
  laugh: { hands: { L: 'flat', R: 'flat' }, fn: (A) => A.orient(L, [-0.7, -0.5, 0], BK, true) },
  shrug: { hands: { L: 'open', R: 'open' }, fn: (A, u) => { const s = key(u, [[0, 0], [0.2, 1], [0.7, 1], [0.9, 0], [1, 0]]); A.shape(L, 'spread', 0.6 * s).shape(R, 'spread', 0.6 * s); A.orient(L, [0.4, 0, 1], UP, false, sm(0.1, 0.6, s)); A.orient(R, [-0.4, 0, 1], UP, false, sm(0.1, 0.6, s)); } },
  think: { hands: { R: { pose: { claw: 0.6, point: 0.4 }, flex: -0.2 }, L: 'cup' } },
  tip_hat: { hands: { R: 'open' }, fn: (A, u) => A.shape(R, 'pinch', win(u, 0.2, 0.65, 0.1)) },
  bow: { hands: { R: 'flat', L: 'open' }, fn: (A) => A.orient(R, [1, 0.3, 0], BK, true) },
  salute: { hands: { R: 'flat', L: 'flat' }, fn: (A, u) => { A.orient(L, DN, INL); A.orient(R, [1, 0.35, 0.1], [0, -0.45, 0.9], true, ease(0.18, 0.3, u) * (1 - ease(0.66, 0.8, u))); } }, // (turned as the hand nears the brow and back as it comes down, each over the whole move: a quicker turn rolled the elbow out and in again)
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
  peanuts: { hands: { L: 'cup' }, fn: (A, u) => { A.orient(L, [0, 1, 0.2], [-1, 0, 0.3], true, sm(0.15, 0.85, win(u, 0.05, 0.42, 0.08))); A.shape(R, 'open', 1 - ease(0.42, 0.5, u) + ease(0.94, 1, u)); } },
  shoeshine: { hands: { L: 'claw', R: 'claw' }, fn: (A) => { A.orient(L, [0, -0.3, 1], DN); A.orient(R, [0, -0.3, 1], DN); } },
  photo: { hands: { L: 'cup', R: { pose: { cup: 0.6, point: 0.4 } } } },
  sleep: { hands: { L: 'open', R: 'open' }, fn: (A) => { A.orient(L, [-1, 0.4, 0], FW, true); A.orient(R, [1, 0.4, 0], FW, true); } }, // palms cradling the back of the head
  pitch: { hands: { L: 'cup' }, fn: (A, u) => { if (u > 0.6) A.shape(R, 'spread', ease(0.6, 0.7, u)); } },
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
  dice: { hands: { L: 'flat' }, fn: (A, u) => { A.orient(L, [-0.3, -0.2, 1], DN); if (u > 0.55) A.shape(R, 'spread', ease(0.55, 0.62, u)); } },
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
  death_back: { hands: { L: 'spread', R: 'spread' }, fn: (A, u) => { const r = ease(0.7, 1, u); A.shape(L, 'open', r).shape(R, 'open', r); } },
  death_crumple: { hands: { L: 'claw', R: 'claw' }, fn: (A, u) => A.shape(L, 'spread', ease(0.5, 0.8, u)) },
  wounded_crawl: { hands: { L: 'claw', R: 'claw' }, fn: (A) => { A.orient(L, [-0.15, 1, 0], FW, true); A.orient(R, [0.15, 1, 0], FW, true); } }, // (the torso's frame before the fall: up is ahead, forward is the ground)
  dodge_roll: { hands: { L: 'fist', R: 'fist' } }, drop_kick: { hands: { L: 'fist', R: 'fist' } }, knee_combo: { hands: { L: 'fist', R: 'fist' } },
  excited: { hands: { L: 'fist', R: 'fist' } },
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
  jump: [[0, 'Focus'], [0.7, 'Excited'], [1.35, 'Smile']],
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
  fire_pistol: [[0, 'Focus'], [0.056, 'Flinch'], [0.2, 'Focus']],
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
  dodge_roll: [[0, 'Focus'], [0.15, 'Flinch'], [0.85, 'Focus']],
  drop_kick: [[0, 'Focus'], [0.8, 'Yell'], [1.5, 'Pain', 0.6], [2.4, 'Angry']], knee_combo: [[0, 'Focus'], [0.5, 'Yell'], [1.6, 'Angry']], excited: [[0, 'Excited'], [2.2, 'Laugh', 0.8], [3.6, 'Excited']],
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
  if (!c._gaze) c._gaze = (GAZE[c.id] || c.gaze || [[0, GAZE_BY_CAT[c.cat] || 'around']]).map(([t, to]) => {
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

// ================================================================== CLIPS FROM OUTSIDE
// More clips, written in their own modules (src/rpg/… — swords, bows and spells; a game's own) the way the ones above
// are, and found by everything that lists clips (CLIP_IDS, clipsIn, CATEGORIES, the galleries):
//   defineClip('sword_slash', { name, cat: 'melee', dur, loop, props, hands, handFn, face, gaze, events, … }, (A, u, t) => …);
//   addCategory('melee', 'Melee: blades & shields', 'ahead');   // a gallery heading, and where its clips look
// meta.face is an expression timeline ([[s, 'Angry'], …], as FACES), meta.hands / meta.handFn the hands (as HANDS),
// meta.gaze the eyes (as GAZE) — each checked as those are. KIT is the authoring kit the clips above use.
export function addCategory(id, name, gaze = null) {
  if (!CATEGORIES.some((c) => c[0] === id)) CATEGORIES.push([id, name]);
  if (gaze) GAZE_BY_CAT[id] = gaze;
}
export function defineClip(id, meta, fn) {
  const fresh = !CLIPS[id]; def(id, meta, fn); const c = CLIPS[id];
  if (c.face) for (const [t, n] of c.face) { if (!EXPR[n]) throw new Error(`anims: ${id}: no expression ${n}`); if (t > c.dur + 1e-6) throw new Error(`anims: ${id}: face key at ${t} s is past the clip`); }
  if (c.gaze) for (const [t, to] of c.gaze) { const b = typeof to === 'string' ? to.split('+')[0] : to; if (!Array.isArray(b) && !GAZE_TO.has(b) && !String(b).startsWith('prop:')) throw new Error(`anims: ${id}: no gaze target ${to}`); if (t > c.dur + 1e-6) throw new Error(`anims: ${id}: gaze key at ${t} s is past the clip`); }
  if (fresh) CLIP_IDS.push(id);
  return c;
}
export const KIT = {
  lerp, clamp, tw, T, elb, POLE_FWD, arc, STAND, SIT, KNEEL1, KNEEL2, KNEEL_FOOT, SQUAT, FALL, GUARD, GL, GR,
  UP, DN, FW, BK, INL, INR, CAM_FIGHT, CAM_SIT, CAM_LOW, CAM_WIDE, CAM_FLOOR_F, CAM_FLOOR_B, PI, TAU,
};
