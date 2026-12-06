// Rum, Smoke & Lead — moods: what the people about the city have on their faces, from what they're doing.
//
// Each system that moves people (src/pedestrians.js, src/occupants.js, src/game/heat.js, src/game/patrol.js) says, a
// frame at a time, what mood each of its figures is in — faceMood(g, 'panic', dt) — and this keeps the face moving
// through that mood's expressions (expressions.js): a pick from its palette every so often (by weight,
// never the same one twice running, each held a little longer or shorter and a little stronger or weaker than the last),
// eased from one into the next, with blinks on top. A policeman after you scowls, shouts, narrows his eyes, bares his
// teeth; a passer-by running from gunfire is wide-eyed, cries out, looks back pleading — never one frozen face.
// A change of mood breaks off what the face was doing and goes straight into the new one.
//
// The calmer moods (calm, chat, duty) mix in the face of the clip the figure is playing (anims.js FACES:
// laughing over the dominoes, wilting in the heat) as one more entry in the palette, so the clips' own acting still
// shows. faceMood(g, null) lets go: the clip's face (the Animator) has it again.
//
// Faces far from the eye (setMoodEye, every frame from main.js) aren't touched — the timers run on, so a face comes
// into view mid-expression; further than NEAR they're set ten times a second, and don't blink: a blink is a fifth of a
// second, which ten updates a second would catch half-shut and leave there for a tenth (and each one would be the whole
// face's morph sent to the card again for a flicker nobody at that distance sees).
//
// A blink drops fast and lifts slower (gaze.js blinkAt), now and then only goes half-way, and is likelier with a big
// shift of the eyes. setMoodRng(fn) swaps Math.random for a seeded generator (repeatable crowds for tests and capture).
//
// Works on any face rig with set(): the named cast's live heads and the crowd's (facemesh.js morphRig).
import { EXPR } from './expressions.js';
import { Gaze, blinkAt, blinkAmp, shiftBlink, BLINK_T } from './gaze.js';
import { aimEyes } from './facemesh.js';

// [expression, weight in the pick, strength] — strength scales the expression (each pick varies it ±15%)
export const MOODS = {
  calm: { pal: [['Neutral', 3], ['Warm', 2, 0.7], ['Smile', 1.2, 0.55], ['Curious', 1, 0.6], ['Thinking', 0.8, 0.6], ['Weary', 0.8, 0.6], ['Smug', 0.4, 0.5]], hold: [2.2, 5.5], blink: [2.2, 5.5], clip: 2.5 },
  chat: { pal: [['Smile', 3], ['Warm', 2], ['Laugh', 1.6, 0.85], ['Curious', 1.5], ['Excited', 1, 0.6], ['Surprise', 0.6, 0.6], ['Thinking', 0.7, 0.6], ['Smug', 0.5, 0.7]], hold: [1.1, 2.8], blink: [2, 4.5], clip: 2.5 },
  duty: { pal: [['Stern', 3], ['Neutral', 2.5], ['Weary', 1.2, 0.7], ['Focus', 1, 0.6], ['Suspicious', 0.8, 0.6], ['Smug', 0.6, 0.6], ['Warm', 0.4, 0.5]], hold: [2.2, 5.5], blink: [2.5, 5.5], clip: 1.5 },
  startle: { pal: [['Surprise', 3], ['Afraid', 2], ['Angry', 1.5, 0.8], ['Yell', 1, 0.7]], hold: [0.5, 1.2], blink: [1.5, 3], fade: 0.12 },
  panic: { pal: [['Afraid', 4], ['Scream', 2.5], ['Worried', 1.5], ['Surprise', 1, 0.9], ['Pleading', 1.2]], hold: [0.6, 1.7], blink: [0.8, 2.2], fade: 0.16 },
  cower: { pal: [['Afraid', 3], ['Pleading', 2.2], ['Worried', 2], ['Sad', 1.2], ['Flinch', 0.7], ['Scream', 0.5, 0.8]], hold: [0.9, 2.4], blink: [0.9, 2.4] },
  hurt: { pal: [['Pain', 4], ['Flinch', 2], ['Afraid', 1.2], ['Angry', 0.8, 0.7], ['Scream', 0.6, 0.7]], hold: [0.35, 1.1], blink: [1, 3], fade: 0.1 },
  out: { pal: [['Sleep', 5], ['Pain', 0.6, 0.4]], hold: [1.5, 4], blink: null },
  dead: { pal: [['Dead', 1]], hold: [99, 99], blink: null, fade: 0.6 },
  alert: { pal: [['Suspicious', 3], ['Focus', 2.5], ['Stern', 2], ['Curious', 0.8, 0.7], ['Worried', 0.7, 0.6], ['Angry', 0.7, 0.6]], hold: [1.1, 2.8], blink: [1.5, 4] },
  confront: { pal: [['Stern', 3], ['Angry', 2, 0.8], ['Focus', 1.5], ['Yell', 1.2, 0.8], ['Suspicious', 1], ['Disgust', 0.6, 0.6]], hold: [0.9, 2.4], blink: [2, 4.5] },
  hostile: { pal: [['Angry', 4], ['Yell', 2.5], ['Snarl', 2], ['Focus', 1.4], ['Stern', 1], ['Disgust', 0.8, 0.8], ['Aim', 0.6]], hold: [0.6, 1.8], blink: [2, 5], fade: 0.15 },
};
const FAR = 45, NEAR = 22, FADE = 0.28;
const CROWD_K = 1.3; // the crowd's coarser faces, seen from further off, play it bigger
const eye = { x: 0, z: 0 };
export function setMoodEye(x, z) { eye.x = x; eye.z = z; }
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
let rng = Math.random;
export function setMoodRng(fn) { rng = fn || Math.random; }
const rnd = (a, b) => a + rng() * (b - a);
const sm = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

// the face of g in mood m this frame (dt: seconds since the last call). m null: hands the face back.
export function faceMood(g, m, dt) {
  const F = g && g.userData.face; if (!F || !F.set) return;
  if (F.eyes && F.eyes.length) crowdEyes(g, F, dt);
  let S = g.userData.mood;
  if (!m || !MOODS[m]) { if (S) S.m = null; return; }
  if (!S) S = g.userData.mood = { m: null, cur: null, w: 1, t: 0, hold: 0, f: 1, fade: FADE, from: {}, out: {}, bt: rnd(0.5, 3), b: -1, ba: 1, acc: 0 };
  const M = MOODS[m];
  if (S.m !== m) { S.m = m; S.hold = 0; } // a new mood: straight into it (from whatever the face is showing now)
  // the clock
  S.t += dt; S.f = Math.min(1, S.f + dt / S.fade);
  if (S.t >= S.hold) next(S, M, g);
  if (M.blink) { if ((S.bt -= dt) <= 0) { S.b = 0; S.ba = blinkAmp(rng); S.bt = rnd(M.blink[0], M.blink[1]); if (rng() < 0.15) S.bt = 0.3; } } // (now and then a double blink)
  if (S.b >= 0 && (S.b += dt) > BLINK_T) S.b = -1;
  F._tk = now(); // (ours: the Animator leaves a face alone that's been claimed in the last quarter second, anims.js)
  // near enough to see?
  if (!g.visible) return;
  const d = Math.abs(g.position.x - eye.x) + Math.abs(g.position.z - eye.z);
  if (d > FAR) return;
  const mid = d > NEAR;
  if (mid && (S.acc += dt) < 0.1) return; S.acc = 0;
  const o = S.out, to = target(S, g);
  for (const k in o) delete o[k];
  const f = sm(S.f);
  for (const k in S.from) o[k] = S.from[k] * (1 - f);
  for (const k in to) o[k] = (o[k] || 0) + to[k] * f;
  if (S.b >= 0 && !mid) { const b = blinkAt(S.b, S.ba); o.blinkL = Math.max(o.blinkL || 0, b); o.blinkR = Math.max(o.blinkR || 0, b); }
  F.set(o);
}
// on to the next expression in the mood's palette
function next(S, M, g) {
  // what the face shows now is where the next one eases from
  const from = S.from, o = S.out; for (const k in from) delete from[k]; for (const k in o) from[k] = o[k];
  const clip = M.clip && clipFace(g) ? M.clip : 0;
  let tot = clip; for (const e of M.pal) if (e[0] !== S.cur || M.pal.length === 1) tot += e[1];
  let r = rng() * tot, pick = null;
  if (clip && (r -= clip) < 0) pick = '__clip';
  else for (const e of M.pal) { if (e[0] === S.cur && M.pal.length > 1) continue; if ((r -= e[1]) < 0) { pick = e; break; } }
  if (!pick) pick = M.pal[0];
  if (pick === '__clip') { S.cur = '__clip'; S.w = 1; }
  else { S.cur = pick[0]; S.w = (pick[2] ?? 1) * rnd(0.85, 1.15); }
  S.t = 0; S.hold = rnd(M.hold[0], M.hold[1]) * (S.cur === '__clip' ? 1.6 : 1); S.f = 0; S.fade = M.fade || FADE;
}
const clipFace = (g) => { const a = g.userData.anim; return a && a.clip && a.clip.face && a.expr ? a.expr : null; };
const _t = {};
function target(S, g) {
  if (S.cur === '__clip') return clipFace(g) || {};
  const e = EXPR[S.cur] || {}, k0 = g.userData.face.crowd ? CROWD_K : 1; for (const k in _t) delete _t[k];
  for (const k in e) _t[k] = Math.min(1, e[k] * S.w * k0);
  return _t;
}

// the crowd's eyes (people.js: each its own mesh about its centre): where the body's animation says to look (anims.js
// GAZE: the cigar, the cards, the plate, looking about), the same as the cast's (gaze.js) — only within
// NEAR, past which main.js stops drawing the eyes at all
function crowdEyes(g, F, dt) {
  if (!F.root || !F.eyes || !F.eyes[0] || !F.eyes[0].parent) return; // (only a face whose eyes are there: the crowd's baked head with its eye meshes)
  if (!g.visible || Math.abs(g.position.x - eye.x) + Math.abs(g.position.z - eye.z) > NEAR) return;
  const gz = F.gz || (F.gz = new Gaze(F.root, F.eyes[0], { rng: () => rng() }));
  const look = gz.update(dt, g.userData.anim); gz.measureDown(look, dt);
  F.look = look; F.lookDown = gz.lookDown; aimEyes(F, true); // (the torso's matrices: fresh from gz.update)
  const S = g.userData.mood; if (gz.shift && S && S.b < 0 && rng() < shiftBlink(gz.shiftA)) { S.b = 0; S.ba = 1; } // (a blink often goes with a shift of the eyes: the bigger, the likelier)
}
