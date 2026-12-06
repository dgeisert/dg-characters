// Rum, Smoke & Lead — where the eyes go. The same for the hero and the named cast (lipsync.js Talker,
// their live faces) and the crowd (moods.js, their baked heads with eyes of their own): a point to look at
// (gaze.at: you, for the cast), else where the body's animation says (anims.js GAZE: a hand, a prop, a spot,
// or looking about), else about the place. update() gives the world point the eyes go to (or null: straight ahead),
// with follow (how far a head that can turn turns with them), shift (a new look began: a blink often goes with it)
// and, after measureDown(), lookDown (0–1: the point is further down than the eyes turn at rest; facemesh.js lowers
// them on down, lids and all).
//
//   const gz = new Gaze(headObject, oneEye, { wander: true }); … gz.at = null; const look = gz.update(dt, animator);
// head: an Object3D in the head's frame (+z out of the face): the live head group, or the crowd's face-skin mesh.
// how the eyes go about the place when the body's animation (anims.js GAZE) leaves them free: how often a
// glance is just ahead, how far round (rad) and up/down the others go, and how long each is held (s). around: idling,
// taking in the room; scan: on the move, mostly the way they're going; ahead: on what's in front; and how much of the
// way the head turns with the eyes (head: a little — the eyes do the looking; HEAD_HAND for a hand, a prop or a spot;
// all the way only to look at you). Each glance is a fixed point in the world: the eyes stay on it while the body
// sways or turns under them, and pick again once it's out of their reach.
const WANDER = {
  around: { ahead: 0.3, spread: 0.42, lift: [-0.18, 0.12], head: 0.1, hold: [2, 5] },
  scan: { ahead: 0.6, spread: 0.3, lift: [-0.12, 0.06], head: 0.08, hold: [2, 5] },
  ahead: { ahead: 1, spread: 0, lift: [0, 0], head: 0, hold: [2, 5] },
};
const HEAD_HAND = 0.27;
const EYE_REACH = { yaw: 0.55, up: 0.36, down: 0.66 }; // past this, from the head, a fixed point is out of the eyes' reach (facemesh.js: ±0.5, +0.3, −0.6 lids down)
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
// Eyes never hold quite still on a point: every 0.5–2 s they make a tiny jump (a micro-saccade, under a degree) about
// it. On a face (you) they go between its eyes and its mouth — mostly the eyes — a beat on each; and at the start of a
// line a speaker often glances away for a moment (finding the words) before looking back. (SACC: how often and how far
// the tiny jumps go, rad · FACE: the other face's eyes either side and mouth below, m, and how long each is held, s ·
// AWAY: how often a line starts with a glance away, how long it lasts, and how far round and down it goes, rad.)
const SACC = { every: [0.5, 2], size: [0.004, 0.014] };
const FACE = { eye: 0.032, mouth: -0.065, hold: [0.45, 1.4], mouthP: 0.22 };
const AWAY = { p: 0.6, dur: [0.35, 0.9], yaw: [0.2, 0.42], pitch: [-0.22, 0.04], head: 0.35 };
// A blink: the lid drops fast (~70 ms) and lifts slower (~150 ms), as real ones do. t: seconds since it began → how
// shut (0–1), × amp (a half-blink: amp < 1). Shared by the cast (lipsync.js) and the crowd (moods.js).
export const BLINK_CLOSE = 0.07, BLINK_OPEN = 0.15, BLINK_T = BLINK_CLOSE + BLINK_OPEN;
export function blinkAt(t, amp = 1) {
  if (!(t >= 0) || t >= BLINK_T) return 0;
  const u = t < BLINK_CLOSE ? t / BLINK_CLOSE : 1 - (t - BLINK_CLOSE) / BLINK_OPEN;
  return amp * u * u * (3 - 2 * u);
}
// how hard a fresh blink goes: now and then only half-way (a half-blink), otherwise all the way
export const blinkAmp = (rng = Math.random) => (rng() < 0.12 ? 0.45 + 0.25 * rng() : 1);
// how likely a blink is to go with a shift of the eyes of a rad: a small one sometimes, a big one (a head turn's
// worth) nearly always
export const shiftBlink = (a) => clamp(0.1 + (a - 0.12) * 1.5, 0.1, 0.8);

export class Gaze {
  // o: { wander (false: no wandering), rng (a () => 0..1 for every random pick: a seeded one makes the eyes repeatable) }
  constructor(head, eye = null, o = {}) {
    this.head = head; this.eye = eye; this.wander = o.wander !== false; this.at = null; this.rng = o.rng || Math.random;
    this.idle = null; this.idleT = 0; this.gk = null; this.follow = 0; this.fix = null; this.shift = false; this.shiftA = 0; this.lookDown = 0;
    this.sac = { t: 0, x: 0, y: 0 }; this.face = { t: 0, x: 0, y: 0 }; this.away = { t: 0, a: 0, p: 0, fresh: false }; this._was = null; this.onYou = false;
  }
  r(a, b) { return a + this.rng() * (b - a); }
  // a line is starting: maybe a glance away from whoever they're looking at (only matters while at is set)
  lineStart() { const A = this.away; if (this.rng() < AWAY.p) { A.t = this.r(...AWAY.dur); A.fresh = true; A.a = (this.rng() < 0.5 ? -1 : 1) * this.r(...AWAY.yaw); A.p = this.r(...AWAY.pitch); } }
  // the next place the eyes wander to (M: a WANDER entry; peek: a hand they sometimes glance at instead): a turn and a
  // lift (rad) from the way the body faces, in the eyes' easy range, never just where they were
  pickIdle(M, peek) {
    const was = this.idle, R = this.rng;
    if (peek && was && !was.hand && R() < 0.35) { this.idle = { hand: peek }; return; }
    for (let i = 0; i < 6; i++) {
      const ahead = R() < M.ahead, side = R() < 0.5 ? -1 : 1;
      const n = ahead ? { a: (R() - 0.5) * 0.08, p: (R() - 0.5) * 0.06 }
        : { a: side * (0.12 + R() * Math.max(0, M.spread - 0.12)), p: M.lift[0] + R() * (M.lift[1] - M.lift[0]) };
      if (!was || was.hand || Math.hypot(n.a - was.a, n.p - was.p) > 0.12) { this.idle = n; return; }
    }
    this.idle = { a: -was.a, p: was.p };
  }
  // where the eyes go this frame (a world point, or null: straight ahead), and how far the head turns with them (follow:
  // all it can for you, a little for the animation's looks — the eyes do most of it). shift: a new look began this frame,
  // shiftA how far it moved the eyes (rad; a blink often goes with a big one). fresh: the head's world matrix (and
  // everything above it) is already up to date this frame (lipsync.js Talker works it out once and says so).
  update(dt, anim, fresh = false) {
    const h = this.head; this.shift = false; this.shiftA = 0;
    if (dt > 0 && !fresh) h.updateWorldMatrix(true, false); // (once a frame: the head and everything above it; read straight from the matrices after)
    const p = this.pick(dt, anim);
    return p ? this.fine(p, dt) : (this._was = null);
  }
  pick(dt, anim) {
    const h = this.head;
    if (this.at) { if (!this.onYou) { this.onYou = true; this.shift = true; } this.gk = null; this.fix = null; this.follow = 1; return this.atFace(dt); } // (turning to you is a shift like any other)
    if (this.onYou) { this.onYou = false; this.shift = true; }
    this.follow = 0; this.away.t = 0;
    const A = anim && anim.gazeNow ? anim : null, k = A ? A.gazeNow() : null;
    if (k !== this.gk) { // a new look: a fresh glance, and often a blink with the shift
      this.gk = k; this.idle = null; this.idleT = 0; this.fix = null; this.shift = !!k;
    }
    const pv = this._pv || (this._pv = h.position.clone());
    // a hand or a prop: followed as it moves
    if (k && !Array.isArray(k.to)) { const pt = A.gazePoint(k.to, pv); if (pt) { this.follow = HEAD_HAND; return pt; } }
    if (!this.wander || !h.parent) return null;
    const M = WANDER[k && WANDER[k.to] ? k.to : k && !Array.isArray(k.to) ? 'ahead' : 'around']; // (a hand or prop not there: ahead)
    this.idleT -= dt;
    if (this.fix && (this.idleT <= 0 || !this.reach(this.fix))) this.fix = null;
    if (this.idle && this.idle.hand) { // a glance down at a hand (around+R): followed as it moves, for its hold
      const hp = this.idleT > 0 && A && A.gazePoint(this.idle.hand, pv); if (hp) { this.follow = HEAD_HAND; return hp; } this.idle = null; }
    if (!this.fix) {
      const body = A && A.P ? A.P.g : h.parent;
      this.shift = true; // (a fresh point for the eyes: how far it is from the last is measured in fine)
      if (k && Array.isArray(k.to)) { this.fix = body.localToWorld(new pv.constructor(k.to[0], k.to[1], k.to[2])); this.idleT = 99; } // a spot: where it is in the world now
      else {
        this.pickIdle(M, k && k.peek); this.idleT = M.hold[0] + this.rng() * (M.hold[1] - M.hold[0]);
        if (this.idle.hand) return this.pick(0, anim);
        // that way from the way the body faces now, some metres off, and there it stays
        const R = M === WANDER.around ? 5 : 25, Y = this.idle.a, E = this.idle.p, f = new pv.constructor().setFromMatrixPosition(h.matrixWorld);
        body.worldToLocal(f);
        f.x += Math.sin(Y) * Math.cos(E) * R; f.y += Math.sin(E) * R; f.z += Math.cos(Y) * Math.cos(E) * R;
        this.fix = body.localToWorld(f);
        if (!this.reach(this.fix)) { this.idle = { a: 0, p: 0 }; } // (the body's turned so that won't do: straight ahead from the head instead)
        if (!this.reach(this.fix)) { const o = new pv.constructor().setFromMatrixPosition(h.matrixWorld), d = new pv.constructor().setFromMatrixColumn(h.matrixWorld, 2).normalize(); this.fix = o.addScaledVector(d, R); }
      }
    }
    this.follow = k && Array.isArray(k.to) ? HEAD_HAND : M.head;
    return this.fix;
  }
  // looking at you (this.at): your eyes in turn, now and then your mouth — or, at the start of a line, away for a moment
  atFace(dt) {
    const F = this.face, A = this.away, at = this.at, o = this._fo || (this._fo = at.clone());
    const e = (this._fe || (this._fe = at.clone())).setFromMatrixPosition(this.head.matrixWorld);
    // the other face's frame, seen from here: across (level) and up
    const d = (this._fd || (this._fd = at.clone())).copy(at).sub(e), dist = Math.max(0.2, d.length());
    const x = (this._fx || (this._fx = at.clone())).set(d.z, 0, -d.x); if (x.lengthSq() < 1e-8) x.set(1, 0, 0); x.normalize();
    o.copy(at);
    if (A.t > 0) { // a glance away as the line starts: round and down a little, the head going some of the way
      if (A.fresh) { A.fresh = false; this.shift = true; this.shiftA = Math.hypot(A.a, A.p); }
      if ((A.t -= dt) <= 0) { A.t = 0; this.shift = true; this.shiftA = Math.hypot(A.a, A.p); } // (and back)
      else { this.follow = AWAY.head; return o.addScaledVector(x, Math.tan(A.a) * dist).setY(o.y + Math.tan(A.p) * dist); }
    }
    if ((F.t -= dt) <= 0) { // the next of their features to rest on
      const mouth = F.y === 0 && F.x !== 0 && this.rng() < FACE.mouthP;
      if (mouth) { F.x = 0; F.y = FACE.mouth; } else { F.x = F.x > 0 ? -FACE.eye : F.x < 0 ? FACE.eye : (this.rng() < 0.5 ? -1 : 1) * FACE.eye; F.y = 0; }
      F.t = this.r(...FACE.hold) * (mouth ? 0.6 : 1);
    }
    return o.addScaledVector(x, F.x).setY(o.y + F.y);
  }
  // the tiny jumps about whatever point is held (a micro-saccade every so often: the eyes are never dead still), and
  // how far a fresh point moved the eyes (shiftA)
  fine(p, dt) {
    const S = this.sac, h = this.head, o = this._so || (this._so = p.clone()), e = this._se || (this._se = p.clone());
    e.setFromMatrixPosition(h.matrixWorld);
    const d = this._sd || (this._sd = p.clone()); d.copy(p).sub(e); const dist = d.length();
    if (this.shift && !this.shiftA) { // how far round the eyes went, from the last point (as seen from the head now)
      const w = this._was; this.shiftA = w && dist > 1e-6 && w.lengthSq() > 1e-12 ? Math.acos(clamp(d.dot(w) / (dist * w.length()), -1, 1)) : 0.3;
    }
    (this._was || (this._was = d.clone())).copy(d);
    if ((S.t -= dt) <= 0) { const a = this.rng() * Math.PI * 2, r = this.r(...SACC.size); S.x = Math.cos(a) * r; S.y = Math.sin(a) * r; S.t = this.r(...SACC.every); }
    if (dt <= 0 || dist < 1e-6) return p;
    const x = this._sx || (this._sx = p.clone()); x.set(d.z, 0, -d.x); if (x.lengthSq() < 1e-8) x.set(1, 0, 0); x.normalize();
    return o.copy(p).addScaledVector(x, S.x * dist).setY(o.y + S.y * dist);
  }
  // can the eyes get to world point p from where the head is now?
  reach(p) {
    const h = this.head, d = this._rv || (this._rv = p.clone());
    h.worldToLocal(d.copy(p)); // (h.matrixWorld: fresh from update)
    const yaw = Math.atan2(d.x, d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    return d.z > 0 && Math.abs(yaw) < EYE_REACH.yaw && pitch < EYE_REACH.up && pitch > -EYE_REACH.down;
  }
  // how far below the eyes' easy reach the look point is (from the eye, in the head's frame), eased: lookDown.
  // fresh: the head's and the eye's world matrices are up to date (the caller has just worked them out)
  measureDown(look, dt, fresh = false) {
    let w = 0; const h = this.head;
    if (look && this.eye) {
      if (!fresh) h.updateWorldMatrix(true, false); // (the cast's head has turned since update: the crowd's is as it was)
      const ew = (this._ev || (this._ev = look.clone())).copy(this.eye.position).applyMatrix4(this.eye.parent.matrixWorld), lp = (this._lv || (this._lv = look.clone())).copy(look);
      h.worldToLocal(ew); h.worldToLocal(lp); lp.sub(ew);
      w = clamp((-Math.atan2(lp.y, Math.hypot(lp.x, lp.z)) - 0.25) / 0.35);
    }
    this.lookDown += (w - this.lookDown) * (1 - Math.exp(-dt * 10));
    return this.lookDown;
  }
}
