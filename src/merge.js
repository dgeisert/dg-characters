// Opt-in draw-call reducer: mergePerson(person) folds a figure's rigid parts (the torso, every limb segment, the shoes,
// the hands, a handbag, tails and wings) into one THREE.SkinnedMesh per material, so a figure costs ~3–6 draw calls
// instead of 16–27. Call it once after makePerson, before or after an Animator is attached:
//
//   const person = makePerson(look, mat), anim = new Animator(person, mat);
//   const M = mergePerson(person);           // { meshes, parts, before, after, sync, undo }
//
// How it works. Every part keeps its place in the rig: each original mesh stays where it was and becomes a *bone* of
// the merged mesh (skinIndex = that mesh, weight 1), with its vertices kept in its own frame (identity bind matrices).
// So the skin puts every vertex exactly where the original mesh would have drawn it, whatever moved it: the animator's
// joints, a foot's offset under its ankle, the handbag's plumb hinge, a tail's segments. (three's Skeleton only reads
// bone.matrixWorld, so plain Object3Ds work as bones; no proxies.) The originals aren't removed. Each keeps its
// geometry, matrixWorld and morphTargetInfluences, so everything that reads them (anims.js palmOf / handPoint / bulkOf /
// thighDepth, people.js handShape / gripPoint, appendages.js backZ, picking with a Raycaster) works as before. They just
// don't draw: their material is swapped for an invisible one (not visible=false, which would also hide whatever hangs
// under them: the torso carries the head, the skirt, the tail). The original material is kept on
// userData.mergeMaterial and put back by undo().
//
// Morph targets (the hands' shapes): the original hand meshes stay the data holders. The animator keeps writing
// rig.handX.userData.mesh.morphTargetInfluences, and the merged mesh copies them into its own range of targets each
// time it's drawn (onBeforeRender / onBeforeShadow). Call M.sync() yourself only to read the merged mesh on the CPU
// (getVertexPosition). By default the morphing meshes get a merged mesh of their own (both hands together: one extra
// draw call). Three's morph texture spans every vertex of a geometry, so 20 hand targets folded into the 30k-vertex body
// would cost ~19 MB of GPU memory per figure; opts.splitMorphs = false folds them in anyway.
//
// Not merged: props (the Animator's 'prop:' sockets), the skirt (already a SkinnedMesh, with its own skinning shader),
// anything invisible when merged, meshes with a material array or scaled unevenly, userData.noMerge, and by default the head
// (userData.head; the crowd's face, its hair and eyes). opts.head = true takes the head too. The crowd's face, morphed
// on the CPU (facemesh.js morphRig writes its positions), is copied into the merged geometry whenever it changes.
// Hats ride on the head, so they go with it.
//
// Hiding or re-tinting a part after merging doesn't reach the merged mesh: do it before, or undo() and merge again.
// Merged geometries are cached and shared between figures built from the same parts (people.js geoCache), marked
// userData.sharedGeo like the parts they came from; undo() releases them (disposed with their last user).
import * as THREE from './three.js';

const PAD = new THREE.Object3D(); // padding bone (identity), see MIN_BONES
// people.js patches three's skinning chunk for skirts: any skinned mesh whose bone 5 has 7 in its corner gets pushed
// off the legs. Pad every skeleton to 8 bones so bone 5 always exists, and is an affine matrix (corner 1) here.
const MIN_BONES = 8;
const HIDDEN = {}; // side → an invisible material
const hiddenFor = (m) => HIDDEN[m.side] || (HIDDEN[m.side] = new THREE.MeshBasicMaterial({ visible: false, side: m.side }));
const CACHE = new Map(); // geometry key → { geo, n }
const FILL = { normal: null, color: 1 }; // attributes some parts may lack: normals are computed, colours filled white
const isDefault = (o, k) => o[k] === THREE.Object3D.prototype[k];

// draw calls a figure costs (its visible meshes, not counting props)
export function drawCalls(root) {
  let n = 0;
  const walk = (o) => {
    if (!o.visible || (o.name && o.name.startsWith('prop:'))) return;
    if ((o.isMesh || o.isLine || o.isPoints) && o.material) {
      if (Array.isArray(o.material)) n += o.geometry.groups.filter((g) => o.material[g.materialIndex]?.visible).length;
      else if (o.material.visible) n++;
    }
    for (const c of o.children) walk(c);
  };
  walk(root); return n;
}

function headParts(person) {
  const s = new Set(), F = person.userData.face;
  if (person.userData.head) s.add(person.userData.head);
  if (F) { if (F.root) s.add(F.root); if (F.mesh) s.add(F.mesh); for (const m of F.more || []) s.add(m); for (const e of F.eyes || []) s.add(e); }
  return s;
}

// skinning turns normals with the bone's matrix, not its inverse transpose (as a Mesh's normalMatrix does), so a part
// scaled unevenly (the head's mouth, tongue, a folk feature: spheres squashed into shape) would shade wrong: left out
const _iv = new THREE.Matrix4(), _rm = new THREE.Matrix4(), _sc = new THREE.Vector3(), _tp = new THREE.Vector3(), _tq = new THREE.Quaternion();
function uneven(person, m) {
  _rm.multiplyMatrices(_iv.copy(person.matrixWorld).invert(), m.matrixWorld).decompose(_tp, _tq, _sc);
  const a = Math.abs(_sc.x), b = Math.abs(_sc.y), c = Math.abs(_sc.z);
  return Math.max(a, b, c) > Math.min(a, b, c) * 1.001;
}
function collect(person, opts) {
  const skip = opts.head ? new Set() : headParts(person), out = [];
  const walk = (o) => {
    if (!o.visible || skip.has(o) || o.userData.noMerge || o.userData.merged || (o.name && o.name.startsWith('prop:'))) return;
    if (o.isSkinnedMesh) return; // (the skirt, and its bones under it)
    if (o.isMesh && !o.isInstancedMesh && !o.isBatchedMesh && o.material && !Array.isArray(o.material) && o.material.visible
      && o.geometry && o.geometry.attributes.position && !o.userData.mergeMaterial && !uneven(person, o)) out.push(o);
    for (const c of o.children) walk(c);
  };
  for (const c of person.children) walk(c);
  return out;
}

const hasMorph = (m) => !!(m.geometry.morphAttributes.position && m.geometry.morphAttributes.position.length);
const isLive = (m) => Object.values(m.geometry.attributes).some((a) => a.usage === THREE.DynamicDrawUsage);

// copy n vertices of attribute a (itemSize k) into dst at vertex off
function put(dst, off, a, k) {
  if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized && a.itemSize === k) { dst.set(a.array.subarray(0, a.count * k), off * k); return; }
  for (let i = 0; i < a.count; i++) for (let c = 0; c < k; c++) dst[(off + i) * k + c] = a.getComponent(i, c);
}

// the merged geometry for a list of meshes, in their own frames; parts[i] = { start, count }
function buildGeometry(meshes, live) {
  const geos = meshes.map((m) => m.geometry), parts = [];
  let total = 0; for (const g of geos) { parts.push({ start: total, count: g.attributes.position.count }); total += g.attributes.position.count; }
  // attributes: those every part has (same width), plus normals and colours filled in for parts without them
  const names = new Set(); for (const g of geos) for (const k in g.attributes) names.add(k);
  names.delete('skinIndex'); names.delete('skinWeight');
  const plan = [];
  for (const k of names) {
    const have = geos.filter((g) => g.attributes[k]); const w = new Set(have.map((g) => g.attributes[k].itemSize));
    if (w.size !== 1) continue; if (have.length < geos.length && !(k in FILL)) continue;
    plan.push([k, [...w][0]]);
  }
  const out = new THREE.BufferGeometry();
  for (const [k, w] of plan) {
    const arr = new Float32Array(total * w);
    geos.forEach((g, i) => {
      const a = g.attributes[k], o = parts[i].start;
      if (a) put(arr, o, a, w);
      else if (k === 'normal') { const t = new THREE.BufferGeometry(); t.setAttribute('position', g.attributes.position); if (g.index) t.setIndex(g.index); t.computeVertexNormals(); put(arr, o, t.attributes.normal, w); }
      else arr.fill(FILL[k], o * w, (o + parts[i].count) * w);
    });
    const att = new THREE.BufferAttribute(arr, w);
    if (live && k === 'position') att.setUsage(THREE.DynamicDrawUsage);
    out.setAttribute(k, att);
  }
  // indices: kept if any part has them (the others numbered in order)
  if (geos.some((g) => g.index)) {
    const n = geos.reduce((s, g) => s + (g.index ? g.index.count : g.attributes.position.count), 0), idx = total > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    let j = 0; geos.forEach((g, i) => { const o = parts[i].start; if (g.index) for (let q = 0; q < g.index.count; q++) idx[j++] = g.index.getX(q) + o; else for (let q = 0; q < parts[i].count; q++) idx[j++] = q + o; });
    out.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  // rigid skinning: every vertex on its own mesh's bone
  const si = new Uint16Array(total * 4), sw = new Float32Array(total * 4);
  parts.forEach((p, b) => { for (let i = p.start; i < p.start + p.count; i++) { si[i * 4] = b; sw[i * 4] = 1; } });
  out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  // morph targets: each morphing part's targets get slots of their own (relative: zero for every other vertex)
  const slots = []; let nT = 0;
  geos.forEach((g, i) => { if (g.morphAttributes.position && g.morphAttributes.position.length) { slots.push({ i, at: nT, n: g.morphAttributes.position.length }); nT += g.morphAttributes.position.length; } });
  if (nT) {
    const withN = slots.some((s) => geos[s.i].morphAttributes.normal), mp = [], mn = [];
    for (let t = 0; t < nT; t++) { mp.push(new THREE.BufferAttribute(new Float32Array(total * 3), 3)); if (withN) mn.push(new THREE.BufferAttribute(new Float32Array(total * 3), 3)); }
    for (const s of slots) {
      const g = geos[s.i], o = parts[s.i].start, c = parts[s.i].count, rel = g.morphTargetsRelative;
      for (let t = 0; t < s.n; t++) {
        const rows = [[g.morphAttributes.position[t], g.attributes.position, mp[s.at + t]]];
        if (withN && g.morphAttributes.normal) rows.push([g.morphAttributes.normal[t], g.attributes.normal, mn[s.at + t]]);
        for (const [src, base, dst] of rows) {
          if (!src || !base) continue;
          for (let v = 0; v < c; v++) for (let k = 0; k < 3; k++) dst.array[(o + v) * 3 + k] = src.getComponent(v, k) - (rel ? 0 : base.getComponent(v, k));
        }
      }
    }
    out.morphAttributes.position = mp; if (withN) out.morphAttributes.normal = mn;
    out.morphTargetsRelative = true;
  }
  return { geo: out, parts, slots };
}

const _fi = new THREE.Matrix4(), _fm = new THREE.Matrix4(), _fs = new THREE.Sphere(), _fb = new THREE.Box3(), _fv = new THREE.Vector3();
function fitSphere(sm, list, spheres, pad) {
  _fi.copy(sm.matrixWorld).invert(); _fb.makeEmpty();
  for (let i = 0; i < list.length; i++) {
    _fs.copy(spheres[i]).applyMatrix4(_fm.multiplyMatrices(_fi, list[i].matrixWorld));
    _fb.expandByPoint(_fv.copy(_fs.center).addScalar(_fs.radius)); _fb.expandByPoint(_fv.copy(_fs.center).addScalar(-_fs.radius));
  }
  _fb.getBoundingSphere(sm.boundingSphere); sm.boundingSphere.radius += pad;
}

// mergePerson(person, opts) → { meshes, parts, before, after, sync, undo }
//   opts.head         also merge the head / face (default false)
//   opts.splitMorphs  morphing parts (the hands) in a merged mesh of their own (default true)
//   opts.share        reuse merged geometry between figures built from the same parts (default true)
//   opts.cullPad      added to the merged meshes' bounding spheres (default 0.1, rig units; covers the hands' shapes)
//   opts.frustumCulled  default true
export function mergePerson(person, opts = {}) {
  if (person.userData.merged) return person.userData.merged;
  const o = { head: false, splitMorphs: true, share: true, cullPad: 0.1, frustumCulled: true, ...opts };
  const before = drawCalls(person);
  person.updateWorldMatrix(true, true);
  const src = collect(person, o);
  // one bucket per material (and shadow flags, and, unless folded in, whether it morphs)
  const buckets = new Map();
  for (const m of src) {
    const k = [m.material.uuid, o.splitMorphs && hasMorph(m) ? 'm' : '', m.castShadow, m.receiveShadow, m.layers.mask, m.renderOrder].join('|');
    if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(m);
  }

  const meshes = [], parts = [], morphs = [], lives = [], held = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue; // (nothing to gain)
    const live = list.some(isLive), key = list.map((m) => m.geometry.uuid).join(',');
    let entry = !live && o.share ? CACHE.get(key) : null;
    if (!entry) { entry = { ...buildGeometry(list, live), n: 0, key: live || !o.share ? null : key }; if (entry.key) CACHE.set(key, entry); }
    entry.n++; held.push(entry);
    const first = list[0], sm = new THREE.SkinnedMesh(entry.geo, first.material);
    sm.name = 'merged'; sm.userData.merged = true; sm.userData.sharedGeo = !!entry.key;
    sm.castShadow = first.castShadow; sm.receiveShadow = first.receiveShadow; sm.layers.mask = first.layers.mask; sm.renderOrder = first.renderOrder;
    const bones = list.slice(); while (bones.length < MIN_BONES) bones.push(PAD);
    person.add(sm);
    sm.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    // culling: three culls a skinned mesh by its own boundingSphere (its frame), which it computes once, in whatever pose
    // it's first drawn in; a figure lying down or crawling reaches well past that. So it's fitted afresh round the parts'
    // own spheres each time the matrices are updated (the renderer does, before culling; the merged mesh is the person's
    // last child, so the rig is already done): ~25 sphere transforms a figure
    const spheres = list.map((m) => { if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); return m.geometry.boundingSphere; });
    sm.boundingSphere = new THREE.Sphere(); sm.frustumCulled = o.frustumCulled;
    sm.updateMatrixWorld = function (force) { THREE.SkinnedMesh.prototype.updateMatrixWorld.call(this, force); fitSphere(this, list, spheres, o.cullPad); };
    sm.updateMatrixWorld(true);
    sm.raycast = () => {}; // (picking keeps hitting the originals, which are where they always were: no double hits)
    sm.updateMorphTargets();
    meshes.push(sm);
    list.forEach((m, i) => parts.push({ merged: sm, source: m, start: entry.parts[i].start, count: entry.parts[i].count }));
    for (const s of entry.slots) morphs.push({ dst: sm, src: list[s.i], at: s.at, n: s.n });
    if (live) list.forEach((m, i) => { if (isLive(m)) lives.push({ sm, m, start: entry.parts[i].start, ver: -1 }); });
    const own = list.filter((m) => !isDefault(m, 'onBeforeRender') || !isDefault(m, 'onBeforeShadow'));
    // hand the originals' render hooks on (appendages.js: a tail nobody's driving moves itself as it's drawn; as before,
    // what it moves shows from the next frame)
    sm.onBeforeRender = function (r, sc, cam, g, mat, grp) {
      for (const m of own) if (!isDefault(m, 'onBeforeRender')) m.onBeforeRender(r, sc, cam, m.geometry, m.material, grp);
      sync();
    };
    sm.onBeforeShadow = function (r, obj, cam, sCam, g, dMat, grp) {
      for (const m of own) if (!isDefault(m, 'onBeforeShadow')) m.onBeforeShadow(r, m, cam, sCam, m.geometry, dMat, grp);
      sync();
    };
    for (const m of list) { m.userData.mergeMaterial = m.material; m.material = hiddenFor(m.material); }
  }
  // the hands' shapes (and any other morphs), and the crowd face's CPU-morphed positions, into the merged meshes
  function sync() {
    for (const s of morphs) { const a = s.src.morphTargetInfluences, b = s.dst.morphTargetInfluences; if (a && b) for (let i = 0; i < s.n; i++) b[s.at + i] = a[i] || 0; }
    for (const L of lives) {
      const p = L.m.geometry.attributes.position; if (p.version === L.ver) continue; L.ver = p.version;
      const dst = L.sm.geometry.attributes.position; put(dst.array, L.start, p, 3);
      dst.addUpdateRange(L.start * 3, p.count * 3); dst.needsUpdate = true;
    }
  }
  sync();
  function undo() {
    for (const sm of meshes) { sm.removeFromParent(); sm.skeleton.dispose(); }
    for (const p of parts) if (p.source.userData.mergeMaterial) { p.source.material = p.source.userData.mergeMaterial; delete p.source.userData.mergeMaterial; }
    for (const e of held) if (--e.n <= 0) { if (e.key) CACHE.delete(e.key); e.geo.dispose(); }
    held.length = 0; delete person.userData.merged;
  }
  const res = { meshes, parts, before, after: drawCalls(person), sync, undo };
  person.userData.merged = res;
  return res;
}
