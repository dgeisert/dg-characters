// node lib/characters/tools/motioncheck.mjs [clip,clip,…]   (paths are relative to this file, like selftest.mjs)
// How smoothly every clip moves, the way a motion-captured take does: plays each clip finely (480 fps) on a plain
// figure and reports, per clip, the worst of
//   pop   — a joint that jumps between one instant and the next (an IK flip, a branch that doesn't line up), as how
//           many times further it went than the steps either side of it
//   kink  — a sudden change of speed (m/s) at an instant: a corner in the path, where motion capture has none
//   seam  — a looping clip whose end doesn't run on into its start (cm)
//   net   — how many times the Animator's safety net (popfilter.js: a joint turning faster than 60 rad/s between two
//           frames, eased out rather than shown) fired, playing the clip live at 60 fps (twice round, for a loop) and
//           at 30 fps: the net hides a pop from the player, but a clip that trips it has something to fix
// Pops over 6×, kinks over 3 m/s or a net that fires are listed; a fast blow or a slam may earn a kink, a flip never does.
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson } = await import(new URL('../src/people.js', here));
const { Animator, CLIPS, CLIP_IDS } = await import(new URL('../src/anims.js', here));
await import(new URL('../src/rpg.js', here)); // (the RPG clips too: src/rpg/*.js)
const only = process.argv[2] ? process.argv[2].split(',') : CLIP_IDS;
const mat = new THREE.MeshBasicMaterial(), p = makePerson({}, mat), a = new Animator(p, mat, { sets: false }), R = p.userData.rig;
const J = ['handL', 'handR', 'ankleL', 'ankleR', 'elbowL', 'elbowR', 'kneeL', 'kneeR', 'torso'].filter((k) => R[k]);
const FPS = 480, v = new THREE.Vector3();
const sample = (t, P, Q) => { a.seek(t); p.updateMatrixWorld(true); J.forEach((k, j) => { R[k].getWorldPosition(v); P[j].push(v.x, v.y, v.z); Q[j].push(R[k].quaternion.clone()); }); };
let flagged = 0, netted = 0;
for (const id of only) {
  const c = CLIPS[id]; if (!c) { console.log('no clip', id); continue; }
  const n = Math.round(c.dur * FPS) + 1, P = J.map(() => []), Q = J.map(() => []);
  a.play(id, { fade: 0 }); for (let i = 0; i < n; i++) sample(i / FPS, P, Q);
  let pop = 0, popAt = '', kink = 0, kinkAt = '';
  J.forEach((k, j) => {
    const X = P[j], d = (i, s) => Math.hypot(X[3 * i] - X[3 * (i - s)], X[3 * i + 1] - X[3 * (i - s) + 1], X[3 * i + 2] - X[3 * (i - s) + 2]);
    const dv = (i, s) => { let q = 0; for (let c2 = 0; c2 < 3; c2++) { const a2 = (X[3 * (i + s) + c2] - 2 * X[3 * i + c2] + X[3 * (i - s) + c2]) * FPS / s; q += a2 * a2; } return Math.sqrt(q); };
    for (let i = 2; i < n - 2; i++) {
      const step = d(i, 1), ang = Q[j][i].angleTo(Q[j][i - 1]);
      if (step > 0.004 || ang > 0.03) { const r = Math.max(step / Math.max(d(i - 1, 1), d(i + 1, 1), 5e-4), ang / Math.max(Q[j][i - 1].angleTo(Q[j][i - 2]), Q[j][i + 1].angleTo(Q[j][i]), 0.002)); if (r > pop) { pop = r; popAt = `${k} u=${(i / (n - 1)).toFixed(3)}`; } }
      const k1 = dv(i, 1); if (k1 < kink / 2) continue;
      const kk = 2 * k1 - Math.max(dv(i, 2), dv(i - 1, 2), i < n - 3 ? dv(i + 1, 2) : 0); if (kk > kink) { kink = kk; kinkAt = `${k} u=${(i / (n - 1)).toFixed(3)}`; }
    }
  });
  let seam = 0;
  if (c.loop) { const A = J.map(() => []), B = J.map(() => []); for (const t of [c.dur - 2 / 120, c.dur - 1 / 120, c.dur, c.dur + 1 / 120]) sample(t, A, B);
    A.forEach((X) => { const s = (i) => Math.hypot(X[3 * i] - X[3 * i - 3], X[3 * i + 1] - X[3 * i - 2], X[3 * i + 2] - X[3 * i - 1]); seam = Math.max(seam, Math.abs(s(2) - s(3)) - Math.abs(s(1) - s(2))); }); }
  // the safety net, live (update, not seek: seek starts the net afresh each time)
  let net = 0; const worstJ = {};
  for (const fps of [60, 30]) { a.play(id, { fade: 0 }); a.pop.resetCounts(); const n2 = Math.ceil(c.dur * (c.loop ? 2 : 1) * fps);
    for (let i = 0; i < n2; i++) a.update(1 / fps); net += a.popCount; for (const k in a.pops) if (a.pops[k]) worstJ[k] = (worstJ[k] || 0) + a.pops[k]; }
  const netAt = Object.keys(worstJ).sort((x, y) => worstJ[y] - worstJ[x]).slice(0, 2).join(',');
  const bad = pop > 6 || kink > 3 || seam > 0.004 || net > 0; if (bad) flagged++; if (net > 0) netted++;
  if (bad || process.argv[2]) console.log(`${bad ? '!!' : 'ok'} ${id.padEnd(18)} pop ${pop.toFixed(1).padStart(5)}× ${popAt.padEnd(18)} kink ${kink.toFixed(2).padStart(6)} m/s ${kinkAt.padEnd(18)}${c.loop ? ` seam ${(seam * 100).toFixed(1)} cm` : '              '} net ${String(net).padStart(2)}${net ? ' ' + netAt : ''}`);
}
console.log(`${only.length} clips: ${flagged ? flagged + ' with a pop, a hard kink, a seam or a net that fired' + (netted ? ` (the net fired in ${netted})` : '') : 'all smooth'}`);
