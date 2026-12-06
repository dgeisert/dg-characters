// Lip-sync: speech → the mouth shapes of the phoneme chart (visemes.js) → a face rig.
//
// From an audio file, analysed up front at 100 frames a second, each frame is read for
//   • loudness (RMS) against the clip's own loud parts, so quiet and loud recordings both work,
//   • the vowel, from the first two formants (F1: how open, F2: how front) found by linear prediction and measured
//     against the speaker's own averages (so a man's and a woman's EE land on the same shape),
//   • hiss and where it sits: S/Z/T high and sharp (teeth together), SH/CH lower (lips flared), F/V/TH faint and flat
//     (the lower lip at the teeth),
//   • closures: the short silences inside a word. If the burst that ends one is low and flat it was the lips (M, B, P:
//     pressed shut); if it is high it was the tongue (T, D, K: teeth together). Nasal hums lean towards closed lips.
// Each frame becomes weights over the visemes; the tracks are smoothed with a little look-ahead, because lips move a beat
// before the sound they make, except that closures (M B P, F V) are kept crisp so the mouth really shuts. Sudden rises
// in loudness give an emphasis track that the talker turns into nods and brow lifts.
//
// Text with its recording (AlignedLipSync) gets the text's phonemes, sped up and slowed down to sit on the sound.
// Text with no audio (typed dialogue) goes through the same tracks from spelling rules (TextLipSync); a microphone
// goes through the same per-frame reading live (LiveLipSync).
//
// Keeping the mouth on the sound: an audio context's currentTime is the sound being worked out, which reaches the ears
// only after the output's latency (10–40 ms on speakers, 150–300 ms on Bluetooth), so a clip is read at the time being
// heard (heardTime), and a live reading of something being played (LiveLipSync { heard: true }) is held back by the
// same. A line said by the browser's speech synthesis is mouthed from its text, started when the voice starts and put
// back in step at each word the voice reports (Talker.sayUtterance).
//
//   const clip = await LipSync.load(ctx, urlOrArrayBuffer);
//   const s = clip.at(t);        // { mouth: { jaw, wide, round, press, tuck, part, tongue, tongueOut }, vis, open, wide, emph, level }
//   const talker = new Talker(faceRig, headGroup); talker.say(clip, ctx); talker.sayText('Hola, guapo.'); talker.update(dt)
import { setFace } from './face.js';
import { VISEMES, VISEME_NAMES, MOUTH_KEYS, mouthFrom, textToVisemes } from './visemes.js';
import { parseEx, exprAt, MOUTH_EXPR_KEYS } from './expressions.js';
import { Gaze, blinkAt, blinkAmp, shiftBlink, BLINK_T } from './gaze.js';

const FPS = 100, N = 1024, NV = VISEME_NAMES.length, VI = Object.fromEntries(VISEME_NAMES.map((n, i) => [n, i]));
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const TURN_YAW = 1.2, TURN_PITCH = 0.4; // how far a head turns on the neck to look at something (~70° round, ~23° up or down)
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

// the audio context's time as it is being heard right now (see the top): from the output's own timestamp where the
// browser gives one, else currentTime less the latencies it reports
export function heardTime(ctx) {
  if (ctx.getOutputTimestamp) {
    try {
      const o = ctx.getOutputTimestamp();
      if (o && o.contextTime > 0 && o.performanceTime > 0 && typeof performance !== 'undefined') {
        const t = o.contextTime + (performance.now() - o.performanceTime) / 1000;
        if (t > ctx.currentTime - 1) return Math.min(t, ctx.currentTime);
      }
    } catch (e) { /* not this browser */ }
  }
  return ctx.currentTime - (ctx.outputLatency || 0) - (ctx.baseLatency || 0);
}
// how far behind the sound being worked out the sound being heard is, in seconds
export const outputLag = (ctx) => Math.max(0, Math.min(1, ctx.currentTime - heardTime(ctx)));

function fft(re, im) { // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) {
      const ur = re[i + j], ui = im[i + j], vr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, vi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
      re[i + j] = ur + vr; im[i + j] = ui + vi; re[i + j + len / 2] = ur - vr; im[i + j + len / 2] = ui - vi;
      const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}

// band energies from a magnitude spectrum (mag[k] for k = 0..N/2, bin width hz):
// [lo 150–900, mid 900–2500, high 3–8 kHz, the centre of the hiss (Hz), the share of the hiss above 5 kHz]
// (out: an array to fill instead of a new one)
export function bands(mag, hz, out = null) {
  let lo = 0, mi = 0, hi = 0, hw = 0, hc = 0, hv = 0;
  for (let k = 1; k < mag.length; k++) {
    const f = k * hz, e = mag[k] * mag[k];
    if (f >= 150 && f < 900) lo += e; else if (f >= 900 && f < 2500) mi += e;
    if (f >= 3000 && f < 8000) hi += e;
    if (f >= 2500 && f < 10000) { hw += e; hc += e * f; if (f >= 5000) hv += e; }
  }
  const o = out || new Array(5); o[0] = lo; o[1] = mi; o[2] = hi; o[3] = hw > 0 ? hc / hw : 0; o[4] = hw > 0 ? hv / hw : 0;
  return o;
}

// formants by linear prediction: the frame (decimated to ~11 kHz) → the spectral envelope's peaks → [F1, F2] in Hz
// (NaN where it can't tell). out: an array to fill instead of a new one; S: scratch buffers to work in (formantScratch:
// a live reading's, so the 60 readings a second make no garbage)
const LPC_P = 10, ENV_N = 160;
export const formantScratch = (n = 512) => ({ y: new Float32Array(n), r: new Float64Array(LPC_P + 1), a: new Float64Array(LPC_P + 1), t: new Float64Array(LPC_P + 1), env: new Float32Array(ENV_N) });
export function formants(x, sr, out = null, S = null) {
  const o = out || [NaN, NaN]; o[0] = o[1] = NaN;
  const n = x.length; if (n < 64) return o;
  if (!S || S.y.length < n) S = formantScratch(n);
  const y = S.y;
  for (let i = 0; i < n; i++) y[i] = (x[i] - 0.94 * (i ? x[i - 1] : 0)) * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (n - 1)));
  const r = S.r;
  for (let k = 0; k <= LPC_P; k++) { let s = 0; for (let i = k; i < n; i++) s += y[i] * y[i - k]; r[k] = s; }
  if (r[0] < 1e-9) return o;
  r[0] *= 1.0001;
  const a = S.a, t = S.t; a.fill(0); a[0] = 1; let err = r[0];
  for (let i = 1; i <= LPC_P; i++) { // Levinson-Durbin
    let acc = r[i]; for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / err; t.set(a); for (let j = 1; j < i; j++) a[j] = t[j] + k * t[i - j]; a[i] = k; err *= 1 - k * k; if (err <= 0) return o;
  }
  const env = S.env, fmax = Math.min(sr / 2, 4000);
  for (let q = 0; q < ENV_N; q++) {
    const w = Math.PI * (q / ENV_N) * fmax / (sr / 2); let re = 0, im = 0;
    for (let j = 0; j <= LPC_P; j++) { re += a[j] * Math.cos(w * j); im -= a[j] * Math.sin(w * j); }
    env[q] = 1 / (re * re + im * im + 1e-12);
  }
  // the envelope's peaks in order: F1 the first in 200–1100 Hz, F2 the first after it that is clear of it
  let F1 = NaN, F2 = NaN;
  for (let q = 1; q < ENV_N - 1; q++) {
    if (!(env[q] > env[q - 1] && env[q] >= env[q + 1])) continue;
    const f = (q / ENV_N) * fmax;
    if (Number.isNaN(F1)) { if (f >= 200 && f <= 1100) F1 = f; } else if (f > F1 + 250 && f >= 750 && f <= 3200) { F2 = f; break; }
  }
  o[0] = F1; o[1] = F2; return o;
}

// decimate a signal to ~11 kHz (box-filtered) for the formant analysis (out: a buffer to fill, if long enough → a view of it)
function decimate(x, sr, out = null) { const D = Math.max(1, Math.round(sr / 11025)), n = Math.floor(x.length / D), y = out && out.length >= n ? out.subarray(0, n) : new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < D; j++) s += x[i * D + j]; y[i] = s / D; } return [y, sr / D]; }

// the vowel targets in formants relative to the speaker's averages (F1/F1₀, F2/F2₀)
const VOWELS = [['AI', 1.4, 1.0, 1], ['E', 0.75, 1.3, 1], ['O', 1.05, 0.72, 1], ['U', 0.72, 0.85, 0.7], ['WQ', 0.68, 0.62, 0.8], ['etc', 0.95, 1.05, 0.5], ['L', 0.8, 0.95, 0.25]];

// one frame → viseme weights (Float32Array by VISEME_NAMES). f: { level, lo, mi, hi, hc, hv, F1, F2 };
// norm: the speaker's average { F1, F2 }
export function classify(f, norm, out = new Float32Array(NV)) {
  out.fill(0);
  const { level, lo, mi, hi } = f, tot = lo + mi + hi + 1e-12, fl = lo / tot, fh = hi / tot;
  const quiet = clamp(1 - (level - 0.04) / 0.08);
  out[VI.rest] = quiet;
  const sound = 1 - quiet; if (sound <= 0) return out;
  // hiss: how much of the frame is fricative, and which kind
  const fric = clamp((fh - 0.3) / 0.35) * clamp(1 - (fl - 0.55) / 0.3);
  if (fric > 0) {
    const sharp = clamp((f.hc - 4300) / 1200) * clamp((f.hv - 0.3) / 0.3 + 0.5), faint = clamp(1 - (level - 0.12) / 0.25);
    const s = sharp * (1 - faint * 0.6), sh = (1 - sharp) * (1 - faint * 0.5), fv = faint * 0.8;
    const t = s + sh + fv + 1e-9;
    out[VI.etc] += sound * fric * s / t; out[VI.SH] += sound * fric * sh / t; out[VI.FV] += sound * fric * fv / t;
  }
  // voiced: the vowel from the formants
  const voiced = sound * (1 - fric);
  if (voiced > 0) {
    if (Number.isFinite(f.F1) && Number.isFinite(f.F2) && norm.F1 > 0) {
      const a = f.F1 / norm.F1, b = f.F2 / norm.F2, sc = [];
      let st = 0;
      for (const [n, p1, p2, wt] of VOWELS) { const d = ((a - p1) / 0.22) ** 2 + ((b - p2) / 0.17) ** 2, s = wt * Math.exp(-d); sc.push([n, s]); st += s; }
      // a quiet voiced frame with all the energy low is a nasal hum (m, n): lips closed or nearly
      const hum = clamp((fl - 0.85) / 0.1) * clamp(1 - (level - 0.15) / 0.25);
      if (st < 1e-6) out[VI.etc] += voiced * (1 - hum);
      else for (const [n, s] of sc) out[VI[n]] += voiced * (1 - hum) * s / st;
      out[VI.MBP] += voiced * hum * 0.55; out[VI.etc] += voiced * hum * 0.45;
    } else out[VI.etc] += voiced;
  }
  return out;
}

// the old two-number mouth (open 0..1, wide −1 round … +1 wide), kept for callers that want it
export function shape(level, lo, mi, hi) {
  const tot = lo + mi + hi + 1e-12, fl = lo / tot, fm = mi / tot, fh = hi / tot;
  const voiced = Math.min(1, Math.max(0, (level - 0.06) / 0.5));
  let open = Math.min(1, voiced * (0.35 + 0.9 * fl) * (1 - 0.7 * fh));
  let wide = (fm - 0.28) * 2.6 - (fl > 0.7 && fm < 0.2 ? 0.8 : 0) + fh * 0.6;
  wide = Math.max(-1, Math.min(1, wide)) * Math.min(1, level * 3);
  return { open, wide };
}

// weighted smoothing with look-ahead: each frame takes a window reaching `ahead` frames forward and `back` behind
function smooth(a, back, ahead) { const o = new Float32Array(a.length), M = Math.max(back, ahead) + 1; for (let f = 0; f < a.length; f++) { let s = 0, w = 0; for (let k = -back; k <= ahead; k++) { const g = f + k; if (g < 0 || g >= a.length) continue; const ww = 1 - Math.abs(k) / M; s += a[g] * ww; w += ww; } o[f] = s / w; } return o; }
function dilate(a, r) { const o = new Float32Array(a.length); for (let f = 0; f < a.length; f++) { let m = 0; for (let k = -r; k <= r; k++) { const g = f + k; if (g >= 0 && g < a.length && a[g] > m) m = a[g]; } o[f] = m; } return o; }

// viseme tracks (V[viseme][frame]) and loudness → the mouth controls per frame, the dominant viseme, emphasis.
// Every way of getting a line's mouth (a recording, a line of text, text with its recording, a TTS engine's viseme cues
// or character timings, a track baked offline) ends as one of these, and a Talker plays any of them the same way:
//   track.at(t, out?)       the mouth at t s (into out if given — a talker's own object, reused every frame — else a new one)
//   track.timeAt(charIndex) when the line reaches that character of its text (where the track knows its text)
//   track.toJSON() / MouthTrack.fromJSON(json, audio?)   baked offline or sent over the network, and back
//   MouthTrack.fromCues([{ t, viseme }], o) · MouthTrack.fromAlignment(chars, starts, ends, o)   from a TTS engine's timing
// A track with .audio (an AudioBuffer: o.audio, or fromJSON's) is said with talker.say(track, ctx) like a LipSync.
const VOW = new Set(['AI', 'E', 'O', 'U']);
const textLevel = (v, stress = 0) => (v === 'rest' ? 0 : VOW.has(v) ? 0.85 + 0.15 * stress : 0.5); // (how loud a line with no sound is taken to be)
// TTS engines' viseme names → the chart's: Oculus/ReadyPlayerMe's fifteen (sil PP FF TH DD kk CH SS nn RR aa E I O U),
// Azure's ids 0–21 (as numbers or strings), and the chart's own names as they are
const CUE_NAMES = { sil: 'rest', PP: 'MBP', FF: 'FV', TH: 'TH', DD: 'etc', kk: 'etc', CH: 'SH', SS: 'etc', nn: 'etc', RR: 'etc', aa: 'AI', E: 'E', I: 'E', ih: 'E', O: 'O', oh: 'O', U: 'U', ou: 'U' };
const AZURE = ['rest', 'AI', 'AI', 'O', 'E', 'etc', 'E', 'WQ', 'O', 'AI', 'O', 'AI', 'etc', 'etc', 'L', 'etc', 'SH', 'TH', 'FV', 'etc', 'etc', 'MBP'];
export function cueViseme(c) {
  if (typeof c === 'number' || /^\d+$/.test(String(c))) return AZURE[+c] || null;
  const n = String(c); return VI[n] !== undefined ? n : CUE_NAMES[n] || CUE_NAMES[n.toLowerCase()] || null;
}
const q3 = (a) => Array.from(a, (x) => Math.round(x * 1000) / 1000);
export class MouthTrack {
  finish(V, level, emphRaw = null) {
    const frames = this.frames = level.length; this.duration = this.duration ?? frames / FPS;
    // smoothing: lips lead the sound; closures stay crisp and are held at least a few frames so they read
    const S = V.map((a, i) => { const n = VISEME_NAMES[i]; return n === 'MBP' || n === 'FV' ? smooth(dilate(a, 1), 1, 3) : smooth(a, 3, 6); });
    this.V = S; this.level = smooth(level, 2, 2);
    const M = this.M = {}; for (const k of MOUTH_KEYS) M[k] = new Float32Array(frames);
    this.vis = new Uint8Array(frames);
    const w = {}, m = {};
    for (let f = 0; f < frames; f++) {
      let best = 0;
      for (let i = 0; i < NV; i++) { w[VISEME_NAMES[i]] = S[i][f]; if (S[i][f] > S[best][f]) best = i; }
      this.vis[f] = best;
      mouthFrom(w, m); const loud = 0.55 + 0.6 * Math.min(1, this.level[f]);
      // the closures need their full weight, not their share of the blend
      m.press = Math.max(m.press, Math.min(1, S[VI.MBP][f] * 1.6)); m.tuck = Math.max(m.tuck, Math.min(1, S[VI.FV][f] * 1.5));
      for (const k of MOUTH_KEYS) M[k][f] = k === 'jaw' ? m.jaw * loud : m[k];
    }
    this.twoNumber();
    // emphasis: where the loudness envelope climbs fast (the stressed syllables)
    const env = smooth(level, 8, 8), emph = emphRaw || new Float32Array(frames);
    if (!emphRaw) for (let f = 4; f < frames; f++) emph[f] = Math.max(0, env[f] - env[f - 4]) * 4;
    this.emph = smooth(emph, 6, 6);
    return this;
  }
  // the old two-number mouth for meters and simple rigs
  twoNumber() {
    const M = this.M, n = this.frames; this.open = new Float32Array(n); this.wide = new Float32Array(n);
    for (let f = 0; f < n; f++) { this.open[f] = M.jaw[f] * (1 - M.press[f]); this.wide[f] = clamp(M.wide[f] - M.round[f], -1, 1); }
  }
  // the mouth at t (s): { open, wide, emph, level, mouth: { MOUTH_KEYS }, vis }. out: an object (from an earlier call)
  // to fill and return instead of a new one — a Talker passes its own, so a playing line makes no garbage; without
  // it each call returns a fresh object, as it always has
  at(t, out = null) {
    const r = out || { open: 0, wide: 0, emph: 0, level: 0, mouth: {}, vis: 'rest' }, mo = r.mouth || (r.mouth = {});
    const p = t * FPS, i = Math.floor(p), u = p - i;
    if (!(i >= 0 && i < this.frames - 1)) { r.open = r.wide = r.emph = r.level = 0; for (const k of MOUTH_KEYS) mo[k] = 0; r.vis = 'rest'; return r; }
    const L = (a) => a[i] * (1 - u) + a[i + 1] * u;
    for (const k of MOUTH_KEYS) mo[k] = L(this.M[k]);
    r.open = L(this.open); r.wide = L(this.wide); r.emph = Math.min(1, L(this.emph)); r.level = L(this.level); r.vis = VISEME_NAMES[this.vis[u < 0.5 ? i : i + 1]];
    return r;
  }
  // the weight of each viseme at t (for meters; a track loaded without its viseme weights: the dominant one)
  weights(t) {
    const f = Math.round(t * FPS);
    if (!this.V) { const v = f >= 0 && f < this.frames ? VISEME_NAMES[this.vis[f]] : 'rest'; return Object.fromEntries(VISEME_NAMES.map((n) => [n, n === v ? 1 : 0])); }
    return Object.fromEntries(VISEME_NAMES.map((n, i) => [n, this.V[i][f] || 0]));
  }
  // when the track reaches character i of its text (a speech synthesiser's word boundary: its charIndex), where it
  // knows (marks: when each character begins, one more than there are characters)
  timeAt(i) {
    const M = this.marks; if (!M) return 0; const n = M.length - 1; if (n < 1) return 0;
    const j = Math.round(clamp(i, 0, this.chars) * n / Math.max(1, this.chars)); // (the same index, unless the text changed length as it was read)
    return M[Math.min(n, j)];
  }
  // a plain object for JSON (values to 3 places: a thousandth of a mouth is nothing to see): enough to play it
  // back — o.weights adds every viseme's weight (for meters; three times the size). The audio isn't in it.
  toJSON(o) {
    const j = { v: 1, fps: FPS, duration: this.duration, frames: this.frames, visNames: VISEME_NAMES, vis: Array.from(this.vis), M: {}, open: q3(this.open), wide: q3(this.wide), emph: q3(this.emph), level: q3(this.level) };
    for (const k of MOUTH_KEYS) j.M[k] = q3(this.M[k]);
    if (o && typeof o === 'object' && o.weights && this.V) { j.V = {}; VISEME_NAMES.forEach((n, i) => { j.V[n] = q3(this.V[i]); }); }
    if (this.marks) { j.marks = q3(this.marks); j.chars = this.chars; }
    if (this.text != null) j.text = String(this.text);
    return j;
  }
  // back from toJSON (the object or its string); audio: the AudioBuffer it goes with, so talker.say can play it
  static fromJSON(j, audio = null) {
    if (typeof j === 'string') j = JSON.parse(j);
    if (!j || !(j.frames > 0)) throw new Error('MouthTrack.fromJSON: not a track');
    if (j.fps && j.fps !== FPS) throw new Error(`MouthTrack.fromJSON: ${j.fps} frames a second (this reads ${FPS})`);
    const t = new MouthTrack(), n = t.frames = j.frames | 0, F = (a) => { const o = new Float32Array(n); if (a) for (let i = 0; i < n && i < a.length; i++) o[i] = +a[i] || 0; return o; };
    t.duration = +j.duration || n / FPS;
    t.M = {}; for (const k of MOUTH_KEYS) t.M[k] = F(j.M && j.M[k]);
    t.open = F(j.open); t.wide = F(j.wide); t.emph = F(j.emph); t.level = F(j.level);
    const names = j.visNames || VISEME_NAMES; t.vis = new Uint8Array(n); for (let i = 0; i < n && j.vis && i < j.vis.length; i++) t.vis[i] = VI[names[j.vis[i]]] ?? 0;
    t.V = j.V ? VISEME_NAMES.map((nm) => F(j.V[nm])) : null;
    if (j.marks) { t.marks = Float32Array.from(j.marks); t.chars = j.chars ?? j.marks.length - 1; }
    if (j.text != null) t.text = j.text;
    if (audio) t.audio = audio;
    return t;
  }
  // from a TTS engine's viseme events: [{ t (s; or time, start), viseme (the chart's names, Oculus's, or Azure's ids;
  // or value, id), w (weight, 1) }], each held until the next. o: { duration (else the last cue and a moment), audio }
  static fromCues(cues, o = {}) {
    const C = [];
    for (const c of cues || []) { const t = +(c.t ?? c.time ?? c.start), v = cueViseme(c.viseme ?? c.value ?? c.id); if (Number.isFinite(t) && v) C.push({ t: Math.max(0, t), v, w: c.w ?? 1 }); }
    C.sort((a, b) => a.t - b.t);
    const end = o.duration ?? (C.length ? C[C.length - 1].t + 0.15 : 0.2), frames = Math.max(2, Math.ceil(end * FPS) + 2);
    const V = VISEME_NAMES.map(() => new Float32Array(frames)), level = new Float32Array(frames);
    C.forEach((c, i) => {
      const f0 = Math.round(c.t * FPS), f1 = Math.max(f0 + 1, Math.round((i + 1 < C.length ? C[i + 1].t : end) * FPS));
      for (let f = f0; f < f1 && f < frames; f++) { V[VI[c.v]][f] = c.w; level[f] = textLevel(c.v) * Math.min(1, c.w); }
    });
    const t = new MouthTrack(); t.duration = end; t.finish(V, level); t.duration = end; if (o.audio) t.audio = o.audio;
    return t;
  }
  // from a TTS engine's character timings (ElevenLabs' alignment: characters, character_start_times_seconds,
  // character_end_times_seconds — or that object whole as the first argument, o second): the text's phonemes
  // (TextLipSync's spelling rules), each character's put where the voice says it. o: { lang, audio, duration }
  static fromAlignment(chars, starts, ends, o = {}) {
    if (chars && !Array.isArray(chars) && typeof chars === 'object') { o = starts || {}; ({ characters: chars, character_start_times_seconds: starts, character_end_times_seconds: ends } = arguments[0]); }
    const els = Array.isArray(chars) ? chars.map(String) : Array.from(String(chars || '')), N = els.length, text = els.join('');
    const marks = [], seq = textToVisemes(text, { ...o, marks });
    // the text at its own pace, a viseme per frame of it
    const total = seq.reduce((a, q) => a + q.d, 0), n = Math.max(2, Math.ceil(total * FPS) + 1), tv = new Uint8Array(n), ts = new Uint8Array(n);
    let tt = 0; for (const q of seq) { const f0 = Math.round(tt * FPS), f1 = Math.max(f0 + 1, Math.round((tt + q.d) * FPS)); for (let f = f0; f < f1 && f < n; f++) { tv[f] = VI[q.v]; ts[f] = q.stress; } tt += q.d; }
    const i0 = new Int32Array(N + 1); for (let k = 0; k < N; k++) i0[k + 1] = i0[k] + els[k].length;
    const S = (k) => +starts[k] || 0, E = (k) => Math.max(S(k), +ends[k] || 0), last = N ? E(N - 1) : 0;
    const dur = Math.max(o.duration || 0, last + 0.1), m = Math.max(2, Math.ceil(dur * FPS) + 2);
    const V = VISEME_NAMES.map(() => new Float32Array(m)), level = new Float32Array(m);
    // each frame of the voice: the character being said then, and how far through it → the text's time there → its viseme
    // (a gap between characters under 80 ms holds the last shape; a longer one is a pause: rest)
    let k = 0, prev = VI.rest;
    for (let j = 0; j < m; j++) {
      const x = j / FPS; while (k < N && E(k) <= x) k++;
      let v = VI.rest, st = 0;
      if (k < N && x >= S(k)) {
        const u = (x - S(k)) / Math.max(1e-6, E(k) - S(k)), t = marks[i0[k]] + u * (marks[i0[k + 1]] - marks[i0[k]]), f = clamp(Math.round(t * FPS), 0, n - 1);
        v = tv[f]; st = ts[f];
      } else if (k > 0 && k < N && S(k) - E(k - 1) < 0.08) v = prev;
      V[v][j] = 1; level[j] = textLevel(VISEME_NAMES[v], st); prev = v;
    }
    const t = new MouthTrack(); t.duration = dur; t.finish(V, level); t.duration = dur;
    t.text = text; t.chars = text.length; t.marks = new Float32Array(text.length + 1);
    for (let c = 0; c < N; c++) for (let q = i0[c]; q < i0[c + 1]; q++) t.marks[q] = S(c);
    t.marks[text.length] = last;
    if (o.audio) t.audio = o.audio;
    return t;
  }
}

export class LipSync extends MouthTrack {
  static async load(ctx, src) {
    const buf = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : src;
    const audio = await ctx.decodeAudioData(buf.slice ? buf.slice(0) : buf);
    return new LipSync(audio);
  }
  constructor(audio) {
    super();
    this.audio = audio; this.duration = audio.duration;
    const sr = audio.sampleRate, ch = audio.numberOfChannels, len = audio.length;
    const x = new Float32Array(len); for (let c = 0; c < ch; c++) { const d = audio.getChannelData(c); for (let i = 0; i < len; i++) x[i] += d[i] / ch; }
    const [xd, srd] = decimate(x, sr), Ld = Math.round(srd * 0.03);
    const hop = Math.round(sr / FPS), frames = Math.ceil(len / hop), re = new Float32Array(N), im = new Float32Array(N), win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const rms = new Float32Array(frames), F = [];
    for (let f = 0; f < frames; f++) {
      const s0 = f * hop - N / 2; let e = 0;
      for (let i = 0; i < N; i++) { const v = x[s0 + i] || 0; re[i] = v * win[i]; im[i] = 0; e += v * v; }
      rms[f] = Math.sqrt(e / N); fft(re, im);
      const mag = new Float32Array(N / 2); for (let k = 0; k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
      const [lo, mi, hi, hc, hv] = bands(mag, sr / N);
      const c = Math.round(f * hop * srd / sr), a = Math.max(0, c - (Ld >> 1)), seg = xd.subarray(a, Math.min(xd.length, a + Ld));
      const [F1, F2] = formants(seg, srd);
      F.push({ lo, mi, hi, hc, hv, F1, F2, level: 0 });
    }
    const sorted = Array.from(rms).sort((a, b) => a - b), ref = sorted[Math.floor(sorted.length * 0.95)] || 1;
    const level = new Float32Array(frames);
    for (let f = 0; f < frames; f++) { level[f] = Math.min(1.2, rms[f] / ref); F[f].level = level[f]; }
    // the speaker's average formants, over the clearly voiced frames
    const med = (arr) => { arr.sort((a, b) => a - b); return arr[arr.length >> 1]; };
    const vf = F.filter((q) => q.level > 0.25 && q.lo / (q.lo + q.mi + q.hi + 1e-12) > 0.4 && Number.isFinite(q.F1) && Number.isFinite(q.F2));
    this.norm = vf.length > 10 ? { F1: med(vf.map((q) => q.F1)), F2: med(vf.map((q) => q.F2)) } : { F1: 550, F2: 1600 };
    const V = VISEME_NAMES.map(() => new Float32Array(frames)), tmp = new Float32Array(NV);
    for (let f = 0; f < frames; f++) { classify(F[f], this.norm, tmp); for (let i = 0; i < NV; i++) V[i][f] = tmp[i]; }
    // closures inside speech: a short dip in loudness (30–160 ms) with sound on both sides. The burst after it says who
    // made it: low and flat → the lips (M B P); high → the tongue (T D K), teeth together
    const env = smooth(level, 1, 1);
    for (let f = 1; f < frames - 1; f++) {
      if (!(env[f] < 0.14 && env[f - 1] >= 0.14)) continue;
      let g = f; while (g < frames && env[g] < 0.14) g++;
      const n = g - f; if (n < 3 || n > 16 || g >= frames - 2) continue;
      let before = 0; for (let k = Math.max(0, f - 15); k < f; k++) before = Math.max(before, env[k]);
      let after = 0; for (let k = g; k < Math.min(frames, g + 15); k++) after = Math.max(after, env[k]);
      if (before < 0.3 || after < 0.3) continue; // a pause between phrases, not a closure
      let hb = 0, tb = 0; for (let k = g; k < Math.min(frames, g + 3); k++) { const q = F[k], t = q.lo + q.mi + q.hi + 1e-12; hb += q.hi / t * q.level; tb += q.level; }
      const high = clamp((hb / (tb + 1e-9) - 0.18) / 0.25), lips = 1 - high;
      for (let k = Math.max(0, f - 1); k < g; k++) { for (let i = 0; i < NV; i++) V[i][k] *= 0.15; V[VI.MBP][k] += lips; V[VI.etc][k] += high * 0.85; }
    }
    this.finish(V, level);
  }
}

// a line of text with no audio: spelling → visemes at a speaking pace (o: { lang: 'en' | 'es', rate, duration })
// Two things the spelling alone loses are put back: a stressed vowel's emphasis runs the length of the vowel (not a
// single frame, which the smoothing all but flattened), and the lips anticipate. The consonants that hardly care what
// the lips do (t, d, n, s, l, th…) take on most of the rounding or spreading of the vowel coming next in the word, as
// real lips do — the lips are already round for the O of 'no' while the tongue says the n.
const LOOSE = new Set(['etc', 'L', 'TH']), COART = 0.6, STRESS = 0.6;
export class TextLipSync extends MouthTrack {
  constructor(text, o = {}) {
    super();
    const marks = [], seq = textToVisemes(text, { ...o, marks });
    let total = seq.reduce((a, s) => a + s.d, 0);
    const k = o.duration ? o.duration / total : 1; total *= k;
    this.marks = Float32Array.from(marks, (m) => m * k); this.chars = String(text).length;
    const frames = Math.max(2, Math.ceil(total * FPS) + 2), V = VISEME_NAMES.map(() => new Float32Array(frames)), level = new Float32Array(frames), emph = new Float32Array(frames);
    const co = new Float32Array(frames), cr = new Float32Array(frames), cw = new Float32Array(frames); // (where the lips anticipate, and the vowel's round and wide)
    let t = 0;
    for (let q = 0; q < seq.length; q++) {
      const s = seq[q], f0 = Math.round(t * FPS), f1 = Math.max(f0 + 1, Math.round((t + s.d * k) * FPS));
      for (let f = f0; f < f1 && f < frames; f++) { V[VI[s.v]][f] = 1; level[f] = textLevel(s.v, s.stress); }
      if (s.stress) for (let f = f0; f < f1 && f < frames; f++) emph[f] = STRESS;
      if (LOOSE.has(s.v)) { // the next vowel in the word (not past a pause)
        let nx = q + 1; while (nx < seq.length && !VOW.has(seq[nx].v) && seq[nx].v !== 'rest') nx++;
        const nv = nx < seq.length && VOW.has(seq[nx].v) ? VISEMES[seq[nx].v] : null;
        if (nv) for (let f = f0; f < f1 && f < frames; f++) { co[f] = COART; cr[f] = nv.round || 0; cw[f] = nv.wide || 0; }
      }
      t += s.d * k;
    }
    this.text = text; this.duration = total;
    this.finish(V, level, emph);
    // the anticipation, on top of the smoothed mouth (and smoothed itself, so it eases in and out with the rest)
    const M = this.M, dr = new Float32Array(frames), dw = new Float32Array(frames);
    for (let f = 0; f < frames; f++) if (co[f]) { dr[f] = co[f] * (cr[f] - M.round[f]); dw[f] = co[f] * (cw[f] - M.wide[f]); }
    const sr = smooth(dr, 3, 6), sw = smooth(dw, 3, 6);
    for (let f = 0; f < frames; f++) { M.round[f] = clamp(M.round[f] + sr[f]); M.wide[f] = clamp(M.wide[f] + sw[f]); }
    this.twoNumber();
  }
}

// A line of text together with the sound of it being said (an AudioBuffer, or { audio: Float32Array, sr }): the mouth
// shapes are the text's phonemes (as TextLipSync), and their timing is taken from the sound. The phonemes are sped up and
// slowed down to sit on the recording, and the audio is played exactly as it is. How: the text's phonemes give an
// expected loudness (vowels loud, consonants softer, closures and pauses quiet), the clip gives its measured loudness,
// and dynamic time warping finds the stretch of the text that best lays one over the other: each pause in the text lands
// on a pause in the voice, each vowel on a loud stretch. The jaw opens with the real loudness, and the mouth rests
// wherever the clip is silent. o: as TextLipSync ({ lang }). .textAt[frame]: the text time shown at each frame of the
// clip · timeAt(charIndex): when the voice reaches that character
const EXPECT = { rest: 0, MBP: 0.12, FV: 0.3, AI: 1, E: 0.95, O: 1, U: 0.85, WQ: 0.6, etc: 0.42, L: 0.7, TH: 0.35, SH: 0.45 };
// The warp is kept to a band about the straight stretch: 30% of the line either side for a short one, but never more
// than DTW_BAND frames (1.5 s) — a long line's pauses don't wander further than that from where its pace puts them,
// and a fixed band keeps the work in step with the line's length (a band of 30% grew with its square, and past
// DTW_MAX a long line fell back to a plain stretch: now that is only past some three minutes)
const DTW_STEP = 0.04, DTW_MAX = 6e6, DTW_BAND = 150, ALIGN_LEAD = 0.4; // (the cost of the text holding still or skipping ahead a frame · the largest grid worked through · the widest band · the rest put before the text)
export class AlignedLipSync extends MouthTrack {
  static async load(ctx, src, text, o = {}) {
    const buf = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : src;
    return new AlignedLipSync(await ctx.decodeAudioData(buf.slice ? buf.slice(0) : buf), text, o);
  }
  constructor(audio, text, o = {}) {
    super();
    const isBuf = audio && typeof audio.getChannelData === 'function';
    const sr = isBuf ? audio.sampleRate : audio.sr, len = isBuf ? audio.length : audio.audio.length;
    let x;
    if (isBuf) { const ch = audio.numberOfChannels; x = new Float32Array(len); for (let c = 0; c < ch; c++) { const d = audio.getChannelData(c); for (let i = 0; i < len; i++) x[i] += d[i] / ch; } }
    else x = audio.audio;
    this.audio = isBuf ? audio : null; this.duration = len / sr; this.text = String(text);
    // the clip's loudness, per frame (a window two frames wide, centred), against its own loud parts
    const hop = sr / FPS, m = Math.max(2, Math.ceil(len / hop)), rms = new Float32Array(m);
    for (let f = 0; f < m; f++) { const a = Math.max(0, Math.round((f - 1) * hop)), b = Math.min(len, Math.round((f + 1) * hop)); let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; rms[f] = b > a ? Math.sqrt(e / (b - a)) : 0; }
    const ref = Array.from(rms).sort((p, q) => p - q)[Math.floor(m * 0.95)] || 1, level = new Float32Array(m);
    for (let f = 0; f < m; f++) level[f] = Math.min(1.2, rms[f] / ref);
    // the text at its own pace: a viseme per frame, and how loud each should be
    const marks = [], seq = textToVisemes(this.text, { ...o, marks });
    // (led in by a stretch of rest, so the silence a recording starts with has somewhere to go; tv is 0, rest, until set)
    seq.unshift({ v: 'rest', d: ALIGN_LEAD, stress: 0 }); for (let c = 0; c < marks.length; c++) marks[c] += ALIGN_LEAD;
    const total = seq.reduce((s, q) => s + q.d, 0), n = Math.max(2, Math.ceil(total * FPS) + 1), tv = new Uint8Array(n), te = new Float32Array(n);
    let t = 0;
    for (const q of seq) { const f0 = Math.round(t * FPS), f1 = Math.max(f0 + 1, Math.round((t + q.d) * FPS)); for (let f = f0; f < f1 && f < n; f++) { tv[f] = VI[q.v]; te[f] = EXPECT[q.v] ?? 0.4; } t += q.d; }
    const ea = smooth(level.map((v) => Math.pow(clamp(v / 0.7), 0.6)), 1, 1), et = smooth(te, 1, 1);
    // text frame (i) for each clip frame (j): the cheapest path through the grid, kept to a band about the straight stretch
    const map = this.warp(et, ea, n, m);
    // each clip frame shows the phonemes its text frames hold (a closure squeezed into a frame still shuts the lips)
    const V = VISEME_NAMES.map(() => new Float32Array(m)), cnt = new Uint16Array(NV);
    for (let j = 0; j < m; j++) {
      const [lo, hi] = map[j]; cnt.fill(0); for (let i = lo; i <= hi; i++) cnt[tv[i]]++;
      const k = hi - lo + 1;
      for (let v = 0; v < NV; v++) V[v][j] = v === VI.MBP || v === VI.FV ? (cnt[v] ? 1 : 0) : cnt[v] / k;
      // where the clip is silent the mouth rests, whatever the text says (but a closure is silent: it stays)
      const g = clamp((level[j] - 0.03) / 0.08);
      if (g < 1) { for (let v = 0; v < NV; v++) if (v !== VI.rest && v !== VI.MBP) V[v][j] *= g; V[VI.rest][j] += 1 - g; }
    }
    this.textAt = Float32Array.from(map, ([lo, hi]) => Math.max(0, (lo + hi) / 2 / FPS - ALIGN_LEAD));
    // when the voice reaches each character: the first clip frame showing that text time
    this.chars = this.text.length; this.marks = new Float32Array(marks.length);
    for (let c = 0, j = 0; c < marks.length; c++) { const want = marks[c] * FPS; while (j < m - 1 && map[j][1] < want) j++; this.marks[c] = j / FPS; }
    this.finish(V, level);
    this.duration = len / sr;
  }
  // dynamic time warping of the text's expected loudness (n frames) onto the clip's (m frames) → [lo, hi] text frames per clip frame
  warp(et, ea, n, m) {
    const B = Math.max(40, Math.min(DTW_BAND, Math.round(0.3 * Math.max(n, m)))), r = n / m;
    const straight = () => Array.from({ length: m }, (_, j) => { const i = Math.min(n - 1, Math.floor(j * r)); return [i, Math.min(n - 1, Math.max(i, Math.floor((j + 1) * r) - 1))]; }); // (a plain stretch)
    if (m * (2 * B + 1) > DTW_MAX) return straight();
    const W = 2 * B + 1, D = new Float32Array(m * W).fill(Infinity), P = new Uint8Array(m * W); // D[j][i - (centre(j) - B)]
    const c0 = (j) => Math.round(j * r) - B, at = (j, i) => { const k = i - c0(j); return k >= 0 && k < W ? j * W + k : -1; };
    for (let j = 0; j < m; j++) {
      const lo = Math.max(0, c0(j)), hi = Math.min(n - 1, c0(j) + W - 1);
      for (let i = lo; i <= hi; i++) {
        const d = Math.abs(et[i] - ea[j]), here = at(j, i);
        if (i === 0 && j === 0) { D[here] = d; continue; }
        let best = Infinity, from = 0, q;
        if (i > 0 && j > 0 && (q = at(j - 1, i - 1)) >= 0 && D[q] < best) { best = D[q]; from = 1; }
        if (j > 0 && (q = at(j - 1, i)) >= 0 && D[q] + DTW_STEP < best) { best = D[q] + DTW_STEP; from = 2; } // the text holds a frame
        if (i > 0 && (q = at(j, i - 1)) >= 0 && D[q] + DTW_STEP < best) { best = D[q] + DTW_STEP; from = 3; } // the text moves on a frame
        D[here] = d + best; P[here] = from;
      }
    }
    const map = Array.from({ length: m }, () => [n, -1]);
    let i = n - 1, j = m - 1;
    if (at(j, i) < 0 || !Number.isFinite(D[at(j, i)])) return straight();
    for (;;) {
      const s = map[j]; if (i < s[0]) s[0] = i; if (i > s[1]) s[1] = i;
      if (i === 0 && j === 0) break;
      const p = P[at(j, i)]; if (p === 1) { i--; j--; } else if (p === 2) j--; else i--;
      if (i < 0 || j < 0) break;
    }
    for (let k = 0; k < m; k++) if (map[k][1] < 0) map[k] = k ? [map[k - 1][1], map[k - 1][1]] : [0, 0];
    return map;
  }
}

// live input: an AnalyserNode on a microphone (or any node); same reading, frame by frame, no look-ahead.
// o.heard: the node is being played out loud (a voice line, not a microphone), so the reading is held back until the
// sound it was taken from is heard (outputLag), less the reading's own lag (half the analyser's window) and the
// mouth's easing (Talker), which already put it some 50 ms behind. o.clock: () => ms (performance.now).
// Its running averages (the loudness it measures against, the speaker's formants, the decay of the emphasis) ease by
// the time that has passed, not by the reading: at(dt) / read(dt) with the frame's seconds (or, without them, the
// time since the last reading, by the clock), so a 144 Hz screen and a 30 Hz one read the same voice the same way
// (the time constants are what the old per-reading rates were at 60 a second).
// at() and read() return an object of their own that the next reading fills again (copy it to keep it).
// dispose() unplugs the analyser from the node (Talker.stop does it); reading again plugs it back in.
const LIVE_LAG = 0.05, REF_T = 16.66, NORM_T = 1.66, CLOSE_T = 0.167, PREV_T = 0.158; // (s: the loudness reference's decay · the formants' learning · how soon after a voiced reading a drop is a closure · the emphasis baseline)
const rest = () => ({ mouth: mouthFrom({}), vis: 'rest', open: 0, wide: 0, emph: 0, level: 0 });
export class LiveLipSync {
  constructor(ctx, node, o = {}) {
    this.ctx = ctx; this.node = node; this.heard = !!o.heard; this.hist = []; this.pool = []; this.clock = o.clock || null;
    this.an = ctx.createAnalyser(); this.an.fftSize = 2048; this.an.smoothingTimeConstant = 0.3; node.connect(this.an); this.off = false;
    this.f = new Float32Array(1024); this.t = new Float32Array(2048); this.hz = ctx.sampleRate / 2048; this.sr = ctx.sampleRate;
    this.ref = 0.02; this.prev = 0; this.norm = { F1: 550, F2: 1600 }; this.voicedAgo = 99; this.w = new Float32Array(NV);
    // (scratch, so a reading makes no garbage)
    this.mag = new Float32Array(1024); this.bd = new Array(5); this.fm = [NaN, NaN]; this.fs = formantScratch(512); this.xd = new Float32Array(1024);
    this.fr = { level: 0, lo: 0, mi: 0, hi: 0, hc: 0, hv: 0, F1: NaN, F2: NaN }; this.ww = {}; this.out = rest(); this.rest = rest(); this.lastT = null;
  }
  now() { return this.clock ? this.clock() / 1000 : now(); }
  dispose() { if (this.off) return; try { this.node.disconnect(this.an); } catch (e) { /* already unplugged */ } this.off = true; }
  at(dt) {
    if (!this.heard) return this.read(dt);
    const lag = outputLag(this.ctx) - LIVE_LAG, H = this.hist;
    if (lag < 0.005) { while (H.length) this.pool.push(H.pop()); return this.read(dt); }
    const t = this.now(), want = t - lag, e = this.pool.pop() || { t: 0, r: rest() };
    e.t = t; this.read(dt, e.r); H.push(e);
    while (H.length > 1 && H[1].t <= want) this.pool.push(H.shift());
    return H[0].t <= want ? H[0].r : this.rest;
  }
  // dt: seconds since the last reading (else measured by the clock); out: the object to fill (else this reading's own)
  read(dt, out = this.out) {
    if (this.off) { try { this.node.connect(this.an); } catch (e) { /* the node is gone */ } this.off = false; }
    const tn = this.now(); if (!(dt >= 0)) dt = this.lastT === null ? 1 / 60 : clamp(tn - this.lastT, 0, 0.25); this.lastT = tn;
    this.an.getFloatTimeDomainData(this.t); this.an.getFloatFrequencyData(this.f);
    let e = 0; for (let i = 0; i < this.t.length; i++) e += this.t[i] * this.t[i]; const rms = Math.sqrt(e / this.t.length);
    this.ref = Math.max(this.ref * Math.exp(-dt / REF_T), rms * 0.9, 0.01);
    const mag = this.mag; for (let k = 0; k < mag.length; k++) mag[k] = Math.pow(10, this.f[k] / 20);
    const [lo, mi, hi, hc, hv] = bands(mag, this.hz, this.bd), level = Math.min(1.2, rms / this.ref);
    const seg = this.t.subarray(this.t.length - Math.round(this.sr * 0.03)), D = Math.max(1, Math.round(this.sr / 11025)), nd = Math.min(this.xd.length, Math.floor(seg.length / D)), xd = this.xd.subarray(0, nd);
    for (let i = 0; i < nd; i++) { let s = 0; for (let j = 0; j < D; j++) s += seg[i * D + j]; xd[i] = s / D; } // (decimated to ~11 kHz, as decimate)
    const [F1, F2] = formants(xd, this.sr / D, this.fm, this.fs);
    const fr = this.fr; fr.level = level; fr.lo = lo; fr.mi = mi; fr.hi = hi; fr.hc = hc; fr.hv = hv; fr.F1 = F1; fr.F2 = F2;
    if (level > 0.3 && Number.isFinite(F1) && Number.isFinite(F2)) { const k = 1 - Math.exp(-dt / NORM_T); this.norm.F1 += (F1 - this.norm.F1) * k; this.norm.F2 += (F2 - this.norm.F2) * k; }
    const w = classify(fr, this.norm, this.w);
    // a sudden drop just after speech is most often a closure: shut the lips
    if (level > 0.3) this.voicedAgo = 0; else this.voicedAgo += dt;
    if (level < 0.14 && this.voicedAgo < CLOSE_T) { w.fill(0); w[VI.MBP] = 0.6; w[VI.etc] = 0.4; }
    const ww = this.ww; for (let i = 0; i < NV; i++) ww[VISEME_NAMES[i]] = w[i];
    const mouth = mouthFrom(ww, out.mouth || (out.mouth = {}));
    mouth.jaw *= 0.55 + 0.6 * Math.min(1, level); mouth.press = Math.max(mouth.press, Math.min(1, w[VI.MBP] * 1.6)); mouth.tuck = Math.max(mouth.tuck, Math.min(1, w[VI.FV] * 1.5));
    let best = 0; for (let i = 1; i < NV; i++) if (w[i] > w[best]) best = i;
    const emph = Math.max(0, level - this.prev) * 3; this.prev += (level - this.prev) * (1 - Math.exp(-dt / PREV_T));
    out.vis = VISEME_NAMES[best]; out.open = mouth.jaw * (1 - mouth.press); out.wide = mouth.wide - mouth.round; out.emph = Math.min(1, emph); out.level = level;
    return out;
  }
}

// the browser's speechSynthesis.speak(u) (mouthed by Talker.sayUtterance) → resolves when the line has been said: when the voice ends, or, if it never says so, a
// while after it should have (counted from when it started: a line may wait its turn behind another)
export function utter(u, dur) {
  return new Promise((ok) => {
    let done = false, t = 0; const fin = () => { if (!done) { done = true; clearTimeout(t); ok(); } };
    u.addEventListener('end', fin); u.addEventListener('error', fin);
    u.addEventListener('start', () => { clearTimeout(t); t = setTimeout(fin, dur * 1000 + 2500); });
    t = setTimeout(fin, dur * 1000 + 10000); speechSynthesis.speak(u);
  });
}
// drives a face rig (facemesh.js, or the style lab's face.js) and its head: speech from a clip, a line of
// text or live input, blinks, nods, brows, and the expressions (expressions.js):
//   • a line's own timeline (say(…, ex) / sayText(text, { ex })), its times stretched to the line as it is actually said,
//     held for a moment after the last word;
//   • otherwise the held expression (talker.expr: the creator's buttons and sliders), or what the body is doing
//     (talker.animExpr: the Animator's clip timeline, anims.js);
// the face eases from one to the next, and while a line is said the speech keeps the mouth.
// How the speech and the face share it: the resting smile (o.smile, 0.3) gives way to any sour expression (a frown, an
// angry or sad brow, a sneer), and, with the expression's own smile, smirk and sneer, to lips busy rounding or pressed
// shut; the lift a stressed syllable gives the brows goes into whichever brow the face is wearing (an angry man's
// emphasis knits his brows, it doesn't raise them). Blinks drop fast and lift slower, are sometimes only half-way, and
// come more often with a big shift of the eyes and at a pause in the speech.
// o: { smile, droop, wander (gaze.js), clock: () => ms (performance.now: what a text line runs on — a capture or a
// test steps its own), rng: () => 0..1 (Math.random: blinks and the eyes' picks; a seeded one repeats them) }.
// talker.cur: the reading this frame (an object reused frame to frame).
const SOUR = ['frown', 'browAngry', 'browSad', 'sneer'], LIPS_EX = ['smile', 'smirk', 'sneer'];
export class Talker {
  constructor(rig, headGroup, o = {}) {
    this.F = rig; this.headG = headGroup; this.base = headGroup.rotation.clone(); this.o = o;
    this.clock = o.clock || null; this.rng = o.rng || Math.random; this.lc = null; // (lc: a line's own clock, sayText's o.clock)
    this.v = { blink: 0, brow: 0, smile: o.smile ?? 0.3, droop: o.droop ?? 0 };
    this.m = mouthFrom({});
    this.nextBlink = 1 + this.rng() * 2; this.blinkT = -1; this.blinkA = 1; this.t = 0; this.nod = 0; this.src = null; this.clip = null; this.live = null; this.text = null;
    this.quietT = 0; this.voiced = false; // (a pause in the speech: how long it has been quiet, and whether there was speech before it)
    this.hold = null; // a viseme name (or weights) to hold, for charts and posing
    this.lineEx = null; this.animExpr = null; this.ev = {}; this.lastLine = null; this.tailT = 0; this.lineT = 0;
    this.textA = null; this.holdUntil = 0; // a text line runs on the wall clock from textA { wall, t } (not on the frames' dt, which a hitstop, slow motion or a slow frame would bend away from the voice) · holdUntil: waiting for the voice to start
    // where they're looking: a world point (THREE.Vector3) — you, in a conversation or close by — or null. The eyes go to it at once; the head
    // eases round towards it, but only as far as a neck turns (TURN_YAW / TURN_PITCH) — the eyes (facemesh.js setPose,
    // up to ±0.5 rad in their sockets) take it the rest of the way
    this.gaze = null; this.turn = { x: 0, y: 0 };
    // otherwise the eyes follow the body's animation (talker.anim, the model's Animator: anims.js GAZE) — to a
    // hand, a prop, a spot — or wander as it says (WANDER), each glance held 2–5 s (o.wander false: no wandering)
    this.anim = null; this.gz = new Gaze(headGroup, rig.eyes && rig.eyes[0], { ...o, rng: this.rng }); this.lookDown = 0; // (gaze.js)
    // (reused every frame: the reading, the expression's target, what goes to the rig)
    this._s = { open: 0, wide: 0, emph: 0, level: 0, mouth: mouthFrom({}), vis: 'rest' }; this._rest = { open: 0, wide: 0, emph: 0, level: 0, mouth: mouthFrom({}), vis: 'rest' };
    this._tg = {}; this._p = {}; this._hw = {}; this._chain = undefined;
  }
  // seconds on the talker's clock (a text line's own, if it was given one)
  now() { const c = this.lc || this.clock; return c ? c() / 1000 : now(); }
  // a line's expression timeline ({ d, k } or "Stern@0 Smile@1.2 /3.4"), for what is said next
  express(ex) { this.lineEx = parseEx(ex); this.lineT = 0; }
  // say a clip (a LipSync, an AlignedLipSync, or any MouthTrack with .audio) on the audio context ctx, into dest, when s
  // from now. The mouth follows the sound as it is heard, and finishes when the heard sound does (not when the context
  // has worked the last of it out, which is the output's latency — up to a third of a second on Bluetooth — sooner).
  // A track with no audio is mouthed on the context's clock all the same (the sound played some other way, from when).
  say(clip, ctx, dest = ctx.destination, when = 0, ex = null) {
    this.stop(); this.express(ex); this.gz.lineStart();
    const t0 = ctx.currentTime + 0.05 + when; let s = null;
    if (clip.audio) {
      s = ctx.createBufferSource(); s.buffer = clip.audio; s.connect(dest); s.start(t0);
      s.onended = () => { try { s.disconnect(); } catch (e) { /* gone */ } if (this.src === s) this.src = null; }; // (only the node: the mouth runs on to the heard end, update)
    }
    this.src = s; this.clip = clip; this.ctx = ctx; this.t0 = t0;
    return s;
  }
  // mouth a line with no audio (o: { lang, rate, duration, ex, start: seconds into the line to begin from (a seek),
  // clock: () => ms for this line alone }); returns the track (its .duration says how long it takes)
  sayText(text, o = {}) {
    this.stop(); this.express(o.ex); this.gz.lineStart(); this.lc = o.clock || null;
    this.text = text instanceof MouthTrack ? text : new TextLipSync(text, o); const st = Math.max(0, +o.start || 0);
    this.textT = st; this.textA = { wall: this.now(), t: st }; return this.text;
  }
  // mouth a line the browser's speech synthesis is about to say (a SpeechSynthesisUtterance, before speechSynthesis.speak(u)).
  // The mouth waits, shut, for the voice to start (it may be queued behind another line, or slow to load), is put back
  // in step at each word the voice reports (boundary events: not every voice sends them; between them it keeps the pace
  // the voice has shown), and closes when the voice ends. o: as sayText (o.duration: the guess at how long it takes;
  // o.wait: how long to wait for the voice before mouthing on the guess anyway, 8 s). → the track
  sayUtterance(u, o = {}) {
    const track = this.sayText(o.track || u.text, o), S = { u, wall: null, rate: 1 }, mine = () => this.text === track && this.sync === S;
    this.sync = S; this.textA = null; this.holdUntil = this.now() + (o.wait ?? 8);
    const go = (again) => { if (S.wall === null || again) { S.wall = this.now(); this.holdUntil = 0; this.textT = 0; this.textA = { wall: S.wall, t: 0 }; } };
    u.addEventListener('start', () => { if (mine()) go(true); }); // (even after giving up waiting: from the top, with the voice)
    u.addEventListener('boundary', (e) => {
      if (!mine() || (e.name && e.name !== 'word')) return;
      go(); const tt = track.timeAt(e.charIndex || 0), el = this.now() - S.wall;
      if (el > 0.3 && tt > 0.2) S.rate += (clamp(tt / el, 0.5, 2) - S.rate) * 0.6; // (the voice's pace against the guess, eased: one word is a rough measure)
      this.textT = tt; this.textA = { wall: this.now(), t: tt }; // (back in step with the voice, from this word on)
    });
    u.addEventListener('end', () => { if (mine()) { this.text = null; this.sync = null; } });
    u.addEventListener('error', (e) => {
      if (!mine()) return;
      if (e.error === 'interrupted' || e.error === 'canceled') { this.text = null; this.sync = null; }
      else { this.sync = null; this.holdUntil = 0; if (!this.textA) this.textA = { wall: this.now(), t: 0 }; } // (no voice after all: mouth it on the guess, as with no sound)
    });
    return track;
  }
  listen(live) { this.halt(live); this.live = live; this.gz.lineStart(); }
  stop() { this.halt(null); }
  // (keep: a live reading not to unplug — listen() handed the one it is already on)
  halt(keep) {
    if (this.src) { try { this.src.stop(); } catch (e) {} }
    if (this.live && this.live !== keep && this.live.dispose) this.live.dispose(); // (its analyser off the node: reading it again plugs it back in)
    this.src = null; this.clip = null; this.live = null; this.text = null; this.lineEx = null; this.sync = null; this.textA = null; this.holdUntil = 0; this.lc = null;
  }
  get speaking() { return !!(this.clip || this.live || this.text); }
  blink(amp = 1) { this.blinkT = 0; this.blinkA = amp; }
  // from the head down to the eyes' parent: the matrices to bring up to date once the head has turned (null: the eyes
  // aren't under the head — the style lab's rig — so they're worked out from the root as before)
  chain() {
    if (this._chain !== undefined) return this._chain;
    const e = this.F.eyes && this.F.eyes[0], out = [];
    for (let p = e && e.parent; p; p = p.parent) { if (p === this.headG) return (this._chain = out.reverse()); out.push(p); }
    return (this._chain = null);
  }
  // t: optional clip time to show (scrubbing without playing)
  update(dt, t = null) {
    dt = Math.max(0, dt); // (a negative step would throw the head's easing out: 1 - exp(-dt·k) > 1)
    this.t += dt;
    const R = this.rng, out = this._s;
    let s = null, lt = null, ld = 0; // (lt, ld: how far into the line, and how long it is)
    if (t !== null && this.scrub) { s = this.scrub.at(t, out); lt = t; ld = this.scrub.duration; }
    else if (this.clip) { // (as it is heard, not as it is worked out: and over when the heard sound is)
      lt = heardTime(this.ctx) - this.t0; ld = this.clip.duration; s = this.clip.at(lt, out);
      if (lt > ld) { this.clip = null; if (this.src) { try { this.src.disconnect(); } catch (e) { /* */ } this.src = null; } }
    }
    else if (this.text) {
      const S = this.sync, n = this.now();
      if (this.holdUntil && n < this.holdUntil) { /* waiting for the voice: the mouth stays shut */ }
      else {
        if (!this.textA) { this.textA = { wall: this.holdUntil || n, t: this.textT || 0 }; if (S) S.wall = this.textA.wall - this.textA.t; } // (gave up waiting: on the guess, from the top — or a line handed over mid-way, talker.text / textT copied to a new Talker: from where it had got to)
        this.holdUntil = 0;
        this.textT = this.textA.t + (n - this.textA.wall) * (S ? S.rate : 1); lt = this.textT; ld = this.text.duration; s = this.text.at(this.textT, out);
        // a voice that runs past the guess keeps the line (shut) until it ends, for a while
        if (this.textT > this.text.duration + (S ? 3 : 0)) { this.text = null; this.sync = null; this.lc = null; }
      }
    }
    else if (this.live) s = this.live.at(dt);
    if (this.hold) {
      let w = this.hold; if (typeof w === 'string') { const hw = this._hw; for (const k in hw) delete hw[k]; hw[w] = 1; w = hw; }
      s = out; mouthFrom(w, s.mouth); s.emph = 0; s.level = 0;
    }
    if (!s) s = this._rest;
    this.cur = s;
    // the mouth eases to its target: closing and the lip shapes snap faster than the jaw swings
    const v = this.v, m = this.m;
    for (const k of MOUTH_KEYS) { const r = k === 'press' || k === 'tuck' ? 45 : k === 'jaw' ? 28 : 34, kk = 1 - Math.exp(-dt * r); m[k] += (s.mouth[k] - m[k]) * kk; }
    v.brow += (Math.min(1, s.emph * 1.5) - v.brow) * (1 - Math.exp(-dt * 8));
    // blinks: every 2–5 s, quicker while talking, now and then only half-way; and often at a pause in the speech (a
    // breath between phrases), the moment it has been quiet a little after speaking
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.blinkT < 0) { this.blink(blinkAmp(R)); this.nextBlink = (this.speaking ? 1.5 : 2.5) + R() * 3; }
    if (this.speaking && (s.level || 0) < 0.06) {
      const was = this.quietT; this.quietT += dt;
      if (was < 0.12 && this.quietT >= 0.12 && this.voiced) { this.voiced = false; if (this.blinkT < 0 && R() < 0.5) { this.blink(1); this.nextBlink = Math.max(this.nextBlink, 1.2); } }
    } else { this.quietT = 0; if ((s.level || 0) > 0.3) this.voiced = true; }
    if (this.blinkT >= 0) { this.blinkT += dt; v.blink = blinkAt(this.blinkT, this.blinkA); if (this.blinkT > BLINK_T) { this.blinkT = -1; v.blink = 0; } }
    // the expression: the line's timeline while it is said (and a moment after), else the held one, else the body's
    let tgt;
    if (this.lineEx && lt !== null && this.speaking) { const sc = this.lineEx.d && ld ? ld / this.lineEx.d : 1; const L = this.lastLine || (this.lastLine = { k: null, sc: 1, t: 0 }); L.k = this.lineEx.k; L.sc = sc; L.t = Math.max(0, lt); tgt = exprAt(L.k, L.t, { scale: sc, into: this._tg }); this.tailT = 0.7; }
    else if (this.lastLine && this.tailT > 0) { // the line's timeline runs on a moment past the last word (so a wink still ends on time)
      this.tailT -= dt; const L = this.lastLine; L.t += dt; tgt = exprAt(L.k, L.t, { scale: L.sc, into: this._tg }); if (this.tailT <= 0) this.lastLine = null; }
    else tgt = some(this.expr) ? this.expr : this.animExpr || NONE;
    // the head: a slow drift, a nod on each stressed syllable, a tilt with the brows — turned towards where the eyes go (set
    // before the eyes are aimed, so they aim from where the head now is). The head's world matrix (and all above it) is
    // worked out once, here; after the head turns only it and the few groups down to the eyes are brought up to date
    // (the gaze, lookDown and the rig's eyes are told they're fresh, rather than each working them out from the root again)
    this.nod += (s.emph - this.nod) * (1 - Math.exp(-dt * 10));
    const h = this.headG, b = this.base, T = this.t, tn = this.turn;
    let ty = 0, tx = 0;
    h.updateWorldMatrix(true, false);
    const gz = this.gz; gz.at = this.gaze; const look = gz.update(dt, this.anim, true), fw = gz.follow;
    if (gz.shift && this.blinkT < 0 && R() < shiftBlink(gz.shiftA)) this.blink(1); // (a blink often goes with a shift of the eyes: the bigger, the likelier)
    if (look && fw > 0 && h.parent) {
      const d = h.parent.worldToLocal((this._gv || (this._gv = look.clone())).copy(look)).sub(h.position); // from the neck, in the torso's frame (its matrix fresh from above)
      ty = clamp((Math.atan2(d.x, d.z) - b.y) * fw, -TURN_YAW, TURN_YAW);
      tx = clamp((-Math.atan2(d.y, Math.hypot(d.x, d.z)) - b.x) * fw, -TURN_PITCH, TURN_PITCH);
    }
    const kt = 1 - Math.exp(-dt * 4.5); tn.y += (ty - tn.y) * kt; tn.x += (tx - tn.x) * kt;
    h.rotation.order = 'YXZ'; // (turn, then nod about the turned head's own axis)
    h.rotation.set(b.x + tn.x + Math.sin(T * 0.7) * 0.025 + this.nod * 0.09 - m.jaw * 0.03, b.y + tn.y + Math.sin(T * 0.43) * 0.05, b.z + Math.sin(T * 0.31) * 0.02 + v.brow * 0.02);
    const ch = this.chain(), fresh = !!ch;
    if (fresh) { h.updateWorldMatrix(false, false); for (const o of ch) o.updateWorldMatrix(false, false); }
    if (this.F.set) this.F.look = look;
    this.gz.measureDown(look, dt, fresh); this.lookDown = this.gz.lookDown; // (a hand under the chin: the eyes on down, lids lowered)
    const ev = this.ev, ke = 1 - Math.exp(-dt * 12), kb = 1 - Math.exp(-dt * 40); // (lids quicker: the timelines time their own winks)
    for (const k in tgt) if (!(k in ev)) ev[k] = 0;
    for (const k in ev) { ev[k] += ((tgt[k] || 0) - ev[k]) * (k === 'blinkL' || k === 'blinkR' ? kb : ke); if (!(k in tgt) && Math.abs(ev[k]) < 1e-3) delete ev[k]; }
    // the resting smile: less while talking, less with the lips busy (a pucker or a press can't smile as wide), and none
    // at all under a sour face (a frown, an angry or a sad brow, a sneer — sad, angry, in pain or dead don't smile)
    const busy = 1 - 0.5 * Math.max(m.round, m.press);
    let sour = 0; for (const k of SOUR) sour = Math.max(sour, ev[k] || 0);
    const smile = v.smile * (this.speaking ? 0.6 : 1) * busy * (1 - clamp(sour));
    if (this.F.set) { // a face mesh (facemesh.js): the talking on top of the expression
      const P = this._p; for (const k in P) delete P[k];
      for (const k in ev) P[k] = ev[k];
      if (this.speaking) {
        for (const k of MOUTH_EXPR_KEYS) if (P[k]) P[k] *= 0.25; // the speech has the mouth
        for (const k of LIPS_EX) if (P[k]) P[k] *= busy; // (and the expression's smile, smirk and sneer give way to the lip shapes, as the resting smile does)
      }
      // a stressed syllable's lift goes into the brow the face is wearing: knitted further if angry, raised further at the
      // middle if sad, raised if neither (or if raised is what it's doing)
      const bu = P.browUp || 0, ba = P.browAngry || 0, bs = P.browSad || 0;
      let brow = Math.max(v.brow, bu);
      if (Math.max(ba, bs) > Math.max(0.15, bu)) { const k = ba >= bs ? 'browAngry' : 'browSad'; P[k] += v.brow * (1 - P[k]) * 0.8; brow = bu; }
      const mx = (k) => Math.max(m[k], P[k] || 0);
      this.F._tk = typeof performance !== 'undefined' ? performance.now() : Date.now(); // (the Animator leaves a face a talker is driving)
      P.eyesDown = P.eyesDown || 0; P.jaw = mx('jaw'); P.wide = mx('wide'); P.round = mx('round'); P.press = mx('press'); P.tuck = mx('tuck'); P.part = mx('part');
      P.tongue = mx('tongue'); P.tongueOut = mx('tongueOut'); P.blink = v.blink; P.lookDown = this.lookDown; P.brow = brow; P.smile = Math.max(smile, P.smile || 0); P.droop = v.droop; P.fresh = fresh;
      this.F.set(P);
    } else {
      const P = this._p; for (const k in P) delete P[k];
      for (const k of MOUTH_KEYS) P[k] = m[k];
      P.open = m.jaw; P.blink = v.blink; P.brow = v.brow; P.smile = smile; P.droop = v.droop;
      setFace(this.F, P);
    }
  }
}
const NONE = Object.freeze({});
function some(o) { if (o) for (const k in o) return true; return false; }
