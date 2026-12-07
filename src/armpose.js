// Rum, Smoke & Lead — how a weapon is held: the arms (and a turn of the torso) laid over whatever the legs are doing,
// for every way of holding a weapon the game registers (registerWeapons below). Used by the player (src/game/combat.js) and the arms
// gallery (dev/weapons.html); written for the animation library's Poser (anims.js), whose two-bone IK puts
// a hand where it's asked. Targets are in the person's own frame (x their left, y up, z forward).
//
//   P.use(holdSpecs(id)); setRests(P);        // when the weapon changes
//   poseArms(P, WEAPONS[id], s);              // every frame, after the body's own pose (walk, idle…)
//   s: { pitch (radians, + up), kick (0..1), mode: 'aim' | 'reload' | 'swing' | 'throw', u (0..1 through it), alt,
//        fp (seen from your own eyes), ads (down the sights),
//        and for the blows: n (1, 2, 3 in a combo), fin, heavy (0..1), charge (0..1 held at the top), speed (m/s over
//        the ground: standing, the feet take a stance and step in), dt (s, for the easing) }
// The blows (mode 'swing'), each its own: 'punch' (left and right), 'stab' (the switchblade, low and in), 'chop'
// (machete and sap, over and down), 'swing' (the bat), and the found ones — 'slash' (the chaveta: forehand, then
// backhand across the body), 'hook' (the stevedore's hook: overhand, bite, drag it back), 'pick' (the ice pick,
// point down from over the head), 'lunge' (the sword cane: en garde, then the fencer's lunge), 'baton' (the
// nightstick: high-right to low-left, then back the other way) and 'smash' (the tire iron, both hands, over the head
// and down). HIT_U says when in each the blow lands (src/game/combat.js hits then).
import * as THREE from './three.js';
import { handShape, handFlex } from './people.js';
import { PopFilter } from './popfilter.js';
import { haftEnds } from './anims.js';

// The game's arsenal, plugged in with registerWeapons() (the package knows how to hold things, not what a game's
// guns are): models — id → { two (two-handed), muzzle, … } (Rum, Smoke & Lead: src/game/weaponmodels.js MODELS);
// weapons — id → { cal (a gun's calibre), … } (its src/story/weapons.js WEAPONS). Call it before holdSpecs/poseArms.
const MODELS = {}, WEAPONS = {};
// blows: 'line' to key melee by the weapon's line and edge (poseBlow, below: the weapon laid along an authored line, its
// edge leading the cut, polearms worked two-handed — MODELS[id].edge / twoGap / pole), or 'wrist' (the default: the
// weapon pitched at the wrist, as v0.1 did — wristPoseBlow). MODELS[id].line (true / false) overrides it for one weapon.
let BLOWS = 'wrist';
export function registerWeapons({ models, weapons, blows } = {}) { if (models) Object.assign(MODELS, models); if (weapons) Object.assign(WEAPONS, weapons); if (blows) BLOWS = blows; }
export const blowStyle = (id) => { const m = MODELS[id]; return m && m.line !== undefined ? (m.line ? 'line' : 'wrist') : BLOWS; };

const PI = Math.PI, TAU = PI * 2, PV = 1.4; // the pitch pivot: about shoulder height
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, f) => a.map((x, i) => x + (b[i] - x) * f);
const add = (a, b) => a.map((x, i) => x + b[i]);
// turn a point about the shoulder line by pitch (+ is up)
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _m = new THREE.Matrix4(), _z = new THREE.Vector3(), _o = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const rp = (p, pitch) => { const dy = p[1] - PV, z = p[2], c = Math.cos(pitch), s = Math.sin(pitch); return [p[0], PV + dy * c + z * s, -dy * s + z * c]; };

export const isGun = (W) => !!W && !!W.cal;
export const isTwoHanded = (id) => !!(MODELS[id] && MODELS[id].two);

// the props for holding weapon id in the hands (and its muzzle flash)
export function holdSpecs(id) {
  const M = MODELS[id]; if (!M) return [];
  const gun = !!M.muzzle && !!(WEAPONS[id] && WEAPONS[id].cal); // (a blade's or a club's 'muzzle' is only its business end)
  if (M.two) return [{ id: 'w_' + id, hand: 'R', to: 'L' }, { id: 'flash', hand: 'R', to: 'L', off: M.muzzle }];
  const out = [{ id: 'w_' + id, hand: 'R' }];
  if (gun) out.push({ id: 'flash', hand: 'R', off: M.muzzle });
  if (id === 'molotov' || id === 'dynamite') out.push({ id: 'flame', hand: 'R', off: M.muzzle });
  return out;
}
// a long gun slung across the back while holstered
export function slungSpecs(id) {
  const M = MODELS[id]; if (!M || !M.two) return [];
  return [{ id: 'w_' + id + '#back', torso: [0.02, 0.3, -0.17], rot: [-PI / 2, 0, 0.6], back: true }];
}
// Poser.rest() sets each prop's place in its holder; a weapon laid over a live pose never calls rest(), so this does
export function setRests(P) {
  for (const a of P.active) {
    a.holder.position.fromArray(a.off); a.holder.rotation.order = a.id.endsWith('#back') ? 'ZYX' : 'XYZ';
    a.holder.rotation.set(a.rot[0], a.rot[1], a.rot[2]); a.holder.scale.setScalar(a.scale);
    a.obj.visible = true; a.socket.visible = true;
    if (a.id === 'flash') a.obj.visible = false;
  }
}

// the holds that are blows (src/game/combat.js: blades, clubs, fists)
export const MELEE = new Set(['punch', 'stab', 'chop', 'swing', 'slash', 'hook', 'pick', 'lunge', 'baton', 'smash']);
// first person: a hand target from the third-person blow, brought up and round into the view: up nearer the eye,
// spread a little to frame what's in front, never behind the shoulder, the heights squeezed so an overhead wind-up
// stays on screen, and the whole turned about the shoulders by the look's pitch
const FP_DROP = 0.14;
export function fpMelee(p, pitch) {
  const y = 1.38 + (p[1] - 1.36) * 0.5, z = Math.max(p[2], 0.22) + 0.02, x = Math.max(-0.42, Math.min(0.42, p[0] * 1.3));
  return rp([x, Math.min(y, 1.78), z], pitch * 0.85);
}
export const HIT_U = { punch: 0.28, stab: 0.28, chop: 0.45, swing: 0.42, slash: 0.32, hook: 0.42, pick: 0.46, lunge: 0.3, baton: 0.34, smash: 0.5 };

// ---------------------------------------------------------------- the blows
// Every blade, club and fist is keyed the way an animator blocks a strike (after Richard Williams, the 12 principles,
// and what fighting games do): GUARD → ANTICIPATION (a little give the other way) → the TOP of the wind-up (eased
// into and held: a charged blow waits here, coiling tighter) → the SMEAR (the fastest frame, out wide on an arc, not a
// straight line) → IMPACT at HIT_U (passing straight through it, never stopping on it) → the FOLLOW-THROUGH (well
// past the target, the body wrapped round after it) → a SETTLE (a moving hold, half-way home) → GUARD.
// The keys are a monotone cubic (anims.js key()): slow in to the extremes, fast through the passing keys.
// The body works as a chain, the way a thrown punch or a swung blade really does: the hips and torso LEAD (keyed a
// little ahead), the hand follows, the blade at the wrist DRAGS behind (keyed a little late) and then whips through
// past the hand — overlapping action. The weight shifts back on the wind-up (the front foot lifts) and steps in on
// the blow (squash on the impact, stretch at the top). A combo varies the blow (s.n: 1, 2, 3 — the third the
// finisher), and a finisher or a heavy blow is the same blow EXAGGERATED. Anything that jumps (a chained blow
// cutting in, a new weapon, a swing starting) is eased out by inertialisation: the offset from where the pose was is
// lerped away over BLOW_TAU, so nothing pops and nothing lags the blow itself.
const BLOW_TAU = 0.07, BODY_LEAD = 0.03, BLADE_LAG = 0.02, WIND = 0.6;
// the top of each wind-up (as u): where a held blow waits for its charge (src/game/combat.js); the strike is the rest of
// the way to HIT_U — long enough that the eye follows it (a hand at 8–15 m/s, a real punch or cut), short enough to snap
// (the quick little weapons — the chaveta, the nightstick, the switchblade — wind up less, to leave the strike room)
const WIND_OF = { slash: 0.5, baton: 0.5, stab: 0.5 };
export const WIND_U = Object.fromEntries(Object.entries(HIT_U).map(([k, h]) => [k, (WIND_OF[k] ?? WIND) * h]));
// where an ankle is now, in the person's frame (the end of the shin: what Poser.foot places)
// (and o[3]: how its foot is pitched, rad, + toes up)
const _am = new THREE.Matrix4(), _ap = new THREE.Vector3(), _aL = [0, 0, 0, 0], _aR = [0, 0, 0, 0];
const _aq = new THREE.Quaternion();
function pitchNow(P, sd) { const L = P.limb(sd), an = P.R['ankle' + sd]; _aq.copy(L[1].quaternion).multiply(L[4].quaternion); if (an) _aq.multiply(an.quaternion); return Math.asin(Math.max(-1, Math.min(1, _ap.set(0, 0, 1).applyQuaternion(_aq).y))); }
function ankleNow(P, sd, o) { const L = P.limb(sd), leg = L[1], kn = L[4]; leg.updateMatrix(); kn.updateMatrix(); _ap.set(0, -0.44, 0).applyMatrix4(_am.multiplyMatrices(leg.matrix, kn.matrix)); o[0] = _ap.x; o[1] = _ap.y; o[2] = _ap.z; o[3] = pitchNow(P, sd); return o; }
const STANCE_F = [0.03, 0.02, 0.13], STANCE_B = [-0.05, 0.02, -0.15]; // (the fighting stance: left foot in front, offsets from the hip)
// poses keyed at the eight beats of a blow: [guard, anticipation, top, smear, impact, follow-through, settle?]
// (null: as the one before; no settle: 40% of the way from the follow-through back to the guard)
function beats(h, wnd = WIND) {
  const tp = wnd * h, ft = Math.min(0.9, h + 0.16);
  return [0, 0.38 * tp, tp, tp + 0.5 * (h - tp), h, ft, ft + (1 - ft) * 0.42, 1];
}
function seq(list, U) {
  const v = []; for (let i = 0; i < 7; i++) v.push(list[i] == null ? (i === 6 ? null : v[i - 1]) : list[i]);
  if (v[6] == null) v[6] = Array.isArray(v[0]) ? lerp(v[5], v[0], 0.4) : v[5] + (v[0] - v[5]) * 0.4;
  return [[U[0], v[0]], [U[1], v[1]], [U[2], v[2]], [U[3], v[3]], [U[4], v[4]], [U[5], v[5]], [U[6], v[6]], [U[7], v[0]]];
}
// key a channel through the beats: a smooth monotone cubic (anims.js key)
function kv(u, ks) {
  const n = ks.length; if (u <= ks[0][0]) return ks[0][1]; if (u >= ks[n - 1][0]) return ks[n - 1][1];
  let i = 0; while (i < n - 2 && u > ks[i + 1][0]) i++;
  const [t0, v0] = ks[i], [t1, v1] = ks[i + 1], hh = Math.max(1e-6, t1 - t0), f = (u - t0) / hh, f2 = f * f, f3 = f2 * f;
  const h00 = 2 * f3 - 3 * f2 + 1, h10 = f3 - 2 * f2 + f, h01 = -2 * f3 + 3 * f2, h11 = f3 - f2;
  const sl = (j, c) => { if (j <= 0 || j >= n - 1) return 0; const [ta, a] = ks[j - 1], [tb, b] = ks[j], [tc, d] = ks[j + 1];
    const hp = Math.max(1e-6, tb - ta), hn = Math.max(1e-6, tc - tb), dp = (b[c] - a[c]) / hp, dn = (d[c] - b[c]) / hn;
    if (dp * dn <= 0) return 0; const w1 = 2 * hn + hp, w2 = hn + 2 * hp; return (w1 + w2) / (w1 / dp + w2 / dn); };
  return v0.map((x, c) => x * h00 + v1[c] * h01 + hh * (sl(i, c) * h10 + sl(i + 1, c) * h11));
}
// body channel: [ry turn (+ to the left), rx lean in, rz tilt, dy (squash / stretch), dz (into the blow)]
// f: the front (left) foot [lift, step forward]; d: the LINE of the weapon — the way the handle runs from the fist to the
// business end, in the person's frame (x their left, y up, z forward), keyed like the hands. It is the weapon's angle,
// authored, not left to whatever the arm's IK made of the wrist: the hand is turned to carry it there (forearm roll,
// shoulder, wrist, no further than they go) and the weapon laid along it. Out of the line falls the EDGE: the blade
// (the axe's bit, the bat's face, the pick, the hook) turned to face the way the swing is carrying it — round the axis
// the line turns about from the top of the wind-up to the follow-through — so the edge leads the cut, the back leads
// the wind-up, and a backhand rolls the blade over. e: where the edge faces when the line hardly turns (a thrust, a
// lunge; default down)
// each blow: r, l the hands' beats; b, d, f; pr, pl the elbows' poles; two (both hands on the handle: the left this far
// along the line from the right, − towards the butt); aim (the point held level along the line)
function blowOf(hold, n) {
  switch (hold) {
    case 'punch':
      if (n === 2) return { // the left hook: cocked out wide, round on a flat arc, the hips turning it over
        r: [[-0.13, 1.33, 0.26], null, [-0.15, 1.37, 0.22], null, [-0.15, 1.38, 0.2], null],
        l: [[0.13, 1.36, 0.3], [0.17, 1.3, 0.22], [0.32, 1.36, 0.16], [0.32, 1.44, 0.5], [0.02, 1.46, 0.64], [-0.13, 1.42, 0.46]],
        b: [[0, 0.08, 0, 0, 0], [0.06, 0.06, 0, -0.02, 0], [0.38, 0.06, 0.04, -0.04, -0.02], [0.08, 0.1, 0, -0.04, 0.03], [-0.42, 0.15, -0.04, -0.05, 0.06], [-0.6, 0.17, -0.05, -0.05, 0.06]],
        f: [[0, 0], null, [0.02, 0.02], [0, 0.08], [0, 0.12], null],
        pr: [0.3, -1, -0.4], pl: [0.9, -0.5, -0.4] };
      if (n === 3) return { // the uppercut: dipped low and coiled, then driven up from the legs, rising onto it
        r: [[-0.13, 1.33, 0.26], [-0.14, 1.22, 0.22], [-0.17, 1.02, 0.24], [-0.09, 1.2, 0.5], [-0.03, 1.6, 0.56], [-0.03, 1.72, 0.44]],
        l: [[0.13, 1.36, 0.3], null, [0.14, 1.3, 0.3], null, [0.15, 1.38, 0.2], null],
        b: [[0, 0.08, 0, 0, 0], [-0.08, 0.14, 0, -0.04, 0], [-0.38, 0.32, 0.06, -0.13, 0], [0, 0.16, 0, -0.06, 0.05], [0.36, -0.1, -0.04, 0.03, 0.1], [0.42, -0.17, -0.04, 0.04, 0.1]],
        f: [[0, 0], null, [0, 0.04], [0, 0.12], [0.03, 0.17], [0, 0.17]],
        pr: [0.3, -1, 0.1], pl: [0.3, -1, -0.4] };
      return { // the right cross: chambered back by the jaw, the hips round first, the shoulder through behind it, out and snapped back
        r: [[-0.13, 1.33, 0.26], [-0.15, 1.31, 0.2], [-0.17, 1.31, 0.15], [-0.1, 1.4, 0.46], [-0.03, 1.45, 0.71], [-0.02, 1.44, 0.69], [-0.08, 1.38, 0.44]],
        l: [[0.13, 1.36, 0.3], null, [0.16, 1.37, 0.36], null, [0.15, 1.38, 0.2], null],
        b: [[0, 0.08, 0, 0, 0], [-0.1, 0.06, 0, -0.02, 0], [-0.32, 0.05, 0.03, -0.03, -0.03], [0.1, 0.1, 0, -0.03, 0.04], [0.46, 0.16, -0.03, -0.04, 0.1], [0.5, 0.18, -0.03, -0.04, 0.1]],
        f: [[0, 0], null, [0.03, 0.02], [0.02, 0.12], [0, 0.16], null],
        pr: [0.3, -1, -0.4], pl: [0.3, -1, -0.4] };
    case 'stab':
      if (n === 2) return { // a backhand rip across: the blade carried over to the left shoulder, ripped back across
        r: [[-0.2, 1.05, 0.38], [-0.16, 1.08, 0.42], [0.2, 1.32, 0.28], [0.06, 1.34, 0.62], [-0.3, 1.28, 0.56], [-0.48, 1.2, 0.26]],
        l: [[0.18, 1.3, 0.34], null, [0.26, 1.22, 0.16], null, [0.24, 1.32, 0.38], null],
        b: [[-0.2, 0.15, 0, 0, 0], [-0.24, 0.15, 0, -0.01, 0], [0.38, 0.1, -0.04, 0.01, -0.02], [0.05, 0.16, 0, -0.03, 0.04], [-0.42, 0.2, 0.04, -0.05, 0.07], [-0.58, 0.22, 0.05, -0.06, 0.07]],
        d: [[0.1, 0.25, 1], [0.05, 0.3, 1], [0.6, 0.3, 0.75], [0.2, 0.1, 1], [-0.4, 0, 0.9], [-0.8, -0.1, 0.55]], f: [[0, 0], null, [0.03, 0], [0, 0.1], [0, 0.16], null],
        pr: [0.4, -1, -0.3], pl: [0.3, -1, 0] };
      if (n === 3) return { // overhand, point down: raised by the ear, driven down and in with the weight behind it
        r: [[-0.2, 1.05, 0.38], [-0.21, 1.1, 0.34], [-0.2, 1.62, 0.12], [-0.14, 1.54, 0.46], [-0.05, 1.2, 0.66], [-0.02, 0.98, 0.56]],
        l: [[0.18, 1.3, 0.34], null, [0.22, 1.36, 0.5], null, [0.2, 1.2, 0.3], null],
        b: [[-0.2, 0.15, 0, 0, 0], [-0.18, 0.17, 0, -0.03, 0], [-0.32, -0.12, 0.05, 0.03, -0.03], [-0.05, 0.12, 0, -0.03, 0.05], [0.16, 0.42, -0.03, -0.1, 0.1], [0.2, 0.47, -0.03, -0.12, 0.1]],
        d: [[0.1, 0.25, 1], null, [0, 0.6, 0.8], [0, 0.1, 1], [0, -0.6, 0.8], [0, -0.85, 0.5]], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.16], [0, 0.22], null],
        pr: [0.5, -1, -0.4], pl: [0.3, -1, 0] };
      return { // the gut thrust: drawn back to the hip, the other hand out to grab, the blade driven in as that hand pulls them on to it
        r: [[-0.2, 1.05, 0.38], [-0.22, 1.02, 0.31], [-0.27, 1.0, 0.12], [-0.15, 1.08, 0.5], [-0.05, 1.15, 0.79], [-0.04, 1.16, 0.81], [-0.12, 1.1, 0.56]],
        l: [[0.18, 1.3, 0.34], null, [0.2, 1.3, 0.52], null, [0.18, 1.22, 0.24], null],
        b: [[-0.2, 0.15, 0, 0, 0], [-0.22, 0.14, 0, -0.02, 0], [-0.46, 0.12, 0.03, -0.03, -0.04], [-0.1, 0.2, 0, -0.05, 0.06], [0.16, 0.3, -0.02, -0.07, 0.12], [0.2, 0.32, -0.02, -0.07, 0.12]],
        d: [[0.1, 0.25, 1], null, [0.15, 0.15, 1], [0.1, 0.15, 1], [0.05, 0.1, 1], [0.05, 0.08, 1]], f: [[0, 0], null, [0.03, 0], [0.02, 0.14], [0, 0.22], null],
        pr: [0.4, -1, -0.3], pl: [0.3, -1, 0] };
    case 'chop':
      if (n === 2) return { // the backhand: carried low across to the left hip, then swept up and out flat to the right
        r: [[-0.22, 1.12, 0.36], [-0.18, 1.08, 0.42], [0.3, 1.08, 0.18], [0.18, 1.24, 0.58], [-0.26, 1.34, 0.62], [-0.52, 1.44, 0.18]],
        l: [[0.2, 1.22, 0.3], null, [0.28, 1.36, 0.0], null, [0.36, 1.32, 0.28], [0.34, 1.3, 0.34]],
        b: [[-0.15, 0.08, 0, 0, 0], [-0.2, 0.1, 0, -0.02, 0], [0.55, 0.16, -0.05, -0.05, -0.02], [0.15, 0.12, 0, -0.03, 0.05], [-0.48, 0.08, 0.06, -0.02, 0.09], [-0.78, 0.04, 0.08, 0.0, 0.08]],
        d: [[-0.35, 0.6, 0.72], [-0.15, 0.7, 0.65], [0.7, 0.1, -0.7], [0.6, 0.2, 0.75], [-0.35, 0.25, 0.9], [-0.95, 0.25, -0.1]], f: [[0, 0], null, [0.04, 0], [0.02, 0.16], [0, 0.24], null],
        pr: [0.2, -0.7, -1], pl: [0.3, -1, 0] };
      if (n === 3) return { // the finisher: up on the toes, arched back, the blade straight overhead — and down the middle into a deep crouch
        r: [[-0.22, 1.12, 0.36], [-0.2, 1.0, 0.4], [-0.12, 2.06, -0.18], [-0.1, 1.92, 0.42], [-0.03, 1.02, 0.7], [-0.02, 0.74, 0.58]],
        l: [[0.2, 1.22, 0.3], [0.22, 1.1, 0.32], [0.3, 1.85, 0.1], [0.32, 1.6, 0.2], [0.34, 1.1, -0.2], [0.34, 1.05, -0.3]],
        b: [[-0.15, 0.08, 0, 0, 0], [-0.12, 0.2, 0, -0.08, 0], [-0.25, -0.3, 0.04, 0.05, -0.06], [-0.15, 0.0, 0, 0.0, 0.04], [0.05, 0.42, -0.03, -0.15, 0.14], [0.08, 0.48, -0.03, -0.19, 0.14]],
        d: [[-0.35, 0.6, 0.72], [-0.2, 0.6, 0.75], [0.05, -0.2, -1], [0, 1, 0.05], [0, -0.3, 0.95], [0, -0.9, 0.4]], f: [[0, 0], null, [0.1, 0.04], [0.06, 0.22], [0, 0.32], null],
        pr: [0.5, -1, -0.5], pl: [0.6, -0.8, 0] };
      return { // the forehand cleave: weight back, the blade cocked behind the head, out wide on the arc, down across the body
        r: [[-0.22, 1.12, 0.36], [-0.2, 1.05, 0.41], [-0.34, 1.9, -0.14], [-0.38, 1.62, 0.42], [-0.02, 1.12, 0.68], [0.3, 0.86, 0.3]],
        l: [[0.2, 1.22, 0.3], [0.22, 1.2, 0.33], [0.3, 1.45, 0.44], [0.3, 1.36, 0.36], [0.32, 1.15, 0.0], [0.3, 1.1, -0.18]],
        b: [[-0.15, 0.08, 0, 0, 0], [-0.1, 0.12, 0, -0.03, 0], [-0.62, -0.12, 0.08, 0.02, -0.04], [-0.12, 0.05, 0, -0.02, 0.04], [0.45, 0.3, -0.05, -0.07, 0.1], [0.72, 0.42, -0.08, -0.1, 0.1]],
        d: [[-0.35, 0.6, 0.72], [-0.2, 0.8, 0.55], [0.1, 0.05, -1], [-0.2, 1, 0.15], [0.2, -0.35, 0.9], [0.55, -0.6, 0.55]], f: [[0, 0], null, [0.07, 0.05], [0.03, 0.2], [0, 0.28], null],
        pr: [0.5, -1, -0.3], pl: [0.3, -1, 0] };
    case 'swing': { // the bat: two hands, loaded back with a stride, the hips fire first, the hands drop into the slot, the barrel lags, then whips through and wraps
      const back = n === 2;
      return back ? {
        r: [[-0.26, 1.4, 0.08], [-0.22, 1.36, 0.12], [0.32, 1.52, -0.04], [0.16, 1.24, 0.38], [-0.08, 1.2, 0.6], [-0.42, 1.42, 0.08], [-0.12, 1.12, 0.46]],
        b: [[-0.35, 0.06, 0, 0, 0], [-0.3, 0.06, 0, -0.01, 0], [0.62, 0.02, -0.06, 0.02, -0.04], [0.2, 0.1, 0, -0.04, 0.03], [-0.42, 0.12, 0.04, -0.06, 0.08], [-0.85, 0.08, 0.06, -0.05, 0.06]],
        d: [[-0.15, 0.85, -0.5], [-0.1, 0.9, -0.4], [-0.3, 0.55, -0.8], [0.6, 0.15, -0.78], [0.2, 0.05, 1], [-0.95, 0.2, -0.2]], f: [[0, 0], null, [0.05, 0.03], [0.02, 0.18], [0, 0.22], null],
        two: -0.1, pr: [0.5, -1, -0.3], pl: [0.5, -1, -0.3] } : {
        r: [[-0.26, 1.4, 0.08], [-0.22, 1.36, 0.14], [-0.38, 1.56, -0.14], [-0.27, 1.2, 0.34], [0.0, 1.15, 0.62], [0.4, 1.46, 0.04], [0.08, 1.12, 0.46]],
        b: [[-0.35, 0.06, 0, 0, 0], [-0.28, 0.06, 0, -0.01, 0], [-0.88, 0.0, 0.07, 0.02, -0.05], [-0.2, 0.1, 0, -0.05, 0.03], [0.52, 0.12, -0.04, -0.06, 0.08], [1.08, 0.08, -0.06, -0.06, 0.06]],
        d: [[-0.15, 0.85, -0.5], [-0.1, 0.9, -0.4], [0.3, 0.55, -0.8], [-0.6, 0.15, -0.78], [-0.2, 0.05, 1], [0.95, 0.2, -0.2]], f: [[0, 0], null, [0.09, 0.06], [0.02, 0.22], [0, 0.26], null],
        two: -0.1, pr: [0.5, -1, -0.3], pl: [0.5, -1, -0.3] };
    }
    case 'slash': { // the chaveta: cocked high on one side, drawn across and down to the other on a curve; the next comes back
      if (n === 2) return {
        r: [[-0.22, 1.3, 0.34], [-0.2, 1.27, 0.38], [0.16, 1.5, 0.28], [0.12, 1.36, 0.62], [-0.22, 1.18, 0.6], [-0.46, 1.1, 0.32]],
        l: [[0.2, 1.28, 0.3], null, [0.28, 1.2, 0.12], null, [0.26, 1.24, 0.34], null],
        b: [[-0.15, 0.1, 0, 0, 0], [-0.2, 0.1, 0, -0.02, 0], [0.42, 0.06, -0.05, 0.01, -0.03], [0.1, 0.16, 0, -0.03, 0.05], [-0.45, 0.22, 0.05, -0.05, 0.08], [-0.7, 0.25, 0.06, -0.06, 0.08]],
        d: [[-0.25, 0.5, 0.83], [-0.1, 0.65, 0.75], [0.55, 0.55, -0.6], [0.6, 0.7, 0.4], [-0.35, -0.05, 0.95], [-0.85, -0.4, 0.3]], f: [[0, 0], null, [0.04, 0.02], [0.01, 0.15], [0, 0.2], null],
        pr: [0.2, -0.6, -1], pl: [0.3, -1, 0] };
      const big = n === 3 ? 1.2 : 1;
      return {
        r: [[-0.22, 1.3, 0.34], [-0.2, 1.27, 0.38], [-0.44, 1.5 * big, 0.1], [-0.32, 1.42, 0.56], [0.05, 1.2, 0.62], [0.3, 1.04, 0.4]],
        l: [[0.2, 1.28, 0.3], null, [0.28, 1.36, 0.42], null, [0.26, 1.15, 0.05], null],
        b: [[-0.15, 0.1, 0, 0, 0], [-0.1, 0.12, 0, -0.02, 0], [-0.55, 0.04, 0.06, 0.01, -0.03], [-0.1, 0.12, 0, -0.03, 0.05], [0.5, 0.22, -0.05, -0.05, 0.08], [0.76, 0.26, -0.06, -0.06, 0.08]],
        d: [[-0.25, 0.5, 0.83], [-0.2, 0.65, 0.75], [-0.3, 0.55, -0.75], [-0.55, 0.75, 0.35], [0.35, -0.05, 0.95], [0.85, -0.45, 0.25]], f: [[0, 0], null, [0.05, 0.03], [0.02, 0.16], [0, 0.22], null],
        pr: [0.5, -1, -0.3], pl: [0.3, -1, 0] };
    }
    case 'hook': return { // the gancho: up over the right shoulder, swung down and in so the point bites, then dragged back to the hip
      r: [[-0.2, 1.2, 0.36], [-0.18, 1.14, 0.4], [-0.28, 1.95, 0.0], [-0.22, 1.76, 0.5], [-0.06, 1.3, 0.72], [-0.24, 1.02, 0.16], [-0.22, 1.1, 0.28]],
      l: [[0.22, 1.3, 0.32], null, [0.26, 1.4, 0.4], null, [0.22, 1.2, 0.2], [0.18, 1.12, 0.1]],
      b: [[0, 0.06, 0, 0, 0], [0.05, 0.1, 0, -0.03, 0], [-0.36, -0.1, 0.06, 0.03, -0.03], [-0.1, 0.12, 0, -0.02, 0.05], [0.26, 0.36, -0.03, -0.07, 0.09], [-0.18, -0.08, 0.03, -0.04, -0.05], [-0.06, 0.0, 0, -0.02, -0.01]],
      d: [[-0.2, 0.7, 0.7], [-0.2, 0.75, 0.6], [-0.15, 0.3, -0.95], [-0.1, 1, 0.2], [0, -0.15, 1], [0, -0.55, 0.85], [-0.1, 0.2, 0.98]], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.16], [0, 0.22], [0, 0.08]],
      pr: [0.4, -1, -0.4], pl: [0.3, -1, 0] };
    case 'pick': return { // the ice pick, point down out of the fist: raised high, the other hand up to fend, driven down hard
      r: [[-0.16, 1.3, 0.3], [-0.16, 1.22, 0.32], [-0.14, 2.03, 0.06], [-0.1, 1.82, 0.42], [-0.04, 1.2, 0.6], [-0.02, 1.02, 0.5]],
      l: [[0.2, 1.32, 0.34], [0.2, 1.3, 0.34], [0.26, 1.46, 0.3], null, [0.22, 1.3, 0.2], null],
      b: [[-0.12, 0.06, 0, 0, 0], [-0.1, 0.12, 0, -0.04, 0], [-0.26, -0.15, 0.04, 0.04, -0.02], [-0.06, 0.1, 0, 0, 0.04], [0.14, 0.42, -0.03, -0.09, 0.08], [0.18, 0.5, -0.03, -0.11, 0.08]],
      d: [[-0.15, 0.75, 0.65], [-0.15, 0.8, 0.6], [0, 0.1, -1], [0, 1, 0.15], [0, -0.1, 1], [0, -0.7, 0.7]], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.16], [0, 0.2], null],
      pr: [0.5, -1, -0.5], pl: [0.3, -1, 0] };
    case 'baton': { // the nightstick: high on one side, down across to the other, fast; back the other way; the third straight down
      if (n === 2) return {
        r: [[-0.24, 1.42, 0.24], [-0.22, 1.38, 0.28], [0.08, 1.72, 0.24], [0.14, 1.56, 0.52], [-0.2, 1.1, 0.58], [-0.4, 0.98, 0.34]],
        l: [[0.22, 1.26, 0.28], null, [0.28, 1.2, 0.12], null, [0.26, 1.3, 0.34], null],
        b: [[-0.12, 0.06, 0, 0, 0], [-0.16, 0.08, 0, -0.02, 0], [0.4, -0.04, -0.05, 0.02, -0.03], [0.1, 0.12, 0, -0.02, 0.05], [-0.4, 0.22, 0.04, -0.06, 0.08], [-0.6, 0.26, 0.05, -0.07, 0.08]],
        d: [[-0.2, 0.7, 0.7], [-0.1, 0.75, 0.65], [0.5, 0.5, -0.7], [0.55, 0.75, 0.35], [-0.4, -0.15, 0.9], [-0.8, -0.5, 0.3]], f: [[0, 0], null, [0.04, 0.02], [0.01, 0.15], [0, 0.2], null],
        pr: [0.2, -0.8, -1], pl: [0.3, -1, 0] };
      if (n === 3) return {
        r: [[-0.24, 1.42, 0.24], [-0.22, 1.34, 0.28], [-0.16, 1.9, -0.06], [-0.12, 1.78, 0.42], [-0.04, 1.08, 0.64], [-0.02, 0.9, 0.52]],
        l: [[0.22, 1.26, 0.28], null, [0.28, 1.5, 0.34], null, [0.3, 1.16, 0.0], null],
        b: [[-0.12, 0.06, 0, 0, 0], [-0.1, 0.16, 0, -0.05, 0], [-0.3, -0.24, 0.05, 0.04, -0.05], [-0.1, 0.02, 0, 0, 0.04], [0.1, 0.5, -0.03, -0.12, 0.12], [0.14, 0.56, -0.03, -0.15, 0.12]],
        d: [[-0.2, 0.7, 0.7], [-0.2, 0.6, 0.75], [0, 0.2, -1], [-0.05, 1, 0.1], [0, -0.3, 0.95], [0, -0.85, 0.5]], f: [[0, 0], null, [0.08, 0.04], [0.04, 0.2], [0, 0.28], null],
        pr: [0.5, -1, -0.4], pl: [0.3, -1, 0] };
      return {
        r: [[-0.24, 1.42, 0.24], [-0.22, 1.38, 0.28], [-0.38, 1.78, 0.0], [-0.32, 1.6, 0.46], [0.05, 1.14, 0.6], [0.22, 0.98, 0.4]],
        l: [[0.22, 1.26, 0.28], null, [0.28, 1.36, 0.4], null, [0.26, 1.16, 0.06], null],
        b: [[-0.12, 0.06, 0, 0, 0], [-0.08, 0.1, 0, -0.02, 0], [-0.5, -0.06, 0.06, 0.02, -0.03], [-0.1, 0.1, 0, -0.02, 0.05], [0.42, 0.22, -0.05, -0.06, 0.08], [0.62, 0.26, -0.06, -0.07, 0.08]],
        d: [[-0.2, 0.7, 0.7], [-0.25, 0.75, 0.6], [-0.35, 0.45, -0.8], [-0.5, 0.8, 0.3], [0.35, -0.15, 0.92], [0.8, -0.5, 0.3]], f: [[0, 0], null, [0.05, 0.03], [0.02, 0.16], [0, 0.22], null],
        pr: [0.5, -1, -0.4], pl: [0.3, -1, 0] };
    }
    case 'smash': return { // the tire iron, both hands: a dip, lifted high behind the head (arched back), brought down like an axe into a crouch
      r: [[-0.12, 1.12, 0.36], [-0.1, 1.02, 0.4], [-0.06, 2.06, -0.18], [-0.04, 1.88, 0.42], [-0.02, 0.95, 0.63], [-0.02, 0.8, 0.55]],
      b: [[-0.1, 0.06, 0, 0, 0], [-0.1, 0.18, 0, -0.06, 0], [-0.14, -0.28, 0.02, 0.05, -0.06], [-0.1, 0.0, 0, 0.0, 0.03], [-0.08, 0.56, -0.02, -0.13, 0.09], [-0.08, 0.62, -0.02, -0.17, 0.09]],
      d: [[-0.1, 0.7, 0.7], [-0.1, 0.55, 0.85], [0, -0.35, -0.95], [0, 1, 0], [0, -0.5, 0.87], [0, -0.9, 0.4]], f: [[0, 0], null, [0.06, 0.02], [0.03, 0.14], [0, 0.18], null],
      two: -0.1, pr: [0.5, -1, -0.3], pl: [0.5, -1, -0.3] };
    case 'lunge': {
      if (n === 2) return { // a moulinet cut: the blade whirled back over the shoulder, then a quick diagonal cut, still sideways on
        r: [[-0.16, 1.24, 0.42], [-0.14, 1.2, 0.48], [-0.3, 1.76, -0.06], [-0.3, 1.6, 0.46], [0.02, 1.25, 0.7], [0.22, 1.1, 0.5]],
        l: [[0.26, 1.62, -0.06], null, [0.3, 1.66, -0.12], null, [0.34, 1.46, -0.26], null],
        b: [[-0.5, 0.04, 0, 0, 0], [-0.48, 0.06, 0, -0.02, 0], [-0.78, -0.06, 0.05, 0.02, -0.03], [-0.4, 0.08, 0, -0.03, 0.05], [-0.08, 0.2, -0.04, -0.07, 0.1], [0.1, 0.24, -0.05, -0.08, 0.1]],
        d: [[0.08, 0.06, 1], null, [-0.2, 0.35, -0.92], [-0.35, 0.9, 0.25], [0.3, -0.2, 0.93], [0.6, -0.45, 0.65]], e: [1, 0, 0], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.2], [0, 0.26], null],
        pr: [0.5, -1, -0.3], pl: [1, -0.8, 0.2] };
      const k = n === 3 ? 1.3 : 1; // (the third, the flèche: further, lower, the point rising at the end)
      return { // en garde, the point drawn back an inch, then the lunge: front foot out, the rear arm flung back, all of him behind the point
        r: [[-0.16, 1.24, 0.42], [-0.15, 1.26, 0.36], [-0.2, 1.3, 0.21], [-0.12, 1.33, 0.6], [-0.07, 1.36 + 0.06 * (k - 1), 0.92 + 0.08 * (k - 1)], [-0.06, 1.35 + 0.1 * (k - 1), 0.95 + 0.08 * (k - 1)], [-0.1, 1.3, 0.7]],
        l: [[0.26, 1.62, -0.06], null, [0.24, 1.64, 0.0], null, [0.34, 1.38, -0.3], null],
        b: [[-0.5, 0.04, 0, 0, 0], [-0.5, 0.02, 0, 0.01, 0], [-0.6, 0.0, 0, 0.01, -0.05], [-0.45, 0.08, 0, -0.05, 0.06], [-0.3, 0.18, 0, -0.12 * k, 0.18 * k], [-0.3, 0.2, 0, -0.13 * k, 0.19 * k], [-0.4, 0.1, 0, -0.06, 0.08]],
        d: [[0.08, 0.06, 1], [0.06, 0.06, 1], [0.05, 0.08, 1], [0.03, 0.04, 1], [0.02, 0.02, 1], [0, 0.03 + 0.1 * (k - 1), 1]], e: [1, 0, 0], f: [[0, 0], null, [0.06, 0.02], [0.05, 0.25 * k], [0, 0.42 * k], [0, 0.42 * k], [0, 0.2]],
        pr: [0.5, -1, -0.2], pl: [1, -0.8, 0.2], aim: true };
    }
  }
  return null;
}
// A polearm (MODELS[id].pole: the spear, the glaive, the lamplighter's pole) is not a sword on a long stick: it is held
// in both hands, the right at the butt end and the left this far up the shaft, and worked as a lever — the rear hand
// pulls one way, the front hand pushes the other, and the head goes where the two of them send it. A thrust drives the
// rear hand forward and the shaft slides through the front one (the gap, keyed: two). Same timings, same game; only the
// bodies and the blows are its own (the body, the feet from the hold's own blow).
function poleBlowOf(hold, n) {
  const B = blowOf(hold, n); if (!B) return null;
  const P = { pr: [0.4, -1, -0.4], pl: [0.5, -1, 0], l: null };
  if (hold === 'lunge') {
    if (n === 2) return { ...B, ...P, // a sweep: the head swung across from right to left at chest height, the rear hand pulling it round
      r: [[-0.2, 1.0, 0.1], [-0.19, 1.0, 0.08], [-0.08, 1.08, 0.04], [-0.14, 1.06, 0.12], [-0.26, 1.04, 0.16], [-0.3, 1.0, 0.12]],
      d: [[0.15, 0.2, 1], [0.05, 0.22, 1], [-0.6, 0.25, 0.75], [-0.3, 0.15, 0.95], [0.25, 0.05, 0.97], [0.6, 0, 0.8]],
      two: [0.42, null, 0.42, null, 0.42, null], e: [0, -1, 0] };
    const k = n === 3 ? 1.3 : 1; // (the third further and lower)
    return { ...B, ...P, // the thrust: drawn back, the rear hand driven forward up to the front one, the shaft sliding through it
      r: [[-0.2, 1.0, 0.1], [-0.2, 1.0, 0.06], [-0.24, 0.98, -0.12], [-0.16, 1.04, 0.25], [-0.06, 1.1, 0.5 + 0.1 * (k - 1)], [-0.06, 1.1, 0.52 + 0.1 * (k - 1)], [-0.14, 1.04, 0.3]],
      d: [[0.15, 0.2, 1], [0.15, 0.22, 1], [0.12, 0.18, 1], [0.08, 0.14, 1], [0.04, 0.08, 1], [0.04, 0.1 + 0.08 * (k - 1), 1]],
      two: [0.42, null, 0.55, 0.38, 0.16, null, 0.3], e: [1, 0, 0] };
  }
  if (hold === 'slash' || hold === 'baton') {
    if (n === 2) return { ...B, ...P, // the backhand: the head carried high on the left, cut down across to the right
      r: [[-0.18, 1.0, 0.12], [-0.2, 1.0, 0.1], [-0.3, 1.05, 0.1], [-0.2, 1.04, 0.18], [-0.05, 1.0, 0.25], [0.0, 1.0, 0.2]],
      d: [[0.1, 0.45, 0.9], [0.05, 0.5, 0.88], [0.5, 0.8, 0.3], [0.35, 0.55, 0.75], [-0.4, -0.1, 0.9], [-0.75, -0.3, 0.6]],
      two: [0.45, null, null, null, null, null] };
    if (n === 3) return { ...B, ...P, // the finisher: lifted overhead in both hands and brought straight down the middle
      r: [[-0.18, 1.0, 0.12], [-0.18, 0.96, 0.12], [-0.15, 1.18, 0.12], [-0.13, 1.22, 0.14], [-0.12, 1.16, 0.12], [-0.12, 1.02, 0.1]],
      d: [[0.1, 0.45, 0.9], [0.1, 0.35, 0.93], [0, 0.85, -0.5], [0, 0.95, 0.3], [0, -0.25, 0.97], [0, -0.55, 0.83]],
      two: [0.45, null, null, null, null, null] };
    return { ...B, ...P, // the forehand: the head raised high on the right, the rear hand pulled across, the head cut down to the left
      r: [[-0.18, 1.0, 0.12], [-0.16, 1.0, 0.13], [-0.05, 1.0, 0.15], [-0.1, 1.04, 0.24], [-0.28, 1.04, 0.2], [-0.32, 1.0, 0.12]],
      d: [[0.1, 0.45, 0.9], [0.15, 0.5, 0.86], [-0.45, 0.85, 0.25], [-0.3, 0.6, 0.75], [0.3, -0.1, 0.95], [0.7, -0.35, 0.6]],
      two: [0.45, null, null, null, null, null] };
  }
  return null;
}
const _bk = new Map();
function blowKeys(hold, n, h, pole = false) {
  const id = hold + n + '|' + h + (pole ? 'p' : ''); let K = _bk.get(id); if (K) return K;
  const B = (pole && poleBlowOf(hold, n)) || blowOf(hold, n); if (!B) return null;
  const U = beats(h, WIND_OF[hold] ?? WIND), d = B.d ? B.d.map((x) => x && nrm(x)) : null;
  // the axis the line turns about through the strike (top → smear → impact → follow-through): the edge faces round it
  let ax = null;
  if (d) { const v = seq(d, U).map((k) => nrm(k[1])); ax = [0, 0, 0]; for (let i = 2; i < 5; i++) { const c = cross(v[i], v[i + 1]); ax = add(ax, c); } }
  K = { r: seq(B.r, U), l: B.l ? seq(B.l, U) : null, b: seq(B.b, U), d: d ? seq(d, U) : null, f: seq(B.f, U),
    ax: ax && Math.hypot(...ax) > 0.05 ? nrm(ax) : null, axW: ax ? sm(0.2, 0.6, Math.hypot(...ax)) : 0, e: nrm(B.e || [0, -1, 0]),
    g: { r: B.r[0], b: B.b[0] }, top: { r: B.r[2], b: B.b[2] }, two: Array.isArray(B.two) ? seq(B.two.map((x) => x == null ? null : [x]), U) : B.two, pr: B.pr, pl: B.pl, aim: !!B.aim };
  _bk.set(id, K); return K;
}
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// the edge for line d: round the strike's axis, eased to the blow's own (e) where the line runs along that axis
function edgeOf(K, d) {
  let e = K.e; const g = sub(e, d, dot(e, d)); // (e made square to the line)
  if (K.ax) { const t = cross(K.ax, d), tl = Math.hypot(...t), w = K.axW * sm(0.15, 0.45, tl); if (w > 0) e = lerp(nrm(g), nrm(t), w); else e = g; } else e = g;
  e = sub(e, d, dot(e, d)); return Math.hypot(...e) < 1e-4 ? nrm(cross(d, [1, 0, 0])) : nrm(e);
}
const sub = (a, b, k = 1) => a.map((x, i) => x - b[i] * k);
// the inertialiser: per figure, per channel, the offset left over from the last jump, lerped away
function inertia(st, ch, v, dt, jump) {
  let o = st.off[ch], last = st.out[ch];
  if (!o || o.length !== v.length) { o = st.off[ch] = v.map(() => 0); last = null; }
  if (jump && last) for (let i = 0; i < v.length; i++) o[i] = last[i] - v[i];
  const f = Math.exp(-dt / BLOW_TAU);
  const out = st.out[ch] = st.out[ch] && st.out[ch].length === v.length ? st.out[ch] : v.slice();
  for (let i = 0; i < v.length; i++) { o[i] *= f; out[i] = v[i] + o[i]; }
  return out;
}
// pose a blow (mode 'swing') or a melee guard. Returns false for holds that aren't blows.
function poseBlow(P, W, s, H, fpm, gw, pitch = 0) {
  const hold = W.hold; if (!MELEE.has(hold)) return false;
  const go = s.mode === 'swing', h = HIT_U[hold] ?? 0.3, u = go ? clamp01(s.u || 0) : 0;
  const heavy = s.heavy || 0, n = (heavy > 0 || (s.charge || 0) > 0) && hold !== 'punch' ? 3 : s.n || (s.alt ? 2 : 1);
  const K = blowKeys(hold, n, h, !!(MODELS[W.id] && MODELS[W.id].pole)); if (!K) return false;
  const dt = Math.min(0.1, s.dt ?? 1 / 60);
  // inertialisation: a jump between blows, guards or weapons is noticed and eased out
  const st = P._blow || (P._blow = { off: {}, out: {}, sig: '', u: 0, standW: 0, coil: 0, t: 0 });
  const sig = W.id + '|' + (go ? 'swing' + n : 'guard') + '|' + (fpm ? 1 : 0);
  const jump = st.sig !== sig || (go && u + 0.02 < st.u);
  st.sig = sig; st.u = u; st.t += dt;
  // exaggeration: a finisher, a heavy blow (and the charge that winds it up) push every extreme further
  const E = 1.1 + (s.fin ? 0.4 : 0) + 0.6 * heavy; // (every blow a little past life — anticipation deeper, follow-through further — and the big ones much more)
  st.coil += ((s.charge || 0) - st.coil) * (1 - Math.exp(-dt * 10)); // (the coil eases in as the charge builds)
  const c = st.coil, top = c > 0.001 ? clamp01(1 - Math.abs(u - (WIND_OF[hold] ?? WIND) * h) / (0.25 * h)) * c : 0;
  // the chain: torso ahead, hand on time, weapon behind
  const uB = go ? clamp01(u + BODY_LEAD) : 0, uW = go ? clamp01(u - BLADE_LAG) : 0;
  let r = kv(u, K.r).slice(), b = kv(uB, K.b).slice(), f = kv(u, K.f).slice();
  // the weapon's line, and its edge (the line keyed a little behind the hand: the drag, then the whip through)
  let dv = K.d ? nrm(kv(uW, K.d)) : null, ev = dv ? edgeOf(K, dv) : null;
  if (dv && (fpm || K.aim)) { const a = pitch * (fpm ? 0.85 : 0.6), turn = (v) => { const c = Math.cos(a), sn = Math.sin(a); return [v[0], v[1] * c + v[2] * sn, -v[1] * sn + v[2] * c]; }; dv = turn(dv); ev = turn(ev); }
  let l = K.l ? kv(u, K.l).slice() : null;
  // exaggerate away from the guard (a finisher's wind-up further back, its follow-through further round)
  if (E !== 1) { for (let i = 0; i < 5; i++) b[i] = K.g.b[i] + (b[i] - K.g.b[i]) * (i ? E : 1 + (E - 1) * 0.35); f[1] *= E; } // (the turn hardly: a body turned further than the arm can follow only wrenches the shoulder)
  // the smear: through the fastest part of the strike (top → impact) the hand is thrown out a little wider on its arc,
  // away from the shoulder — the stretch an animator draws on the smear frame — and snaps back in for the impact
  if (go) { const tp = (WIND_OF[hold] ?? WIND) * h, sk = Math.sin(Math.max(0, Math.min(1, (u - tp) / Math.max(0.01, h - tp))) * Math.PI) * (0.06 + 0.06 * heavy + (s.fin ? 0.03 : 0));
    if (sk > 0) { const sh = P.R.armR.position, dx = r[0] - sh.x, dy = r[1] - sh.y, dz = r[2] - sh.z, L = Math.hypot(dx, dy, dz) || 1; r[0] += dx / L * sk; r[1] += dy / L * sk; r[2] += dz / L * sk; } }
  // the charge: coiled tighter at the top of the wind-up — further back, lower, trembling with it
  if (top > 0) {
    for (let i = 0; i < 3; i++) r[i] += (K.top.r[i] - K.g.r[i]) * 0.22 * top;
    b[0] += (K.top.b[0] - K.g.b[0]) * 0.35 * top; b[3] -= 0.05 * top; b[4] -= 0.03 * top;
    const q = 0.006 * top; r[0] += q * Math.sin(st.t * 61); r[1] += q * Math.sin(st.t * 47 + 1); b[0] += 0.01 * top * Math.sin(st.t * 53);
  }
  // breathing in the guard: a fighter is never quite still
  if (!go) { const br = Math.sin(st.t * 2.4); r[1] += 0.008 * br; if (l) l[1] += 0.008 * Math.sin(st.t * 2.4 + 0.6); b[3] += 0.006 * br; }
  // standing, the feet take a fighting stance and step into the blow; walking, the legs keep walking and the body
  // only leans (the squash and the step mostly left to the legs that are free to give them)
  const spd = s.speed, standT = spd == null ? 0 : 1 - Math.max(0, Math.min(1, (spd - 0.15) / 0.6));
  // (into the stance over a moment as the figure stops; out of it at once as it sets off — the walk has the feet
  // from its first step: held in the stance, they were drawn along the floor under the moving body)
  st.standW += (standT - st.standW) * (1 - Math.exp(-dt * (standT < st.standW ? 30 : 8)));
  const sw = fpm ? 0 : st.standW, bodyK = fpm ? 0.55 : 1, dyK = 0.3 + 0.7 * sw;
  r = inertia(st, 'r', r, dt, jump); b = inertia(st, 'b', b, dt, jump); f = inertia(st, 'f', f, dt, jump);
  if (dv) { dv = nrm(inertia(st, 'd', dv, dt, jump)); ev = inertia(st, 'e', ev, dt, jump); ev = nrm(sub(ev, dv, dot(ev, dv))); }
  if (l) l = inertia(st, 'l', l, dt, jump);
  const pr = inertia(st, 'pr', K.pr, dt, jump), pl = inertia(st, 'pl', K.pl, dt, jump); // (the elbows' poles too: a new blow's elbow comes round, not across)
  // (where the walk — or whatever plays under the arms — has the feet, before the body is moved over them)
  const part = sw > 0.001 && sw < 0.999; if (part) { ankleNow(P, 'L', _aL); ankleNow(P, 'R', _aR); }
  P.tweak({ ry: b[0] * bodyK, rx: b[1] * bodyK, rz: b[2] * bodyK, dy: (b[3] - 0.025 * sw) * dyK, dz: b[4] * (0.4 + 0.6 * sw) });
  if (sw > 0.001) {
    P.hips(0.4, b[2]);
    const HX = P.HX, fz = f[1];
    // front foot: lifted as the weight goes back, stepped in on the blow; the back foot drags up after a long step
    const fy = s.footY || 0, fL = [HX + STANCE_F[0], STANCE_F[1] + fy + f[0], STANCE_F[2] + fz];
    const fR = [-HX + STANCE_B[0], STANCE_B[1] + fy, STANCE_B[2] + 0.3 * Math.max(0, fz - 0.15)];
    // (part-way between walking and standing: each foot part-way from where the walk has it to its place in the
    // stance — never held under the hips while the body moves — and rolled part-way from the walk's heel or toe to flat)
    if (part) { for (let i = 0; i < 3; i++) { fL[i] = _aL[i] + (fL[i] - _aL[i]) * sw; fR[i] = _aR[i] + (fR[i] - _aR[i]) * sw; } }
    P.foot('L', fL); P.foot('R', fR);
    if (part) { const aL = P.R.ankleL, aR = P.R.ankleR; if (aL) aL.rotation.x -= (1 - sw) * (_aL[3] - pitchNow(P, 'L')); if (aR) aR.rotation.x -= (1 - sw) * (_aR[3] - pitchNow(P, 'R')); }
  }
  // (a hand drawn in close to its own shoulder folds the arm shut, and an arm folded shut has no good way to turn: the
  // elbow flips round it in a frame. So a hand is kept a forearm's length off the shoulder, eased, never snapped)
  const off = (sd, p) => { const sh = (sd === 'L' ? P.R.armL : P.R.armR).position, d = Math.hypot(p[0] - sh.x, p[1] - sh.y, p[2] - sh.z);
    if (d >= 0.4 || d < 1e-4) return p; const d2 = d < 0.114 ? 0.257 : 0.28 - 0.4 * d + 1.75 * d * d, k = d2 / d;
    return [sh.x + (p[0] - sh.x) * k, sh.y + (p[1] - sh.y) * k, sh.z + (p[2] - sh.z) * k]; };
  // (and the free hand, flung back for balance, stays clear of the body: the further the torso has turned away from
  // it, the further forward it has to be — behind the hip, the arm has no clean way round the body)
  if (l) { const zmin = 0.14 + 0.32 * Math.max(0, b[0]) * bodyK, d = zmin - l[2]; if (d > -0.08) l[2] = zmin + (d < 0.08 ? (d + 0.08) * (d + 0.08) / 0.32 - d : 0); l = off('L', l); }
  H('R', r, { pole: pr });
  // the weapon along its line: the hand turned to carry it so (what it can't reach, the weapon is laid along anyway,
  // after the props are placed: poseArms); a second hand on the handle further along the same line
  let line = null;
  if (gw && dv) {
    line = basis(dv, ev, MODELS[W.id] && MODELS[W.id].edge);
    _qa.setFromEuler(_eu.set(PI / 2, 0, 0)).multiply(gw.obj.quaternion).invert(); // (the weapon in the hand's frame, as one hand holds it)
    P.setHandQ('R', _qb.copy(line).multiply(_qa));
  }
  st.two = null; let g2 = 0;
  if (K.two) { g2 = Array.isArray(K.two) ? kv(u, K.two)[0] : (MODELS[W.id] && MODELS[W.id].twoGap) ?? K.two; const dd = dv || [0, 1, 0]; H('L', [r[0] + dd[0] * g2, r[1] + dd[1] * g2, r[2] + dd[2] * g2], { pole: pl, pose: 'grip' });
    if (dv) P.turnHand('L', _v1.set(0.12, 0, 1).normalize(), _v2.fromArray(dv)); } // (its fist closed round the handle, the thumb along the line)
  else if (l) H('L', l, { pole: pl });
  // the safety net (as anims.js Animator.update): a shoulder or an elbow that still jumps — an arm turning faster than
  // any real one (110 rad/s; a fast cut is ~40) as the solver changes its mind — has the jump eased out over a few hundredths of a second
  // (popfilter.js, the same net as the Animator's: st.pf.count says how often it has fired)
  const net = (st.pf || (st.pf = new PopFilter(POP_JOINTS, { rate: POP_RATE, fade: POP_FADE }))).apply(P.R, dt);
  if (K.two && dv && gw && P.gripLine) {
    // The second hand closes on the handle itself. Sent (as above) to the right hand's mark plus so far along the
    // line, it closed on air beside it: a hand's mark is its middle, the weapon lies through the right hand's grip —
    // 4 cm off the middle, and to the other side on the other hand — and the right hand is not always at its mark
    // (the smear, a reach that falls short, the body in the way). So: the line through where the right hand's
    // grip really is, the left fist's grip put on it (anims.js gripLine); where the left arm can't have it there
    // (folded shut under its own shoulder, or out of reach) the right hand brings a hilt over (giveOf), and what is
    // still lacking the weapon's line makes up, tipped to run through both grips (tiltToGrips: all a polearm needs).
    // After the net, so that it is the hands as they are shown that the handle lies in: while the net is easing a
    // jump out of the right arm, the right hand gives from where the net has it, not from its mark.
    const T2 = st.two2 || (st.two2 = { g2: 0, o: { pole: null, pose: 'grip', slide: false, lo: 0, hi: 0 }, O: [0, 0, 0], d: [0, 0, 1], r: [0, 0, 0], base: [0, 0, 0], acc: [0, 0, 0], pr: null, pole: false });
    const pole = !!(MODELS[W.id] && MODELS[W.id].pole), E = haftEnds(gw.obj), zh = gw.hold ? gw.hold.at[2] : 0, o = T2.o, B = P._hl.R, hR = P.R.handR;
    o.pole = pl; o.slide = pole ? 'free' : false; // (a shaft runs through the front hand; a hilt is held where it's held)
    o.lo = pole ? 0.1 : E[0] + 0.04 - zh; o.hi = pole ? Math.min(E[1] - 0.04 - zh, Math.max(g2, 0.1) + 0.3) : g2 < 0 ? -0.08 : E[1] - 0.04 - zh; if (o.hi < o.lo) o.hi = o.lo;
    T2.g2 = g2; T2.d[0] = dv[0]; T2.d[1] = dv[1]; T2.d[2] = dv[2]; T2.pr = pr; T2.pole = pole; T2.acc[0] = T2.acc[1] = T2.acc[2] = 0;
    if (net) { P.handMid('R', _v1); T2.base[0] = _v1.x; T2.base[1] = _v1.y; T2.base[2] = _v1.z; if (hR) P.forearmQ('R', _qd).multiply(hR.quaternion); }
    else { T2.base[0] = B.x; T2.base[1] = B.y; T2.base[2] = B.z; } // (the right hand's mark as it was sent: seen from your own eyes, H moves it)
    seatOff(P, T2, net ? (hR ? _qd : null) : line ? _qb.copy(line).multiply(_qa) : null, null, !pole);
    if (line && tiltToGrips(P, T2)) line.premultiply(_qt);
    st.two = T2; st.pf.shown(P.R); // (the arms as they are now shown: the net's next jump is eased from these)
  }
  K.line = line; return K;
}
// the weapon's turn (person frame) with its +z along d and its edge (model frame: E, default +y) facing e
const _ma = new THREE.Matrix4(), _mb = new THREE.Matrix4(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qline = new THREE.Quaternion(), _eu = new THREE.Euler();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _qc = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _ml = new THREE.Matrix4();
function basis(d, e, E = [0, 1, 0]) {
  _v3.fromArray(d); _v2.fromArray(e); _v1.crossVectors(_v2, _v3); _ma.makeBasis(_v1, _v2, _v3);           // world: edge, line
  _v3.set(0, 0, 1); _v2.fromArray(E).normalize(); _v1.crossVectors(_v2, _v3); _mb.makeBasis(_v1, _v2, _v3); // model: E, +z
  return _qline.setFromRotationMatrix(_ma.multiply(_mb.transpose()));
}
// ---------------------------------------------------------------- the wrist-pitch blows (v0.1, the default)
// How Rum, Smoke & Lead's melee was keyed: each blow's w channel pitches the weapon at the wrist, and the hand goes
// where the arm's IK leaves it. The line-and-edge blows above (blowOf / poseBlow) are the newer way; a game asks for
// them with registerWeapons({ blows: 'line' }) (or one weapon with MODELS[id].line: true). Both are kept, so a game
// that was tuned against one doesn't change under it.
// body channel: [ry turn (+ to the left), rx lean in, rz tilt, dy (squash / stretch), dz (into the blow)]
// f: the front (left) foot [lift, step forward]; w: the weapon's pitch at the wrist — 0 stands it up out of the top of
// the fist, square to the forearm; + tips the business end forward along the forearm (a blade extended into the cut
// ~1.2, snapped through past it ~1.5), − cocks it back behind the fist
// each blow: r, l the hands' beats; b, w, f; pr, pl the elbows' poles; two (left hand on the grip, this far from the
// right); aim (a point held level along the line)
function wristBlowOf(hold, n) {
  switch (hold) {
    case 'punch':
      if (n === 2) return { // the left hook: cocked out wide, round on a flat arc, the hips turning it over
        r: [[-0.13, 1.33, 0.26], null, [-0.15, 1.37, 0.22], null, [-0.15, 1.38, 0.2], null],
        l: [[0.13, 1.36, 0.3], [0.17, 1.3, 0.22], [0.32, 1.36, 0.16], [0.32, 1.44, 0.5], [0.02, 1.46, 0.64], [-0.13, 1.42, 0.46]],
        b: [[0, 0.08, 0, 0, 0], [0.06, 0.06, 0, -0.02, 0], [0.38, 0.06, 0.04, -0.04, -0.02], [0.08, 0.1, 0, -0.04, 0.03], [-0.42, 0.15, -0.04, -0.05, 0.06], [-0.6, 0.17, -0.05, -0.05, 0.06]],
        w: [0, null, null, null, null, null], f: [[0, 0], null, [0.02, 0.02], [0, 0.08], [0, 0.12], null],
        pr: [0.3, -1, -0.4], pl: [0.9, -0.5, -0.4] };
      if (n === 3) return { // the uppercut: dipped low and coiled, then driven up from the legs, rising onto it
        r: [[-0.13, 1.33, 0.26], [-0.14, 1.22, 0.22], [-0.17, 1.02, 0.24], [-0.09, 1.2, 0.5], [-0.03, 1.6, 0.56], [-0.03, 1.72, 0.44]],
        l: [[0.13, 1.36, 0.3], null, [0.14, 1.3, 0.3], null, [0.15, 1.38, 0.2], null],
        b: [[0, 0.08, 0, 0, 0], [-0.08, 0.14, 0, -0.04, 0], [-0.38, 0.32, 0.06, -0.13, 0], [0, 0.16, 0, -0.06, 0.05], [0.36, -0.1, -0.04, 0.03, 0.1], [0.42, -0.17, -0.04, 0.04, 0.1]],
        w: [0, null, null, null, null, null], f: [[0, 0], null, [0, 0.04], [0, 0.12], [0.03, 0.17], [0, 0.17]],
        pr: [0.3, -1, 0.1], pl: [0.3, -1, -0.4] };
      return { // the right cross: chambered back by the jaw, the hips round first, the shoulder through behind it, out and snapped back
        r: [[-0.13, 1.33, 0.26], [-0.15, 1.31, 0.2], [-0.17, 1.31, 0.15], [-0.1, 1.4, 0.46], [-0.03, 1.45, 0.71], [-0.02, 1.44, 0.69], [-0.08, 1.38, 0.44]],
        l: [[0.13, 1.36, 0.3], null, [0.16, 1.37, 0.36], null, [0.15, 1.38, 0.2], null],
        b: [[0, 0.08, 0, 0, 0], [-0.1, 0.06, 0, -0.02, 0], [-0.32, 0.05, 0.03, -0.03, -0.03], [0.1, 0.1, 0, -0.03, 0.04], [0.46, 0.16, -0.03, -0.04, 0.1], [0.5, 0.18, -0.03, -0.04, 0.1]],
        w: [0, null, null, null, null, null], f: [[0, 0], null, [0.03, 0.02], [0.02, 0.12], [0, 0.16], null],
        pr: [0.3, -1, -0.4], pl: [0.3, -1, -0.4] };
    case 'stab':
      if (n === 2) return { // a backhand rip across: the blade carried over to the left shoulder, ripped back across
        r: [[-0.2, 1.05, 0.38], [-0.16, 1.08, 0.42], [0.2, 1.32, 0.28], [0.06, 1.34, 0.62], [-0.3, 1.28, 0.56], [-0.48, 1.2, 0.26]],
        l: [[0.18, 1.3, 0.34], null, [0.26, 1.22, 0.16], null, [0.24, 1.32, 0.38], null],
        b: [[-0.2, 0.15, 0, 0, 0], [-0.24, 0.15, 0, -0.01, 0], [0.38, 0.1, -0.04, 0.01, -0.02], [0.05, 0.16, 0, -0.03, 0.04], [-0.42, 0.2, 0.04, -0.05, 0.07], [-0.58, 0.22, 0.05, -0.06, 0.07]],
        w: [1.2, 1.2, 0.9, 0.95, 1.4, 1.5], f: [[0, 0], null, [0.03, 0], [0, 0.1], [0, 0.16], null],
        pr: [0.4, -1, -0.3], pl: [0.3, -1, 0] };
      if (n === 3) return { // overhand, point down: raised by the ear, driven down and in with the weight behind it
        r: [[-0.2, 1.05, 0.38], [-0.21, 1.1, 0.34], [-0.2, 1.62, 0.12], [-0.14, 1.54, 0.46], [-0.05, 1.2, 0.66], [-0.02, 0.98, 0.56]],
        l: [[0.18, 1.3, 0.34], null, [0.22, 1.36, 0.5], null, [0.2, 1.2, 0.3], null],
        b: [[-0.2, 0.15, 0, 0, 0], [-0.18, 0.17, 0, -0.03, 0], [-0.32, -0.12, 0.05, 0.03, -0.03], [-0.05, 0.12, 0, -0.03, 0.05], [0.16, 0.42, -0.03, -0.1, 0.1], [0.2, 0.47, -0.03, -0.12, 0.1]],
        w: [1.2, null, 0.8, 0.9, 1.5, 1.7], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.16], [0, 0.22], null],
        pr: [0.5, -1, -0.4], pl: [0.3, -1, 0] };
      return { // the gut thrust: drawn back to the hip, the other hand out to grab, the blade driven in as that hand pulls them on to it
        r: [[-0.2, 1.05, 0.38], [-0.22, 1.02, 0.31], [-0.27, 1.0, 0.12], [-0.15, 1.08, 0.5], [-0.05, 1.15, 0.79], [-0.04, 1.16, 0.81], [-0.12, 1.1, 0.56]],
        l: [[0.18, 1.3, 0.34], null, [0.2, 1.3, 0.52], null, [0.18, 1.22, 0.24], null],
        b: [[-0.2, 0.15, 0, 0, 0], [-0.22, 0.14, 0, -0.02, 0], [-0.46, 0.12, 0.03, -0.03, -0.04], [-0.1, 0.2, 0, -0.05, 0.06], [0.16, 0.3, -0.02, -0.07, 0.12], [0.2, 0.32, -0.02, -0.07, 0.12]],
        w: [1.2, null, 1.25, 1.35, 1.5, null], f: [[0, 0], null, [0.03, 0], [0.02, 0.14], [0, 0.22], null],
        pr: [0.4, -1, -0.3], pl: [0.3, -1, 0] };
    case 'chop':
      if (n === 2) return { // the backhand: carried low across to the left hip, then swept up and out flat to the right
        r: [[-0.22, 1.12, 0.36], [-0.18, 1.08, 0.42], [0.3, 1.08, 0.18], [0.18, 1.24, 0.58], [-0.26, 1.34, 0.62], [-0.52, 1.44, 0.18]],
        l: [[0.2, 1.22, 0.3], null, [0.28, 1.36, 0.0], null, [0.36, 1.32, 0.28], [0.34, 1.3, 0.34]],
        b: [[-0.15, 0.08, 0, 0, 0], [-0.2, 0.1, 0, -0.02, 0], [0.55, 0.16, -0.05, -0.05, -0.02], [0.15, 0.12, 0, -0.03, 0.05], [-0.48, 0.08, 0.06, -0.02, 0.09], [-0.78, 0.04, 0.08, 0.0, 0.08]],
        w: [0.35, 0.3, 0.1, -0.2, 1.15, 1.45], f: [[0, 0], null, [0.04, 0], [0.02, 0.16], [0, 0.24], null],
        pr: [0.2, -0.7, -1], pl: [0.3, -1, 0] };
      if (n === 3) return { // the finisher: up on the toes, arched back, the blade straight overhead — and down the middle into a deep crouch
        r: [[-0.22, 1.12, 0.36], [-0.2, 1.0, 0.4], [-0.12, 2.06, -0.18], [-0.1, 1.92, 0.42], [-0.03, 1.02, 0.7], [-0.02, 0.74, 0.58]],
        l: [[0.2, 1.22, 0.3], [0.22, 1.1, 0.32], [0.3, 1.85, 0.1], [0.32, 1.6, 0.2], [0.34, 1.1, -0.2], [0.34, 1.05, -0.3]],
        b: [[-0.15, 0.08, 0, 0, 0], [-0.12, 0.2, 0, -0.08, 0], [-0.25, -0.3, 0.04, 0.05, -0.06], [-0.15, 0.0, 0, 0.0, 0.04], [0.05, 0.42, -0.03, -0.15, 0.14], [0.08, 0.48, -0.03, -0.19, 0.14]],
        w: [0.35, 0.3, -0.5, -0.35, 1.3, 1.65], f: [[0, 0], null, [0.1, 0.04], [0.06, 0.22], [0, 0.32], null],
        pr: [0.5, -1, -0.5], pl: [0.6, -0.8, 0] };
      return { // the forehand cleave: weight back, the blade cocked behind the head, out wide on the arc, down across the body
        r: [[-0.22, 1.12, 0.36], [-0.2, 1.05, 0.41], [-0.34, 1.9, -0.14], [-0.38, 1.62, 0.42], [-0.02, 1.12, 0.68], [0.3, 0.86, 0.3]],
        l: [[0.2, 1.22, 0.3], [0.22, 1.2, 0.33], [0.3, 1.45, 0.44], [0.3, 1.36, 0.36], [0.32, 1.15, 0.0], [0.3, 1.1, -0.18]],
        b: [[-0.15, 0.08, 0, 0, 0], [-0.1, 0.12, 0, -0.03, 0], [-0.62, -0.12, 0.08, 0.02, -0.04], [-0.12, 0.05, 0, -0.02, 0.04], [0.45, 0.3, -0.05, -0.07, 0.1], [0.72, 0.42, -0.08, -0.1, 0.1]],
        w: [0.35, 0.3, -0.35, -0.25, 1.25, 1.55], f: [[0, 0], null, [0.07, 0.05], [0.03, 0.2], [0, 0.28], null],
        pr: [0.5, -1, -0.3], pl: [0.3, -1, 0] };
    case 'swing': { // the bat: two hands, loaded back with a stride, the hips fire first, the hands drop into the slot, the barrel lags, then whips through and wraps
      const back = n === 2;
      return back ? {
        r: [[-0.26, 1.4, 0.08], [-0.22, 1.36, 0.12], [0.32, 1.52, -0.04], [0.16, 1.24, 0.38], [-0.08, 1.2, 0.6], [-0.42, 1.42, 0.08], [-0.12, 1.12, 0.46]],
        b: [[-0.35, 0.06, 0, 0, 0], [-0.3, 0.06, 0, -0.01, 0], [0.62, 0.02, -0.06, 0.02, -0.04], [0.2, 0.1, 0, -0.04, 0.03], [-0.42, 0.12, 0.04, -0.06, 0.08], [-0.85, 0.08, 0.06, -0.05, 0.06]],
        w: [-0.6, -0.5, -0.2, -0.5, 1.3, 1.6], f: [[0, 0], null, [0.05, 0.03], [0.02, 0.18], [0, 0.22], null],
        two: [0.04, -0.08, 0.03], pr: [0.5, -1, -0.3], pl: [0.5, -1, -0.3] } : {
        r: [[-0.26, 1.4, 0.08], [-0.22, 1.36, 0.14], [-0.38, 1.56, -0.14], [-0.27, 1.2, 0.34], [0.0, 1.15, 0.62], [0.4, 1.46, 0.04], [0.08, 1.12, 0.46]],
        b: [[-0.35, 0.06, 0, 0, 0], [-0.28, 0.06, 0, -0.01, 0], [-0.88, 0.0, 0.07, 0.02, -0.05], [-0.2, 0.1, 0, -0.05, 0.03], [0.52, 0.12, -0.04, -0.06, 0.08], [1.08, 0.08, -0.06, -0.06, 0.06]],
        w: [-0.6, -0.5, -0.35, -0.65, 1.3, 1.7], f: [[0, 0], null, [0.09, 0.06], [0.02, 0.22], [0, 0.26], null],
        two: [0.04, -0.08, 0.03], pr: [0.5, -1, -0.3], pl: [0.5, -1, -0.3] };
    }
    case 'slash': { // the chaveta: cocked high on one side, drawn across and down to the other on a curve; the next comes back
      if (n === 2) return {
        r: [[-0.22, 1.3, 0.34], [-0.2, 1.27, 0.38], [0.16, 1.5, 0.28], [0.12, 1.36, 0.62], [-0.22, 1.18, 0.6], [-0.46, 1.1, 0.32]],
        l: [[0.2, 1.28, 0.3], null, [0.28, 1.2, 0.12], null, [0.26, 1.24, 0.34], null],
        b: [[-0.15, 0.1, 0, 0, 0], [-0.2, 0.1, 0, -0.02, 0], [0.42, 0.06, -0.05, 0.01, -0.03], [0.1, 0.16, 0, -0.03, 0.05], [-0.45, 0.22, 0.05, -0.05, 0.08], [-0.7, 0.25, 0.06, -0.06, 0.08]],
        w: [0.4, 0.35, -0.2, -0.1, 1.1, 1.4], f: [[0, 0], null, [0.04, 0.02], [0.01, 0.15], [0, 0.2], null],
        pr: [0.2, -0.6, -1], pl: [0.3, -1, 0] };
      const big = n === 3 ? 1.2 : 1;
      return {
        r: [[-0.22, 1.3, 0.34], [-0.2, 1.27, 0.38], [-0.44, 1.5 * big, 0.1], [-0.32, 1.42, 0.56], [0.05, 1.2, 0.62], [0.3, 1.04, 0.4]],
        l: [[0.2, 1.28, 0.3], null, [0.28, 1.36, 0.42], null, [0.26, 1.15, 0.05], null],
        b: [[-0.15, 0.1, 0, 0, 0], [-0.1, 0.12, 0, -0.02, 0], [-0.55, 0.04, 0.06, 0.01, -0.03], [-0.1, 0.12, 0, -0.03, 0.05], [0.5, 0.22, -0.05, -0.05, 0.08], [0.76, 0.26, -0.06, -0.06, 0.08]],
        w: [0.4, 0.35, -0.3, -0.2, 1.1, 1.45], f: [[0, 0], null, [0.05, 0.03], [0.02, 0.16], [0, 0.22], null],
        pr: [0.5, -1, -0.3], pl: [0.3, -1, 0] };
    }
    case 'hook': return { // the gancho: up over the right shoulder, swung down and in so the point bites, then dragged back to the hip
      r: [[-0.2, 1.2, 0.36], [-0.18, 1.14, 0.4], [-0.28, 1.95, 0.0], [-0.22, 1.76, 0.5], [-0.06, 1.3, 0.72], [-0.24, 1.02, 0.16], [-0.22, 1.1, 0.28]],
      l: [[0.22, 1.3, 0.32], null, [0.26, 1.4, 0.4], null, [0.22, 1.2, 0.2], [0.18, 1.12, 0.1]],
      b: [[0, 0.06, 0, 0, 0], [0.05, 0.1, 0, -0.03, 0], [-0.36, -0.1, 0.06, 0.03, -0.03], [-0.1, 0.12, 0, -0.02, 0.05], [0.26, 0.36, -0.03, -0.07, 0.09], [-0.18, -0.08, 0.03, -0.04, -0.05], [-0.06, 0.0, 0, -0.02, -0.01]],
      w: [0, 0, -0.6, -0.3, 0.6, -0.35, -0.1], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.16], [0, 0.22], [0, 0.08]],
      pr: [0.4, -1, -0.4], pl: [0.3, -1, 0] };
    case 'pick': return { // the ice pick, point down out of the fist: raised high, the other hand up to fend, driven down hard
      r: [[-0.16, 1.3, 0.3], [-0.16, 1.22, 0.32], [-0.14, 2.03, 0.06], [-0.1, 1.82, 0.42], [-0.04, 1.2, 0.6], [-0.02, 1.02, 0.5]],
      l: [[0.2, 1.32, 0.34], [0.2, 1.3, 0.34], [0.26, 1.46, 0.3], null, [0.22, 1.3, 0.2], null],
      b: [[-0.12, 0.06, 0, 0, 0], [-0.1, 0.12, 0, -0.04, 0], [-0.26, -0.15, 0.04, 0.04, -0.02], [-0.06, 0.1, 0, 0, 0.04], [0.14, 0.42, -0.03, -0.09, 0.08], [0.18, 0.5, -0.03, -0.11, 0.08]],
      w: [0, null, null, null, null, null], flex: [0, 0, 0, 0.1, 0.3, 0.35], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.16], [0, 0.2], null],
      pr: [0.5, -1, -0.5], pl: [0.3, -1, 0] };
    case 'baton': { // the nightstick: high on one side, down across to the other, fast; back the other way; the third straight down
      if (n === 2) return {
        r: [[-0.24, 1.42, 0.24], [-0.22, 1.38, 0.28], [0.08, 1.72, 0.24], [0.14, 1.56, 0.52], [-0.2, 1.1, 0.58], [-0.4, 0.98, 0.34]],
        l: [[0.22, 1.26, 0.28], null, [0.28, 1.2, 0.12], null, [0.26, 1.3, 0.34], null],
        b: [[-0.12, 0.06, 0, 0, 0], [-0.16, 0.08, 0, -0.02, 0], [0.4, -0.04, -0.05, 0.02, -0.03], [0.1, 0.12, 0, -0.02, 0.05], [-0.4, 0.22, 0.04, -0.06, 0.08], [-0.6, 0.26, 0.05, -0.07, 0.08]],
        w: [0.4, 0.35, -0.35, -0.25, 1.2, 1.5], f: [[0, 0], null, [0.04, 0.02], [0.01, 0.15], [0, 0.2], null],
        pr: [0.2, -0.8, -1], pl: [0.3, -1, 0] };
      if (n === 3) return {
        r: [[-0.24, 1.42, 0.24], [-0.22, 1.34, 0.28], [-0.16, 1.9, -0.06], [-0.12, 1.78, 0.42], [-0.04, 1.08, 0.64], [-0.02, 0.9, 0.52]],
        l: [[0.22, 1.26, 0.28], null, [0.28, 1.5, 0.34], null, [0.3, 1.16, 0.0], null],
        b: [[-0.12, 0.06, 0, 0, 0], [-0.1, 0.16, 0, -0.05, 0], [-0.3, -0.24, 0.05, 0.04, -0.05], [-0.1, 0.02, 0, 0, 0.04], [0.1, 0.5, -0.03, -0.12, 0.12], [0.14, 0.56, -0.03, -0.15, 0.12]],
        w: [0.4, 0.35, -0.5, -0.35, 1.3, 1.6], f: [[0, 0], null, [0.08, 0.04], [0.04, 0.2], [0, 0.28], null],
        pr: [0.5, -1, -0.4], pl: [0.3, -1, 0] };
      return {
        r: [[-0.24, 1.42, 0.24], [-0.22, 1.38, 0.28], [-0.38, 1.78, 0.0], [-0.32, 1.6, 0.46], [0.05, 1.14, 0.6], [0.22, 0.98, 0.4]],
        l: [[0.22, 1.26, 0.28], null, [0.28, 1.36, 0.4], null, [0.26, 1.16, 0.06], null],
        b: [[-0.12, 0.06, 0, 0, 0], [-0.08, 0.1, 0, -0.02, 0], [-0.5, -0.06, 0.06, 0.02, -0.03], [-0.1, 0.1, 0, -0.02, 0.05], [0.42, 0.22, -0.05, -0.06, 0.08], [0.62, 0.26, -0.06, -0.07, 0.08]],
        w: [0.4, 0.35, -0.35, -0.25, 1.2, 1.5], f: [[0, 0], null, [0.05, 0.03], [0.02, 0.16], [0, 0.22], null],
        pr: [0.5, -1, -0.4], pl: [0.3, -1, 0] };
    }
    case 'smash': return { // the tire iron, both hands: a dip, lifted high behind the head (arched back), brought down like an axe into a crouch
      r: [[-0.12, 1.12, 0.36], [-0.1, 1.02, 0.4], [-0.06, 2.06, -0.18], [-0.04, 1.88, 0.42], [-0.02, 0.95, 0.63], [-0.02, 0.8, 0.55]],
      b: [[-0.1, 0.06, 0, 0, 0], [-0.1, 0.18, 0, -0.06, 0], [-0.14, -0.28, 0.02, 0.05, -0.06], [-0.1, 0.0, 0, 0.0, 0.03], [-0.08, 0.56, -0.02, -0.13, 0.09], [-0.08, 0.62, -0.02, -0.17, 0.09]],
      w: [0, 0, -0.75, -0.5, 0.9, 1.1], f: [[0, 0], null, [0.06, 0.02], [0.03, 0.14], [0, 0.18], null],
      two: [0.055, -0.03, -0.03], pr: [0.5, -1, -0.3], pl: [0.5, -1, -0.3] };
    case 'lunge': {
      if (n === 2) return { // a moulinet cut: the blade whirled back over the shoulder, then a quick diagonal cut, still sideways on
        r: [[-0.16, 1.24, 0.42], [-0.14, 1.2, 0.48], [-0.3, 1.76, -0.06], [-0.3, 1.6, 0.46], [0.02, 1.25, 0.7], [0.22, 1.1, 0.5]],
        l: [[0.26, 1.62, -0.06], null, [0.3, 1.66, -0.12], null, [0.34, 1.46, -0.26], null],
        b: [[-0.5, 0.04, 0, 0, 0], [-0.48, 0.06, 0, -0.02, 0], [-0.78, -0.06, 0.05, 0.02, -0.03], [-0.4, 0.08, 0, -0.03, 0.05], [-0.08, 0.2, -0.04, -0.07, 0.1], [0.1, 0.24, -0.05, -0.08, 0.1]],
        w: [1.45, 1.4, -0.2, -0.1, 1.3, 1.6], f: [[0, 0], null, [0.05, 0.02], [0.02, 0.2], [0, 0.26], null],
        pr: [0.5, -1, -0.3], pl: [1, -0.8, 0.2] };
      const k = n === 3 ? 1.3 : 1; // (the third, the flèche: further, lower, the point rising at the end)
      return { // en garde, the point drawn back an inch, then the lunge: front foot out, the rear arm flung back, all of him behind the point
        r: [[-0.16, 1.24, 0.42], [-0.15, 1.26, 0.36], [-0.2, 1.3, 0.21], [-0.12, 1.33, 0.6], [-0.07, 1.36 + 0.06 * (k - 1), 0.92 + 0.08 * (k - 1)], [-0.06, 1.35 + 0.1 * (k - 1), 0.95 + 0.08 * (k - 1)], [-0.1, 1.3, 0.7]],
        l: [[0.26, 1.62, -0.06], null, [0.24, 1.64, 0.0], null, [0.34, 1.38, -0.3], null],
        b: [[-0.5, 0.04, 0, 0, 0], [-0.5, 0.02, 0, 0.01, 0], [-0.6, 0.0, 0, 0.01, -0.05], [-0.45, 0.08, 0, -0.05, 0.06], [-0.3, 0.18, 0, -0.12 * k, 0.18 * k], [-0.3, 0.2, 0, -0.13 * k, 0.19 * k], [-0.4, 0.1, 0, -0.06, 0.08]],
        w: [0, null, null, null, null, null], f: [[0, 0], null, [0.06, 0.02], [0.05, 0.25 * k], [0, 0.42 * k], [0, 0.42 * k], [0, 0.2]],
        pr: [0.5, -1, -0.2], pl: [1, -0.8, 0.2], aim: true };
    }
  }
  return null;
}
const _bkw = new Map();
function wristBlowKeys(hold, n, h) {
  const id = hold + n + '|' + h; let K = _bkw.get(id); if (K) return K;
  const B = wristBlowOf(hold, n); if (!B) return null;
  const U = beats(h, WIND_OF[hold] ?? WIND), w = B.w.map((x) => x == null ? null : [x]), fl = B.flex ? B.flex.map((x) => [x]) : null;
  K = { r: seq(B.r, U), l: B.l ? seq(B.l, U) : null, b: seq(B.b, U), w: seq(w, U), f: seq(B.f, U), flex: fl ? seq(fl, U) : null,
    g: { r: B.r[0], b: B.b[0] }, top: { r: B.r[2], b: B.b[2] }, two: B.two, pr: B.pr, pl: B.pl, aim: !!B.aim };
  _bkw.set(id, K); return K;
}
function wristPoseBlow(P, W, s, H, fpm, gw) {
  const hold = W.hold; if (!MELEE.has(hold)) return false;
  const go = s.mode === 'swing', h = HIT_U[hold] ?? 0.3, u = go ? clamp01(s.u || 0) : 0;
  const heavy = s.heavy || 0, n = (heavy > 0 || (s.charge || 0) > 0) && hold !== 'punch' ? 3 : s.n || (s.alt ? 2 : 1);
  const K = wristBlowKeys(hold, n, h); if (!K) return false;
  const dt = Math.min(0.1, s.dt ?? 1 / 60);
  // inertialisation: a jump between blows, guards or weapons is noticed and eased out
  const st = P._blow || (P._blow = { off: {}, out: {}, sig: '', u: 0, standW: 0, coil: 0, t: 0 });
  const sig = W.id + '|' + (go ? 'swing' + n : 'guard') + '|' + (fpm ? 1 : 0);
  const jump = st.sig !== sig || (go && u + 0.02 < st.u);
  st.sig = sig; st.u = u; st.t += dt;
  // exaggeration: a finisher, a heavy blow (and the charge that winds it up) push every extreme further
  const E = 1.1 + (s.fin ? 0.4 : 0) + 0.6 * heavy; // (every blow a little past life — anticipation deeper, follow-through further — and the big ones much more)
  st.coil += ((s.charge || 0) - st.coil) * (1 - Math.exp(-dt * 10)); // (the coil eases in as the charge builds)
  const c = st.coil, top = c > 0.001 ? clamp01(1 - Math.abs(u - (WIND_OF[hold] ?? WIND) * h) / (0.25 * h)) * c : 0;
  // the chain: torso ahead, hand on time, weapon behind
  const uB = go ? clamp01(u + BODY_LEAD) : 0, uW = go ? clamp01(u - BLADE_LAG) : 0;
  let r = kv(u, K.r).slice(), b = kv(uB, K.b).slice(), w = kv(uW, K.w)[0], f = kv(u, K.f).slice();
  let l = K.l ? kv(u, K.l).slice() : null;
  // exaggerate away from the guard (a finisher's wind-up further back, its follow-through further round)
  if (E !== 1) { for (let i = 0; i < 5; i++) b[i] = K.g.b[i] + (b[i] - K.g.b[i]) * (i ? E : 1 + (E - 1) * 0.35); f[1] *= E; w *= 1 + (E - 1) * 0.5; } // (the turn hardly: a body turned further than the arm can follow only wrenches the shoulder)
  // the smear: through the fastest part of the strike (top → impact) the hand is thrown out a little wider on its arc,
  // away from the shoulder — the stretch an animator draws on the smear frame — and snaps back in for the impact
  if (go) { const tp = (WIND_OF[hold] ?? WIND) * h, sk = Math.sin(Math.max(0, Math.min(1, (u - tp) / Math.max(0.01, h - tp))) * Math.PI) * (0.06 + 0.06 * heavy + (s.fin ? 0.03 : 0));
    if (sk > 0) { const sh = P.R.armR.position, dx = r[0] - sh.x, dy = r[1] - sh.y, dz = r[2] - sh.z, L = Math.hypot(dx, dy, dz) || 1; r[0] += dx / L * sk; r[1] += dy / L * sk; r[2] += dz / L * sk; } }
  // the charge: coiled tighter at the top of the wind-up — further back, lower, trembling with it
  if (top > 0) {
    for (let i = 0; i < 3; i++) r[i] += (K.top.r[i] - K.g.r[i]) * 0.22 * top;
    b[0] += (K.top.b[0] - K.g.b[0]) * 0.35 * top; b[3] -= 0.05 * top; b[4] -= 0.03 * top;
    const q = 0.006 * top; r[0] += q * Math.sin(st.t * 61); r[1] += q * Math.sin(st.t * 47 + 1); b[0] += 0.01 * top * Math.sin(st.t * 53);
  }
  // breathing in the guard: a fighter is never quite still
  if (!go) { const br = Math.sin(st.t * 2.4); r[1] += 0.008 * br; if (l) l[1] += 0.008 * Math.sin(st.t * 2.4 + 0.6); b[3] += 0.006 * br; }
  // standing, the feet take a fighting stance and step into the blow; walking, the legs keep walking and the body
  // only leans (the squash and the step mostly left to the legs that are free to give them)
  const spd = s.speed, standT = spd == null ? 0 : 1 - Math.max(0, Math.min(1, (spd - 0.15) / 0.6));
  // (into the stance over a moment as the figure stops; out of it at once as it sets off — the walk has the feet
  // from its first step: held in the stance, they were drawn along the floor under the moving body)
  st.standW += (standT - st.standW) * (1 - Math.exp(-dt * (standT < st.standW ? 30 : 8)));
  const sw = fpm ? 0 : st.standW, bodyK = fpm ? 0.55 : 1, dyK = 0.3 + 0.7 * sw;
  r = inertia(st, 'r', r, dt, jump); b = inertia(st, 'b', b, dt, jump); f = inertia(st, 'f', f, dt, jump);
  const ww = inertia(st, 'w', [w], dt, jump)[0];
  if (l) l = inertia(st, 'l', l, dt, jump);
  const pr = inertia(st, 'pr', K.pr, dt, jump), pl = inertia(st, 'pl', K.pl, dt, jump); // (the elbows' poles too: a new blow's elbow comes round, not across)
  // (where the walk — or whatever plays under the arms — has the feet, before the body is moved over them)
  const part = sw > 0.001 && sw < 0.999; if (part) { ankleNow(P, 'L', _aL); ankleNow(P, 'R', _aR); }
  P.tweak({ ry: b[0] * bodyK, rx: b[1] * bodyK, rz: b[2] * bodyK, dy: (b[3] - 0.025 * sw) * dyK, dz: b[4] * (0.4 + 0.6 * sw) });
  if (sw > 0.001) {
    P.hips(0.4, b[2]);
    const HX = P.HX, fz = f[1];
    // front foot: lifted as the weight goes back, stepped in on the blow; the back foot drags up after a long step
    const fy = s.footY || 0, fL = [HX + STANCE_F[0], STANCE_F[1] + fy + f[0], STANCE_F[2] + fz];
    const fR = [-HX + STANCE_B[0], STANCE_B[1] + fy, STANCE_B[2] + 0.3 * Math.max(0, fz - 0.15)];
    // (part-way between walking and standing: each foot part-way from where the walk has it to its place in the
    // stance — never held under the hips while the body moves — and rolled part-way from the walk's heel or toe to flat)
    if (part) { for (let i = 0; i < 3; i++) { fL[i] = _aL[i] + (fL[i] - _aL[i]) * sw; fR[i] = _aR[i] + (fR[i] - _aR[i]) * sw; } }
    P.foot('L', fL); P.foot('R', fR);
    if (part) { const aL = P.R.ankleL, aR = P.R.ankleR; if (aL) aL.rotation.x -= (1 - sw) * (_aL[3] - pitchNow(P, 'L')); if (aR) aR.rotation.x -= (1 - sw) * (_aR[3] - pitchNow(P, 'R')); }
  }
  // (a hand drawn in close to its own shoulder folds the arm shut, and an arm folded shut has no good way to turn: the
  // elbow flips round it in a frame. So a hand is kept a forearm's length off the shoulder, eased, never snapped)
  const off = (sd, p) => { const sh = (sd === 'L' ? P.R.armL : P.R.armR).position, d = Math.hypot(p[0] - sh.x, p[1] - sh.y, p[2] - sh.z);
    if (d >= 0.4 || d < 1e-4) return p; const d2 = d < 0.114 ? 0.257 : 0.28 - 0.4 * d + 1.75 * d * d, k = d2 / d;
    return [sh.x + (p[0] - sh.x) * k, sh.y + (p[1] - sh.y) * k, sh.z + (p[2] - sh.z) * k]; };
  // (and the free hand, flung back for balance, stays clear of the body: the further the torso has turned away from
  // it, the further forward it has to be — behind the hip, the arm has no clean way round the body)
  if (l) { const zmin = 0.14 + 0.32 * Math.max(0, b[0]) * bodyK, d = zmin - l[2]; if (d > -0.08) l[2] = zmin + (d < 0.08 ? (d + 0.08) * (d + 0.08) / 0.32 - d : 0); l = off('L', l); }
  const fl = K.flex ? kv(u, K.flex)[0] : undefined;
  H('R', r, { pole: pr, flex: fl });
  if (K.two) H('L', add(r, K.two), { pole: pl });
  else if (l) H('L', l, { pole: pl });
  if (gw && !K.aim) gw.holder.rotation.x = ww;
  // the safety net (as anims.js Animator.update): a shoulder or an elbow that still jumps — an arm turning faster than
  // any real one (110 rad/s; a fast cut is ~40) as the solver changes its mind — has the jump eased out over a few hundredths of a second
  // (popfilter.js, the same net as the Animator's: st.pf.count says how often it has fired)
  (st.pf || (st.pf = new PopFilter(POP_JOINTS, { rate: POP_RATE, fade: POP_FADE }))).apply(P.R, dt);
  K.wrist = true; return K;
}
const POP_JOINTS = ['armL', 'armR', 'elbowL', 'elbowR'], POP_RATE = 110, POP_FADE = 0.1; // (each joint on its own; eased out over a tenth of a second)

// The second hand of a two-handed blow put back on the handle where the weapon lies *now* (its socket): for whoever
// turns the weapon after poseArms has posed it (The Night is Dark's keepClear swings a blow's line clear of the
// wielder's own head). Nothing to do for a weapon held in one hand.
export function reseatOffHand(P, W) {
  const st = P._blow, T2 = st && st.two, gw = P.P('w_' + W.id), hR = P.R.handR; if (!T2 || !gw || !P.gripLine) return false;
  P.laidFrame(gw, _ml); _v1.set(0, 0, 1).transformDirection(_ml); T2.d[0] = _v1.x; T2.d[1] = _v1.y; T2.d[2] = _v1.z;
  if (hR) P.forearmQ('R', _qd).multiply(hR.quaternion);
  P.handMid('R', _v1); T2.base[0] = _v1.x; T2.base[1] = _v1.y; T2.base[2] = _v1.z; T2.acc[0] = T2.acc[1] = T2.acc[2] = 0; // (the right hand gives from where it is now)
  seatOff(P, T2, hR ? _qd : null, gw, !T2.pole);
  if (tiltToGrips(P, T2)) gw.socket.quaternion.premultiply(_qt);
  if (st.pf) st.pf.shown(P.R);
  return true;
}
// the left fist's grip on the handle's line (through the right hand's grip, along T2.d), T2.g2 along it; where the left
// arm can't have it there, the right hand brings the handle over — a few goes, each by what was still lacking. qR: the
// right hand's turn (person frame), asked of it again each time it moves; gw: the weapon, if it is already laid in
// the hand (its socket goes with the right hand's grip).
const GIVE_MAX = 0.2;
// What the left hand still lacks after that, the weapon makes up: its line is tipped (about the right hand's grip) to
// run through the left hand's grip too — a polearm is worked as a lever, and goes where its two hands send it; a hilt
// only so far (a blade is pointed by the blow, not by where the pommel hand could get to). The tip into _qt; false
// if there is none to speak of.
const _qt = new THREE.Quaternion(), _qid = new THREE.Quaternion();
function tiltToGrips(P, T2) {
  P.handAt('L', _v1, _qc); const O = T2.O, sg = T2.g2 < 0 ? -1 : 1;
  _v2.set((_v1.x - O[0]) * sg, (_v1.y - O[1]) * sg, (_v1.z - O[2]) * sg); const l = _v2.length(); if (l < 0.06) return false;
  _v2.divideScalar(l); _v3.fromArray(T2.d); const ang = _v3.angleTo(_v2); if (ang < 2e-3) return false;
  const max = T2.pole ? 0.6 : 0.3; _qt.setFromUnitVectors(_v3, _v2); if (ang > max) _qt.copy(_qid).slerp(_qc.setFromUnitVectors(_v3, _v2), max / ang);
  _v3.applyQuaternion(_qt); T2.d[0] = _v3.x; T2.d[1] = _v3.y; T2.d[2] = _v3.z; return true;
}
const SEAT_J = ['armR', 'elbowR', 'handR', 'armL', 'elbowL', 'handL'], _sq = SEAT_J.map(() => new THREE.Quaternion());
function seatOff(P, T2, qR, gw, give = true) {
  const A = T2.acc, R = P.R; let was = Infinity;
  for (let pass = 0; pass < 3; pass++) {
    P.handAt('R', _v1, _qc); T2.O[0] = _v1.x; T2.O[1] = _v1.y; T2.O[2] = _v1.z;
    const e = P.gripLine('L', T2.O, T2.d, T2.g2, T2.o, null);
    // (a give that left the left hand further off than before — the right arm at the end of its own reach, flung
    // somewhere the left can't follow — is taken back: the arms as they were before it)
    if (pass && e > was + 0.002) { for (let i = 0; i < 6; i++) if (R[SEAT_J[i]]) R[SEAT_J[i]].quaternion.copy(_sq[i]); P.handAt('R', _v1, _qc); T2.O[0] = _v1.x; T2.O[1] = _v1.y; T2.O[2] = _v1.z; P._ge[0] = P._ge[1] = P._ge[2] = 0; break; }
    if (!give || pass === 2 || P.giveOf('L') < 5e-4) break;
    for (let i = 0; i < 6; i++) if (R[SEAT_J[i]]) _sq[i].copy(R[SEAT_J[i]].quaternion); was = e;
    const G = P.give; A[0] += G[0]; A[1] += G[1]; A[2] += G[2];
    const l = Math.hypot(A[0], A[1], A[2]); if (l > GIVE_MAX) { A[0] *= GIVE_MAX / l; A[1] *= GIVE_MAX / l; A[2] *= GIVE_MAX / l; }
    G[0] = A[0]; G[1] = A[1]; G[2] = A[2]; P._gv = Math.min(l, GIVE_MAX);
    P.giveTo('R', T2.base[0], T2.base[1], T2.base[2], T2.r); P.hand('R', T2.r, { pole: T2.pr }); if (qR) P.setHandQ('R', qR);
  }
  if (gw) gw.socket.position.set(T2.O[0], T2.O[1], T2.O[2]);
}
export function poseArms(P, W, s = {}) {
  const R = P.R; R.torso.updateMatrix();
  const id = W.id, M = MODELS[id] || {}, k = s.kick || 0, u = s.u || 0, mode = s.mode || 'aim';
  let pitch = Math.max(-1.0, Math.min(1.0, s.pitch || 0)), aimDir = null;
  const gw = P.P('w_' + id);
  if (gw) gw.holder.rotation.x = 0;
  // the hands (on figures that have them): closed round what they hold (the Poser read the shapes from the props),
  // fists for a fight; whatever the walk did to them is overridden
  if (P.hands) for (const sd of ['L', 'R']) { const d = W.hold === 'punch' ? { pose: 'fist', flex: 0, dev: 0 } : P.handDef[sd]; handShape(R, sd, d.pose); handFlex(R, sd, d.flex, d.dev); }
  // seen from your own eyes, a blow's hands are brought into the view: a fighter's guard up in front of the face, the
  // blows' wind-ups (over the head, back past the shoulder) pulled round in front where you can see them, and the lot
  // following where you look (fpMelee)
  const fpm = s.fp && MELEE.has(W.hold), H = fpm ? (sd, p, o) => P.hand(sd, fpMelee(p, pitch), o) : (sd, p, o) => P.hand(sd, p, o);
  if (fpm) P.tweak({ dy: -FP_DROP }); // (the shoulders a little lower than the eye: the forearms come up into the view from below, the elbows out of it)
  const BK = blowStyle(W.id) === 'line' ? poseBlow(P, W, s, H, fpm, gw, pitch) : wristPoseBlow(P, W, s, H, fpm, gw);
  if (BK && BK.wrist && BK.aim) aimDir = [0, Math.sin(pitch * 0.6 + 0.03), Math.cos(pitch * 0.6)]; // (wrist blows: the sword cane's point held level along the line)
  if (!BK) switch (W.hold) {
    case 'rifle': case 'hip': case 'tube': {
      const hip = W.hold === 'hip', tube = W.hold === 'tube', fore = M.fore || 0.3;
      let r = tube ? [-0.18, 1.3, 0.2] : hip ? [-0.15, 1.02, 0.16] : [-0.13, 1.4, 0.2];
      if (mode === 'reload') { pitch = -0.75; r = add(r, [0.02, -0.05, -0.06]); }
      r = add(r, [0, 0.03 * k, -0.07 * k]);
      // seen from your own eyes: held lower and further out, so it reads as a gun and not a wall of wood; down the
      // sights, brought in to the middle of the view
      if (s.fp && mode !== 'reload') r = add(r, s.ads ? [0.12, 0.09, 0.05] : [0.0, -0.08, 0.15]);
      let l = add(r, [0.015, hip ? 0.03 : 0, fore]);
      if (mode === 'reload') l = add(r, [0.06, -0.08 + 0.05 * Math.sin(u * TAU * 3), fore * 0.55 * (0.6 + 0.4 * Math.sin(u * PI))]);
      const pp = hip ? pitch * 0.5 + (mode === 'reload' ? 0 : 0.05) : pitch + 0.06 * k;
      P.tweak({ ry: hip ? -0.3 : -0.28, rx: -pp * 0.2 + (mode === 'reload' ? 0.12 : 0) });
      P.hand('R', rp(r, pp), { pole: [1, -0.6, 0] }); P.hand('L', rp(l, pp));
      // the gun lies along the line of fire from the trigger hand, wherever the other hand got to (a long reach across
      // the body falls a little short, and the grip points move with the fingers)
      aimDir = mode === 'reload' ? null : [0, Math.sin(pp), Math.cos(pp)];
      break;
    }
    case 'pistol': {
      if (mode === 'reload') {
        P.tweak({ rx: 0.1 });
        P.hand('R', [-0.1, 1.12, 0.32]); P.hand('L', [0.02 + 0.03 * Math.sin(u * TAU * 2), 1.12 + 0.02 * Math.sin(u * TAU * 4), 0.3]);
        if (gw) gw.holder.rotation.x = -0.7 * Math.sin(Math.min(1, u * 1.2) * PI);
      } else {
        P.tweak({ ry: -0.22, rx: -pitch * 0.15 });
        P.hand('R', rp(s.fp ? [-0.16, 1.31 + 0.1 * k, 0.55 - 0.08 * k] : [-0.1, 1.44 + 0.1 * k, 0.56 - 0.08 * k], pitch + 0.25 * k));
        aimDir = [0, Math.sin(pitch + 0.3 * k), Math.cos(pitch + 0.3 * k)];
      }
      break;
    }
    case 'throw': {
      const rest = [-0.22, 1.1, 0.32], wind = [-0.38, 1.65, -0.4], top = [-0.1, 1.75, 0.5], low = [0.05, 0.95, 0.45];
      let r = rest;
      if (mode === 'throw') {
        if (u < 0.4) r = lerp(rest, wind, sm(0, 0.4, u));
        else if (u < 0.55) r = lerp(wind, top, sm(0.4, 0.55, u));
        else r = lerp(lerp(top, low, sm(0.55, 0.8, u)), rest, sm(0.8, 1, u));
        P.tweak({ ry: 0.5 * sm(0, 0.4, u) - 0.9 * sm(0.4, 0.6, u) * (1 - sm(0.8, 1, u)), rx: 0.25 * sm(0.45, 0.6, u) * (1 - sm(0.8, 1, u)) });
      }
      P.hand('R', r); P.hand('L', mode === 'throw' ? lerp([0.3, 1.3, 0.4], [0.25, 0.95, -0.1], sm(0.4, 0.6, u)) : [0.24, 1.05, 0.2]);
      break;
    }
  }
  if (P.hands) P.alignHands(); // two hands on a long gun both lay it across their fingers
  P.updateProps();
  // a blade, a club, a bat lies along the line its blow keyed for it, edge round (poseBlow), whatever the wrist could manage
  if (BK && BK.line && gw) gw.socket.quaternion.copy(BK.line).multiply(_qi.copy(gw.base.quaternion).multiply(gw.obj.quaternion).invert());
  // a gun being aimed points where it's aimed: the model's +z along the line of fire, its top up, whatever the
  // wrist and the reach made of the hand (and the flash stays on the muzzle)
  if (aimDir && gw) {
    _z.fromArray(aimDir); _m.lookAt(_z, _o.set(0, 0, 0), _up); _q.setFromRotationMatrix(_m);
    for (const a of [gw, P.P('flash')]) if (a) a.socket.quaternion.copy(_q).multiply(_qi.copy(a.base.quaternion).multiply(a.obj.quaternion).invert());
  }
}
