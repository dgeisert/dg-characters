# Changelog

Versions are git tags (`v0.1.0`, …). A game pins one by the submodule commit it records. Note anything that changes
what a game has to call or pass (a renamed export, a new required `configure…` call, a different look field) under
**Breaking** so you know to touch the games when you update them.

## Unreleased — feet on the ground

Nothing a game already calls has changed. Every sculpted figure gets ankles, and everything that poses legs uses them.

- **Ankles** (`people.js`, `rigparts.js`): a sculpted leg's shoe hangs from a pivot at the ankle (`rig.ankleL` /
  `ankleR`, under the knee; part `'foot'` of `sculptLimb`, `ankleOf`). `resetJoints` zeroes them. `footLevel(R, side,
  pitch)` turns a foot flat to the ground (or pitched, + toes up). The boxy figures and robots have none, as before.
- **The walk and run** (`poseGait`) place the feet instead of swinging the legs: a planted foot stays put (its stride is
  the ground speed over the cadence — it no longer skates; ~2 cm/s of drift against 1.5–3.5 m/s before), the hips sit
  as high as the planted leg reaches (no more feet 4–6 cm into the ground, no toe dragging through it in the swing),
  and each foot rolls heel → flat → toes. The run has a real flight, a heel kicked up behind and the knee driving
  through. `gaitRate` steps faster rather than further once a stride would outreach the leg (`GAIT.walkStride`,
  `runStride`), so a 3 m/s walk is a brisk one, not a split.
- **Clips** (`anims.js` `Poser.foot`): a foot put on the ground stands flat on it; bent past what an ankle takes (a deep
  squat, `cover`, `sneak`) the heel comes up onto the ball of the foot; a shin lying along the floor (kneeling) points
  its foot back along it instead of through the floor; a body laid down by `root()` (falls, prone) keeps its feet out
  of the floor. `{ pitch }` pitches a foot, `{ flat: false }` leaves it on the shin's line. The Animator crossfades the
  ankles with the rest.
- **`Poser.steps`** (sneak, limp, stagger, march, patrol, sway_walk, push_car): each foot is planted for half the cycle
  and slides back at an even speed — the clip's `move` — so a figure moved at that speed keeps it still (it used to be
  a sine, always sliding); the stride comes from the clip's `move` (`{ plant: false }` keeps `stride`), and the feet
  roll heel to toe (`roll`).
- **Walk styles** (`people.js` `GAIT_STYLES`): `sway`, `swagger`, `march`, `paseo`, `limp`, `stagger`, laid over the
  shared walk (a run is a run) and still planting the feet — a drunk's feet go down wherever they land and stay there.
  A figure walks in `g.userData.gait` (a name or an object of the style numbers), which `makePerson` sets from the
  look's `gait`, or else from the game's picker: `setGaitPicker(fn)` (fn(look) → a style or null). `pose(g, 'walk')`
  uses it; `poseGait(R, ph, v, run, hands, style)` takes one.
- **Clips for them** (`anims.js`): `walk_sway`, `walk_swagger`, `walk_march`, `walk_paseo`, `walk_limp`,
  `walk_stagger` (the walk with each style; a drunk's weave repeats every 8 strides so its clip loops) and `stand` (the
  standing weight shift, `people.js standing`). `Poser.walk(ph, v, run, style)` takes a style (default: the figure's
  own `g.userData.gait`).
- **Standing** (`pose` `'idle'` and `'talk'`): the weight rests on one leg, then the other — hips over the standing
  foot, shoulders tilted back, the free knee eased — instead of only breathing.
- `examples/strip.html`: a filmstrip of a gait or a clip, frame by frame against a ground grid, root motion included
  (`?mode=walk&v=1.4`, `?clip=sneak`, `&view=front`, `&look={…}`).

## Unreleased — the Hollow's peoples, after the reference line-up

Nothing a game already calls has changed; every field below is optional.

- **A face of its own** (`rigparts.js faceOf`): a look's `faceSeed` (a number) picks its face, in place of the hash of
  what the look wears — so a character creator's face stays the same face through any change of colour, hair or
  accessory (grey hair no longer swaps in an older face for it either). `faceSeedOf(look)` is the number a look
  without one is drawn from: give it back as `faceSeed` to keep a face as it was. `faceTweak` (`{ a SHAPES key: -1..1 }`)
  adjusts the face feature by feature, never past a slider's range; `eyeCol` was already there.
- **Proportions** (`people.js`, `rigparts.js`): a look's `legLen` / `armLen` make the bones themselves shorter or longer
  (the clips are untouched: a short-legged figure is stood back on the ground as its matrix is made — `standOn`;
  `userData.seated` for a rider), `bodyX` takes the body's sliders past their ranges, `unisex` cuts every body alike,
  `legs: 'bare'`, and `paws: 'paw' | 'claw'` (`pawCol`, `clawCol`) gives bare toed feet (`bodies.js paw`).
- **Heads** (`facemesh.js`): ears `goblin`, `drow`, `orc`; `earScale` for ears on top; `muzzle3d` (a cat's muzzle in the
  round), `disc3d` (an owl's ruff and brows), `tufts: 'big'`, `beakScale`, `snout: 'croc'` (`snoutLen`), `crestScale`,
  `tusks: 'huge'`, `braidBeard` (a dwarf's plaited beard, `ringCol`), `crestHair: 'mohawk' | 'topknot'`.
- **Kit** (`armour.js`): pieces `capelet`, `harness`, `warbelt`, `loincloth`, `strips`, `tatters`, `glyphs`, `frontPanel`;
  shell patterns `hide`, `fur`, `ragged`; `pauldronX`. **Hats**: `dwarfhelm`.
- **Tails and wings** (`appendages.js`): fuller wings (leading edge, coverts; `wingScale`, `wingCovert`), a tabby's rings
  (`tailStripe`), a bigger fan for a longer owl's tail; at rest a tail also lifts and falls and a cat's tip flicks; and
  they **move even when nobody calls `updateAppendages`** (a page that only calls `pose()`): the tail's own mesh drives
  them as it is drawn.

### Merged with Rum, Smoke & Lead's copy

The two games' copies (Rum, Smoke & Lead on 0.1.0, The Night is Dark on the work above) are one again. Nothing a game
already calls has changed, and each game keeps the melee it was tuned with.

- **Melee blows, two ways** (`armpose.js`): the blows keyed by the weapon's **line and edge** (the weapon laid along an
  authored line, its edge turned to lead the cut, a second hand along the handle, polearms worked two-handed —
  `MODELS[id].edge`, `twoGap`, `pole`) are now **opt-in**: `registerWeapons({ models, weapons, blows: 'line' })`. The
  default, `'wrist'`, is 0.1.0's blows (the weapon pitched at the wrist, `w`), kept as they were (`wristBlowOf`,
  `wristPoseBlow`). `MODELS[id].line` (true / false) sets it for one weapon; `blowStyle(id)` says which a weapon gets.
  The Night is Dark asks for `'line'` (`src/game/armsmodels.js`). Rum, Smoke & Lead's models have no `edge`s yet, and
  the line blows still pop more (blowcheck: 7 of 42 of The Night is Dark's blows against 2 for the wrist blows), so it
  stays on the wrist until they're tuned for it.
- **Fix** (`lipsync.js`): a text line handed to a new Talker part-way through (`talker.text` / `textT` copied across, as
  Rum, Smoke & Lead's hero creator does each time it rebuilds the figure) carries on from where it had got to, instead
  of starting again from the top now that text lines run on the wall clock.
- `tools/selftest.mjs` drives a clock of its own for the speech-synthesis checks (they read the wall clock, so they
  failed when run flat out) and checks the hand-over.

### Lip-sync in step with the voice

Nothing a game already calls has changed: the new pieces are opt-in.

- **Speech synthesis** (`lipsync.js` `Talker.sayUtterance(u, o)`): a line said by the browser's voice is mouthed from
  its text, but the mouth now waits (shut) for the voice's `start` instead of moving the moment the line is queued,
  jumps back in step at each word `boundary` the voice reports (and keeps the voice's pace between them), and stops
  at its `end`. An `error` other than a cancel mouths the line on the guess, as with no sound. `utter(u, dur)` speaks
  it and resolves when it has been said (its fallback timer now counts from the voice's start, so a line queued behind
  another isn't given up on early). `TextLipSync.timeAt(charIndex)` and `textToVisemes(text, { marks })` give when each
  character of a line is reached.
- **Output latency**: `heardTime(ctx)` / `outputLag(ctx)` — the context time as it reaches the ears. A clip
  (`Talker.say`) is now read at the heard time, not `currentTime`, and `new LiveLipSync(ctx, node, { heard: true })`
  holds its readings back by the same lag (less the ~50 ms the reading and the mouth's easing already lag), so the
  mouth no longer runs ahead of the sound on Bluetooth (150–300 ms). A microphone (no `heard`) reads as before.
- `tools/selftest.mjs` checks the text marks, the waiting / resync / end of `sayUtterance` and `heardTime`.

## 0.2.0 — 2026-11-28

Other folk, from CozyHearth and The Night is Dark (CoopLitRPG). Nothing a game already calls has changed.

- **Tails and wings** (`appendages.js`, new): a look's `tail` (`cat`, `fox`, `wolf`, `lizard`, `owl`, or a spec object) and
  `wings` (`owl`) are built as articulated chains of joints on the torso (`rig.tail`, `rig.wingL`, `rig.wingR`) and animated
  by `updateAppendages(person, dt)` — springs that sway, wag, lash, droop, stream out at a run and swing out on turns.
  Moods: `person.userData.tailMood` (idle happy alert sad angry limp curl), `wingMood` (fold rest spread), `flap(person)`.
  The Animator calls it every frame; call `appendagesFrame()` once a frame if two systems might update the same person.
- **Race head features** (`facemesh.js`): CozyHearth's ear shapes, ears on top, tusks, whiskers, nose pads, slit pupils,
  muzzles, ruffs, leaf crowns and markings (`EAR_SHAPES`, `folkFeatures`, `furMark`), plus new ones: `elf` and `none` ears,
  `tufts`, `beak`, `snout` (+ `teeth`), `crest`, `disc`, `pupil: 'big'`, `scar`, and the `scales`, `feather` and `runes`
  markings. A look carries them as `feat`; `faceShape` offsets the face's sliders; `headScale` scales the head (also the
  crowd's baked heads); `browCol` recolours the brows.
- **Armour** (`armour.js`, CozyHearth's): a look with `gearV` (a game's resolved gear — CozyHearth's `gear.js`
  `resolveGear`) gets fantasy clothes and armour over the torso and plates / bracers on the limbs. bodies.js now exports
  `interp`, `ringPt`, `orient`, `frontZ`, `backZ` and `ringAt` for it.
- **Hats**: CozyHearth's `wizard`, `nasal`, `kettle`, `feathercap`, `circlet`, `crown` and `coif`.
- `tools/selftest.mjs` also builds a cat, an owl, a lizard and an orc and runs every clip on them with their tails moving.

## 0.1.0 — 2026-11-28

First version, extracted from Rum, Smoke & Lead (`src/game/` and `src/art/styles/`).

- The modules: people (the rig), rigparts, bodies, facemesh, hats, face, expressions, visemes, lipsync, gaze, moods,
  portrait, anims (140 clips), animprops, armpose; and the builders they stand on: mb (MB), kit (Kit), seats, cabin.
- Game-specific things are plugged in, not imported:
  - `registerWeapons({ models, weapons })` (armpose.js) — the arsenal's grips/muzzles and stats.
  - `configureProps({ palette, weaponGeometry })` (animprops.js) — prop colours and the held weapons' models.
  - `setCabin({ ... })` (cabin.js) — where a car's driver sits and holds the wheel.
- `src/three.js`: the one import of three.js, from `<game>/vendor/three.module.js`.
- `tools/selftest.mjs`, `examples/viewer.html`.
