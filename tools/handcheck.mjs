// node lib/characters/tools/handcheck.mjs [clip,clip,…] [v]   (paths are relative to this file, like motioncheck.mjs)
// Are the hands on what they hold? Plays every clip (60 samples a second) and, for each thing held in a hand, measures
// the gap between each hand's *grip* — where its fingers close (people.js gripPoint), not its middle — and the thing's
// surface (the nearest point of its mesh). A hand that has it reads about the handle's own radius (1–2 cm: the grip is
// on the handle's axis); the other hand is listed whenever it comes near (a second hand on a hilt, a haft, a stock).
//   own    the hand the prop is in            to     the other end of a prop laid between two hands ({ hand, to })
//   other  the other hand, near it            v      (second argument) every sample, with the grip in the prop's frame
// Flagged (!!): a holding hand more than 3 cm off, or a second hand that is on the thing for half the clip or more yet
// strays over 3.5 cm from it at some point (a clip that eases a hand on and off — cast_summon — earns that honestly).
// motioncheck.mjs says whether a clip moves smoothly; this says whether its hands are where they claim to be.
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson } = await import(new URL('../src/people.js', here));
const { Animator, CLIPS, CLIP_IDS } = await import(new URL('../src/anims.js', here));
await import(new URL('../src/rpg.js', here));
const only = process.argv[2] && process.argv[2] !== '-' ? process.argv[2].split(',') : null, verbose = process.argv[3] === 'v';
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), tri = new THREE.Triangle(), cp = new THREE.Vector3(), tris = new WeakMap();
// a prop's triangles, in its own frame (once)
function trisOf(obj) {
  let T = tris.get(obj); if (T) return T; const out = [];
  const walk = (o, M) => {
    const g = o.geometry, pos = g && g.attributes && g.attributes.position;
    if (o.isMesh && pos && o.visible !== false) { const idx = g.index, n = idx ? idx.count : pos.count; for (let i = 0; i + 2 < n; i += 3) for (let j = 0; j < 3; j++) { _p.fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j).applyMatrix4(M); out.push(_p.x, _p.y, _p.z); } }
    for (const ch of o.children) { ch.updateMatrix(); walk(ch, new THREE.Matrix4().multiplyMatrices(M, ch.matrix)); }
  };
  walk(obj, new THREE.Matrix4()); tris.set(obj, T = new Float32Array(out)); return T;
}
// the gap between hand s's grip and prop a (person frame, metres), and the grip in the prop's own frame
function gap(P, a, s) {
  const t = trisOf(a.obj); if (!t.length) return null;
  P.laidFrame(a, _m); _mi.copy(_m).invert(); P.handAt(s, _p, _q); const lp = _p.clone().applyMatrix4(_mi), sc = Math.cbrt(Math.abs(_m.determinant())) || 1;
  let best = Infinity;
  for (let i = 0; i < t.length; i += 9) { tri.a.set(t[i], t[i + 1], t[i + 2]); tri.b.set(t[i + 3], t[i + 4], t[i + 5]); tri.c.set(t[i + 6], t[i + 7], t[i + 8]); tri.closestPointToPoint(lp, cp); const d = cp.distanceToSquared(lp); if (d < best) best = d; }
  return { d: Math.sqrt(best) * sc, lp };
}
const mat = new THREE.MeshBasicMaterial(), p = makePerson({}, mat), a = new Animator(p, mat, { sets: false }), rows = [];
for (const id of only || CLIP_IDS) {
  const c = CLIPS[id]; if (!c) { console.log('no clip', id); continue; } a.play(id, { fade: 0 });
  const N = Math.max(8, Math.round(c.dur * 60)), acc = {};
  for (let i = 0; i <= N; i++) {
    a.seek(c.dur * i / N); const P = a.P;
    for (const pr of P.active) {
      if (pr.mode !== 'hand' || !pr.hold || !pr.obj.visible || !pr.socket.visible || P.free.has(pr.id)) continue;
      if (Math.hypot(pr.off[0], pr.off[1], pr.off[2]) > 0.02 && !pr.to) continue; // (carried along with the hand, not in it: a bolt in the groove, the spare arrows)
      for (const s of ['L', 'R']) {
        if (pr.free2 && pr.to === s) continue; // (an arrow on the string: its far end only rests on the bow hand)
        const g = gap(P, pr, s); if (!g) continue;
        const k = pr.id + '|' + s + '|' + (pr.side === s ? 'own' : pr.to === s ? 'to' : 'other'), A = acc[k] || (acc[k] = { ds: [], max: 0, at: 0 });
        A.ds.push(g.d); if (g.d > A.max) { A.max = g.d; A.at = i / N; }
        if (verbose) console.log(id, k, (i / N).toFixed(2), 'gap', (g.d * 100).toFixed(1), 'cm, in the prop\'s frame', g.lp.toArray().map((x) => x.toFixed(3)).join(' '));
      }
    }
  }
  for (const k in acc) { const A = acc[k], [pid, s, rel] = k.split('|'); A.ds.sort((x, y) => x - y); rows.push({ id, pid, s, rel, min: A.ds[0], med: A.ds[A.ds.length >> 1], max: A.max, at: A.at }); }
}
const cm = (x) => (x * 100).toFixed(1).padStart(5); let flagged = 0;
console.log('   clip               prop           hand        min   med   max (cm)  @u');
for (const r of rows) {
  if (r.rel === 'other' && r.med > 0.07) continue; // (never really on it: a free hand that passes near)
  const bad = r.rel === 'other' ? r.max > 0.035 : r.max > 0.03 && !/^(glass|bottle|molotov|shaker|cone|ball|flask)$/.test(r.pid.split('#')[0]); // (things cupped in the palm sit a little off the grip by design)
  if (bad) flagged++;
  if (bad || only) console.log(bad ? '!!' : '  ', r.id.padEnd(18), r.pid.padEnd(14), r.s, r.rel.padEnd(6), cm(r.min), cm(r.med), cm(r.max), '  ', r.at.toFixed(2));
}
console.log(`${(only || CLIP_IDS).length} clips: ${flagged ? flagged + ' hands off what they hold' : 'every hand on what it holds'}`);
