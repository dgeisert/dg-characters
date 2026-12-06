// Visemes: the mouth shapes of speech, after the classic animators' phoneme chart (Preston Blair's ten, with the
// extra consonant shapes of the 16-shape sets folded in). Each viseme is a pose of the mouth controls below; the face
// rigs (facemesh.js, face.js) turn those controls into lips, jaw, teeth and tongue.
//
//   jaw        the jaw drops (the mouth opens)
//   wide       the corners pull out and back (EE)
//   round      the lips gather and push forward (OO, W)
//   press      the lips close and press together, thinning (M, B, P) — beats any opening it is mixed with
//   tuck       the lower lip rolls up under the upper teeth (F, V)
//   part       the lips part with the teeth together, showing them (S, T, D, N, EE…)
//   tongue     the tongue tip lifts to the back of the upper teeth (L)
//   tongueOut  the tongue tip shows between the teeth (TH)
//
// The chart's shapes and the sounds that make them:
//   rest   silence, the mouth relaxed and closed
//   MBP    m, b, p                                  lips pressed shut
//   FV     f, v                                     lower lip under the upper teeth
//   AI     a (father, cat), i (my), AA, AH          jaw well open, a little wide
//   E      ee, eh, Spanish i and e                  wide, teeth showing, jaw a little open
//   O      o (go), aw, oh                           round and open
//   U      oo (book), u with the teeth showing      small, forward, teeth parted
//   WQ     w, q, oo (food)                          tight pucker, almost closed
//   etc    c d g k n r s t x y z (CDG, NN, SS, TT, RR)  teeth together, lips parted
//   L      l                                        open, tongue tip up behind the teeth
//   TH     th                                       teeth parted, tongue tip between them
//   SH     sh, ch, j, zh (JJ, SH)                   lips flared forward, teeth together
export const MOUTH_KEYS = ['jaw', 'wide', 'round', 'press', 'tuck', 'part', 'tongue', 'tongueOut'];

export const VISEMES = {
  rest: {},
  MBP: { press: 1 },
  FV: { tuck: 1, jaw: 0.06 },
  AI: { jaw: 0.82, wide: 0.3, part: 0.45 },
  E: { jaw: 0.26, wide: 0.85, part: 0.9 },
  O: { jaw: 0.5, round: 1 },
  U: { jaw: 0.12, round: 0.85, part: 0.45 },
  WQ: { jaw: 0.05, round: 1 },
  etc: { jaw: 0.1, wide: 0.3, part: 0.8 },
  L: { jaw: 0.5, wide: 0.15, part: 0.2, tongue: 1 },
  TH: { jaw: 0.2, wide: 0.1, part: 0.45, tongueOut: 1 },
  SH: { jaw: 0.08, round: 0.45, part: 1 },
};
export const VISEME_NAMES = Object.keys(VISEMES);
// colours for meters and charts
export const VISEME_COLOURS = { rest: '#d8c8a8', MBP: '#c8323a', FV: '#e07a3a', AI: '#d8a030', E: '#8ab040', O: '#2f8a74', U: '#3a7aa8', WQ: '#5a4a9a', etc: '#a08070', L: '#c060a0', TH: '#a04060', SH: '#4aa0a0' };

// a mouth pose from viseme weights { name: weight } (normalised so the weights needn't sum to 1). out: an object to
// fill and return instead of a new one (a talker's per-frame reading, which shouldn't make garbage)
export function mouthFrom(w, out = null) {
  const m = out || {}; for (const k of MOUTH_KEYS) m[k] = 0;
  let tot = 0; for (const n in w) tot += w[n] || 0;
  if (tot < 1e-6) return m;
  for (const n in w) { const p = VISEMES[n], a = (w[n] || 0) / tot; if (!p || !a) continue; for (const k in p) m[k] += p[k] * a; }
  return m;
}

// ---------------------------------------------------------------- text → visemes
// For lines with no audio (typed dialogue), or to preview a line: letters to visemes by simple spelling rules —
// English by default, lang 'es' for Spanish (b = v, silent h, j and ll as in Havana). Not a dictionary: it gets the
// rhythm and the closures (m, b, p, f) right, which is what the eye reads.
const DIGRAPHS = {
  en: [['tch', 'SH'], ['sh', 'SH'], ['ch', 'SH'], ['th', 'TH'], ['ph', 'FV'], ['wh', 'WQ'], ['qu', 'WQ'], ['oo', 'U'], ['ee', 'E'], ['ea', 'E'], ['ou', 'O'], ['ow', 'O'], ['ck', 'etc'], ['ng', 'etc'], ['gh', '']],
  es: [['ch', 'SH'], ['ll', 'etc'], ['rr', 'etc'], ['qu', 'etc'], ['gu', 'etc']],
};
const LETTERS = {
  en: { a: 'AI', e: 'E', i: 'AI', o: 'O', u: 'U', y: 'E', b: 'MBP', m: 'MBP', p: 'MBP', f: 'FV', v: 'FV', w: 'WQ', l: 'L', j: 'SH', h: '', r: 'etc' },
  es: { a: 'AI', e: 'E', i: 'E', o: 'O', u: 'U', y: 'E', b: 'MBP', m: 'MBP', p: 'MBP', v: 'MBP', f: 'FV', w: 'WQ', l: 'L', j: 'etc', h: '', r: 'etc', 'ñ': 'etc' },
};
const VOWEL = new Set(['AI', 'E', 'O', 'U']);
// → [{ v: viseme, d: seconds, stress }] with pauses as rest. o.marks (an array, optional) is filled with when each
// character of the text begins (seconds, one more entry than characters: the last is the end of the line), so a
// voice reporting where it is in the text (a word boundary) can be matched to the track
// The text is read a character at a time in its own indexing (a voice's charIndex counts the same UTF-16 units), so
// each character is lowered and stripped of its accent on its own (one in, one out: 'É' → 'e', a loose combining mark →
// nothing said), and an *aside* (stage directions, not spoken) becomes as many spaces as it had characters — never one
// space for the lot, which would put every mark after it early by the aside's length.
const ACCENT = /[\u0300-\u0302\u0304-\u036f]/g; // (not the tilde, U+0303: ñ stays ñ)
function spoken(text) {
  const t = String(text); let s = '';
  for (let i = 0; i < t.length; i++) { const c = t[i].toLowerCase().normalize('NFD').replace(ACCENT, '').normalize('NFC'); s += c.length === 1 ? c : c ? c[0] : '\u0000'; }
  return s.replace(/\*[^*]*\*/g, (a) => ' '.repeat(a.length));
}
export function textToVisemes(text, o = {}) {
  const lang = o.lang === 'es' ? 'es' : 'en', rate = o.rate || 1, D = DIGRAPHS[lang], L = LETTERS[lang];
  const s = spoken(text);
  const marks = Array.isArray(o.marks) ? o.marks : null; let T = 0; // (T: how long the track is so far)
  // (a sound repeated runs on as one, half again as long — at the line's rate, like everything else)
  const out = [], push = (v, d, stress = 0) => { const last = out[out.length - 1]; if (last && last.v === v && v !== 'MBP') { last.d += d * 0.5 / rate; T += d * 0.5 / rate; return; } out.push({ v, d: d / rate, stress }); T += d / rate; };
  let word0 = true;
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (marks) marks[i] = T;
    if (c === '\u0000') { i++; continue; } // (a mark with no letter of its own: said with the one before)
    if (/[.!?;:]/.test(c)) { push('rest', 0.32); i++; word0 = true; continue; }
    if (/[,—–-]/.test(c)) { push('rest', 0.16); i++; word0 = true; continue; }
    if (!/[a-zñ]/.test(c)) { if (out.length && out[out.length - 1].v !== 'rest') { out[out.length - 1].d += 0.03 / rate; T += 0.03 / rate; } i++; word0 = true; continue; }
    const dg = D.find(([g]) => s.startsWith(g, i));
    let v, n;
    if (dg) { v = dg[1]; n = dg[0].length; } else { v = c in L ? L[c] : 'etc'; n = 1; }
    i += n;
    if (!v) continue; // silent letters
    const vow = VOWEL.has(v);
    // a closure has to land: m/b/p and f/v get a held frame; vowels are the long sounds
    push(v, vow ? 0.11 : v === 'MBP' ? 0.085 : v === 'FV' ? 0.08 : 0.065, vow && word0 ? 1 : 0);
    if (vow) word0 = false;
  }
  if (marks) { marks.length = s.length + 1; marks[s.length] = T; let m = 0; for (let i = 0; i <= s.length; i++) { if (marks[i] === undefined) marks[i] = m; m = marks[i]; } }
  push('rest', 0.2);
  return out;
}
