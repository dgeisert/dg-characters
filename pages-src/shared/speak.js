// Saying a line on an example page: the browser's speech synthesis with the mouth read from the spelling (lipsync.js
// TextLipSync, started with the voice), or just the mouth for as long as the line would take. A game with a TTS service
// gives the Talker the service's audio and timings instead (AlignedLipSync, MouthTrack.fromAlignment / fromCues).
import { TextLipSync, utter } from '../../src/lipsync.js';
import { autoEx } from '../../src/expressions.js';

let ctx = null, voices = [];
if (window.speechSynthesis) { const f = () => { voices = speechSynthesis.getVoices(); }; f(); speechSynthesis.onvoiceschanged = f; }
const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
export const audioCtx = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());
export const hasVoice = () => !!window.speechSynthesis;
let cur = null;
export function hush() { if (window.speechSynthesis) speechSynthesis.cancel(); if (cur && cur.stop) cur.stop(); cur = null; }

// v: { family (picks one of the browser's English voices, the same one each time), pitch, rate }.
// engine: 'browser' | 'off'. Resolves when the line is done.
export async function say(text, v = {}, talker = null, engine = 'browser') {
  const clean = String(text).replace(/\*[^*]*\*/g, '').replace(/[[\]]/g, '').trim(); if (!clean) return;
  hush();
  const dur = clean.split(/\s+/).length * 0.36 / (v.rate || 1) + 0.4;
  if (engine !== 'off' && window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(clean);
    const en = voices.filter((x) => /^en/i.test(x.lang));
    if (en.length) u.voice = en[Math.abs(hash(v.family || 'x')) % en.length];
    u.pitch = v.pitch || 1; u.rate = v.rate || 1;
    if (talker) { talker.sayUtterance(u, { duration: dur, ex: autoEx(clean, dur) }); cur = talker; } // (the mouth starts with the voice)
    return utter(u, dur);
  }
  if (talker) { talker.sayText(new TextLipSync(clean, { duration: dur }), { ex: autoEx(clean, dur) }); cur = talker; }
  return new Promise((ok) => setTimeout(ok, dur * 1000));
}
