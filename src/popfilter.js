// The safety net under everything that poses the rig (anims.js Animator, armpose.js blows): a joint that turns between
// one frame and the next far faster than any real arm, leg or body does — an IK flip, a branch of a solve that doesn't
// line up, a clip cut in on a hard frame — is not shown as a jump. The jump is taken out as an offset (what was shown
// last frame against what the pose asks for now) and that offset is eased away over `fade` seconds while the pose
// itself carries on moving underneath it (inertialisation, the way a game engine hides a hard cut between two
// animations). One implementation for both: anims.js trips it at 60 rad/s and eases out over 0.1 s; armpose's blows,
// whose fast cuts really do reach ~40 rad/s, at 110.
//
//   const pf = new PopFilter(['armL', 'armR', 'elbowL', 'elbowR'], { rate: 110, fade: 0.1 });
//   pf.apply(rig, dt);          // every frame, after posing; live = false (a skip, a seek) starts it afresh
//   pf.count, pf.counts.armL    // how many times it has fired (a clip whose net fires has something to fix)
//
// o: rate (rad/s that counts as a jump), posRate (m/s, a part's position: the body teleported), fade (s), all (one joint
// tripping eases the whole pose, as the Animator always has: an arm that flips with the elbow compensating stays
// whole; false: each joint on its own, as the blows'). Allocation-free once built.
import * as THREE from './three.js';

const _q = new THREE.Quaternion(), _id = new THREE.Quaternion();
export class PopFilter {
  constructor(names, o = {}) {
    this.names = names; this.rate = o.rate ?? 60; this.posRate = o.posRate ?? 20; this.fade = o.fade ?? 0.1; this.all = !!o.all;
    this.count = 0; this.counts = {}; this.active = false;
    this.J = names.map(() => ({ raw: new THREE.Quaternion(), out: new THREE.Quaternion(), off: new THREE.Quaternion(), rp: new THREE.Vector3(), op: new THREE.Vector3(), dp: new THREE.Vector3(), inf: null, ri: null, oi: null, di: null, left: 0, on: false, jump: false }));
    for (const n of names) this.counts[n] = 0;
  }
  // forget what was shown (the next frame is taken as it is)
  reset() { for (const e of this.J) { e.on = false; e.left = 0; } this.active = false; return this; }
  resetCounts() { this.count = 0; for (const n of this.names) this.counts[n] = 0; return this; }
  // someone posed the rig further after apply() (armpose sits the second hand on the weapon's handle, and may bring the
  // first over): what is in R now is what is shown, so the next jump is eased from this, not from what apply() left
  shown(R) { for (let i = 0; i < this.J.length; i++) { const p = R[this.names[i]], e = this.J[i]; if (!p || !e.on) continue; e.out.copy(p.quaternion); e.op.copy(p.position); const inf = e.inf && p.userData.mesh ? p.userData.mesh.morphTargetInfluences : null; if (inf) e.oi.set(inf); } return this; }
  // the pose in R (a rig: R[name] are Object3Ds) as posed this frame, dt the frame's step: trips, then eases out.
  // Returns true if it changed anything (props riding the hands want placing again).
  apply(R, dt, live = true) {
    const J = this.J, N = J.length; live = live && dt > 0;
    let trip = false;
    for (let i = 0; i < N; i++) {
      const p = R[this.names[i]], e = J[i]; if (!p) continue;
      const m = p.userData.mesh, inf = m && m.morphTargetInfluences;
      if (inf && (!e.inf || e.ri.length !== inf.length)) { e.inf = inf; e.ri = new Float32Array(inf.length); e.oi = new Float32Array(inf.length); e.di = new Float32Array(inf.length); e.on = false; }
      if (!e.on || !live) { e.on = true; e.left = 0; e.raw.copy(p.quaternion); e.out.copy(p.quaternion); e.rp.copy(p.position); e.op.copy(p.position); if (inf) { e.ri.set(inf); e.oi.set(inf); } e.jump = false; continue; }
      e.jump = p.quaternion.angleTo(e.raw) > this.rate * dt || p.position.distanceTo(e.rp) > this.posRate * dt;
      if (e.jump) { trip = true; this.count++; this.counts[this.names[i]]++; }
    }
    if (!live) { this.active = false; return false; }
    let any = false;
    for (let i = 0; i < N; i++) {
      const p = R[this.names[i]], e = J[i]; if (!p || !e.on) continue;
      const inf = e.inf && p.userData.mesh ? p.userData.mesh.morphTargetInfluences : null;
      // a jump: the offset from what the pose asks for now back to what was shown, taken from what was shown (so a
      // second jump while the first is still easing out carries on from where it had got to)
      if (e.jump || (trip && this.all)) {
        e.off.copy(e.out).multiply(_q.copy(p.quaternion).invert()); e.dp.subVectors(e.op, p.position);
        if (inf) for (let j = 0; j < inf.length; j++) e.di[j] = e.oi[j] - inf[j];
        e.left = this.fade + dt; // (the frame it trips shows what was shown: the ease starts from there)
      }
      e.raw.copy(p.quaternion); e.rp.copy(p.position); if (inf) e.ri.set(inf);
      if (e.left > 0) {
        e.left = Math.max(0, e.left - dt); const r = e.left / this.fade, k = r * r * (3 - 2 * r); // (1 just after the jump, eased to 0)
        _q.copy(_id).slerp(e.off, k); p.quaternion.premultiply(_q); p.position.addScaledVector(e.dp, k);
        if (inf) for (let j = 0; j < inf.length; j++) inf[j] += e.di[j] * k;
        any = true;
      }
      e.out.copy(p.quaternion); e.op.copy(p.position); if (inf) e.oi.set(inf);
    }
    this.active = any; return any;
  }
}
