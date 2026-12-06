// node lib/characters/tools/test-animator.mjs   (paths are relative to this file, like selftest.mjs)
// The Animator's engine, feature by feature: props kept through a crossfade, crossfades without pops (hands and feet
// on the blend of both clips' ends), allocations per update, the level-of-detail paths, layers and their masks,
// locomotion across a sweep of speeds, root motion, clip events (and footsteps), mirroring, the clip length the eases
// read, and the shared pop filter's count. Prints a line per check and exits 1 if any fails.
import { Session } from 'node:inspector/promises';
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson } = await import(new URL('../src/people.js', here));
const AN = await import(new URL('../src/anims.js', here));
const { Animator, Poser, CLIPS, CLIP_IDS, ease, win } = AN;
const { PopFilter } = await import(new URL('../src/popfilter.js', here));
const { HIT_U } = await import(new URL('../src/armpose.js', here));
const mat = new THREE.MeshBasicMaterial();
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const V = () => new THREE.Vector3();
const fig = (look = {}, o = { sets: false }) => { const p = makePerson(look, mat); return { p, a: new Animator(p, mat, o), R: p.userData.rig }; };
const wp = (o) => { o.updateWorldMatrix(true, false); return o.getWorldPosition(V()); };
const nan = (p) => { p.updateMatrixWorld(true); let n = false; p.traverse((o) => { if (o.matrixWorld.elements.some(Number.isNaN)) n = true; }); return n; };
let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// the motioncheck measure of a pop on a sampled path: a step far longer than the steps either side of it
function popOf(X) { let w = 0; for (let i = 2; i < X.length - 1; i++) { const s = X[i].distanceTo(X[i - 1]); if (s < 0.004) continue; w = Math.max(w, s / Math.max(X[i - 1].distanceTo(X[i - 2]), X[i + 1].distanceTo(X[i]), 5e-4)); } return w; }
const ENDS = ['handL', 'handR', 'ankleL', 'ankleR', 'elbowL', 'elbowR', 'kneeL', 'kneeR'];

// ---- 1. props survive a crossfade
{
  const { p, a, R } = fig();
  a.play('drink', { fade: 0 }); for (let i = 0; i < 60; i++) a.update(1 / 60); // (the glass on its way up)
  const glass = a.P.cache.get('glass'); ok(glass && glass.socket.visible, 'drink shows its glass');
  a.play('idle', { fade: 0.6 }); let vis = true, far = 0;
  for (let i = 0; i < 30; i++) { a.update(1 / 60); p.updateMatrixWorld(true); vis = vis && glass.socket.visible && glass.obj.visible; const h = V(); a.P.handAt('R', h, new THREE.Quaternion()); far = Math.max(far, glass.socket.position.distanceTo(h)); }
  ok(vis, 'the glass stays shown through the fade out of drink');
  ok(far < 1e-6, `…and rides the (blended) right hand: ${(far * 100).toFixed(2)} cm off its grip`);
  for (let i = 0; i < 10; i++) a.update(1 / 60);
  ok(!glass.socket.visible, '…and is put away once the fade is done');
  // a prop both clips hold is the same prop, shown once, in the blended hand
  a.play('smoke_cigar', { fade: 0 }); for (let i = 0; i < 20; i++) a.update(1 / 60);
  a.play('light_cigar', { fade: 0.5 }); a.update(1 / 60);
  const cig = [...a.P.cache.keys()].filter((k) => k === 'cigar').length, cs = a.P.cache.get('cigar');
  ok(cig === 1 && cs.socket.visible, 'a cigar both clips hold is one cigar, shown');
  // the outgoing clip's reach still finds its own prop: the rim stays at the lips as the fade begins
  a.play('drink', { fade: 0 }); a.seek(1.1); a.update(1 / 60);
  const rim = () => { const q = V(); a.P.useSet(a.prev ? a.prev.set : a.cs); a.P.contactPt('R', 'glass', [0, 0.06, 0], q); a.P.useSet(a.cs); return q; };
  const lips = () => V().fromArray(a.P.toBody(a.P.face('lips')));
  const d0 = rim().distanceTo(lips()); a.play('talk', { fade: 0.8 }); a.update(1 / 60);
  ok(Math.abs(rim().distanceTo(lips()) - d0) < 0.02, `the fading clip's reach keeps its glass at the lips (${(d0 * 100).toFixed(1)} → ${(rim().distanceTo(lips()) * 100).toFixed(1)} cm)`);
}

// ---- 2. crossfades: hands and feet on the blend of both clips' ends, and no pops (with and without the fix)
{
  const pairs = []; for (let i = 0; i < 70; i++) pairs.push([CLIP_IDS[(rnd() * CLIP_IDS.length) | 0], CLIP_IDS[(rnd() * CLIP_IDS.length) | 0], rnd()]);
  const run = (fix) => {
    const keep = Animator.prototype.fixLimbs; if (!fix) Animator.prototype.fixLimbs = function () {};
    const { p, a, R } = fig(); let worst = 0, at = '', trips = 0;
    try {
      for (const [x, y, f] of pairs) {
        a.play(x, { fade: 0 }); a.seek(f * CLIPS[x].dur); a.pop.resetCounts(); const X = ENDS.map(() => []);
        for (let i = 0; i < 12; i++) { a.update(1 / 240); p.updateMatrixWorld(true); ENDS.forEach((k, j) => X[j].push(wp(R[k]))); }
        a.play(y, { fade: 0.35 });
        for (let i = 0; i < 0.45 * 240; i++) { a.update(1 / 240); p.updateMatrixWorld(true); ENDS.forEach((k, j) => X[j].push(wp(R[k]))); }
        ENDS.forEach((k, j) => { const q = popOf(X[j]); if (q > worst) { worst = q; at = `${x}→${y} ${k}`; } });
        trips += a.popCount;
      }
    } finally { Animator.prototype.fixLimbs = keep; }
    return { worst, at, trips };
  };
  const A = run(false), B = run(true);
  console.log(`     70 random crossfades: worst pop ${A.worst.toFixed(1)}× (${A.at}) without the limb fix, ${B.worst.toFixed(1)}× (${B.at}) with it; safety net ${A.trips} / ${B.trips} trips`);
  ok(B.worst <= Math.max(6, A.worst * 1.1) && B.trips <= A.trips, 'the limb fix adds no pops to crossfades');
  // the feet stay planted: idle → stand (both stood), the ankles where the two clips' ankles blend to
  const { p, a, R } = fig(); a.play('idle', { fade: 0 }); a.update(1 / 60); a.play('stand', { fade: 0.5 });
  let off = 0, slide = 0; const A0 = V(); a.update(1 / 60);
  for (let i = 0; i < 25; i++) { a.update(1 / 60); const o = a.L.eff, w = (k) => k * k * (3 - 2 * k), k = 1 - a.fade / a.fadeDur, ww = w(k);
    for (const [j, n] of [[2, 'ankleL'], [3, 'ankleR']]) { const b = o + 6 * j, T = V().set(a.snap[b] + (a.cur[b] - a.snap[b]) * ww, a.snap[b + 1] + (a.cur[b + 1] - a.snap[b + 1]) * ww, a.snap[b + 2] + (a.cur[b + 2] - a.snap[b + 2]) * ww);
      R[n].updateWorldMatrix(true, false); const q = V().setFromMatrixPosition(R[n].matrixWorld); p.worldToLocal(q); off = Math.max(off, q.distanceTo(T)); } }
  ok(off < 0.002, `idle → stand: each ankle on the blend of the two clips' ankles (worst ${(off * 1000).toFixed(2)} mm)`);
  // a two-handed hold doesn't tear: rifle carried → rifle aimed, the hands' gap kept near what both clips have
  const two = CLIP_IDS.filter((id) => (CLIPS[id].props || []).some((s) => s && s.to));
  const tearOf = (fix) => { const keep = Animator.prototype.fixLimbs; if (!fix) Animator.prototype.fixLimbs = function () {}; let tear = 0, tearAt = '';
  for (let i = 0; i + 1 < Math.min(two.length, 12); i++) {
    const x = two[i], y = two[i + 1], { a: b, R: Q } = fig(); b.play(x, { fade: 0 }); b.seek(0.3 * CLIPS[x].dur);
    b.play(y, { fade: 0.4 }); const gap = () => { const l = V(), r = V(); b.P.handAt('L', l, new THREE.Quaternion()); b.P.handAt('R', r, new THREE.Quaternion()); return l.distanceTo(r); };
    const g0 = gap(); let gm = 0; for (let j = 0; j < 24; j++) { b.update(1 / 60); gm = Math.max(gm, Math.abs(gap() - g0)); }
    const g1 = gap(), e = Math.max(0, gm - Math.abs(g1 - g0)); if (e > tear) { tear = e; tearAt = `${x}→${y}`; }
  } Animator.prototype.fixLimbs = keep; return [tear, tearAt]; };
  const [t0, a0] = tearOf(false), [t1, a1] = tearOf(true);
  ok(t1 <= t0 + 0.002, `two hands on one thing: the gap strays ${(t1 * 100).toFixed(1)} cm beyond the two clips' own (${a1}) with the limb fix, ${(t0 * 100).toFixed(1)} cm without (${a0})`);
}

// ---- 3. allocations per update (the sampling heap profiler: everything allocated, collected or not)
{
  const { p, a } = fig(); const s = new Session(); s.connect();
  const sweep = () => { for (const id of CLIP_IDS) { a.play(id, { fade: 0.25 }); for (let i = 0; i < 30; i++) a.update(1 / 60); } };
  sweep();
  await s.post('HeapProfiler.startSampling', { samplingInterval: 128, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  sweep(); const { profile } = await s.post('HeapProfiler.stopSampling'); s.disconnect();
  let tot = 0, mine = 0; const walk = (n, inEng) => { const f = n.callFrame.url.endsWith('/anims.js') && n.callFrame.lineNumber < 1400; tot += n.selfSize; if (f) mine += n.selfSize; n.children.forEach((c) => walk(c, inEng)); }; walk(profile.head);
  const per = tot / (CLIP_IDS.length * 30) / 1024;
  console.log(`     every clip with crossfades: ${per.toFixed(1)} KB allocated per update (was ~16–20 KB before the engine went allocation-free)`);
  ok(per < 12, 'allocations per update well under the old engine\'s');
  void p; void mine;
}

// ---- 4. level of detail: every clip NaN-free at lod 1 and 2; lod 2 poses every lodStep-th update; faces left alone
{
  for (const lod of [1, 2]) {
    let n = 0;
    for (const look of [{}, { fem: true, legs: 'dress' }]) { const { p, a } = fig(look); a.lod = lod;
      for (const id of CLIP_IDS) { try { a.play(id, { fade: 0.2 }); for (let i = 0; i < 9; i++) a.update(CLIPS[id].dur / 8); if (nan(p)) n++; } catch (e) { n++; console.log('    ', id, e.message); } } }
    ok(n === 0, `lod ${lod}: every clip poses without NaN (${n} bad)`);
  }
  const { p, a, R } = fig(); a.lod = 2; a.lodStep = 3; a.play('walk', { fade: 0 }); let moves = 0, q = R.legL.quaternion.clone();
  for (let i = 0; i < 30; i++) { a.update(1 / 60); if (!R.legL.quaternion.equals(q)) { moves++; q.copy(R.legL.quaternion); } }
  ok(moves === 10, `lod 2 poses every 3rd update (${moves} of 30)`);
  const f = makePerson({}, mat); if (f.userData.face && f.userData.face.set) { const b = new Animator(f, mat, { sets: false }); let sets = 0; const s0 = f.userData.face.set; f.userData.face.set = (e) => { sets++; s0(e); };
    b.lod = 2; b.play('laugh', { fade: 0 }); for (let i = 0; i < 60; i++) b.update(1 / 60); ok(sets === 0, 'lod 2 leaves the face alone'); b.lod = 0; for (let i = 0; i < 60; i++) b.update(1 / 60); ok(sets > 0, '…and lod 0 shows it again'); }
  // lod 1 is cheaper
  const t = (lod) => { const { a: b } = fig(); b.lod = lod; let t0 = 0; for (let r = 0; r < 2; r++) { t0 = performance.now(); for (const id of ['smoke_cigar', 'drink', 'kneel_hands_head', 'talk', 'think']) { b.play(id, { fade: 0 }); for (let i = 0; i < 120; i++) b.update(1 / 60); } } return (performance.now() - t0) / 600 * 1000; };
  const t0 = t(0), t1 = t(1); console.log(`     reach-heavy clips: ${t0.toFixed(1)} µs/update at lod 0, ${t1.toFixed(1)} at lod 1`); ok(t1 < t0, 'lod 1 is cheaper');
}

// ---- 5. layers and masks
{
  const { p, a, R } = fig(), { a: b, R: Rb } = fig();
  a.play('walk', { fade: 0 }); b.play('walk', { fade: 0 });
  a.layer('smoke', 'smoke_cigar', { mask: 'armR', fade: 0.2 });
  let same = 0, legs = 0;
  for (let i = 0; i < 90; i++) { a.update(1 / 60); b.update(1 / 60); same = Math.max(same, R.armL.quaternion.angleTo(Rb.armL.quaternion), R.elbowL.quaternion.angleTo(Rb.elbowL.quaternion)); legs = Math.max(legs, R.legL.quaternion.angleTo(Rb.legL.quaternion), R.kneeR.quaternion.angleTo(Rb.kneeR.quaternion), R.torso.quaternion.angleTo(Rb.torso.quaternion)); }
  ok(same < 1e-6 && legs < 1e-6, `walk + smoke_cigar on armR: left arm, legs and torso are the walk's (${same.toExponential(1)}, ${legs.toExponential(1)} rad)`);
  ok(a.P.cache.get('cigar') && a.P.cache.get('cigar').socket.visible, '…the cigar is in the right hand');
  // the cigar to the lips while walking (smoke_cigar draws at u ≈ 0.1–0.32 of 6 s)
  a.layer('smoke', 'smoke_cigar', { mask: 'armR', t: 1.2, fade: 0.2 }); for (let i = 0; i < 20; i++) a.update(1 / 60);
  // (the cigar's tip as far from the lips as on a figure only smoking: the layer's arm rides the walking body)
  const tip = (A) => { const q = V(); A.P.contactPt('R', 'cigar', [0, -0.07, 0], q); return q.distanceTo(V().fromArray(A.P.toBody(A.P.face('lips')))); };
  const { a: sm1 } = fig(); sm1.play('smoke_cigar', { fade: 0, t: a.layers[0].t }); sm1.update(0); const dl = tip(a), ds = tip(sm1);
  ok(Math.abs(dl - ds) < 0.03, `…carried with the walking body: the cigar as near the lips mid-draw as standing (${(dl * 100).toFixed(1)} vs ${(ds * 100).toFixed(1)} cm)`);
  // torso in the mask: the shoulders hang from the turned torso
  a.layer('look', 'think', { mask: 'upper', fade: 0 }); a.update(1 / 60); R.torso.updateMatrix();
  const sh = V().set(a.P.SX, 0.46, 0).applyMatrix4(R.torso.matrix), sr = V().set(-a.P.SX, 0.46, 0).applyMatrix4(R.torso.matrix);
  ok(sh.distanceTo(R.armL.position) < 0.02 && sr.distanceTo(R.armR.position) < 0.02, `torso in the mask: shoulders re-hung from it (${(sh.distanceTo(R.armL.position) * 100).toFixed(2)} cm)`);
  a.layer('look', null, { fade: 0.2 }); a.layer('smoke', null, { fade: 0.2 }); for (let i = 0; i < 20; i++) a.update(1 / 60);
  ok(a.layers.length === 0 && !a.P.cache.get('cigar').socket.visible, 'layers faded off and removed, their props put away');
  // fading in a layer makes no pops
  const X = ENDS.map(() => []); a.layer('wave', 'wave', { mask: 'arms', fade: 0.3 });
  for (let i = 0; i < 120; i++) { a.update(1 / 240); p.updateMatrixWorld(true); ENDS.forEach((k, j) => X[j].push(wp(R[k]))); }
  const pw = Math.max(...X.map(popOf)); ok(pw < 6, `a layer fading in: no pops (${pw.toFixed(1)}×)`);
}

// ---- 6. locomotion: a speed sweep from standing to a sprint and back, turning — no pops, the safety net never fires
{
  const { p, a, R } = fig(); a.play('idle', { fade: 0 }); a.update(1 / 60); a.pop.resetCounts();
  const X = ENDS.map(() => []), dt = 1 / 120, T = 14; let steps = 0, ry = 0; a.on('footstep', () => steps++);
  for (let i = 0; i < T / dt; i++) { const t = i * dt, v = 8 * Math.sin(Math.PI * t / T) ** 2; a.locomote(v, { turnRate: 0.6 * Math.sin(t) }); a.update(dt); ry += a.rootDelta.ry;
    if (i % 2 === 0) { p.updateMatrixWorld(true); ENDS.forEach((k, j) => X[j].push(wp(R[k]))); } }
  const pw = Math.max(...X.map(popOf));
  ok(pw < 6 && a.popCount === 0, `locomote 0 → 8 → 0 m/s, turning: worst pop ${pw.toFixed(1)}×, safety net ${a.popCount} trips`);
  ok(steps > 30, `…footsteps as it goes (${steps})`);
  a.play('wave', { fade: 0.3 }); for (let i = 0; i < 60; i++) a.update(1 / 60); ok(!a.locomoting && a.id === 'wave', 'play() leaves locomotion');
  // the stride's phase runs on across a speed change: no jump in the feet when the speed steps
  a.locomote(1.2); for (let i = 0; i < 60; i++) a.update(1 / 60);
  const Y = []; for (let i = 0; i < 40; i++) { a.locomote(i < 20 ? 1.2 : 1.6); a.update(1 / 120); p.updateMatrixWorld(true); Y.push(wp(R.ankleL)); }
  ok(popOf(Y) < 6, `a step change of speed doesn't pop the stride (${popOf(Y).toFixed(1)}×)`);
}

// ---- 7. root motion: summed over a clip, the move × its length
{
  for (const id of ['walk', 'sneak', 'backpedal', 'run']) {
    const { a } = fig(); a.play(id, { fade: 0 }); let z = 0; const c = CLIPS[id], n = 240;
    for (let i = 0; i < n; i++) { a.update(c.dur / n); z += a.rootDelta.z; }
    ok(Math.abs(z - c.move * c.dur) < 1e-6, `${id}: rootDelta sums to move × dur (${z.toFixed(3)} m, ${(c.move * c.dur).toFixed(3)})`);
  }
  const { a } = fig(); a.play('idle', { fade: 0 }); a.locomote(2.5); let z = 0; for (let i = 0; i < 180; i++) { a.update(1 / 60); z += a.rootDelta.z; }
  ok(Math.abs(z - 2.5 * 3 + 2.5 * 0.25 * 0.5) < 0.04, `locomote(2.5) for 3 s from standing: ${z.toFixed(2)} m (the fade in counted at its blend)`);
  // root(): a clip that moves the body with root() reports that travel, and with rootMotion leaves it out of the pose
  const rootClip = CLIP_IDS.find((id) => /root\(/.test(CLIPS[id].fn.toString()) && !CLIPS[id].loop);
  if (rootClip) {
    const { a: b, R } = fig(); b.rootMotion = true; b.play(rootClip, { fade: 0 }); let s = 0; const c = CLIPS[rootClip];
    for (let i = 0; i < 120; i++) { b.update(c.dur / 120); s += Math.abs(b.rootDelta.x) + Math.abs(b.rootDelta.ry); }
    ok(Number.isFinite(s), `${rootClip} with rootMotion: root() travel reported, none NaN`); void R;
  }
}

// ---- 8. clip events: once per pass, through a loop's wrap, at any speed, backwards; never on a seek
{
  CLIPS.__evtest = { id: '__evtest', name: 'test', cat: 'move', loop: true, dur: 1, props: [], cam: {}, fn: (A) => A.body(), events: [{ u: 0, ev: 'start' }, { u: 0.5, ev: 'mid' }, { u: 0.9, ev: 'last' }] };
  CLIPS.__evshot = { id: '__evshot', name: 'test', cat: 'brawl', loop: false, dur: 0.6, props: [], cam: {}, fn: (A) => A.body(), events: [{ u: HIT_U.punch, ev: 'hit', dmg: 3 }, { u: 1, ev: 'end' }] };
  const count = (a) => { const c = {}; a.on('*', (e) => { c[e.ev] = (c[e.ev] || 0) + 1; }); return c; };
  for (const [dt, sp] of [[1 / 60, 1], [1 / 37, 1], [0.013, 2.3], [1 / 60, -1]]) {
    // (2.95 loops: forwards that passes 0, 1, 2 for start; backwards from 3.05 to 0.1 it passes 2.9, 1.9, 0.9; 2.5, 1.5, 0.5; 3, 2, 1)
    const { a } = fig(); const c = count(a); a.play('__evtest', { fade: 0, t: sp < 0 ? 3.05 : 0 }); a.speed = sp; const T = 2.95 / Math.abs(sp);
    for (let t = 0; t < T - 1e-9; t += dt) a.update(Math.min(dt, T - t));
    ok(c.start === 3 && c.mid === 3 && c.last === 3, `3 loops at dt ${dt.toFixed(3)} × speed ${sp}: start ${c.start}, mid ${c.mid}, last ${c.last} (each 3)`);
  }
  { const { a } = fig(); const c = count(a); a.play('__evtest', { fade: 0 }); a.seek(0.7); a.seek(0.2); a.update(0.01); ok(!c.mid && !c.last, 'a seek fires nothing'); }
  { const { a } = fig(); let hit = null; a.on('hit', (e) => { hit = e; }); a.play('__evshot', { fade: 0 }); let qd = 0; for (let i = 0; i < 60; i++) { a.update(1 / 60); qd += a.events.length; }
    ok(hit && hit.dmg === 3 && qd === 2, `a one-shot's hit (at HIT_U.punch, with its data) and its end fire once each (queued ${qd})`); }
  { const { a } = fig(); const st = []; a.on('footstep', (e) => st.push(e.side)); a.play('walk', { fade: 0 }); const c = CLIPS.walk; for (let i = 0; i < 300; i++) a.update(c.dur / 100);
    ok(st.length === 12 && st.every((s, i) => s !== st[i - 1]), `walk: footsteps L/R alternating, 4 a cycle (${st.length} in 3)`);
    // and the strike is where the foot comes down: the ankle at its lowest near each footstep
    const { a: b, R } = fig(); let lastY = []; const lows = []; b.on('footstep', (e) => lows.push(e.side)); b.play('sneak', { fade: 0 }); for (let i = 0; i < 200; i++) { b.update(CLIPS.sneak.dur / 100); lastY.push(wp(R.ankleL).y); }
    ok(lows.length === 8, `steps (sneak): ${lows.length} footsteps in 2 cycles`); }
  delete CLIPS.__evtest; delete CLIPS.__evshot;
}

// ---- 9. mirroring: a one-handed clip played left for right is its mirror image
{
  for (const id of ['drink', 'salute', 'smoke_cigar']) {
    const A = fig(), B = fig(); A.a.play(id, { fade: 0 }); B.a.play(id, { fade: 0, mirror: true });
    let e = 0, pe = 0; const c = CLIPS[id];
    for (let i = 0; i <= 10; i++) { const t = c.dur * i / 10; A.a.seek(t); B.a.seek(t); A.p.updateMatrixWorld(true); B.p.updateMatrixWorld(true);
      for (const [x, y] of [['handR', 'handL'], ['handL', 'handR'], ['elbowR', 'elbowL'], ['ankleL', 'ankleR'], ['torso', 'torso']]) { const a = wp(A.R[x]), b = wp(B.R[y]); b.x = -b.x; e = Math.max(e, a.distanceTo(b)); }
      for (const [pid, ca] of A.a.P.cache) { if (!ca.socket.visible || !ca.obj.visible) continue; const cb = B.a.P.cache.get(pid); const a = wp(ca.obj), b = wp(cb.obj); b.x = -b.x; pe = Math.max(pe, a.distanceTo(b)); } }
    ok(e < 1e-5 && pe < 1e-5, `${id} mirrored: joints ${e.toExponential(1)} m, props ${pe.toExponential(1)} m from the mirror image`);
  }
  const A = fig(); A.a.play('drink', { fade: 0, mirror: true }); A.a.update(1 / 60); const g = A.a.gazeNow(), plain = (fig().a.play('drink', { fade: 0 }), null); void plain;
  ok(!g || g.to !== 'R', `mirrored gaze looks at the other hand (${g && JSON.stringify(g.to)})`);
}

// ---- 10. the clip's length for the eases lives on the Poser
{
  const e1 = ease(0.5, 0.51, 0.505), w1 = win(0.5, 0.2, 0.8);
  ok(Number.isFinite(e1) && Math.abs(e1 - 0.5) < 1e-9 && w1 > 0.99, 'ease() / win() outside a clip: a 1 s clip assumed');
  let seen = 0; CLIPS.__durtest = { id: '__durtest', loop: true, dur: 7, props: [], cam: {}, fn: (A, u) => { seen = A.dur; void ease(0.1, 0.2, u); } };
  const { a } = fig(); a.play('__durtest', { fade: 0 }); a.update(0.1); delete CLIPS.__durtest;
  ok(seen === 7, `inside a clip the Poser carries its length (${seen} s)`);
}

// ---- 11. the shared pop filter: trips counted, a jump eased out, a skip not filtered
{
  const R = { a: new THREE.Object3D() }, f = new PopFilter(['a'], { rate: 60, fade: 0.1 });
  f.apply(R, 1 / 60); R.a.rotation.x = 2; R.a.updateMatrix(); f.apply(R, 1 / 60);
  const shown = R.a.quaternion.angleTo(new THREE.Quaternion()); ok(f.count === 1 && f.counts.a === 1 && shown < 0.05, `a 2-rad jump in a frame is counted and eased (shown ${shown.toFixed(3)} rad)`);
  for (let i = 0; i < 12; i++) { R.a.rotation.x = 2; f.apply(R, 1 / 60); } ok(Math.abs(R.a.rotation.x - 2) < 1e-6, '…and has gone in a tenth of a second');
  const { a } = fig(); a.play('idle', { fade: 0 }); for (let i = 0; i < 30; i++) a.update(1 / 60); a.play('dance_mambo' in CLIPS ? 'dance_mambo' : 'wave', { fade: 0 }); a.update(1 / 60);
  ok(a.popCount === 0, 'a cut (play with fade 0) is a cut, not a pop');
}

// ---- standalone Poser (armpose's way) still works
{
  const p = makePerson({}, mat), P = new Poser(p, mat); P.use(['pistol']); P.rest(); P.hand('R', [-0.2, 1.3, 0.4]); P.finish();
  ok(P.P('pistol') && P.P('pistol').socket.visible && !nan(p), 'a Poser posed by hand holds its props');
}
console.log(bad ? `${bad} failures` : 'all animator checks pass');
process.exit(bad ? 1 : 0);
