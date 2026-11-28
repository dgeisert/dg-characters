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

export class Gaze {
  constructor(head, eye = null, o = {}) {
    this.head = head; this.eye = eye; this.wander = o.wander !== false; this.at = null;
    this.idle = null; this.idleT = 0; this.gk = null; this.follow = 0; this.fix = null; this.shift = false; this.lookDown = 0;
  }
  // the next place the eyes wander to (M: a WANDER entry; peek: a hand they sometimes glance at instead): a turn and a
  // lift (rad) from the way the body faces, in the eyes' easy range, never just where they were
  pickIdle(M, peek) {
    const was = this.idle;
    if (peek && was && !was.hand && Math.random() < 0.35) { this.idle = { hand: peek }; return; }
    for (let i = 0; i < 6; i++) {
      const ahead = Math.random() < M.ahead, side = Math.random() < 0.5 ? -1 : 1;
      const n = ahead ? { a: (Math.random() - 0.5) * 0.08, p: (Math.random() - 0.5) * 0.06 }
        : { a: side * (0.12 + Math.random() * Math.max(0, M.spread - 0.12)), p: M.lift[0] + Math.random() * (M.lift[1] - M.lift[0]) };
      if (!was || was.hand || Math.hypot(n.a - was.a, n.p - was.p) > 0.12) { this.idle = n; return; }
    }
    this.idle = { a: -was.a, p: was.p };
  }
  // where the eyes go this frame (a world point, or null: straight ahead), and how far the head turns with them (follow:
  // all it can for you, a little for the animation's looks — the eyes do most of it)
  update(dt, anim) {
    const h = this.head; this.shift = false;
    if (dt > 0) h.updateWorldMatrix(true, false); // (once a frame: the head and everything above it; read straight from the matrices after)
    if (this.at) { this.gk = null; this.fix = null; this.follow = 1; return this.at; }
    this.follow = 0;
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
      if (k && Array.isArray(k.to)) { this.fix = body.localToWorld(new pv.constructor(k.to[0], k.to[1], k.to[2])); this.idleT = 99; } // a spot: where it is in the world now
      else {
        this.pickIdle(M, k && k.peek); this.idleT = M.hold[0] + Math.random() * (M.hold[1] - M.hold[0]);
        if (this.idle.hand) return this.update(0, anim);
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
  // can the eyes get to world point p from where the head is now?
  reach(p) {
    const h = this.head, d = this._rv || (this._rv = p.clone());
    h.worldToLocal(d.copy(p)); // (h.matrixWorld: fresh from update)
    const yaw = Math.atan2(d.x, d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    return d.z > 0 && Math.abs(yaw) < EYE_REACH.yaw && pitch < EYE_REACH.up && pitch > -EYE_REACH.down;
  }
  // how far below the eyes' easy reach the look point is (from the eye, in the head's frame), eased: lookDown
  measureDown(look, dt) {
    let w = 0; const h = this.head;
    if (look && this.eye) {
      h.updateWorldMatrix(true, false); // (the cast's head has turned since update: the crowd's is as it was)
      const ew = (this._ev || (this._ev = look.clone())).copy(this.eye.position).applyMatrix4(this.eye.parent.matrixWorld), lp = (this._lv || (this._lv = look.clone())).copy(look);
      h.worldToLocal(ew); h.worldToLocal(lp); lp.sub(ew);
      w = clamp((-Math.atan2(lp.y, Math.hypot(lp.x, lp.z)) - 0.25) / 0.35);
    }
    this.lookDown += (w - this.lookDown) * (1 - Math.exp(-dt * 10));
    return this.lookDown;
  }
}
