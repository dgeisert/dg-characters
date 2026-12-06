// node lib/characters/tools/test-merge.mjs   (from anywhere: paths are relative to this file)
// merge.js mergePerson on its own: for several looks, merges a figure that has an Animator, plays clips through, and
// checks that every merged mesh, skinned on the CPU (SkinnedMesh.getVertexPosition, which does what the shader does),
// puts each sampled vertex where the original mesh would have drawn it (world space, < 1e-4) with its normal the same
// way, that the hands' shapes come through (every hand vertex, with the morph applied on the original vs the merged
// mesh), that every vertex stays inside the merged mesh's bounding sphere, that merging doesn't change how the figure
// moves, and that undo() puts it all back. Prints the draw calls before and after for each look.
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson, handShape, HAND_POSE_INDEX } = await import(new URL('../src/people.js', here));
const HAND_POSE_IDS = Object.keys(HAND_POSE_INDEX);
const { Animator, CLIPS } = await import(new URL('../src/anims.js', here));
const { updateAppendages } = await import(new URL('../src/appendages.js', here));
const { mergePerson, drawCalls } = await import(new URL('../src/merge.js', here));
const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
const LOOKS = { man: {}, woman: { fem: true }, dress: { fem: true, legs: 'dress', hat: 'fedora' }, crowd: { lod: 1 }, crowdDress: { fem: true, legs: 'dress', lod: 1 },
  cat: { fem: true, skin: '#d98a42', tail: 'cat', feat: { topEars: 'cat', whiskers: true, pupil: 'slit', muzzle: true, pattern: 'tabby', noseTip: '#d8828a' } },
  owl: { skin: '#9a7350', tail: 'owl', wings: 'owl', headScale: 1.12, style: 'bald', feat: { ears: 'none', beak: 'owl', disc: true, tufts: true, pupil: 'big', pattern: 'feather' } } };
const CLIP_SET = ['walk', 'drink', 'smoke_cigar', 'kneel_hands_head', 'talk_explain', 'typing'].filter((id) => CLIPS[id]);
const TOL = 1e-4, STEPS = 6, SAMPLES = 48;
let bad = 0;
const fail = (m) => { bad++; console.log('FAIL', m); };
const a = new THREE.Vector3(), b = new THREE.Vector3(), na = new THREE.Vector4(), nb = new THREE.Vector3(), nm = new THREE.Matrix3();

// compare every merged part against its original; all: every vertex rather than a sample
function check(M, st, all = false) {
  for (const p of M.parts) {
    const { merged: sm, source: s } = p, step = all ? 1 : Math.max(1, Math.floor(p.count / SAMPLES));
    nm.getNormalMatrix(s.matrixWorld);
    const N = sm.geometry.attributes.normal, morphing = !!s.morphTargetInfluences;
    for (let i = 0; i < p.count; i += step) {
      sm.getVertexPosition(p.start + i, a);
      const d = a.distanceTo(sm.boundingSphere.center) / sm.boundingSphere.radius; if (d > st.sphere) st.sphere = d;
      a.applyMatrix4(sm.matrixWorld);
      s.getVertexPosition(i, b).applyMatrix4(s.matrixWorld);
      const e = a.distanceTo(b); if (e > st.err) { st.err = e; st.at = s.name || s.parent.name; }
      if (N && !morphing && s.geometry.attributes.normal) { // (normals: without morphs, which getVertexPosition doesn't bend)
        na.set(N.getX(p.start + i), N.getY(p.start + i), N.getZ(p.start + i), 0); sm.applyBoneTransform(p.start + i, na);
        nb.set(na.x, na.y, na.z).transformDirection(sm.matrixWorld);
        const n0 = new THREE.Vector3().fromBufferAttribute(s.geometry.attributes.normal, i).applyMatrix3(nm).normalize();
        const ne = 1 - nb.dot(n0); if (n0.lengthSq() > 0.5 && ne > st.nerr) st.nerr = ne; // (a few of the head's normals are zero: no direction to keep)
      }
    }
    if (morphing) st.handInf = Math.max(st.handInf, ...s.morphTargetInfluences);
  }
}
const frame = (p, A, dt) => { A.update(dt); updateAppendages(p, 0.03); p.updateMatrixWorld(true); p.userData.merged?.sync(); };
const rows = [];
for (const [name, L] of Object.entries(LOOKS)) {
  for (const head of [false, true]) {
    if (head && !['man', 'crowd', 'dress'].includes(name)) continue;
    const label = name + (head ? ' +head' : '');
    try {
      const p = makePerson(L, mat), A = new Animator(p, mat, {}), raw = drawCalls(p);
      const M = mergePerson(p, { head });
      const st = { err: 0, nerr: 0, sphere: 0, handInf: 0, at: '' };
      for (const id of CLIP_SET) { A.play(id, { fade: 0 }); for (let f = 0; f < STEPS; f++) { frame(p, A, CLIPS[id].dur / STEPS); check(M, st); } }
      // the hands' shapes, every vertex: a blend of two shapes on the left, one on the right
      const R = p.userData.rig;
      if (R.handL) {
        handShape(R, 'L', { [HAND_POSE_IDS[1]]: 0.6, [HAND_POSE_IDS[HAND_POSE_IDS.length - 1]]: 0.4 }); handShape(R, 'R', HAND_POSE_IDS[2]);
        p.updateMatrixWorld(true); M.sync();
        const hs = { err: 0, nerr: 0, sphere: 0, handInf: 0, at: '' };
        check({ parts: M.parts.filter((q) => q.source.morphTargetInfluences) }, hs, true);
        if (!(hs.err < TOL)) fail(`${label}: hand shapes off by ${hs.err.toExponential(2)}`);
        st.handErr = hs.err;
        if (!M.meshes.some((m) => m.morphTargetInfluences && m.morphTargetInfluences.some((x) => x > 0.3))) fail(`${label}: no hand morphs in the merged mesh`);
      }
      // the crowd's face, morphed on the CPU, taken along with the head
      if (head && p.userData.face && p.userData.face.crowd) {
        p.userData.face.set({ smile: 1, open: 0.5, blink: 1 }); M.sync();
        const fs = { err: 0, nerr: 0, sphere: 0, handInf: 0, at: '' }, F = p.userData.face.root;
        check({ parts: M.parts.filter((q) => q.source === F) }, fs, true);
        if (!M.parts.some((q) => q.source === F)) fail(`${label}: the crowd face wasn't merged`);
        else if (!(fs.err < TOL)) fail(`${label}: the crowd face's morph off by ${fs.err.toExponential(2)}`);
      }
      // the hero's face morphs (lip-sync, expressions), taken along with the head
      if (head && p.userData.head) {
        const fm = M.parts.find((q) => q.source.morphTargetInfluences && q.source.name === 'face');
        if (fm) { fm.source.morphTargetInfluences.forEach((_, i, x) => { x[i] = (i % 3) * 0.4; }); M.sync(); const fs = { err: 0, nerr: 0, sphere: 0, handInf: 0, at: '' }; check({ parts: [fm] }, fs, true); if (!(fs.err < TOL)) fail(`${label}: face morphs off by ${fs.err.toExponential(2)}`); }
      }
      if (!(st.err < TOL)) fail(`${label}: vertices off by ${st.err.toExponential(2)} (${st.at})`);
      if (!(st.nerr < 1e-4)) fail(`${label}: normals off by ${st.nerr.toExponential(2)}`);
      if (!(st.sphere <= 1)) fail(`${label}: a vertex outside the bounding sphere (${st.sphere.toFixed(2)} × its radius)`);
      if (!(st.handInf > 0.2)) fail(`${label}: the clips never shaped the hands`);
      const after = drawCalls(p);
      if (after !== M.after || M.before !== raw) fail(`${label}: draw-call count mismatch`);
      // every original still drawn by something: hidden ones are exactly the merged parts
      let hidden = 0; p.traverse((o) => { if (o.userData.mergeMaterial) hidden++; }); if (hidden !== M.parts.length) fail(`${label}: ${hidden} hidden, ${M.parts.length} merged`);
      M.undo();
      if (drawCalls(p) !== raw || p.children.some((c) => c.userData.merged)) fail(`${label}: undo didn't restore the figure`);
      rows.push({ look: label, before: raw, after, merged: M.parts.length, meshes: M.meshes.length, verts: M.meshes.map((m) => m.geometry.attributes.position.count).join('+'), maxErr: st.err.toExponential(1), handErr: st.handErr?.toExponential(1) ?? '-', normErr: st.nerr.toExponential(1), sphere: st.sphere.toFixed(2) });
    } catch (e) { fail(`${label}: ${e.stack}`); }
  }
}
// merging changes nothing about how the figure moves (two of the same figure, one merged before its Animator exists,
// one never merged: the joints and the hands' shapes match, frame by frame)
{
  const L = LOOKS.dress, p1 = makePerson(L, mat), p2 = makePerson(L, mat);
  const M = mergePerson(p1); const A1 = new Animator(p1, mat, {}), A2 = new Animator(p2, mat, {});
  let worst = 0, hw = 0;
  for (const id of CLIP_SET) {
    A1.play(id, { fade: 0 }); A2.play(id, { fade: 0 });
    for (let f = 0; f < STEPS; f++) {
      for (const [p, A] of [[p1, A1], [p2, A2]]) { A.update(CLIPS[id].dur / STEPS); p.updateMatrixWorld(true); }
      for (const k of ['torso', 'handL', 'handR', 'ankleL', 'ankleR', 'elbowL', 'kneeR']) { const e1 = p1.userData.rig[k].matrixWorld.elements, e2 = p2.userData.rig[k].matrixWorld.elements; for (let i = 0; i < 16; i++) worst = Math.max(worst, Math.abs(e1[i] - e2[i])); }
      const i1 = p1.userData.rig.handR.userData.mesh.morphTargetInfluences, i2 = p2.userData.rig.handR.userData.mesh.morphTargetInfluences; for (let i = 0; i < i1.length; i++) hw = Math.max(hw, Math.abs(i1[i] - i2[i]));
    }
  }
  if (!(worst < 1e-9 && hw < 1e-9)) fail(`merged before the Animator: poses differ by ${worst.toExponential(2)} (hands ${hw.toExponential(2)})`);
  const st = { err: 0, nerr: 0, sphere: 0, handInf: 0, at: '' }; M.sync(); check(M, st); if (!(st.err < TOL)) fail(`merged before the Animator: vertices off by ${st.err.toExponential(2)}`);
  // and a second figure of the same look shares the first's merged geometry
  const M2 = mergePerson(p2); if (M2.meshes[0].geometry !== M.meshes[0].geometry) fail('same look: merged geometry not shared');
}
console.table(rows);
console.log(`merge: ${rows.length} looks × ${CLIP_SET.length} clips (${CLIP_SET.join(', ')}): ${bad ? bad + ' failures' : 'OK'}`);
process.exit(bad ? 1 : 0);
