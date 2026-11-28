// Style lab geometry kit: like MB (mb.js) — every primitive baked into one vertex-coloured triangle soup — but
// with smooth normals when the style asks for them, a segment count per style, lathes, lofts and limbs between two
// points. The kit of the smooth sculpted style: the game's people, vehicles and buildings are built with it.
import * as THREE from './three.js';

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Kit {
  // st: { smooth: bool, seg: base segment count (scaled per primitive), k: style key }
  constructor(st) { this.st = st; this.pos = []; this.nrm = []; this.col = []; }
  n(f = 1) { return Math.max(3, Math.round(this.st.seg * f)); }
  // geo: any BufferGeometry; color: hex or (x, y, z) => hex in the geometry's final space
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, quat = null) {
    let g = geo;
    if (this.st.smooth) { if (g.index) g.computeVertexNormals(); g = g.index ? g.toNonIndexed() : g; if (!g.attributes.normal) g.computeVertexNormals(); }
    else g = g.index ? g.toNonIndexed() : g;
    _m.compose(_p.set(x, y, z), quat || _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    g.applyMatrix4(_m);
    if (!this.st.smooth) g.computeVertexNormals();
    const P = g.attributes.position.array, N = g.attributes.normal.array, fn = typeof color === 'function';
    if (!fn) _c.set(color);
    for (let i = 0; i < P.length; i += 9) {
      if (fn) _c.set(color((P[i] + P[i + 3] + P[i + 6]) / 3, (P[i + 1] + P[i + 4] + P[i + 7]) / 3, (P[i + 2] + P[i + 5] + P[i + 8]) / 3));
      for (let k = 0; k < 9; k += 3) { this.pos.push(P[i + k], P[i + k + 1], P[i + k + 2]); this.nrm.push(N[i + k], N[i + k + 1], N[i + k + 2]); this.col.push(_c.r, _c.g, _c.b); }
    }
    return this;
  }
  box(w, h, d, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz); }
  // a box with its edges bevelled (r): reads as a manufactured / plastered object in every style
  rbox(w, h, d, r, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
    const sh = new THREE.Shape(); const W = w / 2 - r, H = h / 2 - r;
    sh.moveTo(-W, -h / 2); sh.lineTo(W, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -H); sh.lineTo(w / 2, H); sh.quadraticCurveTo(w / 2, h / 2, W, h / 2);
    sh.lineTo(-W, h / 2); sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, H); sh.lineTo(-w / 2, -H); sh.quadraticCurveTo(-w / 2, -h / 2, -W, -h / 2);
    const g = new THREE.ExtrudeGeometry(sh, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: 0, bevelSegments: 1, curveSegments: this.st.smooth ? 3 : 1 });
    g.translate(0, 0, -(d - 2 * r) / 2);
    return this.add(g, c, x, y, z, rx, ry, rz);
  }
  sphere(r, c, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, f = 1, rx = 0, ry = 0, rz = 0) {
    return this.add(new THREE.SphereGeometry(r, this.n(1.4 * f), this.n(f)), c, x, y, z, rx, ry, rz, sx, sy, sz);
  }
  cyl(rt, rb, h, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, f = 1, sx = 1, sz = 1) {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, this.n(f)), c, x, y, z, rx, ry, rz, sx, 1, sz);
  }
  torus(R, r, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, arc = Math.PI * 2, f = 1) {
    return this.add(new THREE.TorusGeometry(R, r, this.n(0.6 * f), this.n(1.5 * f), arc), c, x, y, z, rx, ry, rz);
  }
  // a surface of revolution about y: prof = [[r, y], ...] bottom to top. o: sx/sz stretch, wave(theta, y) -> radius factor,
  // warp(x, y, z) -> [x, y, z] (applied after wave, before sx/sz)
  lathe(prof, c, x = 0, y = 0, z = 0, o = {}) {
    // faces point outwards only when the profile runs anticlockwise round its area (bottom to top on the outside):
    // close it along the axis and turn it round if it runs the other way
    const loop = [...prof, [0, prof[prof.length - 1][1]], [0, prof[0][1]]]; let A = 0;
    for (let i = 0; i < loop.length; i++) { const a = loop[i], b = loop[(i + 1) % loop.length]; A += a[0] * b[1] - b[0] * a[1]; }
    const pts = (A < 0 ? prof.slice().reverse() : prof).map(([r, yy]) => new THREE.Vector2(Math.max(r, 1e-4), yy));
    const g = new THREE.LatheGeometry(pts, o.seg || this.n(o.f || 1.5), o.phi0 || 0, o.phiLen || Math.PI * 2);
    if (o.wave) {
      const P = g.attributes.position;
      for (let i = 0; i < P.count; i++) { const px = P.getX(i), pz = P.getZ(i), py = P.getY(i); const th = Math.atan2(px, pz), k = o.wave(th, py); P.setX(i, px * k); P.setZ(i, pz * k); }
    }
    // warp(x, y, z) -> [x, y, z]: bends the surface before its normals are worked out (a hat's dented crown, a snapped brim)
    if (o.warp) { const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const w = o.warp(P.getX(i), P.getY(i), P.getZ(i)); P.setXYZ(i, w[0], w[1], w[2]); } }
    return this.add(g, c, x, y, z, o.rx || 0, o.ry || 0, o.rz || 0, o.sx || 1, 1, o.sz || 1);
  }
  // a tapered limb from a to b (radii ra, rb), rounded at both ends; sq squashes it front-to-back
  limb(a, b, ra, rb, c, f = 1, sq = 1) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), d = B.clone().sub(A).normalize();
    const prof = [], n = this.st.smooth ? 4 : 2;
    for (let i = 0; i <= n; i++) { const t = -Math.PI / 2 + (i / n) * Math.PI / 2; prof.push([ra * Math.cos(t), ra * Math.sin(t)]); }
    for (let i = 0; i <= n; i++) { const t = (i / n) * Math.PI / 2; prof.push([rb * Math.cos(t), L + rb * Math.sin(t)]); }
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), this.n(f));
    if (sq !== 1) g.scale(1, 1, sq);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
    return this.add(g, c, A.x, A.y, A.z, 0, 0, 0, 1, 1, 1, q);
  }
  // a loft through closed sections: secs = [{ z, pts: [[x, y], ...] }] (same point count, counter-clockwise seen from +z)
  loft(secs, c, cap = true) {
    const n = secs[0].pts.length, pos = [], idx = [];
    for (const s of secs) for (const [x, y] of s.pts) pos.push(x, y, s.z);
    for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n, c2 = (i + 1) * n + j, d = (i + 1) * n + (j + 1) % n;
      idx.push(a, b, c2, b, d, c2); // wound so the faces point outwards
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.add(g, c);
    if (cap) for (const [s, flip] of [[secs[0], true], [secs[secs.length - 1], false]]) { // fan caps, flat
      const cx = s.pts.reduce((a, p) => a + p[0], 0) / n, cy = s.pts.reduce((a, p) => a + p[1], 0) / n, P = [cx, cy, s.z], I = [];
      for (const [x, y] of s.pts) P.push(x, y, s.z);
      for (let j = 0; j < n; j++) flip ? I.push(0, 1 + (j + 1) % n, 1 + j) : I.push(0, 1 + j, 1 + (j + 1) % n);
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cg.setIndex(I);
      const keep = this.st.smooth; this.st.smooth = false; this.add(cg, c); this.st.smooth = keep;
    }
    return this;
  }
  // a surface through a grid of points rows[i][j] = [x, y, z]; two-sided (both windings: whichever faces the eye draws)
  surf(rows, c, two = true) {
    const nr = rows.length, nc = rows[0].length, pos = [], idx = [];
    for (const r of rows) for (const p of r) pos.push(...p);
    for (let i = 0; i < nr - 1; i++) for (let j = 0; j < nc - 1; j++) {
      const a = i * nc + j, b = a + 1, c2 = a + nc, d = c2 + 1;
      idx.push(a, c2, b, b, c2, d);
    }
    const mk = (I) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(I); return g; };
    this.add(mk(idx), c);
    if (two) { const r = []; for (let i = 0; i < idx.length; i += 3) r.push(idx[i], idx[i + 2], idx[i + 1]); this.add(mk(r), c); }
    return this;
  }
  // an extruded 2D shape (in x-y), depth along z, centred
  extrude(shape, depth, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: this.n(0.8) });
    g.translate(0, 0, -depth / 2);
    return this.add(g, c, x, y, z, rx, ry, rz);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    const me = new THREE.Mesh(g, mat); me.castShadow = me.receiveShadow = true;
    return me;
  }
  get tris() { return this.pos.length / 9; }
}

// superellipse section: width w, from y0 to y1, squareness p (2 = ellipse, 4+ = boxy), n points; dip lowers the
// centre of the top (a hood between fenders), tuck pulls the bottom in
export function sect(w, y0, y1, p = 3, n = 28, dip = 0, tuck = 0.9) {
  const pts = [], cy = (y0 + y1) / 2, h = (y1 - y0) / 2;
  for (let i = 0; i < n; i++) {
    const t = -Math.PI / 2 + (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    let x = (w / 2) * Math.sign(c) * Math.pow(Math.abs(c), 2 / p), y = cy + h * Math.sign(s) * Math.pow(Math.abs(s), 2 / p);
    if (s > 0 && dip) y -= dip * Math.max(0, 1 - Math.pow(Math.abs(x) / (w / 2), 2)) * s;
    if (s < 0) x *= tuck + (1 - tuck) * (1 - Math.abs(s));
    pts.push([x, y]);
  }
  return pts;
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
