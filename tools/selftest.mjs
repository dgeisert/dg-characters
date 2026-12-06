// node lib/characters/tools/selftest.mjs   (from the game's root, or anywhere: paths are relative to this file)
// The package on its own, with nothing from any game: builds a man, a woman and a woman in a dress and a hat, plays
// every clip through on each and checks that nothing comes out NaN, that every prop a clip asks for builds, and that
// the face and the lip-sync modules load. Run it after changing the package, from whichever game you changed it in.
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson } = await import(new URL('../src/people.js', here));
const { Animator, CLIPS, CLIP_IDS } = await import(new URL('../src/anims.js', here));
await import(new URL('../src/rpg.js', here)); // (and the RPG clips: src/rpg/*.js)
const { updateAppendages } = await import(new URL('../src/appendages.js', here));
const { buildProp, propKind } = await import(new URL('../src/animprops.js', here));
const LS = await import(new URL('../src/lipsync.js', here)); await import(new URL('../src/moods.js', here)); await import(new URL('../src/armpose.js', here));
const mat = new THREE.MeshBasicMaterial();
const LOOKS = { man: {}, woman: { fem: true }, dress: { fem: true, legs: 'dress', hat: 'fedora' },
  // other folk (facemesh.js folkFeatures, appendages.js): a cat's ears and tail, an owl's beak, disc and wings, a lizard's snout and tail
  cat: { fem: true, skin: '#d98a42', tail: 'cat', feat: { topEars: 'cat', whiskers: true, pupil: 'slit', muzzle: true, pattern: 'tabby', noseTip: '#d8828a' } },
  owl: { skin: '#9a7350', tail: 'owl', wings: 'owl', headScale: 1.12, style: 'bald', feat: { ears: 'none', beak: 'owl', disc: true, tufts: true, pupil: 'big', pattern: 'feather' } },
  lizard: { skin: '#6a9a5a', tail: 'lizard', style: 'bald', feat: { ears: 'none', snout: 'lizard', crest: 'spines', pupil: 'slit', pattern: 'scales', teeth: true } },
  orc: { skin: '#7a9a5a', hat: 'nasal', feat: { ears: 'notched', tusks: 'big', scar: true } } };
let bad = 0;
const fail = (m) => { bad++; console.log('FAIL', m); };
const props = new Set();
for (const id of CLIP_IDS) for (const p of CLIPS[id].props || []) props.add(typeof p === 'string' ? p : p.id);
for (const id of props) { if (!propKind(id)) continue; try { if (!buildProp(id, mat)) fail(`prop ${id} built nothing`); } catch (e) { fail(`prop ${id}: ${e.message}`); } }
for (const [name, L] of Object.entries(LOOKS)) {
  const p = makePerson(L, mat), a = new Animator(p, mat, {});
  for (const id of CLIP_IDS) {
    try {
      a.play(id); for (let i = 0; i < 8; i++) { a.update(CLIPS[id].dur / 8); p.position.x += 0.05; updateAppendages(p, 0.03); }
      p.updateMatrixWorld(true);
      p.traverse((o) => { if (o.matrixWorld.elements.some(Number.isNaN)) throw new Error(`NaN at ${o.name || o.type}`); });
    } catch (e) { fail(`${name} ${id}: ${e.message}`); }
  }
}
for (const n of ['cat', 'owl', 'lizard']) { const p = makePerson(LOOKS[n], mat); if (!p.userData.appendages) fail(`${n}: no appendages built`); else if (n !== 'cat' && n !== 'lizard' && !p.userData.rig.wingL) fail(`${n}: no wings`); }
// speech kept in step with a voice: a text track knows when each word starts, and a Talker mouthing a speech-synthesis
// line keeps the mouth shut until the voice starts, jumps to the word the voice reports, and stops when it ends
{
  const line = 'Is anyone bitten? Show me. Now.', tr = new LS.TextLipSync(line, { duration: 2.4 });
  if (tr.marks.length !== line.length + 1 || tr.marks.some((m, i) => i && m < tr.marks[i - 1])) fail('lipsync: text marks');
  if (!(tr.timeAt(line.indexOf('Show')) > tr.timeAt(line.indexOf('bitten')) && tr.timeAt(line.length) <= tr.duration)) fail('lipsync: timeAt');
  const p = makePerson({}, mat), t = new LS.Talker(p.userData.face, p.userData.head), u = new EventTarget(); u.text = line;
  const ev = (type, o = {}) => u.dispatchEvent(Object.assign(new Event(type), o));
  // a text line runs on the wall clock (performance.now), so the test drives a clock of its own, a frame at a time
  let clock = performance.now(); const realNow = performance.now.bind(performance); performance.now = () => clock;
  const run = (n) => { for (let i = 0; i < n; i++) { clock += 1000 / 60; t.update(1 / 60); } };
  t.sayUtterance(u, { duration: 2.4 }); run(20);
  if (t.textT !== 0 || t.m.jaw > 1e-3) fail('lipsync: the mouth moved before the voice started');
  ev('start'); run(20);
  if (!(t.textT > 0.3)) fail('lipsync: the mouth did not start with the voice');
  ev('boundary', { name: 'word', charIndex: line.indexOf('Now') }); if (Math.abs(t.textT - tr.timeAt(line.indexOf('Now'))) > 0.05) fail('lipsync: boundary resync');
  ev('end'); if (t.speaking) fail('lipsync: still talking after the voice ended');
  // a line handed to a new Talker mid-way (a creator rebuilding the figure copies text / textT across) carries on from there
  const t2 = new LS.Talker(p.userData.face, p.userData.head); t.sayText(line, { duration: 2.4 }); run(60);
  t2.text = t.text; t2.textT = t.textT; const was = t.textT; for (let i = 0; i < 3; i++) { clock += 1000 / 60; t2.update(1 / 60); }
  if (!(t2.textT >= was && t2.textT < was + 0.2)) fail(`lipsync: a line handed over restarted (${was.toFixed(2)} → ${t2.textT.toFixed(2)})`);
  performance.now = realNow;
  { // a line timed to its sound (AlignedLipSync): a made-up voice that says the line unevenly (0.3 s of silence, slow, then fast) — the words land where they're said
    const { textToVisemes } = await import(new URL('../src/visemes.js', here));
    const EX = { rest: 0, MBP: 0.05, FV: 0.25, AI: 1, E: 0.9, O: 1, U: 0.8, WQ: 0.6, etc: 0.35, L: 0.7, TH: 0.3, SH: 0.4 }, sr = 16000;
    const mk = [], seq = textToVisemes(line, { marks: mk }), tot = seq.reduce((a, q) => a + q.d, 0), w = (t) => 0.3 + (t < tot / 2 ? t * 1.4 : tot * 0.7 + (t - tot / 2) * 0.7);
    const x = new Float32Array(Math.ceil((w(tot) + 0.2) * sr)); let tt = 0, rnd = 1;
    for (const q of seq) { for (let i = Math.round(w(tt) * sr); i < Math.round(w(tt + q.d) * sr); i++) { rnd = (rnd * 16807) % 2147483647; x[i] = (rnd / 1073741824 - 1) * (EX[q.v] * 0.3 + (EX[q.v] ? 0.004 : 0)); } tt += q.d; }
    const al = new LS.AlignedLipSync({ audio: x, sr }, line);
    for (const wd of ['bitten', 'Show', 'Now']) { const c = line.indexOf(wd), off = Math.abs(al.timeAt(c) - w(mk[c])); if (!(off < 0.06)) fail(`lipsync: aligned "${wd}" ${off.toFixed(3)} s off the voice`); }
    if (Math.abs(al.duration - x.length / sr) > 1e-6 || al.at(0.1).vis !== 'rest') fail('lipsync: aligned track not on the clip');
  }
  if (Math.abs(LS.heardTime({ currentTime: 2, outputLatency: 0.2, baseLatency: 0.01 }) - 1.79) > 1e-9) fail('lipsync: heardTime');
}
console.log(`${CLIP_IDS.length} clips × ${Object.keys(LOOKS).length} looks, ${props.size} props: ${bad ? bad + ' failures' : 'OK'}`);
// and the focused suites beside it (tools/test-*.mjs: the animator, faces and speech, merged meshes, feet), each in a
// process of its own so one's stubs (a faked clock, say) can't leak into another
{
  const { readdirSync } = await import('node:fs'), { spawnSync } = await import('node:child_process'), { fileURLToPath } = await import('node:url');
  const dir = fileURLToPath(here);
  for (const f of readdirSync(dir).filter((n) => /^test-.*\.mjs$/.test(n)).sort()) {
    const r = spawnSync(process.execPath, [dir + f], { encoding: 'utf8' });
    const last = (r.stdout || '').trim().split('\n').filter((l) => !l.includes('toNonIndexed')).pop() || '';
    if (r.status !== 0) { bad++; console.log(`FAIL ${f}:\n${(r.stdout || '') + (r.stderr || '')}`); } else console.log(`${f}: ${last}`);
  }
}
process.exit(bad ? 1 : 0);
