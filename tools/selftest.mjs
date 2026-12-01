// node lib/characters/tools/selftest.mjs   (from the game's root, or anywhere: paths are relative to this file)
// The package on its own, with nothing from any game: builds a man, a woman and a woman in a dress and a hat, plays
// every clip through on each and checks that nothing comes out NaN, that every prop a clip asks for builds, and that
// the face and the lip-sync modules load. Run it after changing the package, from whichever game you changed it in.
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson } = await import(new URL('../src/people.js', here));
const { Animator, CLIPS, CLIP_IDS } = await import(new URL('../src/anims.js', here));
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
  if (Math.abs(LS.heardTime({ currentTime: 2, outputLatency: 0.2, baseLatency: 0.01 }) - 1.79) > 1e-9) fail('lipsync: heardTime');
}
console.log(`${CLIP_IDS.length} clips × ${Object.keys(LOOKS).length} looks, ${props.size} props: ${bad ? bad + ' failures' : 'OK'}`);
process.exit(bad ? 1 : 0);
