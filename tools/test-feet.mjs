// node lib/characters/tools/test-feet.mjs [--ref]   (paths are relative to this file, like selftest.mjs)
// The feet on the world (anims.js Animator.feet, people.js footAt's planted stride):
//   (a) locomote through a speed ramp 0 → 3 → 1.2 m/s, the figure moved by rootDelta: each planted foot's drift
//   (b) locomote at 1.4 m/s while the game turns the figure at 1.5 rad/s, footLock on: drift, and no safety-net trips
//   (c) anim.ground: a 15° slope (up it, across it) and a 15 cm step — soles on the ground at mid-stance, no NaN, no
//       knee bent backwards, the hips lowered for the lower foot
//   (d) ground unset, footLock off: every clip posed bit for bit as before (a reference saved in /tmp: --ref, or a
//       missing file, makes it — make it before a change, check after)
//   (e) allocation: the feet's pass makes no objects — sampled per update against the same locomotion, feet off
//   (f) every clip (crossfaded, a third of them mirrored) on uneven ground with footLock on, the figure moved by its
//       rootDelta and turning: no NaN, and the safety net trips no more than with the feet off
// Prints a line per check and exits 1 if any fails.
import { Session } from 'node:inspector/promises';
const here = new URL('.', import.meta.url);
const fs = await import('node:fs');
const THREE = await import(new URL('../src/three.js', here));
const { makePerson, pose, ANKLE_H, BALL_Z, HEEL_Z } = await import(new URL('../src/people.js', here));
const { Animator, CLIP_IDS, CLIPS } = await import(new URL('../src/anims.js', here));
const mat = new THREE.MeshBasicMaterial();
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };

// ---- shared: a figure in the world, moved the way a game moves it (rootDelta, after update)
const DT = 1 / 60, V = () => new THREE.Vector3();
function rig(look = {}) { const p = makePerson(look, mat), a = new Animator(p, mat, { sets: false }); a.play('idle', { fade: 0 }); return { p, a, R: p.userData.rig }; }
function move(p, a) { const d = a.rootDelta, s = p.scale.x; p.position.add(V().set(d.x * s, 0, d.z * s).applyQuaternion(p.quaternion)); p.rotation.y += d.ry; p.updateMatrixWorld(true); }
// a foot's stances, from the gait's own record (people.js gaitIO: io.L.stance), each as the world places of the ball
// of its foot from a fifth of the way through the stance (the heel-strike's roll flat done) to 95% of it — still
// while the foot is flat and while the heel comes up onto it — by the stride's own phase (the walk's foot is down for
// 58% of its cycle, the left heel striking at phase 3π/2): the drift is the furthest any is from the first, across
// the ground
function stances() { return [{ on: false, pts: [] , out: [] }, { on: false, pts: [], out: [] }]; }
const fr = (x) => x - Math.floor(x);
function track(S, a, R) {
  for (let i = 0; i < 2; i++) { const st = a.P._gio[i ? 'R' : 'L'].stance, T = S[i], f = fr(a.loco.ph / (2 * Math.PI) + 0.25 + 0.5 * i) / 0.58;
    if (st) { T.on = true; if (f > 0.2 && f < 0.95) { const an = R[i ? 'ankleR' : 'ankleL']; an.updateWorldMatrix(true, false); T.pts.push(V().set(0, -ANKLE_H, BALL_Z).applyMatrix4(an.matrixWorld)); } }
    else if (T.on) { T.on = false; T.out.push(T.pts); T.pts = []; } }
}
function drift(S, skip = 0) {
  let worst = 0, n = 0;
  for (const T of S) for (const P of T.out.slice(skip)) { if (P.length < 4) continue; n++;
    for (let j = 1; j < P.length; j++) worst = Math.max(worst, Math.hypot(P[j].x - P[0].x, P[j].z - P[0].z)); }
  return { worst, n };
}

// ---- (a) speed changes: the planted foot carried by the ground covered, not the stride for the speed now
{
  const run = (integ) => {
    const { p, a, R } = rig(); if (!integ) { const W = a.P.walk; a.P.walk = function (...x) { const c = this.clip; this.clip = null; W.apply(this, x); this.clip = c; return this; }; }
    const S = stances(); let t = 0;
    for (; t < 9; t += DT) { const v = t < 2.5 ? 3 * t / 2.5 : t < 5 ? 3 : t < 5.3 ? 3 - 1.8 * (t - 5) / 0.3 : 1.2; /* (up over 2.5 s, down in 0.3 s: mid-step) */ a.locomote(v); a.update(DT); move(p, a); track(S, a, R); }
    return drift(S, 1); // (the first: the crossfade from standing)
  };
  const on = run(true), off = run(false);
  const run2 = (integ) => {
    const { p, a, R } = rig(); if (!integ) { const W = a.P.walk; a.P.walk = function (...x) { const c = this.clip; this.clip = null; W.apply(this, x); this.clip = c; return this; }; }
    const S = stances(); for (let t = 0; t < 5; t += DT) { const v = t < 2 ? 1.2 : t < 2.2 ? 1.2 - 0.9 * (t - 2) / 0.2 : 0.3; a.locomote(v); a.update(DT); move(p, a); track(S, a, R); }
    return drift(S, 1);
  };
  const on2 = run2(true), off2 = run2(false);
  ok(on2.worst < 0.01, `(a) locomote 1.2 → 0.3 m/s in 0.2 s (the stride from 1.4 m to 0.4): ${(on2.worst * 100).toFixed(2)} cm at worst (${(off2.worst * 100).toFixed(2)} cm placed by the stride for the speed now)`);
  ok(on.worst < 0.01 && on.n > 10, `(a) locomote 0 → 3 m/s over 2.5 s, → 1.2 m/s in 0.3 s, moved by rootDelta: planted foot drifts ${(on.worst * 100).toFixed(2)} cm in a stance at worst (${on.n} stances; ${(off.worst * 100).toFixed(2)} cm placed by the stride for the speed now)`);
}

// ---- (b) the game turns the figure itself: footLock holds the planted foot where it came down
{
  const go = (lock) => {
    const { p, a, R } = rig(); a.footLock = lock; a.locomote(1.4); for (let i = 0; i < 30; i++) { a.update(DT); move(p, a); }
    a.pop.resetCounts(); const S = stances();
    for (let i = 0; i < 360; i++) { p.rotation.y += 1.5 * DT; a.locomote(1.4); a.update(DT); move(p, a); track(S, a, R); }
    return { ...drift(S), pops: a.popCount };
  };
  const on = go(true), off = go(false);
  ok(on.worst < 0.015 && on.pops === 0 && on.n > 6, `(b) locomote 1.4 m/s, the figure turned 1.5 rad/s by the game, footLock: drift ${(on.worst * 100).toFixed(2)} cm at worst (${on.n} stances; ${(off.worst * 100).toFixed(2)} cm without the lock), safety net ${on.pops} trips`);
  // and turning on the spot from standing: the feet stay put
  const { p, a, R } = rig(); a.footLock = true; for (let i = 0; i < 10; i++) a.update(DT); p.updateMatrixWorld(true);
  const w0 = [R.ankleL.getWorldPosition(V()), R.ankleR.getWorldPosition(V())]; let far = 0; a.pop.resetCounts();
  for (let i = 0; i < 20; i++) { p.rotation.y += 0.6 * DT; a.update(DT); p.updateMatrixWorld(true); far = Math.max(far, R.ankleL.getWorldPosition(V()).distanceTo(w0[0]), R.ankleR.getWorldPosition(V()).distanceTo(w0[1])); }
  ok(far < 0.005 && a.popCount === 0, `(b) idle (lockFeet), the figure turned 0.2 rad on the spot: the ankles move ${(far * 100).toFixed(2)} cm, ${a.popCount} trips`);
}

// ---- (c) ground: slopes and a step
{
  const D15 = Math.tan(15 * Math.PI / 180);
  const SOLE = [[0, HEEL_Z], [0, BALL_Z - 0.03], [0.04, 0.06], [-0.04, 0.06]];
  const soleGap = (R, s, G, pts = SOLE) => { // the sole's heel, ball and edges against the ground under each (m, worst)
    const an = R['ankle' + s]; an.updateWorldMatrix(true, false); let w = 0;
    for (const [x, z] of pts) { const q = V().set(x, -ANKLE_H, z).applyMatrix4(an.matrixWorld); w = Math.max(w, Math.abs(q.y - G(q.x, q.z))); }
    return w;
  };
  const nanIn = (p) => { let n = false; p.traverse((o) => { if (o.matrixWorld.elements.some(Number.isNaN)) n = true; }); return n; };
  const hyper = (R) => Math.min(...['kneeL', 'kneeR'].map((k) => new THREE.Euler().setFromQuaternion(R[k].quaternion).x));
  // walking on it: up the slope, across it, over the step (the figure's root kept on the ground under it, eased)
  const walk = (G, ry, v = 1.4, n = 300) => {
    const { p, a, R } = rig(); a.ground = G; p.rotation.y = ry; p.position.set(0, G(0, 0), 0); p.updateMatrixWorld(true);
    let gap = 0, nan = false, hx = 9, stances = 0; const was = [false, false], seen = [0, 0];
    a.locomote(v); for (let i = 0; i < n; i++) { a.locomote(v); a.update(DT); move(p, a); p.position.y += (G(p.position.x, p.position.z) - p.position.y) * 0.3; p.updateMatrixWorld(true);
      nan = nan || nanIn(p); hx = Math.min(hx, hyper(R));
      for (let k = 0; k < 2; k++) { const io = a.P._gio[k ? 'R' : 'L']; if (io.stance && !was[k]) seen[k] = 0; was[k] = io.stance; if (io.stance) seen[k]++;
        // (mid-stance: the foot flat; and not one straddling the step's edge, which no flat foot stands on)
        if (io.stance && seen[k] === 9 && i > 60) { const an = R['ankle' + (k ? 'R' : 'L')], h = V(), b = V(); an.updateWorldMatrix(true, false); h.set(0, -ANKLE_H, HEEL_Z).applyMatrix4(an.matrixWorld); b.set(0, -ANKLE_H, BALL_Z).applyMatrix4(an.matrixWorld);
          const flat = Math.abs((G(h.x, h.z) - G(b.x, b.z)) - (h.y - b.y)) < 0.05; if (flat) { gap = Math.max(gap, soleGap(R, k ? 'R' : 'L', G)); stances++; } } } }
    return { gap, nan, hx, stances, pops: a.popCount };
  };
  for (const [name, G, ry] of [['up a 15° slope', (x, z) => z * D15, 0], ['down a 15° slope', (x, z) => z * D15, Math.PI], ['across a 15° slope', (x, z) => x * D15, 0], ['over a 15 cm step', (x, z) => (z > 0.6 ? 0.15 : 0), 0]]) {
    const r = walk(G, ry, 1.2, 300);
    ok(r.gap < 0.01 && !r.nan && r.hx > -0.01 && r.stances > 3 && r.pops === 0, `(c) locomote 1.2 m/s ${name}: soles within ${(r.gap * 100).toFixed(2)} cm of the ground at mid-stance (${r.stances} stances), ${r.nan ? 'NaN!' : 'no NaN'}, knees ≥ ${r.hx.toFixed(2)} rad, ${r.pops} trips`);
  }
  // standing (idle): across the slope, up it, and with one foot down a step
  // (standing: against the same clip on level ground, frame for frame — 'stand' rests its free foot on the ball of the
  // foot, and an idle's feet are not exactly on the floor either: what counts is that the ground moves them onto it)
  const gaps = (R, s, G, out) => { const an = R['ankle' + s]; an.updateWorldMatrix(true, false); SOLE.forEach(([x, z], j) => { const q = V().set(x, -ANKLE_H, z).applyMatrix4(an.matrixWorld); out.push(q.y - G(q.x, q.z)); }); return out; };
  const stand = (G, y0, id = 'idle') => {
    const A = rig(), B = rig(); A.a.play(id, { fade: 0 }); B.a.play(id, { fade: 0 }); A.p.position.set(0, y0, 0); B.p.position.set(0, y0, 0); A.a.ground = G;
    let gap = 0, drop = 9, hx = 9, nan = false;
    for (let i = 0; i < 120; i++) { A.a.update(DT); B.a.update(DT); A.p.updateMatrixWorld(true); B.p.updateMatrixWorld(true); if (i < 30) continue;
      const ga = [], gb = []; for (const s of ['L', 'R']) { gaps(A.R, s, G, ga); gaps(B.R, s, () => y0, gb); }
      ga.forEach((g, j) => { gap = Math.max(gap, Math.abs(g - gb[j])); });
      drop = Math.min(drop, B.R.torso.getWorldPosition(V()).y - A.R.torso.getWorldPosition(V()).y); hx = Math.min(hx, hyper(A.R)); nan = nan || nanIn(A.p); }
    return { gap, drop, nan, hx, pops: A.a.popCount, s: A.p.scale.y };
  };
  for (const [name, G, y0, want] of [['across a 15° slope', (x, z) => x * D15, 0, 0.012], ['facing up a 15° slope', (x, z) => z * D15, 0, 0], ['the left foot on a 15 cm step, the right below it', (x, z) => (x > 0 ? 0.15 : 0), 0.15, 0.1], ['the left foot up a 15 cm step', (x, z) => (x > 0 ? 0.15 : 0), 0, 0]]) {
    for (const id of ['idle', 'stand']) { const r = stand(G, y0, id);
      ok(r.gap < 0.01 && !r.nan && r.hx > -0.01 && r.drop > want * r.s - 0.002 && r.pops === 0, `(c) ${id} ${name}: soles within ${(r.gap * 100).toFixed(2)} cm of where level ground has them, hips ${(r.drop * 100).toFixed(1)} cm lower, knees ≥ ${r.hx.toFixed(2)} rad, ${r.nan ? 'NaN!' : 'no NaN'}, ${r.pops} trips`); }
  }
}

// ---- (e) allocation: the feet's pass makes no objects (its vectors and matrices are made once); what the sampling
// heap profiler still sees, run against the same locomotion with the feet off, is V8 boxing numbers on their way
// through calls before the pass is fully optimised — a couple of KB an update, collected young
{
  const per = async (on) => {
    const { p, a } = rig(); if (on) { a.footLock = true; a.ground = (x, z) => 0.2 * x + 0.27 * z + 0.05 * Math.sin(3 * x); }
    const go = (n) => { for (let i = 0; i < n; i++) { p.rotation.y += 0.01; a.locomote(1 + Math.sin(i * 0.05)); a.update(DT); const d = a.rootDelta; p.position.x += d.x; p.position.z += d.z; } };
    go(3000); const s = new Session(); s.connect();
    await s.post('HeapProfiler.startSampling', { samplingInterval: 128, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    go(1000); const { profile } = await s.post('HeapProfiler.stopSampling'); s.disconnect();
    let tot = 0; const walk = (n) => { tot += n.selfSize; n.children.forEach(walk); }; walk(profile.head); return tot / 1000 / 1024;
  };
  const off = await per(false), on = await per(true);
  ok(on - off < 4, `(e) locomote turning on a slope: ${off.toFixed(1)} KB sampled an update with the feet off, ${on.toFixed(1)} with footLock and ground on`);
}

// ---- (f) every clip on uneven ground, footLock on: nothing breaks, nothing pops that didn't
{
  const trips = (feet) => {
    const { p, a, R } = rig(); if (feet) { a.footLock = true; a.ground = (x, z) => 0.18 * x + 0.12 * z + 0.04 * Math.sin(2 * z); }
    let nan = 0, n = 0, k = 0; const v = V();
    for (const id of CLIP_IDS) { a.play(id, { fade: 0.25, mirror: (k++ % 3) === 0 }); a.pop.resetCounts();
      for (let i = 0; i < 60; i++) { a.update(DT); if (feet) { const d = a.rootDelta, s = p.scale.x; p.position.add(v.set(d.x * s, 0, d.z * s).applyQuaternion(p.quaternion)); p.rotation.y += d.ry + 0.004; p.position.y = a.ground(p.position.x, p.position.z); }
        p.updateMatrixWorld(true); if ([R.torso, R.legL, R.legR, R.kneeL, R.kneeR, R.ankleL, R.ankleR].some((o) => o.matrixWorld.elements.some(Number.isNaN))) nan++; }
      n += a.popCount; }
    return { nan, n };
  };
  const on = trips(true), off = trips(false);
  ok(on.nan === 0 && on.n <= off.n, `(f) all ${CLIP_IDS.length} clips crossfaded on uneven ground, footLock on, moved and turning: ${on.nan} NaN frames, the safety net ${on.n} trips (${off.n} with the feet off)`);
}

const REF = '/tmp/dg-characters-feet-ref.bin';
function sampleAll() {
  const out = [];
  for (const look of [{}, { fem: true, build: 'heavy' }]) {
    const p = makePerson(look, mat), a = new Animator(p, mat, { sets: false });
    for (const id of CLIP_IDS) {
      const c = CLIPS[id];
      a.play(id, { fade: 0 });
      for (let i = 0; i <= 8; i++) { a.seek(c.dur * i / 8); out.push(...a.capture(null, true)); }
      a.play(id, { fade: 0 }); a.mirror = false;
      for (let i = 0; i < 40; i++) { a.update(1 / 60); if (i % 8 === 7) { out.push(...a.capture(null, true)); out.push(a.rootDelta.x, a.rootDelta.z, a.rootDelta.ry, a.events.length); } }
    }
    // people.pose (the townsfolk's own gait and standing): stateless, unchanged
    const R = p.userData.rig;
    for (const [m, v] of [['walk', 1.4], ['run', 4], ['walk', 0.6], ['idle', 0]]) for (let i = 0; i < 6; i++) {
      pose(p, m, i * 1.1, v); for (const k of ['torso', 'legL', 'legR', 'kneeL', 'kneeR', 'ankleL', 'ankleR']) if (R[k]) out.push(...R[k].position.toArray(), ...R[k].quaternion.toArray());
    }
  }
  return Float64Array.from(out);
}
const S = sampleAll();
if (process.argv.includes('--ref') || !fs.existsSync(REF)) { fs.writeFileSync(REF, Buffer.from(S.buffer)); console.log(`reference saved: ${REF} (${S.length} numbers)`); }
else {
  const B = new Float64Array(new Uint8Array(fs.readFileSync(REF)).buffer); let diff = 0, first = -1;
  if (B.length !== S.length) ok(false, `(d) sample count ${S.length} vs reference ${B.length}`);
  else { for (let i = 0; i < S.length; i++) if (!Object.is(S[i], B[i])) { diff++; if (first < 0) first = i; } ok(diff === 0, `(d) ground unset, footLock off: every clip's pose bit-identical to the reference (${S.length} numbers, ${diff} differ${first >= 0 ? ', first at ' + first : ''})`); }
}
console.log(bad ? `${bad} feet checks FAIL` : 'all feet checks pass'); process.exit(bad ? 1 : 0);
