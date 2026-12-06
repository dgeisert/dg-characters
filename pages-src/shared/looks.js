// Art styles: full-colour screen-space looks laid over the 3D render (post-process only — any HTML over the canvas is
// never touched). One render target with a depth texture, one full-screen pass per frame; with the look set to 'none'
// the scene is drawn straight to the screen, at no cost. From The Night is Dark (its src/game/looks.js), where
// Hand-Tinted Engraving is the game's look; here for the example pages (pages-src/styles.html shows them all).
//
//   const looks = new Looks(renderer);   looks.setSize();   looks.render(scene, camera, dt)   looks.set('figurine')
//   begin() / viewport(x, y, w, h) / end(camera) for pages drawing several views in one frame
//
// Rules every look keeps:
//   - Stylise AFTER tone mapping and the sRGB transform (display space), so bands, dithers and hatches sit where the
//     eye sees the values — the scene goes to a linear half-float target and this pass does ACES/sRGB itself.
//   - The dark stays dark. Paper and light marks only show where the scene is lit (every look hands the murk back
//     untouched); dark marks (ink) vanish into black on their own.
//   - Outlines come from the depth buffer (inverse depth is affine across a plane, so its Laplacian fires on
//     silhouettes and creases but not on the ground running away from you), helped by a colour Sobel; their width
//     follows the screen height, not the pixel count.
//   - Screen-space patterns (dithers, hatching, paper) are slid with the camera's turn so they don't swim over the
//     world when you look around. Paper grain and ink texture are fixed to the page the same way.
import * as THREE from '../../src/three.js';

// Round three: variations on the two the team liked from round two — Hand-Tinted Engraving and Railway Poster — five
// from the engraver's bench (steel plate in period tints, scratchboard, aquatint, stipple) and the poster shop (palette
// litho, silkscreen, Art Deco airbrush), and two that cross them (a guidebook cover, a chromolithograph). The two
// originals stay in the list to compare against. Hand-Tinted Engraving (round two) is the game's look: the default in
// Settings, first after None. Every one is in full colour.
export const LOOKS = [
  ['none', 'None (as modelled)'],
  ['tinted', 'Hand-Tinted Engraving'],
  ['steel', 'Steel Plate, Period Tints'],
  ['scratch', 'Colour Scratchboard'],
  ['aquatint', 'Coloured Aquatint'],
  ['stipple', 'Stipple Engraving'],
  ['palette', 'Poster: Company Palette'],
  ['silkscreen', 'Silkscreen'],
  ['deco', 'Art Deco Airbrush'],
  ['decoposter', 'Art Deco, Posterized'],
  ['guidebook', 'Guidebook Cover'],
  ['chromo', 'Chromolithograph'],
  ['poster', 'Railway Poster (round 2)'],
  ['figurine', 'Painted Figurine'],
];
// what each one is (pages-src/styles.html)
export const LOOK_NOTES = {
  none: 'The models as they are: no screen pass. The cheapest, and the one to compare against.',
  steel: 'A finer steel-plate engraving: thin, close three-way hatching, washed in a colourist\'s period box — ochre, Prussian blue, madder, sap green.',
  scratch: 'White-line work in colour: a black board with the light scratched out of it in each thing\'s own colour. The dark is the board.',
  aquatint: 'An etching with aquatint: rosin-grain tone bitten deeper as it darkens, inked à la poupée in each thing\'s colour on a warm plate tone.',
  stipple: 'A natural-history plate: tone built from engraved dots, not lines, over pale watercolour; a fine keyline.',
  palette: 'The railway poster held to a printer\'s nine inks — cream, orange, rust, two blues, green, gold, plum, night — crayon-dithered between them.',
  silkscreen: 'Three flat inks pulled one over another — colour, shade, shadow — a little out of register, with squeegee streaks.',
  deco: 'A Cassandre-era airbrush poster: smooth sprayed gradients in fine masked steps, hard shapes, shadows going to Deco navy.',
  decoposter: 'The Deco airbrush poster with its gradients cut into six hard bands: navy in the shade, the colour in the middle, cream-gold on the light.',
  guidebook: 'Poster flats for the light, engraved navy hatching for the shade: the cover of a 1930s railway guidebook.',
  chromo: 'Victorian chromolithograph: five crayon-grained colour stones with a brown key stone printed slightly off them.',
  tinted: 'A Victorian guidebook plate, hand-coloured — cross-hatched ink over watercolour washes, cream paper in the light.',
  figurine: 'Hand-painted collectible figurines: soft painterly shading smoothed into brush strokes, a warm glaze, a fine sepia keyline, canvas tooth in the light.',
  poster: 'Round two\'s pick: lithographed flat colour stepped in bands, crayon stipple in the blends, no lines.',
};
const ID = Object.fromEntries(LOOKS.map(([k], i) => [k, i]));

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = `
varying vec2 vUv;
uniform sampler2D tScene; uniform sampler2D tDepth;
uniform vec2 uRes; uniform float uTime; uniform float uNear; uniform float uFar; uniform float uSkyZ; uniform float uScale; uniform vec2 uOff;
#define PX (1.0 / uRes)
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// the scene as the eye sees it: tone-mapped (the train's ACES grade, when it's on) and in sRGB
vec3 disp(vec2 uv) {
  vec3 c = texture2D(tScene, uv).rgb;
#ifdef TONE_MAPPING
  c = toneMapping(c);
#endif
  return clamp(linearToOutputTexel(vec4(c, 1.0)).rgb, 0.0, 1.0);
}
// (where nothing was drawn the depth is the far plane's. A game that brings its far plane in to its render distance —
// src/game/view.js — sets looks.skyFar to where the plane used to be: uSkyZ is 1 / that, so an outline against the
// empty dark is the same line at any render distance. Without it: 1 / the camera's far, as ever)
float invZ(vec2 uv) { float d = texture2D(tDepth, uv).x; if (d >= 1.0) return uSkyZ; float z = d * 2.0 - 1.0; return (uFar + uNear - z * (uFar - uNear)) / (2.0 * uNear * uFar); }
// depth outline: Laplacian of inverse depth, relative — silhouettes and creases, not planes
float depthEdge(vec2 uv, float w) {
  vec2 o = PX * w; float c = invZ(uv);
  float l = invZ(uv - vec2(o.x, 0.0)), r = invZ(uv + vec2(o.x, 0.0)), d = invZ(uv - vec2(0.0, o.y)), u = invZ(uv + vec2(0.0, o.y));
  float lap = abs(l + r - 2.0 * c) + abs(u + d - 2.0 * c);
  float near = max(max(l, r), max(u, d));
  return smoothstep(0.035, 0.12, lap / max(near, 1e-5));
}
// colour outline: Sobel on display luma (painted detail, faces)
float lumaEdge(vec2 uv, float w) {
  vec2 o = PX * w;
  float tl = luma(disp(uv + o * vec2(-1, 1))), t = luma(disp(uv + o * vec2(0, 1))), tr = luma(disp(uv + o * vec2(1, 1)));
  float l = luma(disp(uv + o * vec2(-1, 0))), r = luma(disp(uv + o * vec2(1, 0)));
  float bl = luma(disp(uv + o * vec2(-1, -1))), b = luma(disp(uv + o * vec2(0, -1))), br = luma(disp(uv + o * vec2(1, -1)));
  float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl), gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
  return length(vec2(gx, gy));
}
float lines(vec2 uv, float w, float lo, float hi, float k) { return max(depthEdge(uv, w), smoothstep(lo, hi, lumaEdge(uv, w * 0.7)) * k); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { return vnoise(p) * 0.5 + vnoise(p * 2.03) * 0.3 + vnoise(p * 4.1) * 0.2; }
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
vec2 stable() { return gl_FragCoord.xy - uOff; }                  // screen position slid with the camera's turn
vec3 sat(vec3 c, float k) { return mix(vec3(luma(c)), c, k); }
vec3 hue(vec3 c) { return clamp(c / max(luma(c), 1e-3), 0.0, 4.0); }   // colour with the brightness taken out
// cel bands (Toon Lantern's): the murk stays as it is, then four anti-aliased steps
float celL(float L) {
  float aa = max(fwidth(L), 0.004) * 1.5;
  float s0 = smoothstep(0.06 - aa, 0.06 + aa, L);
  return L * (1.0 - s0) + 0.10 * s0 + 0.24 * smoothstep(0.16 - aa, 0.16 + aa, L) + 0.30 * smoothstep(0.42 - aa, 0.42 + aa, L) + 0.25 * smoothstep(0.72 - aa, 0.72 + aa, L);
}
// the Hollow is a dark game and print needs paper: lift the lit tones (gamma g < 1), hand the murk back as it is
vec3 bright(vec3 c, float g) { float L = luma(c), m = smoothstep(0.04, 0.08, L); return clamp(mix(c, hue(c) * pow(L, g), m), 0.0, 1.0); }
vec3 cel(vec3 c) { return clamp(hue(c) * celL(luma(c)), 0.0, 1.0); }
// a halftone dot screen: v coverage 0..1, cell in pixels, ang the screen angle; 1 inside the dot
float dots(vec2 p, float ang, float cell, float v) {
  float s = sin(ang), k = cos(ang); vec2 q = mat2(k, -s, s, k) * p / cell;
  float d = length(fract(q) - 0.5), r = sqrt(clamp(v, 0.0, 1.0)) * 0.75, aa = 0.8 / cell;
  return smoothstep(r + aa, r - aa, d);
}
// a line screen: parallel lines across u (pixels), period per, coverage v; 1 on the line
float hatch(float u, float per, float v) { float t = abs(fract(u / per) - 0.5) * 2.0, aa = 1.6 / per; return smoothstep(v + aa, v - aa, t); }
vec3 ink(vec3 c, vec3 k, float e) { return mix(c, min(c, k), e); }   // min: ink never lightens the murk
#define PAPER vec3(0.95, 0.91, 0.82)
// a colourist's box of period watercolours: the nearest one to a colour's hue (ignoring brightness)
const vec3 TINTS[8] = vec3[8](vec3(0.78, 0.60, 0.29), vec3(0.23, 0.35, 0.48), vec3(0.69, 0.31, 0.23), vec3(0.42, 0.54, 0.29),
  vec3(0.48, 0.35, 0.23), vec3(0.78, 0.54, 0.54), vec3(0.48, 0.50, 0.56), vec3(0.85, 0.80, 0.66));
vec3 periodTint(vec3 c) { vec3 a = hue(c), b = TINTS[0]; float bd = 1e9;
  for (int i = 0; i < 8; i++) { vec3 d = a - TINTS[i] / luma(TINTS[i]); float e = dot(d, d); if (e < bd) { bd = e; b = TINTS[i]; } }
  return b / luma(b); }
// a poster printer's inks: cream, orange, rust, deep blue, sky, green, gold, plum, night, stone
const vec3 INKS[10] = vec3[10](vec3(0.94, 0.89, 0.76), vec3(0.88, 0.47, 0.17), vec3(0.66, 0.26, 0.17), vec3(0.12, 0.23, 0.37),
  vec3(0.37, 0.56, 0.69), vec3(0.31, 0.48, 0.29), vec3(0.91, 0.75, 0.28), vec3(0.42, 0.24, 0.35), vec3(0.06, 0.07, 0.11), vec3(0.62, 0.58, 0.52));
vec3 nearestInk(vec3 c) { vec3 b = INKS[0]; float bd = 1e9;
  for (int i = 0; i < 10; i++) { vec3 d = (c - INKS[i]) * vec3(1.0, 1.2, 0.8); float e = dot(d, d); if (e < bd) { bd = e; b = INKS[i]; } }
  return b; }
`;

// one fragment body per look; each sets 'col'. (Everything is full colour; the Gloam stays black under all of them.)
const BODY = {
  // Painted Figurine: the reference line-up's look — little hand-painted figures under a warm lamp. A four-sector
  // Kuwahara filter smooths the shading into flat dabs of paint, the tones are lifted and gently banded (soft cel), the
  // colour is warmed and saturated like enamel, a thin sepia keyline (depth, plus a lighter colour line for painted
  // detail) and a faint canvas tooth in the light.
  figurine: `
    vec3 c0 = disp(vUv); float L0 = luma(c0);
    float r = 1.15 * uScale; vec3 m[4]; float v[4];
    for (int k = 0; k < 4; k++) { m[k] = vec3(0.0); v[k] = 0.0; }
    for (int j = 0; j <= 2; j++) for (int i = 0; i <= 2; i++) {
      vec2 o = vec2(float(i), float(j)) * r * PX;
      vec3 a = disp(vUv + vec2(-o.x, o.y)), b = disp(vUv + o), cc = disp(vUv - o), d = disp(vUv + vec2(o.x, -o.y));
      m[0] += a; v[0] += dot(a, a); m[1] += b; v[1] += dot(b, b); m[2] += cc; v[2] += dot(cc, cc); m[3] += d; v[3] += dot(d, d);
    }
    vec3 k = m[0] / 9.0; float best = 1e9;
    for (int q = 0; q < 4; q++) { vec3 mu = m[q] / 9.0; float s2 = v[q] / 9.0 - dot(mu, mu); if (s2 < best) { best = s2; k = mu; } }
    vec3 c = bright(mix(c0, k, 0.85), 0.8);
    float L = luma(c);
    float aa = max(fwidth(L), 0.004) * 2.0;
    float band = 0.18 + 0.32 * smoothstep(0.22 - aa * 4.0, 0.22 + aa * 4.0, L) + 0.3 * smoothstep(0.5 - aa * 4.0, 0.5 + aa * 4.0, L) + 0.2 * smoothstep(0.78 - aa * 4.0, 0.78 + aa * 4.0, L);
    float Lt = mix(L, band, 0.28);
    c = clamp(hue(c) * Lt, 0.0, 1.0);
    c = sat(c, 1.02);
    c *= mix(vec3(0.97, 0.95, 0.99), vec3(1.04, 1.0, 0.93), smoothstep(0.05, 0.6, Lt));   // cool in the shade, lamp-warm in the light
    c += vec3(0.05, 0.03, 0.0) * smoothstep(0.55, 0.95, Lt);                             // a glaze on the highlights
    vec2 p = stable() / uScale;
    float tooth = fbm(p * vec2(0.35, 0.9)) - 0.5;
    c *= 1.0 + tooth * 0.06 * smoothstep(0.1, 0.5, Lt);
    float de = depthEdge(vUv, 1.0 * uScale), le = smoothstep(0.3, 0.7, lumaEdge(vUv, 0.8 * uScale));
    vec3 inkc = mix(vec3(0.16, 0.1, 0.07), c * 0.45, 0.4);
    c = mix(c, inkc, max(de * 0.7, le * 0.22));
    col = mix(c0, c, smoothstep(0.04, 0.08, L0));`,

  // 1 — Steel Plate, Period Tints: Hand-Tinted Engraving cut finer — thin close hatching in three directions — and
  // the washes held to a period watercolour box instead of the model's own colours.
  steel: `
    vec3 c = disp(vUv); float L0 = luma(c); float L = clamp(pow(L0, 0.4) * 1.4, 0.0, 1.0);
    vec2 p = stable() / uScale; float wob = vnoise(p * 0.07) * 2.0;
    float k = 0.0;
    k = max(k, hatch(p.x * 0.8 + p.y * 0.6 + wob, 3.5, 0.38 - (L - 0.62) * 1.5) * step(L, 0.7));
    k = max(k, hatch(p.x * 0.6 - p.y * 0.8 + wob, 3.5, 0.38 - (L - 0.42) * 1.5) * step(L, 0.48));
    k = max(k, hatch(p.x + wob, 3.0, 0.38 - (L - 0.22) * 1.5) * step(L, 0.26));
    k = max(k, smoothstep(0.075, 0.05, L0));
    k = max(k, lines(vUv, 1.0 * uScale, 0.25, 0.5, 0.7));
    vec3 wash = clamp(periodTint(c) * (0.5 + 0.5 * L), 0.0, 1.0);
    vec3 paper = mix(PAPER, PAPER * wash * 1.3, 0.75) * (0.95 + 0.05 * fbm(p * 0.4));
    paper *= 1.0 - 0.1 * fbm(p * 0.02 + 5.0);
    col = mix(paper, vec3(0.13, 0.09, 0.07), k * 0.8);
    col = mix(c, col, smoothstep(0.04, 0.08, L0));                              // the murk untouched`,

  // 2 — Colour Scratchboard: the engraving turned inside out. A black board, and the light scratched out of it as
  // lines in each thing's own colour, thicker and crossed as it brightens, scraped clean in the highlights.
  scratch: `
    vec3 c0 = disp(vUv); float L0 = luma(c0); float L = luma(bright(c0, 0.55));
    vec2 p = stable() / uScale; float wob = vnoise(p * 0.06) * 3.0;
    float v = smoothstep(0.05, 0.6, L);
    float sc = hatch(p.x + p.y + wob, 4.5, 0.15 + v * 0.8);
    sc = max(sc, hatch(p.x - p.y + wob, 4.5, (v - 0.35) * 1.3));
    sc = max(sc, smoothstep(0.82, 0.9, L));
    vec3 lc = clamp(sat(hue(c0), 1.3) * mix(0.6, 1.0, v), 0.0, 1.0);
    lc = mix(lc, vec3(1.0, 0.97, 0.9), smoothstep(0.7, 1.0, L) * 0.5);
    vec3 c = mix(vec3(0.025, 0.022, 0.03), lc, sc);
    col = mix(c0, c, smoothstep(0.04, 0.08, L0));`,

  // 3 — Coloured Aquatint: an etching's rosin-grain tone, bitten twice (the second deeper, for the shade), inked à la
  // poupée — each area in its own colour — on a warm wiped plate tone, with a fine etched keyline.
  aquatint: `
    vec3 c0 = disp(vUv); float L0 = luma(c0); float L = clamp(pow(L0, 0.5) * 1.2, 0.0, 1.0);
    vec2 p = stable() / uScale;
    float grain = fbm(p * 0.7) * 0.6 + hash(floor(p * 0.8)) * 0.4;
    float d = 1.0 - L;
    float tone = smoothstep(grain - 0.06, grain + 0.06, d * 1.05 - 0.08);
    float bite = smoothstep(0.0, 0.05, d - 0.58 - grain * 0.25);
    vec3 h = sat(hue(c0), 1.1);
    vec3 plate = PAPER * vec3(0.98, 0.95, 0.9) * (0.96 + 0.04 * fbm(p * 0.3));
    vec3 inkA = clamp(h * 0.42, 0.0, 1.0);
    vec3 c = mix(plate * clamp(mix(vec3(1.0), h * 0.6 + 0.45, 0.35), 0.0, 1.0), mix(plate * clamp(h * 0.7 + 0.3, 0.0, 1.0), inkA, 0.55), tone);
    c = mix(c, inkA * 0.5, bite);
    c = mix(c, vec3(0.08, 0.06, 0.05), smoothstep(0.075, 0.05, L0));
    col = ink(c, vec3(0.12, 0.08, 0.06), lines(vUv, 1.0 * uScale, 0.25, 0.5, 0.6));`,

  // 4 — Stipple Engraving: the natural-history plate. Tone from engraved dots — more of them as it darkens — in a
  // mix of sepia and the local colour, over pale watercolour; a fine keyline.
  stipple: `
    vec3 c0 = disp(vUv); float L0 = luma(c0); float L = clamp(pow(L0, 0.45) * 1.25, 0.0, 1.0);
    vec2 p = stable() / uScale; vec2 cp = floor(p / 2.6);
    vec2 f = fract(p / 2.6) - 0.5 + (vec2(hash(cp + 3.0), hash(cp + 7.0)) - 0.5) * 0.3;
    float st = step(hash(cp), pow(1.0 - L, 1.3)) * smoothstep(0.42, 0.24, length(f));
    vec3 h = sat(hue(c0), 1.0);
    vec3 wash = mix(PAPER, PAPER * clamp(h * (0.5 + 0.45 * L), 0.0, 1.0) * 1.2, 0.6);
    vec3 inkc = mix(vec3(0.16, 0.11, 0.08), clamp(h * 0.25, 0.0, 1.0), 0.5);
    vec3 c = mix(wash, inkc, st);
    c = mix(c, vec3(0.08, 0.06, 0.05), smoothstep(0.075, 0.05, L0));
    col = ink(c, inkc * 0.7, lines(vUv, 1.0 * uScale, 0.3, 0.6, 0.5));`,

  // 5 — Poster: Company Palette: Railway Poster held to nine printer's inks; the crayon stipple now dithers between
  // inks rather than between steps of one colour.
  palette: `
    vec3 c0 = disp(vUv); vec3 cb = bright(c0, 0.6);
    vec2 p = stable() / uScale;
    float n = (hash(floor(p * 0.5)) - 0.5) * 0.7 + (bayer4(p * 0.5) - 0.5) * 0.3;
    vec3 c = nearestInk(clamp(sat(cb, 1.3) * 1.1 + n * 0.12, 0.0, 1.0));
    c *= 0.96 + 0.04 * fbm(p * 0.25);
    col = mix(c0, c, smoothstep(0.04, 0.08, luma(c0)));`,

  // 6 — Silkscreen: three flat inks pulled one over another (colour, then shade, then shadow), each screen a hair out
  // of register, with the streaks of the squeegee in the ink.
  silkscreen: `
    vec2 p = stable() / uScale; vec2 m1 = vec2(1.5, -1.0) * uScale * PX, m2 = vec2(-1.2, 1.4) * uScale * PX;
    vec3 c0 = disp(vUv);
    float La = luma(bright(disp(vUv + m1), 0.6)), Lb = luma(bright(c0, 0.6)), Ld = luma(bright(disp(vUv + m2), 0.6));
    vec3 h = clamp(sat(hue(c0), 1.4) * 0.75, 0.0, 1.0);
    vec3 c = PAPER * (0.96 + 0.04 * fbm(p * 0.5));
    c = mix(c, c * clamp(h * 1.3 + 0.1, 0.0, 1.0), smoothstep(0.05, 0.07, La));
    c *= mix(vec3(1.0), clamp(mix(vec3(1.0), h, 0.6) * 0.72, 0.0, 1.0), smoothstep(0.38, 0.34, Lb) * smoothstep(0.05, 0.07, Lb));
    c *= mix(vec3(1.0), vec3(0.32, 0.28, 0.36), smoothstep(0.18, 0.15, Ld) * smoothstep(0.05, 0.07, Ld));
    c *= 0.95 + 0.07 * fbm(vec2(p.x * 0.02, p.y * 0.6));
    col = mix(c0, c, smoothstep(0.04, 0.08, luma(c0)));`,

  // 7 — Art Deco Airbrush: the Cassandre-era poster. Smooth sprayed gradients cut into fine masked steps, a little
  // spray grain in the mid-tones, bold colour, the shadows going to Deco navy.
  deco: `
    vec3 c0 = disp(vUv); float L = clamp(luma(bright(c0, 0.55)) * 1.15, 0.0, 1.0);
    float s = L * L * (3.0 - 2.0 * L);
    vec3 h = sat(hue(c0), 1.6) * vec3(1.06, 1.0, 0.92);
    float spray = (hash(gl_FragCoord.xy * 0.5 / uScale) - 0.5) * 0.07 * (4.0 * s * (1.0 - s));
    float x = (s + spray) * 8.0, fx = fract(x); float q = (floor(x) + smoothstep(0.35, 0.65, fx)) / 8.0;   // masked steps, sprayed edges
    vec3 c = clamp(h * q, 0.0, 1.0);
    c = mix(vec3(0.05, 0.08, 0.2), c, smoothstep(0.05, 0.45, q));                // shadows to Deco navy
    col = mix(c0, c, smoothstep(0.04, 0.08, luma(c0)));`,

  // 7b — Art Deco, Posterized: the airbrush poster's gradients cut into six hard, anti-aliased bands — no spray, no
  // soft mask edges — and each band mapped like a printer's separation: Deco navy in the shade, the thing's own colour
  // bold in the middle, a cream-gold lift on the light.
  decoposter: `
    vec3 c0 = disp(vUv); float L = clamp(luma(bright(c0, 0.55)) * 1.15, 0.0, 1.0);
    float s = L * L * (3.0 - 2.0 * L);
    const float N = 6.0; float x = s * N, w = max(fwidth(x), 1e-3);
    float q = (floor(x) + smoothstep(1.0 - w, 1.0, fract(x))) / N;             // hard steps, edges anti-aliased
    vec3 h = sat(hue(c0), 1.6) * vec3(1.06, 1.0, 0.92);
    vec3 c = clamp(h * (0.15 + 0.95 * q), 0.0, 1.0);
    c = mix(vec3(0.05, 0.08, 0.2), c, smoothstep(0.1, 0.4, q));                  // the shade bands go to Deco navy
    c = mix(c, vec3(1.0, 0.92, 0.72), 0.45 * step(0.8, q));                      // the top band lifts to cream-gold
    col = mix(c0, c, smoothstep(0.04, 0.08, luma(c0)));`,

  // 8 — Guidebook Cover: the two crossed. Poster flats (stepped, no stipple) in the light, engraved navy hatching
  // laid over the shade, a thin navy keyline.
  guidebook: `
    vec3 c0 = disp(vUv); float L = luma(bright(c0, 0.5));
    vec2 p = stable() / uScale;
    float lv = floor(clamp(L * 1.4, 0.0, 0.999) * 5.0 + 0.5) / 5.0;
    vec3 c = clamp(sat(hue(c0), 1.3) * vec3(1.05, 1.0, 0.9) * max(lv, 0.4) * 1.15, 0.0, 1.0);
    float k = hatch(p.x + p.y + vnoise(p * 0.06) * 2.0, 4.5, 0.45 - (L - 0.32) * 1.6) * step(lv, 0.61);
    k = max(k, hatch(p.x - p.y, 4.5, 0.45 - (L - 0.16) * 1.6) * step(lv, 0.41));
    vec3 navy = vec3(0.1, 0.16, 0.32);
    c = mix(c, navy, k * 0.85);
    c = mix(c0, c, smoothstep(0.04, 0.08, luma(c0)));
    col = ink(c, navy * 0.6, lines(vUv, 1.1 * uScale, 0.3, 0.6, 0.6));`,

  // 9 — Chromolithograph: five colour stones with a greasy crayon grain dithering between them, colour rich and a
  // little chalky, and a brown key stone (the linework) printed slightly off them.
  chromo: `
    vec2 p = stable() / uScale; vec2 mis = vec2(1.0, 0.6) * uScale * PX;
    vec3 c0 = disp(vUv + mis); float L = luma(bright(c0, 0.55));
    float grain = fbm(p * 0.9) * 0.7 + hash(floor(p)) * 0.3;
    float lv = floor(clamp(L * 1.15, 0.0, 0.999) * 5.0 + grain * 0.95) / 5.0;
    vec3 h = sat(hue(c0), 1.3);
    vec3 c = clamp(h * (0.12 + 0.85 * lv), 0.0, 1.0);
    c = c * 0.92 + PAPER * 0.08 * lv;
    c = mix(c0, c, smoothstep(0.04, 0.08, luma(c0)));
    col = ink(c, vec3(0.22, 0.12, 0.07), lines(vUv, 1.1 * uScale, 0.25, 0.55, 0.7));`,

  // (round 2) Hand-Tinted Engraving: Railway Engraving's hatching in sepia ink, over watercolour washes of each thing's own
  // colour. Paper only where the light falls; the Gloam is solid ink.
  tinted: `
    vec3 c = disp(vUv); float L0 = luma(c); float L = clamp(pow(L0, uTnGamma) * uTnLift, 0.0, 1.0);
    vec2 p = stable() / uScale; float wob = vnoise(p * uTnWobScale) * uTnWob;
    float k = 0.0;
    k = max(k, hatch(p.x + p.y + wob, uTnPer1, uTnCov - (L - uTnMid1) * uTnSlope) * step(L, uTnTop1));
    k = max(k, hatch(p.x - p.y + wob, uTnPer2, uTnCov - (L - uTnMid2) * uTnSlope) * step(L, uTnTop2));
    k = max(k, hatch(p.y + wob * 0.5, uTnPer3, uTnCov - (L - uTnMid3) * uTnSlope) * step(L, uTnTop3));
    k = max(k, smoothstep(uTnSolid + uTnSolidSoft, uTnSolid, L0));
    k = max(k, lines(vUv, uTnLineW * uScale, uTnLineLo, uTnLineHi, uTnLineK) * uTnLineAmt);
    vec3 wash = clamp(sat(hue(c), uTnWashSat) * (uTnWashBase + uTnWashRange * L), 0.0, 1.0);   // the colourist's wash: hue, lightened
    vec3 paper = mix(uTnPaper, uTnPaper * wash * uTnWashMul, uTnTint) * ((1.0 - uTnGrain) + uTnGrain * fbm(p * uTnGrainScale));
    paper *= 1.0 - uTnPool * fbm(p * uTnPoolScale + 3.0);                         // the wash pools a little
    col = mix(paper, uTnInk, k * uTnInkK);
    col = mix(c, col, smoothstep(uTnMurkLo, uTnMurkHi, L0));                    // the murk untouched`,

  // (round 2) Railway Poster: the LNER-and-LMS travel poster, lithographed. Flat colour stepped into bands, the steps
  // blended with a crayon stipple rather than lines, colours warmed and a little chalky, the dark a deep inky blue.
  poster: `
    vec3 c0 = disp(vUv); float L = luma(bright(c0, 0.6));
    vec2 p = stable() / uScale;
    float n = (hash(floor(p * 0.5)) - 0.5) * 0.6 + (bayer4(p * 0.5) - 0.5) * 0.3;    // crayon stipple, only in the blends
    float lv = floor(clamp(L * 1.1, 0.0, 0.999) * 6.0 + 0.5 + n * 0.45) / 6.0;
    vec3 h = sat(hue(c0), 1.25) * vec3(1.06, 1.0, 0.9);
    vec3 c = clamp(h * lv, 0.0, 1.0);
    c = mix(c, c * 0.82 + 0.12, 0.25 * smoothstep(0.2, 0.8, lv));                // chalky litho ink
    c = mix(vec3(0.02, 0.025, 0.06), c, smoothstep(0.0, 0.17, lv));               // the dark: deep inky blue-black
    c *= 0.96 + 0.04 * fbm(p * 0.25);
    col = mix(c0, c, smoothstep(0.04, 0.08, luma(c0)));                           // the murk untouched`,
};

// Hand-Tinted Engraving's knobs, as uniforms (pages-src/styles.html has a slider for each). The defaults are the look as The
// Night is Dark wears it; looks.U[u].value changes one live. Colours are display-space (sRGB) values, not three.js Colors.
export const TINTED_PARAMS = [
  { g: 'Tone', u: 'uTnGamma', label: 'Gamma (lift the darks)', def: 0.45, min: 0.1, max: 1.5, step: 0.01 },
  { g: 'Tone', u: 'uTnLift', label: 'Brightness', def: 1.25, min: 0.5, max: 2.5, step: 0.01 },
  { g: 'Hatching', u: 'uTnCov', label: 'Line thickness', def: 0.35, min: 0, max: 1.2, step: 0.01 },
  { g: 'Hatching', u: 'uTnSlope', label: 'Thickness vs. tone', def: 1.65, min: 0, max: 5, step: 0.05 },
  { g: 'Hatching', u: 'uTnWob', label: 'Wobble', def: 3.0, min: 0, max: 15, step: 0.1 },
  { g: 'Hatching', u: 'uTnWobScale', label: 'Wobble scale', def: 0.05, min: 0.005, max: 0.3, step: 0.005 },
  { g: 'Hatch 1 (diagonal /)', u: 'uTnPer1', label: 'Spacing (px)', def: 6.0, min: 2, max: 20, step: 0.5 },
  { g: 'Hatch 1 (diagonal /)', u: 'uTnTop1', label: 'Starts below tone', def: 0.66, min: 0, max: 1.01, step: 0.01 },
  { g: 'Hatch 1 (diagonal /)', u: 'uTnMid1', label: 'Tone midpoint', def: 0.55, min: 0, max: 1, step: 0.01 },
  { g: 'Hatch 2 (diagonal \\)', u: 'uTnPer2', label: 'Spacing (px)', def: 6.0, min: 2, max: 20, step: 0.5 },
  { g: 'Hatch 2 (diagonal \\)', u: 'uTnTop2', label: 'Starts below tone', def: 0.44, min: 0, max: 1.01, step: 0.01 },
  { g: 'Hatch 2 (diagonal \\)', u: 'uTnMid2', label: 'Tone midpoint', def: 0.36, min: 0, max: 1, step: 0.01 },
  { g: 'Hatch 3 (horizontal)', u: 'uTnPer3', label: 'Spacing (px)', def: 4.0, min: 2, max: 20, step: 0.5 },
  { g: 'Hatch 3 (horizontal)', u: 'uTnTop3', label: 'Starts below tone', def: 0.24, min: 0, max: 1.01, step: 0.01 },
  { g: 'Hatch 3 (horizontal)', u: 'uTnMid3', label: 'Tone midpoint', def: 0.18, min: 0, max: 1, step: 0.01 },
  { g: 'Solid ink', u: 'uTnSolid', label: 'Solid below tone', def: 0.045, min: 0, max: 0.4, step: 0.005 },
  { g: 'Solid ink', u: 'uTnSolidSoft', label: 'Softness', def: 0.042, min: 0.001, max: 0.2, step: 0.001 },
  { g: 'Outlines', u: 'uTnLineW', label: 'Width', def: 0.85, min: 0.3, max: 4, step: 0.05 },
  { g: 'Outlines', u: 'uTnLineAmt', label: 'Strength', def: 0.77, min: 0, max: 1, step: 0.01 },
  { g: 'Outlines', u: 'uTnLineK', label: 'Painted-detail lines', def: 0, min: 0, max: 1, step: 0.01 },
  { g: 'Outlines', u: 'uTnLineLo', label: 'Detail threshold low', def: 0.29, min: 0, max: 1.5, step: 0.01 },
  { g: 'Outlines', u: 'uTnLineHi', label: 'Detail threshold high', def: 0.47, min: 0, max: 2, step: 0.01 },
  { g: 'Wash', u: 'uTnWashSat', label: 'Saturation', def: 1.45, min: 0, max: 3, step: 0.01 },
  { g: 'Wash', u: 'uTnWashBase', label: 'Base lightness', def: 0.12, min: 0, max: 1, step: 0.01 },
  { g: 'Wash', u: 'uTnWashRange', label: 'Lightness with tone', def: 0.46, min: 0, max: 1, step: 0.01 },
  { g: 'Wash', u: 'uTnWashMul', label: 'Wash strength', def: 1.27, min: 0, max: 3, step: 0.01 },
  { g: 'Wash', u: 'uTnTint', label: 'Tint vs. bare paper', def: 0.88, min: 0, max: 1, step: 0.01 },
  { g: 'Wash', u: 'uTnPool', label: 'Pooling', def: 0.1, min: 0, max: 0.6, step: 0.01 },
  { g: 'Wash', u: 'uTnPoolScale', label: 'Pooling scale', def: 0.032, min: 0.002, max: 0.2, step: 0.002 },
  { g: 'Paper & ink', u: 'uTnPaper', label: 'Paper colour', def: [1, 1, 1], color: true },
  { g: 'Paper & ink', u: 'uTnGrain', label: 'Paper grain', def: 0.09, min: 0, max: 0.5, step: 0.01 },
  { g: 'Paper & ink', u: 'uTnGrainScale', label: 'Grain scale', def: 0.42, min: 0.02, max: 2, step: 0.01 },
  { g: 'Paper & ink', u: 'uTnInk', label: 'Ink colour', def: [0, 0, 0], color: true },
  { g: 'Paper & ink', u: 'uTnInkK', label: 'Ink opacity', def: 0.29, min: 0, max: 1, step: 0.01 },
  { g: 'Murk', u: 'uTnMurkLo', label: 'Untouched below', def: 0.055, min: 0, max: 0.3, step: 0.005 },
  { g: 'Murk', u: 'uTnMurkHi', label: 'Fully styled above', def: 0.181, min: 0.001, max: 0.4, step: 0.005 },
];
const HEAD = { tinted: TINTED_PARAMS.map((p) => `uniform ${p.color ? 'vec3' : 'float'} ${p.u};`).join('\n') };

function makeMaterial(id, renderer, uniforms) {
  return new THREE.ShaderMaterial({
    name: 'look_' + id, uniforms, vertexShader: VERT,
    // (alpha comes through from the scene, premultiplied: an opaque scene is unchanged, a page drawing over a transparent
    // canvas — dev/arms.html's cards — keeps its CSS behind the models)
    fragmentShader: `${COMMON}\n${HEAD[id] || ''}\nvoid main() { vec3 col; ${BODY[id]}\n float a = texture2D(tScene, vUv).a; gl_FragColor = vec4(clamp(col, 0.0, 1.0) * a, a); }`,
    depthTest: false, depthWrite: false, toneMapped: true,
  });
}

export class Looks {
  constructor(renderer, look = 'none') {
    this.r = renderer; this.mats = {}; this.skyFar = 0; this.look = 'none'; this.t = 0; this.yaw = 0; this.pitch = 0; this.prevYaw = null;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.depth = new THREE.DepthTexture(size.x, size.y); this.depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthTexture: this.depth, samples: renderer.getPixelRatio() > 1 ? 4 : 0 });
    this.U = {
      tScene: { value: this.rt.texture }, tDepth: { value: this.depth }, uRes: { value: size.clone() }, uTime: { value: 0 },
      uNear: { value: 0.05 }, uFar: { value: 400 }, uSkyZ: { value: 1 / 400 }, uScale: { value: 1 }, uOff: { value: new THREE.Vector2() },
    };
    for (const p of TINTED_PARAMS) this.U[p.u] = { value: p.color ? new THREE.Vector3(...p.def) : p.def };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad); this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.set(look);
  }
  set(id) { this.look = ID[id] != null ? id : 'none'; if (this.look !== 'none' && !this.mats[this.look]) this.mats[this.look] = makeMaterial(this.look, this.r, this.U); }
  cycle(step = 1) { const i = (ID[this.look] + step + LOOKS.length) % LOOKS.length; this.set(LOOKS[i][0]); return LOOKS[i]; }
  name() { return LOOKS[ID[this.look]][1]; }
  setSize() {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2());
    this.rt.setSize(s.x, s.y); this.U.uRes.value.copy(s); this.U.uScale.value = Math.max(1, s.y / 1080);
  }
  render(scene, camera, dt = 1 / 60) {
    if (this.look === 'none') { this.r.setRenderTarget(null); this.r.render(scene, camera); return; }
    this.begin(); this.r.render(scene, camera); this.end(camera, dt);
  }
  // Several views in one frame (tiles, cards — the dev scenes): begin() → viewport(x, y, w, h) + render, as many as you
  // like → end(camera) runs the look once over the lot. Rects are in CSS pixels from the bottom left, as
  // renderer.setViewport takes them; with the look 'none' it all goes straight to the screen.
  get active() { return this.look !== 'none'; }
  begin(clear = true) {
    if (!this.active) { this.r.setRenderTarget(null); if (clear) this.r.clear(); return false; }
    const s = this.r.getDrawingBufferSize(_s); if (s.x !== this.U.uRes.value.x || s.y !== this.U.uRes.value.y) this.setSize();
    const R = this.rt; R.viewport.set(0, 0, s.x, s.y); R.scissor.set(0, 0, s.x, s.y); R.scissorTest = false;
    this.r.setRenderTarget(R); this.reclear(); if (clear) this.r.clear(); return true;
  }
  viewport(x, y, w, h) {
    if (!this.active) { this.r.setViewport(x, y, w, h); this.r.setScissor(x, y, w, h); this.r.setScissorTest(true); return; }
    // into the target: its own pixels, and kept on the target itself (the shadow pass sets the target back after itself,
    // which would put a renderer-level viewport back to the whole target)
    const k = this.r.getPixelRatio(), R = this.rt;
    R.viewport.set(x * k, y * k, w * k, h * k).round(); R.scissor.copy(R.viewport); R.scissorTest = true; this.r.setRenderTarget(R);
  }
  // the clear colour is converted for whatever target is bound when it's set (sRGB for the screen, linear for ours):
  // set it again on the switch, or a page's setClearColor('#07070a') clears the target to a grey the look would draw on
  reclear() { this.r.setClearColor(this.r.getClearColor(_c), this.r.getClearAlpha()); }
  end(camera, dt = 1 / 60) {
    const css = this.r.getSize(_s);
    if (!this.active) { this.r.setScissorTest(false); this.r.setViewport(0, 0, css.x, css.y); return; }
    const R = this.rt; R.viewport.set(0, 0, R.width, R.height); R.scissor.copy(R.viewport); R.scissorTest = false;
    this.t += dt; const U = this.U; U.uTime.value = this.t; U.uNear.value = camera.near; U.uFar.value = camera.far; U.uSkyZ.value = 1 / (this.skyFar || camera.far);
    // slide screen-space patterns with the camera's turn (unwrapped yaw, so a full circle doesn't jump)
    const d = camera.getWorldDirection(_v), yaw = Math.atan2(-d.x, -d.z), pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
    if (this.prevYaw != null) { let dy = yaw - this.prevYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.yaw += dy; } this.prevYaw = yaw;
    const f = U.uRes.value.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    U.uOff.value.set((this.yaw * f) % 4096, (-pitch * f) % 4096);
    this.r.setRenderTarget(null); this.reclear(); this.r.setScissorTest(false); this.r.setViewport(0, 0, css.x, css.y);
    this.quad.material = this.mats[this.look]; this.r.render(this.qScene, this.qCam);
  }
}
const _v = new THREE.Vector3(), _s = new THREE.Vector2(), _c = new THREE.Color();
