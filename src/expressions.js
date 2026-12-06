// Expressions: named faces (morph weights for the face mesh, facemesh.js MORPHS, plus eyesDown) and
// timelines that swap between them.
//
// A timeline is a list of keys [seconds, name, weight?]: from each key's time the face eases into that expression
// (over FADE s, or less when the next key comes sooner) and holds it until the next key.
//   • spoken lines carry one as ex: { d, k }: k the keys, d the length of the line they were timed against. Played
//     against a clip or a voice of another length, the times stretch by (its length / d), so a cue stays on its words.
//     In the story's markdown a line ends with {ex: Stern@0 Scheming@2.15 /4.9} (name@seconds, name*0.6@1.2 for a
//     weight, /d the length); townlines.js has a map of line → the same string.
//   • animation clips carry one in seconds of the clip (anims.js FACES); a looping clip's wraps round.
// Some expressions are only ever a flash (MAX_HOLD: a Wink lasts half a second at most, whatever its key says).
// lipsync.js (Talker) plays them on a face: a line's timeline while it is said, the clip's otherwise.
export const EXPR = {
  Neutral: {},
  Smile: { smile: 0.4, squint: 0.6 },
  Warm: { smile: 0.3, squint: 0.3, browUp: 0.15 },
  Laugh: { smile: 0.5, jaw: 0.45, browUp: 0.3, squint: 0.85 },
  Excited: { browUp: 0.7, smile: 0.55, jaw: 0.25, squint: 0.3 },
  Surprise: { browUp: 1, jaw: 0.5, round: 0.3 },
  Curious: { browUp: 0.55, squint: 0.1, smile: 0.1 },
  Thinking: { browAngry: 0.2, squint: 0.3, smirk: 0.2, eyesDown: 0.25 },
  Focus: { squint: 0.5, browAngry: 0.35, press: 0.15 },
  Stern: { browAngry: 0.55, frown: 0.25, press: 0.2 },
  Angry: { browAngry: 1, frown: 0.6, sneer: 0.4 },
  Shout: { jaw: 0.65, browAngry: 0.85, wide: 0.35, squint: 0.4 },
  Disgust: { sneer: 0.7, frown: 0.5, squint: 0.4, browAngry: 0.3 },
  Smug: { smirk: 0.6, smile: 0.1, blinkL: 0.2, blinkR: 0.2, browUp: 0.1 },
  Scheming: { smile: 0.35, smirk: 0.3, browAngry: 0.45, blinkL: 0.25, blinkR: 0.25 },
  Flirt: { smile: 0.55, browUp: 0.35, blinkL: 0.3, blinkR: 0.3 },
  Wink: { smile: 0.6, blinkL: 1 },
  Demure: { eyesDown: 1, smile: 0.4 },
  Sad: { browSad: 1, frown: 0.7 },
  Worried: { browSad: 0.8, browUp: 0.3, frown: 0.35 },
  Afraid: { browUp: 0.9, browSad: 0.6, jaw: 0.2, wide: 0.4, frown: 0.2 },
  Scream: { browUp: 1, browSad: 1, jaw: 0.55, round: 0.4, frown: 0.65, squint: 0.1 },
  Yell: { jaw: 0.5, browAngry: 1, frown: 0.75, sneer: 0.6, squint: 0.45 },
  Suspicious: { browAngry: 0.5, squint: 0.55, smirk: 0.25, press: 0.15, blinkL: 0.15 },
  Snarl: { browAngry: 1, sneer: 0.8, squint: 0.5, press: 0.3, frown: 0.4 },
  Pleading: { browSad: 1, browUp: 0.6, frown: 0.2, jaw: 0.1 },
  Weary: { blinkL: 0.4, blinkR: 0.4, browSad: 0.35, frown: 0.15 },
  Solemn: { eyesDown: 0.7, browSad: 0.3 },
  Pain: { squint: 1, browAngry: 0.5, browSad: 0.5, wide: 0.45, jaw: 0.15, frown: 0.3 },
  Flinch: { squint: 1, browAngry: 0.4, press: 0.35, frown: 0.2 },
  Aim: { blinkL: 1, squint: 0.6, browAngry: 0.35, press: 0.2 },
  Pucker: { round: 0.8, press: 0.25, blinkL: 0.2, blinkR: 0.2 },
  Blow: { round: 0.45, press: 0.5, squint: 0.4, browUp: 0.35 },
  Sing: { jaw: 0.4, round: 0.35, browSad: 0.55, browUp: 0.45, blinkL: 0.3, blinkR: 0.3 },
  Sleep: { blinkL: 1, blinkR: 1, jaw: 0.06 },
  Dead: { blinkL: 0.85, blinkR: 0.9, jaw: 0.3 },
};
export const EXPR_NAMES = Object.keys(EXPR);
// the mouth's own keys: while a line is being said the speech has the mouth, and an expression only colours it
export const MOUTH_EXPR_KEYS = ['jaw', 'wide', 'round', 'press', 'tuck', 'part'];
export const FADE = 0.25;
// expressions that are only ever a flash, however long their key: the longest they show (in real seconds, whatever a
// line is stretched by), fades included. After it the face goes back to the key before (or to rest).
export const MAX_HOLD = { Wink: 0.5 };
const OUT = 0.1; // (how long such a flash takes to go)

// "Stern@0 Scheming*0.6@2.15 /4.9" (or "{ex: …}") → { d, k: [[0, 'Stern'], [2.15, 'Scheming', 0.6]] }. Names may
// carry digits and underscores (a game's own EXPR entries: Smile_2, Hurt3); a weight is held to 0–MAX_W (a typo's
// *60 for *0.6 shouldn't throw the face inside out), and a time or a length that isn't a number is dropped.
const MAX_W = 2;
export function parseEx(s) {
  if (!s) return null; if (typeof s === 'object') return s;
  s = String(s).trim().replace(/^\{ex:\s*/, '').replace(/\}$/, '');
  const k = []; let d = null;
  for (const tok of s.split(/[\s,]+/).filter(Boolean)) {
    let m;
    if ((m = /^\/(\d*\.?\d+)s?$/.exec(tok))) { d = +m[1] || null; continue; }
    if ((m = /^([A-Za-z_][\w]*)(?:\*(\d*\.?\d+))?@(\d*\.?\d+)$/.exec(tok)) && EXPR[m[1]] && Number.isFinite(+m[3])) {
      const w = m[2] !== undefined ? Math.max(0, Math.min(MAX_W, +m[2])) : 1;
      k.push(w !== 1 ? [+m[3], m[1], w] : [+m[3], m[1]]);
    }
  }
  k.sort((a, b) => a[0] - b[0]);
  return k.length ? { d, k } : null;
}
export const exStr = (ex) => ex ? ex.k.map(([t, n, w]) => `${n}${w != null && w !== 1 ? '*' + w : ''}@${+t.toFixed(2)}`).join(' ') + (ex.d ? ` /${+ex.d.toFixed(2)}` : '') : '';

// the weights at time t of a timeline (keys sorted by time). o: { loop: the length to wrap round at, scale: × the
// key times, into: an object to clear and fill instead of a new one (a talker's, every frame) }. Returns the morph weights.
export function exprAt(keys, t, o = {}) {
  const out = o.into || {}; if (o.into) for (const k in out) delete out[k];
  if (!keys || !keys.length) return out;
  const L = o.loop || 0; keys = capped(keys, o.scale || 1, L);
  const sc = 1, n = keys.length, T = (i) => keys[i][0] * sc;
  if (L > 0) t = ((t % L) + L) % L;
  let i = -1; for (let j = 0; j < n; j++) if (T(j) <= t + 1e-6) i = j;
  let prevI, start;
  if (i < 0) { if (L > 0) { i = n - 1; start = T(i) - L; } else { i = 0; start = T(0); } } else start = T(i);
  if (L > 0) prevI = (i - 1 + n) % n; else prevI = i - 1;
  const nextT = i + 1 < n ? T(i + 1) : L > 0 ? T(0) + L : Infinity;
  const prevStart = prevI >= 0 ? (prevI < i || L <= 0 ? T(prevI) : T(prevI) - L) : -Infinity;
  const fade = keys[i][3] ?? Math.min(FADE * (o.fadeScale || 1), 0.5 * (nextT - start), 0.6 * (start - prevStart));
  let w = fade > 0 ? Math.min(1, Math.max(0, (t - start) / fade)) : 1; w = w * w * (3 - 2 * w);
  const add = (k, kw) => { if (!k || kw <= 0) return; const e = EXPR[k[1]] || {}, s = (k[2] ?? 1) * kw; for (const m in e) out[m] = (out[m] || 0) + e[m] * s; };
  add(keys[i], w); if (w < 1 && prevI >= 0 && prevI !== i) add(keys[prevI], 1 - w);
  return out;
}
// the keys in real seconds (× scale), with each flash (MAX_HOLD) cut short: a key back to what came before it, at the
// flash's start + its limit − OUT, fading over OUT (and the flash's own fade in no longer than the rest of it).
// Remembered per timeline, scale and loop.
const CAP = new WeakMap();
function capped(keys, scale, L) {
  const id = scale + '|' + L, c = CAP.get(keys); if (c && c.id === id) return c.k;
  let k = keys.map((x) => { const y = x.slice(); y[0] *= scale; return y; });
  if (keys.some((x) => MAX_HOLD[x[1]])) {
    const add = [];
    k.forEach((x, i) => {
      const max = MAX_HOLD[x[1]]; if (!max) return;
      const nx = i + 1 < k.length ? k[i + 1][0] : L > 0 ? k[0][0] + L : Infinity;
      if (nx - x[0] <= max) return; // (something else comes in time)
      let j = i - 1; if (j < 0 && L > 0) j = k.length - 1;
      while (j >= 0 && j !== i && MAX_HOLD[k[j][1]]) j = j - 1 < 0 && L > 0 ? k.length - 1 : j - 1;
      const back = j >= 0 && j !== i ? k[j] : [0, 'Neutral'];
      let at = x[0] + max - OUT; if (L > 0 && at >= L) at -= L;
      x[3] = Math.min(FADE, max - OUT) * 0.5; // (in quickly, so it reads as a wink)
      add.push(back[2] != null ? [at, back[1], back[2], OUT] : [at, back[1], 1, OUT]);
    });
    k = k.concat(add).sort((a, b) => a[0] - b[0]);
  }
  CAP.set(keys, { id, k }); return k;
}
// a + (b − a)·f over both sets of keys (into `into` if given)
export function mixExpr(a, b, f, into = {}) {
  for (const k in into) delete into[k];
  for (const k in a) into[k] = a[k] * (1 - f);
  for (const k in b) into[k] = (into[k] || 0) + b[k] * f;
  return into;
}

// a rough timeline from the words alone, for a line nobody has timed: a face per sentence from its punctuation and a
// few telling words. d: the line's length (s), or it is estimated at the clips' pace (~13 characters a second).
export function autoEx(text, d = null) {
  const t = String(text || '').replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim(); if (!t) return null;
  const S = t.split(/(?<!\b(?:Mr|Mrs|Dr|Sr|St)\.)(?<=[.!?…])\s+/), len = t.length, D = d || len / 13;
  const pick = (s) => {
    const l = s.toLowerCase();
    if (/\b(ha|haha|jaja)\b/.test(l)) return 'Laugh';
    if (/\b(dead|killed|died|sorry|crying|grave|lost)\b/.test(l)) return 'Sad';
    if (/\b(please|por favor)\b/.test(l)) return 'Pleading';
    if (/\b(afraid|careful|police|danger)\b/.test(l)) return 'Worried';
    if (/!$/.test(s)) return /\b(no|stop|get out|damn|idiot|never)\b/.test(l) ? 'Angry' : 'Excited';
    if (/\?$/.test(s)) return 'Curious';
    if (/\b(thank|gracias|welcome|friend|amor|cariño)\b/.test(l)) return 'Warm';
    return 'Neutral';
  };
  const k = []; let at = 0;
  for (const s of S) { const n = pick(s); const tt = Math.max(0, +(D * at / len - 0.12).toFixed(2)); if (!k.length || k[k.length - 1][1] !== n) k.push([k.length ? tt : 0, n]); at += s.length + 1; }
  return { d: +D.toFixed(2), k };
}
