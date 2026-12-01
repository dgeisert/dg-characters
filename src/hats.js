// Hats for the face mesh (facemesh.js), fitted to the head they're put on.
//
// A hat is sized to its wearer and sits down on the head rather than being dropped at a fixed height: the head
// (its skin and its hair) is measured where the hat's band should ride — a set fraction of the way from the eye line
// to the crown, low on the brow for a fedora, high and back for a beret — and the hat's opening is stretched to that
// section (wider for a broad head, deeper for long hair), its crown raised if the head (or a bun) would come through
// the top. Whatever of a hat's shape lies under the band (the inside of a dome) is dropped: it's inside the head.
// Head wraps (a headscarf, a turban, a wimple) are fitted round the whole cranium instead.
//
//   HATS                      every kind, for the creator's menu and the looks' `hat` field
//   addHat(head, spec, st)    builds spec.hat in spec colours ({ hat, hatCol, bandCol }) onto a buildFace() group
import * as THREE from './three.js';
import { Kit } from './kit.js';

const sq = (x) => x * x;
const tint = (hex, f) => '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// a brim's cross-section from the crown (r0) out to its edge (r1) at height y, t thick, with n rings across it so it
// can be bent (a snap, a roll), finished in a rounded lip
const brimProf = (r0, r1, y, t, n = 7) => { const top = [], bot = []; for (let i = 0; i <= n; i++) { const r = r0 + (r1 - r0) * i / n; top.push([r, y + t / 2]); bot.unshift([r, y - t / 2]); } return [[0.001, y + t / 2], ...top, [r1 + t * 0.45, y], ...bot, [0.001, y - t / 2]]; };
// bend a brim: dy(across 0..1 from crown to edge, th: 0 front, ±π back) added to its height
const brimWarp = (r0, r1, dy) => (x, y, z) => { const r = Math.hypot(x, z); if (r <= r0) return [x, y, z]; const t = Math.min(1.05, (r - r0) / (r1 - r0)); return [x, y + dy(t, Math.atan2(x, z)), z]; };
// a peak (a bill) off the front of a crown: phi across it (±a), out L at the middle, droop at its tip, curl down at its
// sides; top colour and the underside's
function bill(k, c, under, o) {
  const { y = 0.778, r = 0.113, rz = 0.118, a = 0.95, L = 0.08, droop = 0.012, curl = 0.02, th = 0.004 } = o, nu = k.st.smooth ? 12 : 6, nv = k.st.smooth ? 5 : 2;
  const at = (u, v, dy) => { const ph = u * a, ext = L * Math.pow(Math.max(0, Math.cos(ph * 0.9)), 0.7) * v; return [Math.sin(ph) * (r + ext * 0.45), y - droop * v * v - curl * v * u * u + dy, Math.cos(ph) * rz + ext]; };
  for (const [dy, col] of [[th / 2, c], [-th / 2, under]]) { const rows = []; for (let j = 0; j <= nv; j++) { const row = []; for (let i = 0; i <= nu; i++) row.push(at(-1 + 2 * i / nu, j / nv, dy)); rows.push(row); } k.surf(rows, col); }
  const rim = []; for (let i = 0; i <= nu; i++) rim.push(at(-1 + 2 * i / nu, 1, th / 2), at(-1 + 2 * i / nu, 1, -th / 2)); // the edge
  const rows = [[], []]; for (let i = 0; i <= nu; i++) { rows[0].push(rim[i * 2]); rows[1].push(rim[i * 2 + 1]); } k.surf(rows, tint(c, 0.85));
}

// how each kind sits. base: the height of its band in the shape below (the old rig's measure: eyes 0.69, a head
// 0.09 wide); rin / rz: its opening across and front to back there; z0: the opening's centre; up: where the band
// rides, as a fraction of the way from the eye line to the crown of the skull; wrap: fitted round the cranium
const FIT = {
  fedora: { base: 0.777, rin: 0.112, rz: 0.125, up: 0.42, tilt: [0.06, 0, 0] }, panama: { base: 0.777, rin: 0.112, rz: 0.125, up: 0.42, tilt: [0.04, 0, 0] }, trilby: { base: 0.777, rin: 0.11, rz: 0.123, up: 0.43, tilt: [0.07, 0, 0] },
  boater: { base: 0.78, rin: 0.112, rz: 0.12, up: 0.45 }, yarey: { base: 0.782, rin: 0.115, rz: 0.12, up: 0.4, tilt: [-0.04, 0, 0] },
  sunhat: { base: 0.782, rin: 0.115, rz: 0.115, up: 0.42, tilt: [-0.12, 0, 0.06] }, straw: { base: 0.782, rin: 0.115, rz: 0.115, up: 0.42, tilt: [-0.06, 0, 0.03] }, bucket: { base: 0.782, rin: 0.115, rz: 0.115, up: 0.36 },
  pith: { base: 0.782, rin: 0.115, rz: 0.115, up: 0.42 }, beekeeper: { base: 0.782, rin: 0.115, rz: 0.115, up: 0.42 },
  peaked: { base: 0.782, rin: 0.108, rz: 0.108, up: 0.46 }, railway: { base: 0.782, rin: 0.108, rz: 0.108, up: 0.46 }, postcap: { base: 0.782, rin: 0.108, rz: 0.108, up: 0.46 },
  flat: { base: 0.775, rin: 0.112, rz: 0.125, z0: 0.012, up: 0.46 }, cap: { base: 0.775, rin: 0.112, rz: 0.114, up: 0.44 },
  beret: { base: 0.8, rin: 0.126, rz: 0.126, z0: -0.005, up: 0.62, tilt: [0, 0, -0.18] },
  tophat: { base: 0.79, rin: 0.1, rz: 0.106, up: 0.46 }, toque: { base: 0.79, rin: 0.1, rz: 0.1, up: 0.5 },
  bowler: { base: 0.775, rin: 0.1106, rz: 0.115, z0: -0.006, up: 0.42 }, hardhat: { base: 0.775, rin: 0.1106, rz: 0.115, z0: -0.006, up: 0.46 },
  helmet: { base: 0.745, rin: 0.116, rz: 0.12, z0: -0.006, up: 0.36 }, beanie: { base: 0.745, rin: 0.116, rz: 0.12, z0: -0.006, up: 0.34 },
  pillbox: { base: 0.803, rin: 0.072, rz: 0.072, z0: 0.02, up: 0.86, perch: true, tilt: [0, 0, -0.2] },
  patrol: { base: 0.775, rin: 0.113, rz: 0.118, up: 0.4, tallMax: 1.25 }, garrison: { base: 0.79, rin: 0.112, rz: 0.12, up: 0.66, fixed: true, tilt: [0, 0, -0.14] },
  // CozyHearth's (src/art/gear.js): a wizard's hat, a nasal helm, a kettle hat, a feathered cap, a circlet, a crown, a mail coif
  wizard: { base: 0.78, rin: 0.112, rz: 0.118, up: 0.42, tilt: [-0.05, 0, 0] }, nasal: { base: 0.745, rin: 0.116, rz: 0.12, z0: -0.006, up: 0.36 },
  kettle: { base: 0.745, rin: 0.116, rz: 0.12, z0: -0.006, up: 0.4 }, feathercap: { base: 0.775, rin: 0.112, rz: 0.122, z0: 0.004, up: 0.45, tilt: [0.04, 0, -0.08] },
  dwarfhelm: { base: 0.745, rin: 0.116, rz: 0.12, z0: -0.006, up: 0.38 },
  circlet: { base: 0.78, rin: 0.113, rz: 0.12, up: 0.34 }, crown: { base: 0.78, rin: 0.113, rz: 0.12, up: 0.42 }, coif: { wrap: true },
  headscarf: { wrap: true }, hood: { wrap: true }, wimple: { wrap: true }, bandana: { wrap: true }, turban: { wrap: true },
};
export const HATS = Object.keys(FIT);

// the hat itself, built standing in the old measure
function shape(k, h, hc, band) {
  const o = (rx = 0, rz = 0, f = 2) => ({ f }); // (a lathe's own tilt would turn it about the ground, not the band: hats tilt in FIT)
  if (h === 'fedora' || h === 'panama' || h === 'trilby') { // a tapered crown, dented down the middle and pinched at the front, a ribbon band, a brim snapped down in front and up behind
    const c = hc || (h === 'panama' ? '#e8d9a8' : h === 'trilby' ? '#5a5048' : '#8a6a44'), bd = band || (h === 'panama' ? '#3a2418' : tint(c, 0.6));
    const R1 = h === 'fedora' ? 0.172 : h === 'trilby' ? 0.152 : 0.196, top = h === 'trilby' ? 0.872 : h === 'panama' ? 0.884 : 0.893;
    const pinch = h === 'trilby' ? 0.2 : h === 'panama' ? 0.12 : 0.16, dent = h === 'trilby' ? 0.018 : 0.022;
    // the brim: down at the front, up at the back (a trilby's turned up hard), rolled a little at the sides
    const snap = { fedora: [0.026, 0.016, 0.008], panama: [0.02, 0.012, 0.006], trilby: [0.022, 0.03, 0.006] }[h];
    k.lathe(brimProf(0.105, R1, 0.777, 0.0065), c, 0, 0, 0, { f: 2.4, sz: 1.08, warp: brimWarp(0.105, R1, (t, th) => { const cf = Math.cos(th), sn = Math.sin(th); return -snap[0] * Math.pow(t, 1.6) * Math.pow(Math.max(0, cf), 1.4) + snap[1] * t * t * Math.pow(Math.max(0, -cf), 1.2) + snap[2] * t * t * sn * sn; }) });
    // the crown: narrower towards the front (a teardrop seen from above), its top creased front to back, pinched either side of the front
    const crown = (x, y, z) => {
      const hgt = ss(0.79, top, y), f = Math.max(0, z / 0.11), sideP = Math.exp(-sq((Math.abs(x) - 0.07) / 0.035));
      x *= 1 - 0.1 * f * f * hgt - pinch * f * sideP * ss(0.83, top, y);
      if (y > top - 0.03) y -= dent * Math.exp(-sq(x / 0.032)) * ss(top - 0.03, top, y) * (1 - 0.6 * Math.pow(Math.abs(z) / 0.11, 4));
      return [x, y, z];
    };
    k.lathe([[0.111, 0.775], [0.109, 0.82], [0.104, 0.858], [0.094, top - 0.008], [0.07, top], [0.035, top + 0.002], [0.001, top + 0.002]], c, 0, 0, 0, { f: 2.2, sz: 1.12, warp: crown, phi0: Math.PI / 2 }); // (its seam down the side, not along the crease)
    k.lathe([[0.1135, 0.781], [0.1115, 0.813]], bd, 0, 0, 0, { f: 2.2, sz: 1.12, warp: crown, phi0: Math.PI / 2 });
    if (h !== 'panama') k.sphere(0.012, tint(bd, 0.9), -0.105, 0.797, -0.02, 0.5, 1.2, 1.4, 0.6); // the bow at the left side of the band
  } else if (h === 'boater') { // a canotier: a stiff flat-topped straw crown, a flat brim, a striped ribbon
    const c = hc || '#e8d08a', bd = band || '#2a3a5a';
    k.lathe([[0.001, 0.786], [0.12, 0.786], [0.19, 0.784], [0.192, 0.776], [0.12, 0.778], [0.001, 0.778]], c, 0, 0, 0, { f: 2.2, sz: 1.07 });
    k.lathe([[0.112, 0.78], [0.112, 0.85], [0.108, 0.856], [0.001, 0.856]], c, 0, 0, 0, { f: 2, sz: 1.07 });
    k.lathe([[0.1135, 0.786], [0.1135, 0.818]], bd, 0, 0, 0, { f: 2, sz: 1.07 });
    k.lathe([[0.1137, 0.797], [0.1137, 0.806]], '#f2ead8', 0, 0, 0, { f: 2, sz: 1.07 });
  } else if (h === 'yarey') { // the guajiro's palm-leaf hat: a broad, flat, slightly upturned brim, a round crown
    const c = hc || '#d9c07a';
    k.lathe([[0.001, 0.788], [0.12, 0.788], [0.27, 0.784], [0.3, 0.792], [0.302, 0.784], [0.27, 0.776], [0.12, 0.78], [0.001, 0.78]], c, 0, 0, 0, o(-0.04, 0, 2.4));
    k.lathe([[0.115, 0.782], [0.115, 0.84], [0.1, 0.872], [0.05, 0.884], [0.001, 0.886]], c, 0, 0, 0, o(-0.04));
    k.lathe([[0.117, 0.786], [0.116, 0.8]], band || tint(c, 0.7), 0, 0, 0, o(-0.04));
  } else if (h === 'bucket') { // a sailor's white 'dixie cup': a round crown, the brim turned up all round
    const c = hc || '#f4f2ec';
    k.lathe([[0.112, 0.775], [0.113, 0.83], [0.1, 0.862], [0.06, 0.875], [0.001, 0.878]], c, 0, 0, 0, { f: 2, sz: 1.04 });
    k.lathe([[0.112, 0.772], [0.13, 0.782], [0.142, 0.806], [0.146, 0.83], [0.14, 0.836], [0.131, 0.81], [0.116, 0.79]], tint(c, 0.97), 0, 0, 0, { f: 2.2, sz: 1.04 });
  } else if (h === 'pith') { // a sun helmet: a tall dome, a brim sloping down all round (longer front and back), a band and a vent knob
    const c = hc || '#e8dcb8';
    k.lathe([[0.115, 0.78], [0.117, 0.83], [0.105, 0.875], [0.075, 0.905], [0.035, 0.918], [0.001, 0.92]], c, 0, 0, 0, { f: 2, sz: 1.1 });
    k.lathe(brimProf(0.11, 0.19, 0.778, 0.006, 5), c, 0, 0, 0, { f: 2.2, sz: 1.12, warp: brimWarp(0.11, 0.19, (t, th) => -0.032 * t * (1 + 0.3 * sq(Math.cos(th)))) });
    k.lathe([[0.1175, 0.781], [0.1165, 0.8]], band || tint(c, 0.78), 0, 0, 0, { f: 2, sz: 1.1 });
    k.sphere(0.012, tint(c, 0.85), 0, 0.92, 0, 1, 0.6, 1, 0.6);
  } else if (h === 'sunhat' || h === 'straw' || h === 'beekeeper') { // a wide drooping brim, a shallow crown, a band
    const c = hc && h !== 'straw' ? hc : h === 'straw' ? '#e0c878' : '#f1dcae', B = h === 'sunhat' ? 0.9 : 0.8, bd = h === 'straw' ? (hc || '#a83a2a') : (band || '#c8323a');
    k.lathe([[0.001, 0.787], [0.12, 0.792], [0.24 * B, 0.777], [0.31 * B, 0.752], [0.315 * B, 0.744], [0.24 * B, 0.767], [0.12, 0.78], [0.001, 0.777]], c, 0, 0, 0, o(-0.14, 0.06, 2.4));
    k.lathe([[0.115, 0.782], [0.112, 0.852], [0.08, 0.882], [0.001, 0.887]], c, 0, 0, 0, o(-0.14, 0.06));
    k.lathe([[0.118, 0.787], [0.116, 0.817]], bd, 0, 0, 0, o(-0.14, 0.06));
  } else if (h === 'pillbox') { const c = hc || '#c8323a'; k.cyl(0.07, 0.075, 0.055, c, 0, 0.83, 0.02, 0, 0, 0, 1.4); k.lathe([[0.0755, 0.806], [0.0755, 0.814]], tint(c, 0.8), 0, 0, 0.02, { f: 1.4 }); }
  else if (h === 'peaked' || h === 'railway' || h === 'postcap') { // a uniform cap: a crown wider at the top, a band, a shiny peak
    const c = hc || (h === 'peaked' ? '#3f5a7a' : '#2a3a5a');
    k.lathe([[0.108, 0.782], [0.112, 0.82], [0.135, 0.86], [0.12, 0.878], [0.001, 0.882]], c, 0, 0, 0, o(-0.06));
    k.lathe([[0.11, 0.784], [0.113, 0.812]], tint(c, 0.6), 0, 0, 0, o(-0.06));
    k.sphere(0.07, '#2a2018', 0, 0.785, 0.094, 1.3, 0.13, 0.62, 0.8); k.sphere(0.012, '#e0b048', 0, 0.825, 0.123, 1, 1.3, 0.45, 0.45);
  } else if (h === 'flat') { // a flat cap: a soft crown sloping forward over a short stiff peak, snapped down onto it, a button on top
    const c = hc || '#5a4a3a';
    const fl = (x, y, z) => { const f = Math.max(0, z / 0.12), up = ss(0.79, 0.86, y); return [x * (1 + 0.04 * up), y - 0.03 * f * f * up + 0.006 * up * (1 - f), z + 0.05 * f * f * up - 0.012 * up * Math.max(0, -z / 0.12)]; };
    k.lathe([[0.111, 0.775], [0.118, 0.8], [0.122, 0.83], [0.11, 0.85], [0.07, 0.862], [0.001, 0.866]], c, 0, 0, 0, { f: 2.2, sz: 1.08, warp: fl });
    bill(k, tint(c, 0.92), tint(c, 0.6), { y: 0.779, a: 0.85, L: 0.055, droop: 0.008, curl: 0.006 });
    k.sphere(0.011, tint(c, 0.85), 0, 0.862, 0.012, 1, 0.5, 1, 0.5);
  } else if (h === 'cap') { // a ball cap: a soft round crown in six panels with a button on top, a long curved peak
    const c = hc || '#3a5a8a';
    k.lathe([[0.112, 0.775], [0.114, 0.81], [0.107, 0.848], [0.088, 0.876], [0.052, 0.893], [0.001, 0.898]], c, 0, 0, 0, { f: 2, sz: 1.05 });
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; k.sphere(0.0045, tint(c, 0.75), Math.sin(a) * 0.1, 0.845, Math.cos(a) * 0.105, 1, 1, 0.5, 0.4); } // the panels' eyelets
    bill(k, c, tint(c, 0.55), { y: 0.779, a: 0.95, L: 0.085, droop: 0.014, curl: 0.022 });
    k.sphere(0.011, tint(c, 0.9), 0, 0.898, 0, 1, 0.55, 1, 0.6);
  } else if (h === 'patrol') { // the Sierra's patrol cap (and the army's): a stiff crown, flat on top and higher at the front, a short peak turned down
    const c = hc || '#56603a';
    const pw = (x, y, z) => { const up = ss(0.8, 0.885, y); return [x, y + 0.016 * (z / 0.12) * up, z]; };
    k.lathe([[0.112, 0.775], [0.114, 0.82], [0.116, 0.86], [0.115, 0.872], [0.1, 0.877], [0.001, 0.877]], c, 0, 0, 0, { f: 2.2, sz: 1.06, warp: pw });
    k.lathe([[0.1155, 0.782], [0.1175, 0.786], [0.1175, 0.812], [0.1155, 0.815]], tint(c, 0.9), 0, 0, 0, { f: 2.2, sz: 1.06, phi0: Math.PI * 0.32, phiLen: Math.PI * 1.36 }); // the folded ear flaps
    bill(k, c, tint(c, 0.7), { y: 0.779, rz: 0.12, a: 0.92, L: 0.062, droop: 0.022, curl: 0.016 });
    k.lathe([[0.1155, 0.8555], [0.1175, 0.8595], [0.1155, 0.8635]], tint(c, 0.85), 0, 0, 0, { f: 2.2, sz: 1.06, warp: pw }); // the seam round the top
  } else if (h === 'garrison') { // a side cap, folded flat: a boat of cloth along the head, its fold standing up the middle, worn tipped to the right
    const c = hc || '#a8946a', secs = [], N = k.st.smooth ? 12 : 6;
    for (let i = 0; i <= N; i++) { const t = -1 + 2 * i / N, z = t * 0.13, w = 0.1 * Math.sqrt(Math.max(0.03, 1 - Math.pow(Math.abs(t), 4))), hh = 0.07 + 0.012 * t * t, b = 0.79 - 0.006 * t * t;
      secs.push({ z, pts: [[-w, b], [w, b], [w * 0.86, b + hh * 0.5], [w * 0.36, b + hh * 0.9], [w * 0.07, b + hh], [-w * 0.07, b + hh], [-w * 0.36, b + hh * 0.9], [-w * 0.86, b + hh * 0.5]] }); }
    const b0 = 0.79 - 0.006, ce = (x, y) => (y < b0 + 0.04 ? tint(c, 0.9) : c); // the curtain turned up round it, a shade darker where it doubles
    k.loft(secs, ce);
    k.sphere(0.007, '#e0b048', 0.096, 0.815, 0.07, 0.4, 1, 1, 0.5); // the badge
  } else if (h === 'beret') k.sphere(0.12, hc || '#2a2a3a', 0.0, 0.8, -0.005, 1.05, 0.35, 1.05, 1.1);
  else if (h === 'wizard') { // a tall soft cone, the tip flopped over, a broad brim, a band
    const c = hc || '#3a3a7a', bd = band || '#d8a830';
    k.lathe([[0.001, 0.786], [0.12, 0.786], [0.21, 0.79], [0.25, 0.8], [0.252, 0.792], [0.21, 0.782], [0.12, 0.778], [0.001, 0.778]], c, 0, 0, 0, o());
    k.lathe([[0.112, 0.78], [0.095, 0.86], [0.07, 0.95], [0.045, 1.03], [0.02, 1.09], [0.001, 1.11]], c, 0, 0, 0, o());
    k.limb([0, 1.1, 0], [0.04, 1.14, -0.05], 0.018, 0.006, c, 0.8); k.sphere(0.012, bd, 0.045, 1.14, -0.055, 1, 1, 1, 0.5);
    k.lathe([[0.1135, 0.786], [0.108, 0.82]], bd, 0, 0, 0, o());
    for (let i = 0; i < 5; i++) { const a = i * 1.3, y = 0.86 + i * 0.045, r = 0.1 - i * 0.012; k.sphere(0.008, bd, Math.sin(a) * r, y, Math.cos(a) * r, 1, 1, 0.5, 0.5); } // stars
  } else if (h === 'nasal' || h === 'kettle') { // a conical steel cap with a nose guard, or a round one with a wide brim
    const c = hc || '#a8acb0';
    if (h === 'nasal') { k.lathe([[0.118, 0.745], [0.116, 0.8], [0.09, 0.86], [0.04, 0.9], [0.001, 0.915]], c, 0, 0, -0.006, o()); k.box(0.018, 0.075, 0.012, c, 0, 0.72, 0.112); }
    else { k.sphere(0.118, c, 0, 0.745, -0.006, 1, 0.88, 1.04, 1.2); k.lathe([[0.001, 0.755], [0.14, 0.75], [0.165, 0.735], [0.167, 0.727], [0.14, 0.742], [0.001, 0.747]], c, 0, 0, -0.006, { ...o(), sz: 1.04 }); }
    k.lathe([[0.1195, 0.745], [0.119, 0.765]], band || tint(c, 0.8), 0, 0, -0.006, { ...o(), sz: 1.04 });
    if (h === 'nasal') k.lathe([[0.006, 0.88], [0.005, 0.91], [0.002, 0.925]], tint(c, 0.85), 0, 0, -0.006, o()); // a knop at the point
  } else if (h === 'dwarfhelm') { // a dwarf's helm: a round steel cap, banded and ridged in brass, a nasal and cheek plates
    const c = hc || '#8f949a', bd = band || '#b88a3a';
    k.sphere(0.121, c, 0, 0.745, -0.006, 1, 0.95, 1.04, 1.2);
    k.lathe([[0.1225, 0.738], [0.1245, 0.757], [0.1225, 0.776]], bd, 0, 0, -0.006, { ...o(), sz: 1.04 });
    k.torus(0.119, 0.008, bd, 0, 0.75, -0.006, 0, Math.PI / 2, 0, Math.PI, 1);
    k.box(0.022, 0.09, 0.012, bd, 0, 0.712, 0.117);
    for (const s of [-1, 1]) { k.rbox(0.012, 0.09, 0.062, 0.004, c, s * 0.113, 0.702, 0.034, 0, 0, -s * 0.08); k.rbox(0.014, 0.014, 0.066, 0.004, bd, s * 0.114, 0.658, 0.034); }
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; k.sphere(0.008, tint(bd, 1.2), Math.sin(a) * 0.126, 0.757, -0.006 + Math.cos(a) * 0.131, 1, 1, 1, 0.5); }
    k.lathe([[0.012, 0.862], [0.009, 0.885], [0.002, 0.9]], bd, 0, 0, -0.006, o());
  } else if (h === 'feathercap') { // a hunter's cap: a crown peaked at the front, the brim turned up behind, a long feather
    const c = hc || '#3f6a30', ft = band || '#c83a2a';
    k.sphere(0.114, c, 0, 0.775, 0.0, 1, 0.55, 1.12, 1.2); k.sphere(0.09, tint(c, 0.85), 0, 0.79, -0.03, 1.3, 0.3, 1.2, 1, 0.3, 0, 0);
    k.limb([0, 0.79, 0.12], [0, 0.8, 0.16], 0.03, 0.002, c, 0.8, 0.3);
    k.sphere(0.012, ft, 0.08, 0.86, -0.06, 0.5, 6, 1.4, 0.8, -0.9, 0, -0.5);
  } else if (h === 'circlet' || h === 'crown') { // a band of gold; a crown has points, both a gem at the brow
    const c = hc || '#d8a830', gem = band && band !== c ? band : '#c8202a';
    k.lathe([[0.113, 0.778], [0.114, 0.79], [0.113, 0.8]], c, 0, 0, 0, o());
    if (h === 'crown') { k.lathe([[0.112, 0.796], [0.113, 0.83]], c, 0, 0, 0, o()); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.limb([Math.sin(a) * 0.113, 0.825, Math.cos(a) * 0.113], [Math.sin(a) * 0.116, 0.87, Math.cos(a) * 0.116], 0.012, 0.003, c, 0.6); k.sphere(0.006, c, Math.sin(a) * 0.116, 0.872, Math.cos(a) * 0.116, 1, 1, 1, 0.5); } }
    k.sphere(0.012, gem, 0, 0.8, 0.118, 1, 1.2, 0.6, 0.6);
  }
  else if (h === 'toque') { // a chef's whites: a stiff band, a tall pleated crown puffing out over it at the top
    const c = hc || '#f4f2ec';
    k.lathe([[0.1, 0.79], [0.1, 0.845]], c, 0, 0, 0, o());
    k.lathe([[0.099, 0.845], [0.106, 0.9], [0.126, 0.95], [0.132, 0.985], [0.11, 1.015], [0.05, 1.025], [0.001, 1.022]], tint(c, 0.98), 0, 0, 0, { f: 2.6, wave: (th, y) => 1 + 0.06 * ss(0.85, 0.96, y) * Math.cos(th * 14) });
  } else if (h === 'tophat') { const c = hc || '#2a2018'; k.lathe([[0.1, 0.79], [0.098, 0.99], [0.001, 0.995]], c, 0, 0, 0, o()); { k.lathe([[0.001, 0.785], [0.165, 0.785], [0.165, 0.797], [0.001, 0.797]], c, 0, 0, 0, o()); k.lathe([[0.1005, 0.797], [0.0995, 0.83]], band || '#5a2a2a', 0, 0, 0, o()); } }
  else { // helmets, beanies, bowlers, hard hats: a dome, with a brim where they have one
    const c = hc || (h === 'hardhat' ? '#e8c020' : h === 'beanie' ? '#c84a3a' : h === 'helmet' ? '#3aa8a0' : h === 'bowler' ? '#2a2018' : '#6a4a2a');
    k.sphere(0.116, c, 0, 0.745, -0.006, 1, h === 'beanie' ? 1.0 : 0.86, 1.04, 1.2);
    if (h === 'bowler') k.lathe(brimProf(0.1, 0.158, 0.779, 0.007, 5), c, 0, 0, -0.006, { f: 2.2, sz: 1.06, warp: brimWarp(0.1, 0.158, (t, th) => { const sn = Math.sin(th), cf = Math.cos(th); return t * t * (0.012 * sn * sn - 0.006 * Math.max(0, cf)) + 0.004 * Math.pow(t, 4); }) });
    if (h === 'hardhat') k.lathe([[0.001, 0.775], [0.16, 0.775], [0.165, 0.787], [0.001, 0.787]], c, 0, 0, -0.006, { ...o(), sz: 1.04 });
    if (h === 'bowler') k.lathe([[0.1115, 0.787], [0.109, 0.805]], band || tint(c, 1.6), 0, 0, -0.006, { ...o(), sz: 1.04 });
    if (h === 'beanie') k.sphere(0.03, tint(c, 1.2), 0, 0.86, -0.006, 1, 1, 1, 0.5);
  }
}
// a wrap round the whole head, built round a unit cranium (centre at the origin, radius 1): the face left open
function wrap(k, h, hc, HL) {
  const c = hc || (h === 'coif' ? '#a8acb0' : h === 'wimple' ? '#f0ece0' : h === 'hood' ? '#3a4a8a' : h === 'turban' ? '#2f6f74' : '#c86a2a'), seg = k.st.smooth ? 1 : 0.6;
  const piece = (col, ph0, phL, th0, thL) => k.add(new THREE.SphereGeometry(1, Math.max(8, Math.round(32 * seg * phL / 6.28)), Math.max(4, Math.round(18 * seg * thL / 3.14)), ph0, phL, th0, thL), col, 0, 0, 0, 0, 0, 0, 1.02, 1.02, 1.02);
  const OPEN = h === 'bandana' ? 1.15 : 0.95; // how far round the face stays open, each way from the front
  // HL: the hairline, as an angle down from the top; the cloth comes down the back and sides to `deep`
  const deep = h === 'bandana' ? 2.2 : h === 'turban' ? 2.45 : h === 'wimple' || h === 'hood' || h === 'coif' ? 3.0 : 2.75;
  piece(c, 0, Math.PI * 2, 0, HL);                                                                     // over the crown to the hairline
  piece(c, Math.PI / 2 + OPEN, Math.PI * 2 - 2 * OPEN, HL - 0.02, deep - HL);                           // down the back and the sides
  if (h === 'turban') { for (let i = 0; i < 3; i++) k.torus(0.92 - i * 0.07, 0.15, c === hc ? c : tint(c, 1 - i * 0.07), 0, 0.3 + i * 0.2, -0.06, Math.PI / 2 - 0.3, 0, (i - 1) * 0.3, Math.PI * 2, 0.8); k.sphere(0.2, tint(c, 1.15), 0, 0.45, 0.92, 1, 1, 0.7, 0.6); return; }
  if (h === 'bandana') { k.sphere(0.3, tint(c, 0.9), 0, -0.45, -1.02, 1, 1.3, 0.7, 0.5); return; }      // a knot at the nape
  k.sphere(0.55, c, 0, -0.85, -0.62, 1.2, 1.0, 0.7, 0.9);                                              // gathered at the nape
  if (h === 'headscarf') { // tied at the front, above the brow: a knot with its two ends standing out like ears, the cloth's rolled edge along the face
    const OP = 0.95, R = Math.sin(HL) * 1.03, Y = Math.cos(HL) * 1.03; k.torus(R, 0.07, tint(c, 0.94), 0, Y, 0, Math.PI / 2, 0, Math.PI / 2 - OP, 2 * OP, 0.8);
    k.sphere(0.2, tint(c, 0.92), 0, 0.8, 0.6, 1.3, 1, 0.9, 0.7);
    for (const s of [-1, 1]) k.sphere(0.28, c, s * 0.27, 0.92, 0.48, 1.35, 0.55, 0.8, 0.7, 0.35, 0, s * 0.6);
  }
}
// the head's section (skin and hair) at height y: half-width, front, back; and its top, from the meshes of g
function measure(g) {
  const pts = [], inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  g.updateMatrixWorld(true);
  g.traverse((o) => { if (!o.isMesh || (o.name !== 'face' && o.name !== 'hair')) return; m.multiplyMatrices(inv, o.matrixWorld); const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m); pts.push(v.x, v.y, v.z, o.name === 'face' ? 1 : 0); } });
  let top = -9, skinTop = -9; for (let i = 0; i < pts.length; i += 4) { top = Math.max(top, pts[i + 1]); if (pts[i + 3]) skinTop = Math.max(skinTop, pts[i + 1]); }
  const at = (y, band = 0.007, skin = false) => { let hx = 0, f = -9, b = 9; for (let i = 0; i < pts.length; i += 4) if (Math.abs(pts[i + 1] - y) < band && (!skin || pts[i + 3])) { hx = Math.max(hx, Math.abs(pts[i])); f = Math.max(f, pts[i + 2]); b = Math.min(b, pts[i + 2]); } return hx ? { hx, f, b } : null; };
  const above = (y) => { const out = []; for (let i = 0; i < pts.length; i += 12) if (pts[i + 1] > y) out.push(pts[i], pts[i + 1], pts[i + 2]); return out; };
  return { top, skinTop, at, above };
}

export function addHat(g, spec, st) {
  const kind = spec.hat; if (!kind || kind === 'none' || !FIT[kind]) return null;
  const F = FIT[kind], rig = g.userData.face, eyeY = spec.eyeY ?? (rig && rig.eyes && rig.eyes[0] ? rig.eyes[0].position.y : 0.107), M = measure(g);
  const k = new Kit(st), out = new Kit(st), push = (x, y, z, nx, ny, nz, i) => { out.pos.push(x, y, z); out.nrm.push(nx, ny, nz); out.col.push(k.col[i], k.col[i + 1], k.col[i + 2]); };
  const n = new THREE.Vector3(), e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3();
  if (F.wrap) {
    // a sphere from the top of the head to the nape, open at the face from the hairline down, then shrink-wrapped
    const s = M.at(eyeY + 0.35 * (M.skinTop - eyeY)) || { hx: 0.08, f: 0.09, b: -0.09 }, rx = s.hx + 0.008, rz = (s.f - s.b) / 2 + 0.006, zc = (s.f + s.b) / 2;
    const ry = (M.top + 0.006 - (eyeY - 0.07)) / 2, yc = M.top + 0.006 - ry * 1.02, HL = Math.acos(Math.max(-0.9, Math.min(0.95, (eyeY + 0.06 - yc) / (ry * 1.02))));
    wrap(k, kind, spec.hatCol, HL);
    // then shrink-wrapped: wherever the head (the back of the skull, the hair) bulges out past the cloth, the cloth is
    // pushed out over it, a few millimetres proud
    const SEC = new Map(), secAt = (y) => { const b = Math.round(y / 0.004); if (!SEC.has(b)) SEC.set(b, M.at(b * 0.004, 0.004)); return SEC.get(b); }, PAD = 0.005;
    for (let i = 0; i < k.pos.length; i += 9) {
      for (let j = i; j < i + 9; j += 3) {
        let x = k.pos[j] * rx, y = yc + k.pos[j + 1] * ry, z = zc + k.pos[j + 2] * rz; const c2 = secAt(y);
        if (c2) { const cz = (c2.f + c2.b) / 2, ax = c2.hx + PAD, az = (c2.f - c2.b) / 2 + PAD, u = x / ax, w = (z - cz) / az, r = Math.hypot(u, w); if (r < 1 && r > 1e-3) { x = u / r * ax; z = cz + w / r * az; } }
        n.set(k.nrm[j] / rx, k.nrm[j + 1] / ry, k.nrm[j + 2] / rz).normalize(); push(x, y, z, n.x, n.y, n.z, j);
      }
    }
  } else {
    shape(k, kind, spec.hatCol, spec.bandCol);
    // where the band rides, and the head's section there (a perched pillbox goes on the hair at the back of the crown)
    const yb = eyeY + F.up * (M.skinTop - eyeY), s = M.at(yb) || M.at(yb, 0.02) || { hx: 0.08, f: 0.09, b: -0.08 }, gap = 0.004;
    // centred on the skull (not on the hair, which may hang longer behind), opened to take the hair too
    const sk = M.at(yb, 0.007, true) || s, zc = F.perch ? s.b + (s.f - s.b) * 0.38 : (sk.f + sk.b) / 2;
    let sx = (s.hx + gap) / F.rin, sz = (Math.max(s.f - zc, zc - s.b) + gap) / F.rz;
    if (F.perch) sx = sz = 0.9 * Math.min(sx, sz);
    // big enough that nothing of the head (its hair, a bun) comes through the crown: the crown's own profile (how far
    // out it is at each height, in units of its opening) against every point of the head above the band
    const z0 = F.z0 || 0, BIN = 0.004, prof = [];
    let topOld = -9; for (let i = 1; i < k.pos.length; i += 3) topOld = Math.max(topOld, k.pos[i]);
    for (let i = 0; i < k.pos.length; i += 3) { const y = k.pos[i + 1]; if (y < F.base + 0.006) continue; const b = Math.floor((y - F.base) / BIN); prof[b] = Math.max(prof[b] || 0, Math.hypot(k.pos[i] / F.rin, (k.pos[i + 2] - z0) / F.rz)); }
    for (let b = prof.length - 2; b >= 0; b--) if (!prof[b]) prof[b] = prof[b + 1];
    let sy = (sx + sz) / 2;
    if (!F.perch && !F.fixed) {
      // (a point above the crown's top wants it taller; one outside its sides, wider — each within reason)
      const H = M.above(yb + 0.012), sy0 = sy, sx0 = sx, TM = F.tallMax || 2; // (a stiff crown grows only so far for big hair)
      const worst = () => { let tall = false, wide = false; for (let i = 0; i < H.length; i += 3) { const b = Math.floor((H[i + 1] - yb) / sy / BIN); if (b >= prof.length) { tall = true; continue; } const r = Math.hypot(H[i] / (sx * F.rin), (H[i + 2] - zc) / (sz * F.rz)); if (r > (prof[b] || 0) * 0.97) wide = true; } return [tall, wide]; };
      for (let it = 0; it < 30; it++) { const [tall, wide] = worst(); if (!tall && !wide) break; if (tall && sy < sy0 * TM) sy *= 1.04; if (wide && sx < sx0 * 1.2) { sx *= 1.015; sz *= 1.015; } if ((!tall || sy >= sy0 * TM) && (!wide || sx >= sx0 * 1.2)) break; }
    }
    q.setFromEuler(e.set(...(F.tilt || [0, 0, 0])));
    const cut = F.base - (F.perch ? 0.03 : 0.006);
    for (let i = 0; i < k.pos.length; i += 9) {
      if (k.pos[i + 1] < cut && k.pos[i + 4] < cut && k.pos[i + 7] < cut && Math.hypot((k.pos[i] + k.pos[i + 3] + k.pos[i + 6]) / 3 / F.rin, ((k.pos[i + 2] + k.pos[i + 5] + k.pos[i + 8]) / 3 - (F.z0 || 0)) / F.rz) < 1.08) continue; // inside the head (a drooping brim is not)
      for (let j = 0; j < 9; j += 3) {
        p.set(k.pos[i + j] * sx, (k.pos[i + j + 1] - F.base) * sy, (k.pos[i + j + 2] - z0) * sz).applyQuaternion(q);
        n.set(k.nrm[i + j] / sx, k.nrm[i + j + 1] / sy, k.nrm[i + j + 2] / sz).normalize().applyQuaternion(q);
        push(p.x, p.y + yb, p.z + zc, n.x, n.y, n.z, i + j);
      }
    }
  }
  const mesh = out.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); mesh.name = 'hat'; mesh.castShadow = true;
  g.add(mesh); return mesh;
}
