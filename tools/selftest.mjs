// node lib/characters/tools/selftest.mjs   (from the game's root, or anywhere: paths are relative to this file)
// The package on its own, with nothing from any game: builds a man, a woman and a woman in a dress and a hat, plays
// every clip through on each and checks that nothing comes out NaN, that every prop a clip asks for builds, and that
// the face and the lip-sync modules load. Run it after changing the package, from whichever game you changed it in.
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson } = await import(new URL('../src/people.js', here));
const { Animator, CLIPS, CLIP_IDS } = await import(new URL('../src/anims.js', here));
const { buildProp, propKind } = await import(new URL('../src/animprops.js', here));
await import(new URL('../src/lipsync.js', here)); await import(new URL('../src/moods.js', here)); await import(new URL('../src/armpose.js', here));
const mat = new THREE.MeshBasicMaterial();
const LOOKS = { man: {}, woman: { fem: true }, dress: { fem: true, legs: 'dress', hat: 'fedora' } };
let bad = 0;
const fail = (m) => { bad++; console.log('FAIL', m); };
const props = new Set();
for (const id of CLIP_IDS) for (const p of CLIPS[id].props || []) props.add(typeof p === 'string' ? p : p.id);
for (const id of props) { if (!propKind(id)) continue; try { if (!buildProp(id, mat)) fail(`prop ${id} built nothing`); } catch (e) { fail(`prop ${id}: ${e.message}`); } }
for (const [name, L] of Object.entries(LOOKS)) {
  const p = makePerson(L, mat), a = new Animator(p, mat, {});
  for (const id of CLIP_IDS) {
    try {
      a.play(id); for (let i = 0; i < 8; i++) a.update(CLIPS[id].dur / 8);
      p.updateMatrixWorld(true);
      p.traverse((o) => { if (o.matrixWorld.elements.some(Number.isNaN)) throw new Error(`NaN at ${o.name || o.type}`); });
    } catch (e) { fail(`${name} ${id}: ${e.message}`); }
  }
}
console.log(`${CLIP_IDS.length} clips × ${Object.keys(LOOKS).length} looks, ${props.size} props: ${bad ? bad + ' failures' : 'OK'}`);
process.exit(bad ? 1 : 0);
