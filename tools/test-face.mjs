// node lib/characters/tools/test-face.mjs   (from anywhere: paths are relative to this file)
// The face and speech modules on their own: the fixes and the newer ways in — a line's marks against its text, a
// fast line's merged sounds, the rig's poses (a negative wide, a crowd owl's beak), the crowd's ranged morph uploads,
// shared materials, a track baked to JSON and back, tracks from TTS cues and character timings, a live reading that
// reads the same at 30 and 144 frames a second, a clip that ends when it is heard, the resting smile under a sour
// face, emphasis in the brow the face wears, blinks, the eyes' seeded picks, a line started part-way. Prints OK.
const here = new URL('.', import.meta.url);
const THREE = await import(new URL('../src/three.js', here));
const { makePerson } = await import(new URL('../src/people.js', here));
const LS = await import(new URL('../src/lipsync.js', here));
const { textToVisemes } = await import(new URL('../src/visemes.js', here));
const { parseEx, EXPR } = await import(new URL('../src/expressions.js', here));
const { blinkAt, BLINK_T } = await import(new URL('../src/gaze.js', here));
const mat = new THREE.MeshBasicMaterial();
let bad = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const near = (a, b, e) => Math.abs(a - b) <= e;
const seeded = (s = 1) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

// ---- visemes: a repeated sound merged at the line's rate; asides keep the marks on the text
{
  const d = (o) => textToVisemes('baaab', o).reduce((a, q) => a + q.d, 0);
  ok(near(d({ rate: 2 }), d({ rate: 1 }) / 2, 1e-9), `rate: merged sounds not at the rate (${d({ rate: 2 })} vs ${d({ rate: 1 }) / 2})`);
  const line = 'Well, *he sighs, long and slow* fine.', flat = line.replace(/\*[^*]*\*/, (a) => ' '.repeat(a.length));
  const a = new LS.TextLipSync(line, { duration: 2 }), b = new LS.TextLipSync(flat, { duration: 2 });
  ok(a.marks.length === line.length + 1, 'asides: marks not one a character');
  const c = line.indexOf('fine');
  ok(near(a.timeAt(c), b.timeAt(c), 1e-6) && a.timeAt(c) > a.timeAt(line.indexOf(',')), `asides: "fine" at ${a.timeAt(c).toFixed(3)} s, should be ${b.timeAt(c).toFixed(3)}`);
  const acc = 'Él comió ñame.', m = []; textToVisemes(acc, { marks: m }); ok(m.length === acc.length + 1, 'accents: marks not one a character');
}

// ---- expressions: names with digits and underscores, weights held to a sane range
{
  EXPR.Grin_2 = { smile: 0.8 }; EXPR.Hurt3 = { frown: 0.5 };
  const ex = parseEx('Grin_2*40@0 Hurt3@1.5 Nope@2 Stern*-1@3 /4');
  ok(ex && ex.k.length === 2 && ex.k[0][1] === 'Grin_2' && ex.k[0][2] === 2 && ex.k[1][1] === 'Hurt3' && ex.d === 4, `parseEx: ${JSON.stringify(ex)}`);
  delete EXPR.Grin_2; delete EXPR.Hurt3;
}

// ---- the face rig: wide never negative, a crowd owl keeps its lips in, the crowd uploads only what moved
{
  const p = makePerson({}, mat), F = p.userData.face;
  F.set({ wide: -0.8 }); ok(F.w.wide === 0 && near(F.w.round, 0.8, 1e-9), `setPose: wide ${F.w.wide}, round ${F.w.round}`);
  const q = makePerson({ fem: true }, mat), teeth = (g) => { let t = null; g.traverse((o) => { if (o.name === 'teethUpper') t = o; }); return t; };
  ok(teeth(p) && teeth(q) && teeth(p).material === teeth(q).material, 'materials: two heads\' teeth not sharing one');
  const owl = makePerson({ lod: 1, skin: '#9a7350', style: 'bald', feat: { ears: 'none', beak: 'owl', disc: true, pupil: 'big', pattern: 'feather' } }, mat), C = owl.userData.face;
  ok(C && C.crowd && C.beak, 'morphRig: a crowd owl has no beak flag');
  if (C && C.crowd) {
    C.set({ round: 1, wide: -0.5 }); ok(near(C.w.round, 0.15, 1e-6) && C.w.wide === 0, `morphRig: beak round ${C.w.round}, wide ${C.w.wide}`);
    const pos = C.mesh.geometry.attributes.position; pos.clearUpdateRanges();
    C.set({ blinkL: 1 }); const R = pos.updateRanges;
    ok(R.length > 0 && R.every((r) => r.count < pos.array.length), `morphRig: uploads ${R.map((r) => r.count).join(',')} of ${pos.array.length}`);
    const was = Float32Array.from(pos.array); C.set({}); C.set({ blinkL: 1 }); // (off and back on: the same as before)
    ok(pos.array.every((x, i) => near(x, was[i], 1e-6)), 'morphRig: a morph taken off and put back is not where it was');
  }
  const man = makePerson({ lod: 1 }, mat); ok(man.userData.face && !man.userData.face.beak, 'morphRig: a man has a beak');
}

// ---- tracks: JSON round trip, TTS cues, character alignment
{
  const line = 'Is anyone bitten? Show me. Now.', tr = new LS.TextLipSync(line, { duration: 2.4 });
  const back = LS.MouthTrack.fromJSON(JSON.stringify(tr));
  let worst = 0; for (let t = 0; t < 2.4; t += 0.037) { const a = tr.at(t), b = back.at(t); worst = Math.max(worst, Math.abs(a.open - b.open), Math.abs(a.emph - b.emph)); for (const k in a.mouth) worst = Math.max(worst, Math.abs(a.mouth[k] - b.mouth[k])); if (a.vis !== b.vis) worst = 1; }
  ok(worst < 2e-3, `fromJSON: ${worst} off`); ok(near(back.timeAt(line.indexOf('Now')), tr.timeAt(line.indexOf('Now')), 1e-3) && back.duration === tr.duration, 'fromJSON: marks or duration lost');
  const o = {}; ok(tr.at(1, o) === o && tr.at(1) !== tr.at(1), 'at: out not filled, or fresh objects not fresh');
  const cues = LS.MouthTrack.fromCues([{ t: 0, viseme: 'sil' }, { t: 0.1, viseme: 'PP' }, { t: 0.25, viseme: 'aa' }, { t: 0.5, viseme: 'O' }, { t: 0.7, viseme: 0 }], { duration: 0.9 });
  ok(cues.duration === 0.9 && cues.at(0.17).mouth.press > 0.5 && cues.at(0.38).mouth.jaw > 0.3 && cues.at(0.6).mouth.round > 0.5 && cues.at(0.85).mouth.jaw < 0.05, 'fromCues: the shapes are not where the cues put them');
  const text = 'Hi mom.', chars = Array.from(text), starts = chars.map((_, i) => 0.2 + i * 0.12), ends = starts.map((s) => s + 0.12);
  const al = LS.MouthTrack.fromAlignment({ characters: chars, character_start_times_seconds: starts, character_end_times_seconds: ends });
  const m = text.indexOf('mom');
  ok(near(al.timeAt(m), starts[m], 1e-6) && al.chars === text.length, `fromAlignment: "mom" at ${al.timeAt(m)} not ${starts[m]}`);
  ok(al.at(starts[m] + 0.09).mouth.press > 0.5 && al.at(0.05).mouth.jaw < 0.02, 'fromAlignment: m not shut where it is said, or a mouth before the voice');
}

// ---- text lines: emphasis the length of the stressed vowel, the lips anticipating the vowel to come
{
  const emph = (s) => Math.max(...new LS.TextLipSync(s).emph);
  ok(emph('Bob') > 0.4, `text emphasis peaks at ${emph('Bob').toFixed(2)}`);
  const r = (s) => { const t = new LS.TextLipSync(s), f = Math.round(0.03 * 100); return t.M.round[f]; };
  ok(r('to') > r('tea') + 0.25, `coarticulation: the t of "to" round ${r('to').toFixed(2)}, of "tea" ${r('tea').toFixed(2)}`);
}

// ---- live: the same voice read at 30 and 144 frames a second ends in the same state; dispose unplugs, reading replugs
{
  const live = (fps) => {
    let tm = 0; const node = { conns: 0, connect() { this.conns++; }, disconnect() { this.conns--; } };
    const an = { fftSize: 2048, smoothingTimeConstant: 0, getFloatTimeDomainData(a) { const loud = tm < 0.5 || (tm > 1.2 && tm < 1.6); for (let i = 0; i < a.length; i++) a[i] = loud ? 0.2 * Math.sin(i * 0.05) : 0.0005 * Math.sin(i * 0.9); }, getFloatFrequencyData(a) { const loud = tm < 0.5 || (tm > 1.2 && tm < 1.6); for (let i = 0; i < a.length; i++) a[i] = i < 40 ? (loud ? -20 : -90) : -100; } };
    const L = new LS.LiveLipSync({ sampleRate: 48000, createAnalyser: () => an, currentTime: 0 }, node);
    let shut = 0; const dt = 1 / fps;
    for (; tm < 4; tm += dt) { const r = L.at(dt); if (r.mouth.press > 0.5) shut += dt; }
    L.dispose(); const off = node.conns; L.read(dt);
    return { ref: L.ref, prev: L.prev, shut, off, on: node.conns };
  };
  const a = live(30), b = live(144);
  ok(near(a.ref, b.ref, a.ref * 0.03) && near(a.prev, b.prev, 0.02), `live: 30 fps ref ${a.ref.toFixed(4)} prev ${a.prev.toFixed(3)}, 144 fps ${b.ref.toFixed(4)} ${b.prev.toFixed(3)}`);
  ok(near(a.shut, b.shut, 0.05) && a.shut > 0.1, `live: lips shut after speech ${a.shut.toFixed(3)} s at 30 fps, ${b.shut.toFixed(3)} at 144`);
  ok(a.off === 0 && a.on === 1, 'live: dispose did not unplug, or reading did not plug back in');
}

// ---- the talker
{
  const T = (o = {}) => { const p = makePerson({}, mat); return { p, t: new LS.Talker(p.userData.face, p.userData.head, o) }; };
  // a clip finishes when it is heard, not when the context has worked out its last sample
  {
    const ctx = { currentTime: 0, outputLatency: 0.2, baseLatency: 0, destination: {}, createBufferSource: () => ({ connect() {}, disconnect() {}, start() {}, stop() {} }) };
    const { t } = T(), tr = LS.MouthTrack.fromCues([{ t: 0, viseme: 'aa' }], { duration: 1, audio: { duration: 1 } });
    const s = t.say(tr, ctx);
    const step = (to) => { while (ctx.currentTime < to) { ctx.currentTime += 1 / 60; t.update(1 / 60); } };
    step(t.t0 + 1.01); s.onended(); t.update(0);
    ok(t.speaking, 'say: the mouth stopped when the context ended the clip, before it was heard');
    step(t.t0 + 1.25); ok(!t.speaking, 'say: the mouth ran past the heard end');
  }
  // the resting smile gives way to a sad face; an angry face's emphasis knits the brow, never raises it
  {
    let clock = 0; const { p, t } = T({ clock: () => clock, rng: seeded(3) }), F = p.userData.face;
    const run = (k) => { for (let i = 0; i < k; i++) { clock += 1000 / 60; t.update(1 / 60); } };
    run(60); const happy = F.w.smile;
    t.expr = { ...EXPR.Sad }; run(60);
    ok(happy > 0.2 && F.w.smile < 0.02, `smile: at rest ${happy.toFixed(2)}, sad ${F.w.smile.toFixed(3)}`);
    t.expr = { ...EXPR.Stern }; t.sayText('Bob, go, dad, pop, boom, bad.', { duration: 2.5 });
    let up = 0, knit = 0; for (let i = 0; i < 150; i++) { clock += 1000 / 60; t.update(1 / 60); up = Math.max(up, F.w.browUp); knit = Math.max(knit, F.w.browAngry); }
    ok(up < 0.02 && knit > EXPR.Stern.browAngry + 0.1, `emphasis: brow up ${up.toFixed(3)}, knit ${knit.toFixed(2)} (stern ${EXPR.Stern.browAngry})`);
    // a line started part-way, on the talker's own clock
    t.sayText('Is anyone bitten? Show me. Now.', { duration: 2.4, start: 1.2 }); run(1);
    ok(near(t.textT, 1.2 + 1 / 60, 1e-6), `sayText start: at ${t.textT}`);
  }
  // the same seeded rng and clock: the same blinks and the same looks, frame for frame
  {
    const go = () => { let clock = 0; const { p, t } = T({ clock: () => clock, rng: seeded(7) }), F = p.userData.face, out = [];
      for (let i = 0; i < 400; i++) { clock += 1000 / 60; t.update(1 / 60); out.push(F.w.blinkL, F.look ? F.look.x : 0); } return out; };
    const a = go(), b = go(); ok(a.every((x, i) => x === b[i]) && a.some((x, i) => i % 2 === 0 && x > 0.4), 'rng: two seeded talkers differ, or never blink');
  }
}

// ---- a blink: fast down, slower up
ok(near(blinkAt(0.07), 1, 1e-9) && blinkAt(0.035) > 0.45 && blinkAt(0.035) < 0.55 && blinkAt(0.07 + 0.075) > 0.45 && blinkAt(0.07 + 0.075) < 0.55 && blinkAt(BLINK_T) === 0 && near(blinkAt(0.07, 0.5), 0.5, 1e-9), 'blinkAt: not 70 ms down, 150 ms up');

// ---- a long line timed to its sound: the band is fixed, so it is quick, and it still lines up
{
  const line = 'Is anyone bitten? Show me. Now. '.repeat(10).trim(), sr = 8000, mk = [], seq = textToVisemes(line, { marks: mk }), tot = seq.reduce((a, q) => a + q.d, 0);
  const EX = { rest: 0, MBP: 0.05, FV: 0.25, AI: 1, E: 0.9, O: 1, U: 0.8, WQ: 0.6, etc: 0.35, L: 0.7, TH: 0.3, SH: 0.4 }, w = (t) => 0.3 + t * 1.1;
  const x = new Float32Array(Math.ceil((w(tot) + 0.2) * sr)); let tt = 0, rn = 1;
  for (const q of seq) { for (let i = Math.round(w(tt) * sr); i < Math.round(w(tt + q.d) * sr); i++) { rn = (rn * 16807) % 2147483647; x[i] = (rn / 1073741824 - 1) * (EX[q.v] * 0.3 + (EX[q.v] ? 0.004 : 0)); } tt += q.d; }
  const t0 = performance.now(), al = new LS.AlignedLipSync({ audio: x, sr }, line), ms = performance.now() - t0;
  const c = line.lastIndexOf('Now'), off = Math.abs(al.timeAt(c) - w(mk[c]));
  ok(off < 0.08, `aligned: a ${(x.length / sr).toFixed(0)} s line's last "Now" ${off.toFixed(3)} s off`); ok(ms < 4000, `aligned: ${ms.toFixed(0)} ms for a ${(x.length / sr).toFixed(0)} s line`);
}

console.log(`face: ${n} checks, ${bad ? bad + ' failures' : 'OK'}`);
process.exit(bad ? 1 : 0);
