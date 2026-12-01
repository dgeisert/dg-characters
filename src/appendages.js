// Tails and wings: articulated appendages on the people rig, animated on their own.
//
// A look can carry
//   tail      'cat' | 'wolf' | 'lizard' | 'owl' | 'fox' (or { kind, len, r0, r1, n } to tune one)
//             tailCol (else the skin), tailTip (the last stretch), tailBelly (a lizard's paler underside), tailStripe
//             (rings of this colour down a tube tail: a tabby's)
//   wings     'owl' | 'bat' (wingCol, wingTip: the flight feathers, wingBar: the bars across them)
// makePerson (people.js) builds them onto the torso as chains of joints — rig.tail = [seg0, seg1, …], rig.wingL / wingR =
// [shoulder, elbow, hand] — and they're moved by updateAppendages(person, dt), which the Animator calls every frame after
// it has posed the body (call it yourself if you pose people some other way).
//
// How they move. Every joint has a target bend made of
//   rest       the kind's own resting curve (a cat's tail an S curling up, a lizard's dragging low behind)
//   wave       a slow travelling sway down the chain (idle), a quick wag (happy), a lashing tip (angry)
//   gait       the swing of the hips as they walk or run, and the tail streaming out level behind at a run
//   inertia    the tail flung out the other way as they turn, lifting as they stop, trailing as they start
// and each joint chases its target on a spring that gets slacker towards the tip, so the motion runs down the tail as
// follow-through rather than the whole thing moving as a stick. At rest it is never still: the sway, a slow lift and fall
// out of step with it, and for a cat a flick of the tip now and then. Moods (person.userData.tailMood): 'idle', 'happy',
// 'alert' (up and still), 'sad' (low), 'angry' (lashing), 'limp' (downed / dead: hangs, no sway), 'curl' (round the feet,
// sitting). Wings: person.userData.wingMood 'fold' | 'rest' (half open, as standing) | 'spread' | and flap(person) for a
// few wing-beats (a jump, a shout, a blow).
import * as THREE from './three.js';

const TAU = Math.PI * 2;
const col3 = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// the kinds: n joints over len metres, radius r0 at the root to r1 at the tip; rest(i, t) the resting pitch / yaw of joint
// i (t = i / (n − 1)); swing: how far it sways; stiff: the spring at the root (it halves towards the tip); shape: how a
// segment is drawn (tube | puff | feathers)
const KINDS = {
  cat: { n: 10, len: 0.66, r0: 0.024, r1: 0.014, shape: 'tube', swing: 0.26, hz: 0.42, flick: 1, stiff: 14, droop: 1, rest: (i, t) => [i === 0 ? -1.05 : t < 0.45 ? 0.1 : 0.42 - 0.2 * t, 0.06 * t] },
  fox: { n: 7, len: 0.55, r0: 0.03, r1: 0.05, shape: 'puff', swing: 0.18, stiff: 11, droop: 1, rest: (i, t) => [i === 0 ? -1.2 : 0.16, 0] },
  wolf: { n: 7, len: 0.46, r0: 0.028, r1: 0.044, shape: 'puff', swing: 0.14, stiff: 10, droop: 1, rest: (i, t) => [i === 0 ? -1.3 : 0.06, 0.02 * t] },
  lizard: { n: 11, len: 1.0, r0: 0.07, r1: 0.012, shape: 'tube', swing: 0.15, hz: 0.28, stiff: 9, droop: 0.4, spines: true, rest: (i, t) => [i === 0 ? -0.95 : i < 3 ? 0.18 : i < 7 ? 0.06 - 0.02 * t : 0.12, 0] },
  owl: { n: 2, len: 0.16, r0: 0.03, r1: 0.03, shape: 'feathers', swing: 0.2, hz: 0.45, fan: 1, stiff: 16, droop: 0.6, rest: (i) => [i === 0 ? -0.8 : 0.16, 0] },
};

// ---------------------------------------------------------------- building
// a vertex-coloured tapered tube from z 0 to −len (radius ra → rb), with a ball at its root to hide the joint
function tubeGeo(len, ra, rb, ca, cb, cBelly, seg = 8) {
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 3, true); g.rotateX(Math.PI / 2); g.translate(0, 0, -len / 2);
  const P = g.attributes.position, C = new Float32Array(P.count * 3);
  for (let k = 0; k < P.count; k++) {
    const t = clamp(-P.getZ(k) / len, 0, 1); let c = [lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), lerp(ca[2], cb[2], t)];
    if (cBelly) { const b = clamp(-P.getY(k) / Math.max(1e-4, lerp(ra, rb, t)), 0, 1); c = c.map((v, q) => lerp(v, cBelly[q], 0.7 * b * b)); }
    C.set(c, k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  const ball = new THREE.SphereGeometry(ra * 1.0, seg, Math.max(4, seg / 2)), BP = ball.attributes.position, BC = new Float32Array(BP.count * 3);
  for (let k = 0; k < BP.count; k++) { let c = ca; if (cBelly) { const b = clamp(-BP.getY(k) / ra, 0, 1); c = ca.map((v, q) => lerp(v, cBelly[q], 0.7 * b * b)); } BC.set(c, k * 3); }
  ball.setAttribute('color', new THREE.BufferAttribute(BC, 3));
  return merge([g, ball]);
}
function puffGeo(len, r, c) { const g = new THREE.SphereGeometry(1, 10, 8); g.scale(r, r * 0.95, len * 0.75); g.translate(0, 0, -len * 0.45); paint(g, c); return g; }
function featherGeo(w, l, c, c2) { // a flat feather card, its quill along −z
  const g = new THREE.SphereGeometry(1, 8, 6); g.scale(w, 0.006, l); g.translate(0, 0, -l * 0.95);
  const P = g.attributes.position, C = new Float32Array(P.count * 3);
  for (let k = 0; k < P.count; k++) { const t = clamp(-P.getZ(k) / (l * 1.9), 0, 1); C.set(c.map((v, q) => lerp(v, c2[q], t * t)), k * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(C, 3)); return g;
}
function paint(g, c) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let k = 0; k < n; k++) a.set(c, k * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }
function merge(gs) { // non-indexed merge of position / normal / colour
  const parts = gs.map((g) => (g.index ? g.toNonIndexed() : g)); let n = 0; for (const g of parts) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3); let o = 0;
  for (const g of parts) { if (!g.attributes.normal) g.computeVertexNormals(); P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return out;
}
// where the back of the torso mesh is at height y (torso space): the furthest-back vertex in a band round y near the middle
function backZ(geo, y, band = 0.04, xw = 0.06) {
  const P = geo.attributes.position; let z = Infinity;
  for (let k = 0; k < P.count; k++) if (Math.abs(P.getY(k) - y) < band && Math.abs(P.getX(k)) < xw) z = Math.min(z, P.getZ(k));
  return Number.isFinite(z) ? z : -0.1;
}

const geoCache = new Map();
const cached = (key, fn) => { if (!geoCache.has(key)) geoCache.set(key, fn()); return geoCache.get(key); };

// build the look's tail and wings onto a person (people.js makePerson calls this)
export function addAppendages(g, L, mat, skin) {
  const R = g.userData.rig; if (!R || !R.torso) return;
  const t = R.torso, out = { tail: null, wings: null };
  if (L.tail) out.tail = buildTail(t, L, mat, skin);
  if (L.wings) out.wings = buildWings(t, L, mat, skin);
  if (!out.tail && !out.wings) return;
  if (out.tail) R.tail = out.tail.joints;
  if (out.wings) { R.wingL = out.wings.L; R.wingR = out.wings.R; }
  g.userData.appendages = { ...out, clock: Math.random() * 10, prev: null, yaw: null, vel: new THREE.Vector3(), acc: new THREE.Vector3(), omega: 0, speed: 0, flap: 0, driven: false, seen: 0 };
  // They never stand still. Whoever poses the body should call updateAppendages (the Animator does) — but where nobody
  // has since the figure was last drawn (a page that only calls pose(), a figure parked in a menu), the tail's own mesh,
  // about to be drawn, moves them itself by the clock.
  const first = out.tail ? out.tail.joints[0].children.find((c) => c.isMesh) : out.wings.L[0].children.find((c) => c.isMesh);
  if (first) first.onBeforeRender = () => {
    const A = g.userData.appendages; if (!A) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now(), dt = Math.min(0.05, (now - (A.seen || now)) / 1000); A.seen = now;
    if (A.driven) { A.driven = false; return; }
    if (dt > 0) stepAppendages(g, A, dt);
  };
}

function buildTail(torso, L, mat, skin) {
  const spec = typeof L.tail === 'string' ? KINDS[L.tail] : { ...KINDS[L.tail.kind || 'cat'], ...L.tail };
  if (!spec) return null;
  const kind = typeof L.tail === 'string' ? L.tail : (L.tail.kind || 'cat');
  const c0 = col3(L.tailCol || skin), cT = col3(L.tailTip || L.tailCol || skin), cB = L.tailBelly ? col3(L.tailBelly) : null;
  const segL = spec.len / spec.n, root = new THREE.Group(); root.name = 'tail';
  const y0 = -0.05; root.position.set(0, y0, backZ(torso.geometry, y0) + spec.r0 * 0.6);
  torso.add(root);
  const joints = []; let parent = root;
  for (let i = 0; i < spec.n; i++) {
    const tA = i / spec.n, tB = (i + 1) / spec.n, ra = lerp(spec.r0, spec.r1, tA), rb = lerp(spec.r0, spec.r1, tB);
    const tip = spec.shape === 'puff' ? (i >= spec.n - 1) : (tB > 0.86);
    const ring = L.tailStripe && spec.shape === 'tube' && !tip && i > 0 && i % 2 === 0 ? col3(L.tailStripe) : null; // (a tabby's rings)
    const ca = ring || (tip && spec.shape !== 'puff' ? cT : c0), cb = ring || (tip ? cT : c0);
    const j = new THREE.Group(); j.name = 'tail' + i; if (i > 0) j.position.z = -segL; parent.add(j);
    let geo;
    if (spec.shape === 'tube') geo = cached(['tube', kind, i, segL, ra, rb, ca, cb, cB].join('|'), () => {
      const parts = [tubeGeo(segL * 1.04, ra, rb, ca, cb, cB, spec.r0 > 0.04 ? 10 : 8)];
      if (spec.spines && i < spec.n - 2) { const sp = new THREE.ConeGeometry(ra * 0.3, Math.max(ra * 0.9, 0.03), 4); sp.scale(0.45, 1, 1); sp.translate(0, ra * 0.95 + ra * 0.35, -segL * 0.5); paint(sp, col3(L.crestCol || '#c8a040')); parts.push(sp); }
      return merge(parts);
    });
    else if (spec.shape === 'puff') geo = cached(['puff', kind, i, segL, ra, rb, cb].join('|'), () => puffGeo(segL * 1.6, (ra + rb) / 2, cb));
    else geo = cached(['fan', kind, i, c0, cT, spec.len].join('|'), () => { // tail feathers: a fan on the last joint, a ruff of short ones on the first
      const fs = [], big = spec.len / 0.16; const n = i === spec.n - 1 ? (big > 1.2 ? 7 : 5) : 3, l = (i === spec.n - 1 ? 0.13 : 0.06) * big, w = (i === spec.n - 1 ? 0.028 : 0.03) * big;
      for (let k = 0; k < n; k++) { const a = (k / (n - 1) - 0.5) * (i === spec.n - 1 ? 0.9 : 1.2); const f = featherGeo(w, l, c0, cT); f.rotateY(a); fs.push(f); }
      return merge(fs);
    });
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.userData.sharedGeo = true; j.add(m);
    const t = spec.n > 1 ? i / (spec.n - 1) : 0, [rx, ry] = spec.rest(i, t);
    j.userData.rest = [rx, ry]; j.userData.cur = [rx, ry]; j.userData.vel = [0, 0]; j.rotation.set(rx, ry, 0);
    joints.push(j); parent = j;
  }
  return { kind, spec, root, joints };
}

// wings: a shoulder on each shoulder blade, then elbow and hand joints, each carrying its feathers: the long flight
// feathers hanging from the bone, a row of short coverts over their roots, and the wing's leading edge over the bone
// itself. L.wingScale sizes the whole wing.
function buildWings(torso, L, mat, skin) {
  const kind = L.wings === 'bat' ? 'bat' : 'owl', W = L.wingScale || 1;
  const cA = col3(L.wingCol || skin), cT = col3(L.wingTip || L.wingCol || skin), cBar = L.wingBar ? col3(L.wingBar) : null, cC = L.wingCovert ? col3(L.wingCovert) : cA.map((v, q) => lerp(v, cT[q], 0.35));
  const yS = 0.4, zb = backZ(torso.geometry, yS, 0.05, 0.1);
  const out = {};
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const sh = new THREE.Group(); sh.name = 'wing' + side; sh.position.set(s * 0.075, yS, zb + 0.01); torso.add(sh);
    const lens = [0.2 * W, 0.22 * W, 0.2 * W], chain = [sh]; let parent = sh;
    for (let i = 0; i < 3; i++) {
      const j = i === 0 ? sh : new THREE.Group(); if (i > 0) { j.position.x = s * lens[i - 1]; parent.add(j); chain.push(j); }
      const geo = cached(['wing', kind, side, i, cA, cT, cBar, cC, W].join('|'), () => {
        const parts = [], r = (0.03 - i * 0.006) * W, edge = new THREE.CapsuleGeometry(r, lens[i], 3, 8); edge.rotateZ(Math.PI / 2); edge.scale(1, 1, 0.7); edge.translate(s * lens[i] / 2, 0, 0); paint(edge, cC); parts.push(edge);
        // the flight feathers hang down from the arm (−y), longer towards the hand, fanned at the hand
        const n = i === 2 ? 7 : 5;
        for (let k = 0; k < n; k++) {
          const u = (k + 0.5) / n, len = ((i === 0 ? 0.2 : i === 1 ? 0.28 : 0.32) + 0.05 * u * (i === 2 ? 1.6 : 1)) * W, w = 0.05 * W;
          const f = featherGeo(w, len / 1.9, cA, cT); f.translate(0, 0, -len * 0.03); f.rotateX(-Math.PI / 2); // quill down −y
          f.rotateZ(s * (i === 2 ? -0.75 * u * u - 0.08 : -0.08)); f.translate(s * lens[i] * u, -r * 0.3, -0.005 * k * W);
          if (cBar) { const C = f.attributes.color; for (let q = 0; q < C.count; q++) { const y = f.attributes.position.getY(q); if (Math.sin(y * 52 / W + k) > 0.72) C.setXYZ(q, ...cBar); } }
          parts.push(f);
        }
        // the coverts: short, broad, over the roots of the flight feathers
        const m = i === 2 ? 4 : 4;
        for (let k = 0; k < m; k++) { const u = (k + 0.5) / m, len = (0.11 - i * 0.012) * W, f = featherGeo(0.06 * W, len / 1.9, cC, cA); f.rotateX(-Math.PI / 2); f.rotateZ(s * -0.12); f.translate(s * lens[i] * u, -r * 0.2, 0.012 * W); parts.push(f); }
        return merge(parts);
      });
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.userData.sharedGeo = true; j.add(m);
      parent = j;
    }
    out[side] = chain;
  }
  return { kind, L: out.L, R: out.R };
}

// ---------------------------------------------------------------- moving
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _iq = new THREE.Quaternion();
export function flap(person, beats = 3) { const A = person.userData.appendages; if (A) A.flap = Math.max(A.flap, beats * 0.32); }

export function updateAppendages(person, dt) {
  const A = person.userData.appendages; if (!A || dt <= 0) return;
  A.driven = true;
  if (updateAppendages.frame && A.frame === updateAppendages.frame) return; A.frame = updateAppendages.frame; // (once a frame, whoever calls)
  stepAppendages(person, A, dt);
}
function stepAppendages(person, A, dt) {
  dt = Math.min(dt, 0.05); A.clock += dt;
  // how the person is moving: velocity and acceleration in their own frame, how fast they're turning
  person.getWorldPosition(_p); person.getWorldQuaternion(_q); _e.setFromQuaternion(_q);
  if (A.prev) {
    _v.subVectors(_p, A.prev).divideScalar(dt); _iq.copy(_q).invert(); _v.applyQuaternion(_iq);
    if (_v.lengthSq() > 400) _v.set(0, 0, 0); // a teleport
    const nv = _v.clone(); A.acc.lerp(nv.clone().sub(A.vel).divideScalar(dt).clampLength(0, 30), 1 - Math.exp(-dt * 6)); A.vel.lerp(nv, 1 - Math.exp(-dt * 10));
    let dy = _e.y - A.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); A.omega = lerp(A.omega, clamp(dy / dt, -8, 8), 1 - Math.exp(-dt * 8));
  } else A.prev = new THREE.Vector3();
  A.prev.copy(_p); A.yaw = _e.y;
  const speed = Math.hypot(A.vel.x, A.vel.z); A.speed = speed;
  if (A.tail) moveTail(person, A, dt, speed);
  if (A.wings) moveWings(person, A, dt, speed);
  if (A.flap > 0) A.flap = Math.max(0, A.flap - dt);
}
updateAppendages.frame = 0;
// call once a frame before updating people, so a person updated twice in a frame (by two systems) isn't moved twice
export function appendagesFrame() { updateAppendages.frame++; }

function moveTail(person, A, dt, speed) {
  const T = A.tail, S = T.spec, n = T.joints.length, mood = person.userData.tailMood || 'idle', t0 = A.clock;
  const run = clamp((speed - 2) / 4, 0, 1), walk = clamp(speed / 1.6, 0, 1);
  // the mood's sway: amplitude, rate (Hz), and how much the wave travels down the chain
  let amp = S.swing, hz = S.hz || 0.35, lift = 0, still = 0, curl = 0;
  if (mood === 'happy') { amp = S.swing * 1.6; hz = 2.6; lift = 0.25; }
  else if (mood === 'alert') { amp = S.swing * 0.3; hz = 0.5; lift = 0.45; still = 0.5; }
  else if (mood === 'sad') { amp = S.swing * 0.4; hz = 0.25; lift = -0.35; }
  else if (mood === 'angry') { amp = S.swing * 1.3; hz = 1.4; lift = 0.1; }
  else if (mood === 'limp') { amp = 0; still = 1; lift = -0.5; }
  else if (mood === 'curl') { curl = 1; amp = S.swing * 0.3; }
  const gaitHz = speed > 0.2 ? lerp(1.0, 1.45, run) * 2 : 0; // (two hip swings a stride)
  for (let i = 0; i < n; i++) {
    const j = T.joints[i], u = n > 1 ? i / (n - 1) : 0, [rx0, ry0] = j.userData.rest;
    // pitch: the rest curve, lifted by mood, flattened out level behind at a run, lifted by stopping (forward deceleration)
    let px = rx0 + (i === 0 ? lift * 0.8 : lift * 0.12 * S.droop);
    if (i === 0) px = lerp(px, -Math.PI / 2 + 0.25, run * 0.75) + clamp(-A.acc.z * 0.012, -0.25, 0.3);
    else px = lerp(px, 0.02, run * 0.7);
    if (curl) px = lerp(px, i === 0 ? -1.45 : 0.05, curl);
    // alive at rest too: a slow lift and fall running down it (out of step with the sway, so the tip draws a loop), and
    // now and then a cat's flick of the tip
    if (i > 0) px += amp * 0.4 * (1 - still) * (1 - run) * Math.sin(TAU * hz * 0.63 * t0 - u * 2.1 + 1.3) * (0.3 + 0.7 * u);
    else px += amp * 0.25 * (1 - still) * (1 - run) * Math.sin(TAU * hz * 0.5 * t0 + 0.4);
    // yaw: the travelling wave, the hips' swing as they walk, flung out the other way on a turn
    const wave = amp * Math.sin(TAU * hz * t0 - u * (mood === 'happy' ? 1.2 : 2.6)) * (0.4 + 0.6 * u);
    const tw = S.flick && !still ? Math.pow(Math.max(0, Math.sin(TAU * 0.11 * t0 + 1.7)), 14) : 0; // (a twitch every nine seconds or so)
    const lash = (mood === 'angry' ? 0.5 * Math.sin(TAU * 2.3 * t0 - u * 4) * u * u : 0) + tw * 0.55 * Math.sin(TAU * 3.1 * t0 - u * 3) * u * u;
    const gait = gaitHz ? S.swing * 0.9 * walk * (1 - 0.5 * run) * Math.sin(TAU * gaitHz * 0.5 * t0 - u * 1.8) : 0;
    let py = ry0 + (wave + lash) * (1 - still) + gait * (1 - still);
    py += clamp(-A.omega * 0.09, -0.35, 0.35) * (i === 0 ? 0.6 : 0.25);
    if (curl) py += curl * 0.32 * u;
    // the spring: stiff at the root, slacker to the tip (follow-through), critically-ish damped
    const k = S.stiff * (1 - 0.55 * u), c = 2 * Math.sqrt(k) * 0.9, cur = j.userData.cur, vel = j.userData.vel;
    for (let q = 0; q < 2; q++) { const target = q ? py : px, a = k * k * 0.12 * (target - cur[q]) - c * vel[q]; vel[q] += a * dt; cur[q] += vel[q] * dt; }
    // gravity sag when limp, the base clamped so it never goes through the legs
    if (i === 0) cur[0] = clamp(cur[0], -1.65, -0.2);
    j.rotation.set(cur[0], cur[1], 0);
  }
}

function moveWings(person, A, dt, speed) {
  const W = A.wings, mood = person.userData.wingMood || 'rest', t0 = A.clock;
  // open: 0 folded flat down the back, 1 spread wide. Moving fast folds them; a flap beats them open and shut
  let open = mood === 'fold' ? 0 : mood === 'spread' ? 1 : 0.42, beat = 0;
  open = lerp(open, Math.min(open, 0.12), clamp(speed / 3, 0, 1));
  if (A.flap > 0) { beat = Math.sin(TAU * A.flap / 0.32); open = Math.max(open, 0.75); }
  open += 0.04 * Math.sin(TAU * 0.25 * t0); // breathing
  if (person.userData.tailMood === 'limp') open = 0.05;
  for (const [ch, s] of [[W.L, 1], [W.R, -1]]) {
    const [sh, el, hd] = ch, cur = sh.userData.o ?? open;
    const o = lerp(cur, open, 1 - Math.exp(-dt * 6)); sh.userData.o = o;
    // the wing lies in the plane of the back: rotation.z raises a bone up and out (s · angle), rotation.y sweeps it back.
    // folded (o 0): the arm hangs down the back, the forearm folded back up along it, the hand down again; resting (o ~0.45):
    // up and out behind the shoulders like an angel's; spread (1): straight out
    const up = (a, b, c) => (o < 0.45 ? lerp(a, b, o / 0.45) : lerp(b, c, (o - 0.45) / 0.55));
    sh.rotation.set(0.1, s * up(0.3, 0.45, 0.2), s * (up(-1.3, 0.75, 0.2) + beat * 0.55));
    el.rotation.set(0, s * up(0.1, 0.15, 0.05), s * (up(2.5, -0.25, 0.05) + beat * 0.3));
    hd.rotation.set(0, s * up(0.1, 0.2, 0.05), s * (up(-2.3, -0.35, 0.02) + beat * 0.2));
  }
}
