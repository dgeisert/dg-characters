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
import { Gaze } from './gaze.js';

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
export function bands(mag, hz) {
  let lo = 0, mi = 0, hi = 0, hw = 0, hc = 0, hv = 0;
  for (let k = 1; k < mag.length; k++) {
    const f = k * hz, e = mag[k] * mag[k];
    if (f >= 150 && f < 900) lo += e; else if (f >= 900 && f < 2500) mi += e;
    if (f >= 3000 && f < 8000) hi += e;
    if (f >= 2500 && f < 10000) { hw += e; hc += e * f; if (f >= 5000) hv += e; }
  }
  return [lo, mi, hi, hw > 0 ? hc / hw : 0, hw > 0 ? hv / hw : 0];
}

// formants by linear prediction: the frame (decimated to ~11 kHz) → the spectral envelope's peaks → [F1, F2] in Hz
// (NaN where it can't tell)
const LPC_P = 10, ENV_N = 160;
export function formants(x, sr) {
  const n = x.length; if (n < 64) return [NaN, NaN];
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = (x[i] - 0.94 * (i ? x[i - 1] : 0)) * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (n - 1)));
  const r = new Float64Array(LPC_P + 1);
  for (let k = 0; k <= LPC_P; k++) { let s = 0; for (let i = k; i < n; i++) s += y[i] * y[i - k]; r[k] = s; }
  if (r[0] < 1e-9) return [NaN, NaN];
  r[0] *= 1.0001;
  const a = new Float64Array(LPC_P + 1), t = new Float64Array(LPC_P + 1); a[0] = 1; let err = r[0];
  for (let i = 1; i <= LPC_P; i++) { // Levinson-Durbin
    let acc = r[i]; for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / err; t.set(a); for (let j = 1; j < i; j++) a[j] = t[j] + k * t[i - j]; a[i] = k; err *= 1 - k * k; if (err <= 0) return [NaN, NaN];
  }
  const env = new Float32Array(ENV_N), fmax = Math.min(sr / 2, 4000);
  for (let q = 0; q < ENV_N; q++) {
    const w = Math.PI * (q / ENV_N) * fmax / (sr / 2); let re = 0, im = 0;
    for (let j = 0; j <= LPC_P; j++) { re += a[j] * Math.cos(w * j); im -= a[j] * Math.sin(w * j); }
    env[q] = 1 / (re * re + im * im + 1e-12);
  }
  const peaks = [];
  for (let q = 1; q < ENV_N - 1; q++) if (env[q] > env[q - 1] && env[q] >= env[q + 1]) peaks.push((q / ENV_N) * fmax);
  const F1 = peaks.find((f) => f >= 200 && f <= 1100);
  const F2 = F1 === undefined ? undefined : peaks.find((f) => f > F1 + 250 && f >= 750 && f <= 3200);
  return [F1 ?? NaN, F2 ?? NaN];
}

// decimate a signal to ~11 kHz (box-filtered) for the formant analysis
function decimate(x, sr) { const D = Math.max(1, Math.round(sr / 11025)), n = Math.floor(x.length / D), y = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < D; j++) s += x[i * D + j]; y[i] = s / D; } return [y, sr / D]; }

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

// viseme tracks (V[viseme][frame]) and loudness → the mouth controls per frame, the dominant viseme, emphasis
export class MouthTrack {
  finish(V, level, emphRaw = null) {
    const frames = this.frames = level.length; this.duration = this.duration ?? frames / FPS;
    // smoothing: lips lead the sound; closures stay crisp and are held at least a few frames so they read
    const S = V.map((a, i) => { const n = VISEME_NAMES[i]; return n === 'MBP' || n === 'FV' ? smooth(dilate(a, 1), 1, 3) : smooth(a, 3, 6); });
    this.V = S; this.level = smooth(level, 2, 2);
    const M = this.M = {}; for (const k of MOUTH_KEYS) M[k] = new Float32Array(frames);
    this.vis = new Uint8Array(frames);
    const w = {};
    for (let f = 0; f < frames; f++) {
      let best = 0;
      for (let i = 0; i < NV; i++) { w[VISEME_NAMES[i]] = S[i][f]; if (S[i][f] > S[best][f]) best = i; }
      this.vis[f] = best;
      const m = mouthFrom(w), loud = 0.55 + 0.6 * Math.min(1, this.level[f]);
      // the closures need their full weight, not their share of the blend
      m.press = Math.max(m.press, Math.min(1, S[VI.MBP][f] * 1.6)); m.tuck = Math.max(m.tuck, Math.min(1, S[VI.FV][f] * 1.5));
      for (const k of MOUTH_KEYS) M[k][f] = k === 'jaw' ? m.jaw * loud : m[k];
    }
    // the old two-number mouth for meters and simple rigs
    this.open = new Float32Array(frames); this.wide = new Float32Array(frames);
    for (let f = 0; f < frames; f++) { this.open[f] = M.jaw[f] * (1 - M.press[f]); this.wide[f] = clamp(M.wide[f] - M.round[f], -1, 1); }
    // emphasis: where the loudness envelope climbs fast (the stressed syllables)
    const env = smooth(level, 8, 8), emph = emphRaw || new Float32Array(frames);
    if (!emphRaw) for (let f = 4; f < frames; f++) emph[f] = Math.max(0, env[f] - env[f - 4]) * 4;
    this.emph = smooth(emph, 6, 6);
    return this;
  }
  at(t) {
    const p = t * FPS, i = Math.floor(p), u = p - i;
    if (!(i >= 0 && i < this.frames - 1)) return { open: 0, wide: 0, emph: 0, level: 0, mouth: mouthFrom({}), vis: 'rest' };
    const L = (a) => a[i] * (1 - u) + a[i + 1] * u, mouth = {};
    for (const k of MOUTH_KEYS) mouth[k] = L(this.M[k]);
    return { open: L(this.open), wide: L(this.wide), emph: Math.min(1, L(this.emph)), level: L(this.level), mouth, vis: VISEME_NAMES[this.vis[u < 0.5 ? i : i + 1]] };
  }
  // the weight of each viseme at t (for meters)
  weights(t) { const f = Math.round(t * FPS); return Object.fromEntries(VISEME_NAMES.map((n, i) => [n, this.V[i][f] || 0])); }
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
export class TextLipSync extends MouthTrack {
  constructor(text, o = {}) {
    super();
    const marks = [], seq = textToVisemes(text, { ...o, marks });
    let total = seq.reduce((a, s) => a + s.d, 0);
    const k = o.duration ? o.duration / total : 1; total *= k;
    this.marks = Float32Array.from(marks, (m) => m * k); this.chars = String(text).length;
    const frames = Math.max(2, Math.ceil(total * FPS) + 2), V = VISEME_NAMES.map(() => new Float32Array(frames)), level = new Float32Array(frames), emph = new Float32Array(frames);
    let t = 0;
    for (const s of seq) {
      const f0 = Math.round(t * FPS), f1 = Math.max(f0 + 1, Math.round((t + s.d * k) * FPS)), vow = s.v === 'AI' || s.v === 'E' || s.v === 'O' || s.v === 'U';
      for (let f = f0; f < f1 && f < frames; f++) { V[VI[s.v]][f] = 1; level[f] = s.v === 'rest' ? 0 : vow ? 0.85 + 0.15 * s.stress : 0.5; }
      if (s.stress) emph[f0] = 1;
      t += s.d * k;
    }
    this.text = text; this.duration = total;
    this.finish(V, level, emph);
  }
  // when the track reaches character i of the text (a speech synthesiser's word boundary: its charIndex)
  timeAt(i) {
    const M = this.marks, n = M.length - 1; if (n < 1) return 0;
    const j = Math.round(clamp(i, 0, this.chars) * n / Math.max(1, this.chars)); // (the same index, unless the text changed length as it was read)
    return M[Math.min(n, j)];
  }
}

// live input: an AnalyserNode on a microphone (or any node); same reading, frame by frame, no look-ahead.
// o.heard: the node is being played out loud (a voice line, not a microphone), so the reading is held back until the
// sound it was taken from is heard (outputLag), less the reading's own lag (half the analyser's window) and the
// mouth's easing (Talker), which already put it some 50 ms behind
const LIVE_LAG = 0.05, REST = () => ({ mouth: mouthFrom({}), vis: 'rest', open: 0, wide: 0, emph: 0, level: 0 });
export class LiveLipSync {
  constructor(ctx, node, o = {}) {
    this.ctx = ctx; this.heard = !!o.heard; this.hist = [];
    this.an = ctx.createAnalyser(); this.an.fftSize = 2048; this.an.smoothingTimeConstant = 0.3; node.connect(this.an);
    this.f = new Float32Array(1024); this.t = new Float32Array(2048); this.hz = ctx.sampleRate / 2048; this.sr = ctx.sampleRate;
    this.ref = 0.02; this.prev = 0; this.norm = { F1: 550, F2: 1600 }; this.voicedAgo = 99; this.w = new Float32Array(NV);
  }
  at() {
    const r = this.read();
    if (!this.heard) return r;
    const lag = outputLag(this.ctx) - LIVE_LAG, H = this.hist;
    if (lag < 0.005) { H.length = 0; return r; }
    const t = now(), want = t - lag; H.push([t, r]);
    while (H.length > 1 && H[1][0] <= want) H.shift();
    return H[0][0] <= want ? H[0][1] : REST();
  }
  read() {
    this.an.getFloatTimeDomainData(this.t); this.an.getFloatFrequencyData(this.f);
    let e = 0; for (const v of this.t) e += v * v; const rms = Math.sqrt(e / this.t.length);
    this.ref = Math.max(this.ref * 0.999, rms * 0.9, 0.01);
    const mag = this.f.map((d) => Math.pow(10, d / 20)), [lo, mi, hi, hc, hv] = bands(mag, this.hz), level = Math.min(1.2, rms / this.ref);
    const [xd, srd] = decimate(this.t.subarray(this.t.length - Math.round(this.sr * 0.03)), this.sr), [F1, F2] = formants(xd, srd);
    const fr = { level, lo, mi, hi, hc, hv, F1, F2 };
    if (level > 0.3 && Number.isFinite(F1) && Number.isFinite(F2)) { this.norm.F1 += (F1 - this.norm.F1) * 0.01; this.norm.F2 += (F2 - this.norm.F2) * 0.01; }
    const w = classify(fr, this.norm, this.w);
    // a sudden drop just after speech is most often a closure: shut the lips
    if (level > 0.3) this.voicedAgo = 0; else this.voicedAgo++;
    if (level < 0.14 && this.voicedAgo < 10) { w.fill(0); w[VI.MBP] = 0.6; w[VI.etc] = 0.4; }
    const ww = Object.fromEntries(VISEME_NAMES.map((n, i) => [n, w[i]])), mouth = mouthFrom(ww);
    mouth.jaw *= 0.55 + 0.6 * Math.min(1, level); mouth.press = Math.max(mouth.press, Math.min(1, w[VI.MBP] * 1.6)); mouth.tuck = Math.max(mouth.tuck, Math.min(1, w[VI.FV] * 1.5));
    let best = 0; for (let i = 1; i < NV; i++) if (w[i] > w[best]) best = i;
    const emph = Math.max(0, level - this.prev) * 3; this.prev = this.prev * 0.9 + level * 0.1;
    return { mouth, vis: VISEME_NAMES[best], open: mouth.jaw * (1 - mouth.press), wide: mouth.wide - mouth.round, emph: Math.min(1, emph), level };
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
export class Talker {
  constructor(rig, headGroup, o = {}) {
    this.F = rig; this.headG = headGroup; this.base = headGroup.rotation.clone(); this.o = o;
    this.v = { blink: 0, brow: 0, smile: o.smile ?? 0.3, droop: o.droop ?? 0 };
    this.m = mouthFrom({});
    this.nextBlink = 1 + Math.random() * 2; this.blinkT = -1; this.t = 0; this.nod = 0; this.src = null; this.clip = null; this.live = null; this.text = null;
    this.hold = null; // a viseme name (or weights) to hold, for charts and posing
    this.lineEx = null; this.animExpr = null; this.ev = {}; this.lastLine = null; this.tailT = 0; this.lineT = 0;
    this.textA = null; this.holdUntil = 0; // a text line runs on the wall clock from textA { wall, t } (not on the frames' dt, which a hitstop, slow motion or a slow frame would bend away from the voice) · holdUntil: waiting for the voice to start
    // where they're looking: a world point (THREE.Vector3) — you, in a conversation or close by — or null. The eyes go to it at once; the head
    // eases round towards it, but only as far as a neck turns (TURN_YAW / TURN_PITCH) — the eyes (facemesh.js setPose,
    // up to ±0.5 rad in their sockets) take it the rest of the way
    this.gaze = null; this.turn = { x: 0, y: 0 };
    // otherwise the eyes follow the body's animation (talker.anim, the model's Animator: anims.js GAZE) — to a
    // hand, a prop, a spot — or wander as it says (WANDER), each glance held 2–5 s (o.wander false: no wandering)
    this.anim = null; this.gz = new Gaze(headGroup, rig.eyes && rig.eyes[0], o); this.lookDown = 0; // (gaze.js)
  }
  // a line's expression timeline ({ d, k } or "Stern@0 Smile@1.2 /3.4"), for what is said next
  express(ex) { this.lineEx = parseEx(ex); this.lineT = 0; }
  say(clip, ctx, dest = ctx.destination, when = 0, ex = null) {
    this.stop(); this.express(ex); const s = ctx.createBufferSource(); s.buffer = clip.audio; s.connect(dest);
    const t0 = ctx.currentTime + 0.05 + when; s.start(t0);
    this.src = s; this.clip = clip; this.ctx = ctx; this.t0 = t0; s.onended = () => { if (this.src === s) { this.src = null; this.clip = null; } };
    return s;
  }
  // mouth a line with no audio (o: { lang, rate, duration }); returns the track (its .duration says how long it takes)
  sayText(text, o = {}) { this.stop(); this.express(o.ex); this.text = text instanceof MouthTrack ? text : new TextLipSync(text, o); this.textT = 0; this.textA = { wall: now(), t: 0 }; return this.text; }
  // mouth a line the browser's speech synthesis is about to say (a SpeechSynthesisUtterance, before speechSynthesis.speak(u)).
  // The mouth waits, shut, for the voice to start (it may be queued behind another line, or slow to load), is put back
  // in step at each word the voice reports (boundary events: not every voice sends them; between them it keeps the pace
  // the voice has shown), and closes when the voice ends. o: as sayText (o.duration: the guess at how long it takes;
  // o.wait: how long to wait for the voice before mouthing on the guess anyway, 8 s). → the track
  sayUtterance(u, o = {}) {
    const track = this.sayText(o.track || u.text, o), S = { u, wall: null, rate: 1 }, mine = () => this.text === track && this.sync === S;
    this.sync = S; this.textA = null; this.holdUntil = now() + (o.wait ?? 8);
    const go = (again) => { if (S.wall === null || again) { S.wall = now(); this.holdUntil = 0; this.textT = 0; this.textA = { wall: S.wall, t: 0 }; } };
    u.addEventListener('start', () => { if (mine()) go(true); }); // (even after giving up waiting: from the top, with the voice)
    u.addEventListener('boundary', (e) => {
      if (!mine() || (e.name && e.name !== 'word')) return;
      go(); const tt = track.timeAt(e.charIndex || 0), el = now() - S.wall;
      if (el > 0.3 && tt > 0.2) S.rate += (clamp(tt / el, 0.5, 2) - S.rate) * 0.6; // (the voice's pace against the guess, eased: one word is a rough measure)
      this.textT = tt; this.textA = { wall: now(), t: tt }; // (back in step with the voice, from this word on)
    });
    u.addEventListener('end', () => { if (mine()) { this.text = null; this.sync = null; } });
    u.addEventListener('error', (e) => {
      if (!mine()) return;
      if (e.error === 'interrupted' || e.error === 'canceled') { this.text = null; this.sync = null; }
      else { this.sync = null; this.holdUntil = 0; if (!this.textA) this.textA = { wall: now(), t: 0 }; } // (no voice after all: mouth it on the guess, as with no sound)
    });
    return track;
  }
  listen(live) { this.stop(); this.live = live; }
  stop() { if (this.src) { try { this.src.stop(); } catch (e) {} } this.src = null; this.clip = null; this.live = null; this.text = null; this.lineEx = null; this.sync = null; this.textA = null; this.holdUntil = 0; }
  get speaking() { return !!(this.clip || this.live || this.text); }
  // t: optional clip time to show (scrubbing without playing)
  update(dt, t = null) {
    dt = Math.max(0, dt); // (a negative step would throw the head's easing out: 1 - exp(-dt·k) > 1)
    this.t += dt;
    let s = null, lt = null, ld = 0; // (lt, ld: how far into the line, and how long it is)
    if (t !== null && this.scrub) { s = this.scrub.at(t); lt = t; ld = this.scrub.duration; }
    else if (this.clip) { lt = heardTime(this.ctx) - this.t0; ld = this.clip.duration; s = this.clip.at(lt); } // (as it is heard, not as it is worked out)
    else if (this.text) {
      const S = this.sync, n = now();
      if (this.holdUntil && n < this.holdUntil) { /* waiting for the voice: the mouth stays shut */ }
      else {
        if (!this.textA) { this.textA = { wall: this.holdUntil || n, t: this.textT || 0 }; if (S) S.wall = this.textA.wall - this.textA.t; } // (gave up waiting: on the guess, from the top — or a line handed over mid-way, talker.text / textT copied to a new Talker: from where it had got to)
        this.holdUntil = 0;
        this.textT = this.textA.t + (n - this.textA.wall) * (S ? S.rate : 1); lt = this.textT; ld = this.text.duration; s = this.text.at(this.textT);
        // a voice that runs past the guess keeps the line (shut) until it ends, for a while
        if (this.textT > this.text.duration + (S ? 3 : 0)) { this.text = null; this.sync = null; }
      }
    }
    else if (this.live) s = this.live.at();
    if (this.hold) s = { mouth: mouthFrom(typeof this.hold === 'string' ? { [this.hold]: 1 } : this.hold), emph: 0, level: 0 };
    if (!s) s = { mouth: mouthFrom({}), emph: 0, level: 0 };
    this.cur = s;
    // the mouth eases to its target: closing and the lip shapes snap faster than the jaw swings
    const v = this.v, m = this.m;
    for (const k of MOUTH_KEYS) { const r = k === 'press' || k === 'tuck' ? 45 : k === 'jaw' ? 28 : 34, kk = 1 - Math.exp(-dt * r); m[k] += (s.mouth[k] - m[k]) * kk; }
    v.brow += (Math.min(1, s.emph * 1.5) - v.brow) * (1 - Math.exp(-dt * 8));
    // blinks: every 2–5 s, quicker while talking; a blink takes 0.16 s
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.blinkT < 0) { this.blinkT = 0; this.nextBlink = (this.speaking ? 1.5 : 2.5) + Math.random() * 3; }
    if (this.blinkT >= 0) { this.blinkT += dt; v.blink = Math.sin(Math.min(1, this.blinkT / 0.16) * Math.PI); if (this.blinkT > 0.16) { this.blinkT = -1; v.blink = 0; } }
    // a held smile eases off while the lips are busy (a pucker or a press can't smile as wide)
    const smile = v.smile * (this.speaking ? 0.6 : 1) * (1 - 0.5 * Math.max(m.round, m.press));
    // the expression: the line's timeline while it is said (and a moment after), else the held one, else the body's
    let tgt;
    if (this.lineEx && lt !== null && this.speaking) { const sc = this.lineEx.d && ld ? ld / this.lineEx.d : 1; this.lastLine = { k: this.lineEx.k, sc, t: Math.max(0, lt) }; tgt = exprAt(this.lastLine.k, this.lastLine.t, { scale: sc }); this.tailT = 0.7; }
    else if (this.lastLine && this.tailT > 0) { // the line's timeline runs on a moment past the last word (so a wink still ends on time)
      this.tailT -= dt; const L = this.lastLine; L.t += dt; tgt = exprAt(L.k, L.t, { scale: L.sc }); if (this.tailT <= 0) this.lastLine = null; }
    else tgt = this.expr && Object.keys(this.expr).length ? this.expr : this.animExpr || {};
    // the head: a slow drift, a nod on each stressed syllable, a tilt with the brows — turned towards where the eyes go (set
    // before the eyes are aimed, so they aim from where the head now is)
    this.nod += (s.emph - this.nod) * (1 - Math.exp(-dt * 10));
    const h = this.headG, b = this.base, T = this.t, tn = this.turn;
    let ty = 0, tx = 0;
    const gz = this.gz; gz.at = this.gaze; const look = gz.update(dt, this.anim), fw = gz.follow;
    if (gz.shift && this.blinkT < 0 && Math.random() < 0.35) this.blinkT = 0; // (a blink often goes with a shift of the eyes)
    if (look && fw > 0 && h.parent) {
      h.parent.updateWorldMatrix(true, false);
      const d = h.parent.worldToLocal((this._gv || (this._gv = look.clone())).copy(look)).sub(h.position); // from the neck, in the torso's frame
      ty = clamp((Math.atan2(d.x, d.z) - b.y) * fw, -TURN_YAW, TURN_YAW);
      tx = clamp((-Math.atan2(d.y, Math.hypot(d.x, d.z)) - b.x) * fw, -TURN_PITCH, TURN_PITCH);
    }
    const kt = 1 - Math.exp(-dt * 4.5); tn.y += (ty - tn.y) * kt; tn.x += (tx - tn.x) * kt;
    h.rotation.order = 'YXZ'; // (turn, then nod about the turned head's own axis)
    h.rotation.set(b.x + tn.x + Math.sin(T * 0.7) * 0.025 + this.nod * 0.09 - m.jaw * 0.03, b.y + tn.y + Math.sin(T * 0.43) * 0.05, b.z + Math.sin(T * 0.31) * 0.02 + v.brow * 0.02);
    if (this.F.set) this.F.look = look;
    this.gz.measureDown(look, dt); this.lookDown = this.gz.lookDown; // (a hand under the chin: the eyes on down, lids lowered)
    const ev = this.ev, ke = 1 - Math.exp(-dt * 12), kb = 1 - Math.exp(-dt * 40); // (lids quicker: the timelines time their own winks)
    for (const k in tgt) if (!(k in ev)) ev[k] = 0;
    for (const k in ev) { ev[k] += ((tgt[k] || 0) - ev[k]) * (k === 'blinkL' || k === 'blinkR' ? kb : ke); if (!(k in tgt) && Math.abs(ev[k]) < 1e-3) delete ev[k]; }
    if (this.F.set) { // a face mesh (facemesh.js): the talking on top of the expression
      const e = { ...ev };
      if (this.speaking) for (const k of MOUTH_EXPR_KEYS) if (e[k]) e[k] *= 0.25; // the speech has the mouth
      const mx = (k) => Math.max(m[k], e[k] || 0);
      this.F._tk = typeof performance !== 'undefined' ? performance.now() : Date.now(); // (the Animator leaves a face a talker is driving)
      this.F.set({ ...e, eyesDown: e.eyesDown || 0, jaw: mx('jaw'), wide: mx('wide'), round: mx('round'), press: mx('press'), tuck: mx('tuck'), part: mx('part'),
        tongue: mx('tongue'), tongueOut: mx('tongueOut'), blink: v.blink, lookDown: this.lookDown, brow: Math.max(v.brow, e.browUp || 0), smile: Math.max(smile, e.smile || 0), droop: v.droop });
    } else setFace(this.F, { ...m, open: m.jaw, blink: v.blink, brow: v.brow, smile, droop: v.droop });
  }
}
