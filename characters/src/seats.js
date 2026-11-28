// Rum, Smoke & Lead — seat heights. Every seat people sit on has its seat top at one height (SEAT_Y), the bar stool
// at its own (BAR_SEAT_Y), whatever its builder drew: lowerSeat finds where the seat top is (straight down onto the
// seat at the spots people sit) and lowers the piece to put it there — everything below the seat top (legs, rails,
// rockers, the stool's foot ring) is squashed in proportion, everything above it (backs, arms, cushions) moves down
// with it unchanged. Models: interiors (models.js furnitureGeo), the animation sets (animprops.js), the
// street benches (src/art/streets.js).
export const SEAT_Y = 0.4, BAR_SEAT_Y = 0.65;

// type → [seat top wanted, spots on the seat to measure at ([x, z] in the model's frame)]
export const SEAT_FIT = {
  chair: [SEAT_Y, [[0, 0]]], officechair: [SEAT_Y, [[0, 0.05], [0.1, 0]]], armchair: [SEAT_Y, [[0, 0.06]]], rocker: [SEAT_Y, [[0, 0.02]]],
  sofa: [SEAT_Y, [[-0.5, 0.08], [0.5, 0.08]]], sofa2: [SEAT_Y, [[-0.35, 0.06], [0.35, 0.06]]], banquette: [SEAT_Y, [[-0.5, 0.06], [0.5, 0.06]]],
  waitingchairs: [SEAT_Y, [[-0.75, 0], [-0.25, 0], [0.25, 0], [0.75, 0]]], bench: [SEAT_Y, [[0, -0.05], [0, 0.05], [0.45, -0.05]]],
  hallbench: [SEAT_Y, [[-0.35, 0], [0.35, 0]]], pew: [SEAT_Y, [[-0.35, 0.02], [0.35, 0.02]]],
  stool: [BAR_SEAT_Y, [[0, 0], [0.08, 0]]],
};

// the highest surface under (x, z) below y0: a vertical ray against every triangle
function topAt(geo, x, z, y0) {
  const P = geo.attributes.position, I = geo.index, n = I ? I.count : P.count; let best = -Infinity;
  for (let t = 0; t < n; t += 3) {
    const a = I ? I.getX(t) : t, b = I ? I.getX(t + 1) : t + 1, c = I ? I.getX(t + 2) : t + 2;
    const ax = P.getX(a), az = P.getZ(a), bx = P.getX(b), bz = P.getZ(b), cx = P.getX(c), cz = P.getZ(c);
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-12) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
    const y = u * P.getY(a) + v * P.getY(b) + w * P.getY(c);
    if (y < y0 && y > best) best = y;
  }
  return best;
}

// put the seat top of `geo` at `want` (spots: where to measure it). Returns geo (changed in place).
export function lowerSeat(geo, want, spots, y0 = 0.95) {
  if (!geo || !geo.attributes || !geo.attributes.position) return geo;
  let top = -Infinity; for (const [x, z] of spots) top = Math.max(top, topAt(geo, x, z, y0));
  if (!(top > 0.05) || Math.abs(top - want) < 0.003) return geo;
  const k = want / top, dy = top - want, P = geo.attributes.position, N = geo.attributes.normal;
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i);
    if (y <= top) { P.setY(i, y * k); if (N) { const nx = N.getX(i), ny = N.getY(i) / k, nz = N.getZ(i), l = Math.hypot(nx, ny, nz) || 1; N.setXYZ(i, nx / l, ny / l, nz / l); } }
    else P.setY(i, y - dy);
  }
  P.needsUpdate = true; if (N) N.needsUpdate = true;
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  geo.userData.seatY = want;
  return geo;
}
// a piece by type: lowered if it's a seat, untouched if not
export function fitSeat(type, geo) { const f = SEAT_FIT[type]; return f ? lowerSeat(geo, f[0], f[1]) : geo; }
