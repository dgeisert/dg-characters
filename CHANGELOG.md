# Changelog

Versions are git tags (`v0.1.0`, …). A game pins one by the submodule commit it records. Note anything that changes
what a game has to call or pass (a renamed export, a new required `configure…` call, a different look field) under
**Breaking** so you know to touch the games when you update them.

## Unreleased — swords, bows and spells

Nothing breaking. Everything is opt-in through `import './src/rpg.js'`.

- **Both hands on the weapon** (`src/anims.js`, `src/armpose.js`, `src/rpg/kit.js`): a second hand on a hilt, a haft
  or a stock was sent to "the first hand's mark plus so far along the line", and closed on air beside the handle: a
  hand's mark is its *middle*, a held thing lies through the *grip* of the hand that has it (4 cm off the middle, and
  to the other side on the other hand), turned as far as that hand's wrist could manage, and the first hand is not
  always at its mark. Measured with the new `tools/handcheck.mjs`: the greatsword's left hand 5 cm off the hilt on
  guard and up to 18 cm in a cleave, the spear's 12–24 cm off the shaft throughout; in The Night is Dark's blows
  (`poseArms`) 6–8 cm on guard and 15–40 cm through a swing. Now on the handle's own axis, to the millimetre on guard
  and within a few centimetres for a frame or two of the wildest follow-through.
  - `Poser.gripAt(side, p, d, o, sign)` puts a hand's **grip** on a point, the fist turned so the handle runs along
    `d`; `gripLine(side, O, d, t, o)` on a line, `t` along it (`slide: false` a hilt, `'free'` a shaft that runs
    through the fist; `lo` / `hi` its ends); `grip2(side, id, z, o, w)` from a clip — hand `side` closes on the prop
    the other hand holds, `z` along it from that hand — solved in `finish()` once the holding hand has its turn.
    Where the second arm can't have it (out of reach, or folded shut under its own shoulder, where an elbow has no
    way to turn) the holding hand brings the thing over (`giveOf` / `giveTo`). `heldFrame` / `laidFrame`: a prop's
    frame as the fist has it / as its socket has it. `haftEnds(obj)`: a handle's ends, from its geometry.
  - `kit.js` `wield2` (greatsword, warhammer) and the new `wieldPole` (the spear: the shaft slides through the front
    hand) use it; so do `cast_summon` (the left fist now *under* the right: above it, at the top of the hoist, it was
    20 cm past the left arm's reach) and the crossbow's fore hand (`crossbow_idle` / `_aim` / `_fire`).
  - `armpose.js` line blows (`MODELS[id].twoGap` / `pole`): the left fist is sat on the handle after the safety net,
    from where the right hand's grip really is; a hilt's right hand gives (up to 20 cm), and what is still lacking the
    weapon's line makes up, tipped to run through both grips (a polearm is worked as a lever: that is all it needs).
    `reseatOffHand(P, W)` does it again for a game that turns the weapon after `poseArms` (The Night is Dark's
    `keepClear`). `PopFilter.shown(rig)`: tell the net the rig was posed further after `apply()`.
  - Nothing a game calls has changed; a game that keys two-handed blows gets the fix by updating. The wrist-pitch
    blows (`BLOWS = 'wrist'`, Rum, Smoke & Lead) are as they were. Two-handed clips cost about twice what they did
    to pose (~25 µs).
- `tools/handcheck.mjs`: the gap between every hand's grip and the thing it holds, through every clip (what
  `motioncheck.mjs` is to smoothness). `greatsword_sweep`'s left elbow keeps straight down (`P2L_SWEEP`).
- **Pages** (`index.html`, `pages/`, `pages-src/`, `tools/build-pages.mjs`): the package shown by itself, with nothing
  from a game and no server: `index.html` opens with a double-click and links to a character creator, talking heads,
  moods, the animation gallery and the art styles (`pages-src/shared/looks.js`: The Night is Dark's screen looks), each
  on eight sample peoples (`pages-src/shared/races.js`: that game's races as looks only, with no lore, stats, weapons
  or gear tables). `pages/` is built from `pages-src/` and `examples/` by `node tools/build-pages.mjs` (esbuild, not
  kept in the repo): one self-contained HTML file a page. Nothing in `src/` changes or imports them.
- **Setting off without a slide** (`src/anims.js`): `anim.locomote(speed, { ph, plant: true })` starts the stride at
  phase `ph` with each foot where it stands now — the planted one stays on the ground as the body leaves, the other
  lifts from where it stood (no `ph`: the back foot steps first). For a game that eases its figure's speed up from 0.
  Without `plant`, as before.
- **The weapon stance lets go of the feet** (`src/armpose.js` `poseArms`): setting off, the fighting stance held both
  feet under the hips for most of a second (its weight eased out slowly, and any weight at all placed the feet), so
  an armed figure glided before its first step. The stance's weight now drops at once as the figure moves, and
  part-way the feet are blended from where the walk has them to the stance, the foot's roll with them.
- **Crossbow clips fixed** (`src/rpg/ranged.js`): `crossbow_aim` and `crossbow_fire` seat the butt in the right
  shoulder's pocket (raised towards the eye, so a big cartoon head sights down the tiller instead of the stock running
  through its jaw) and point the tiller straight ahead of the figure — it followed the turned torso before, so every
  bolt went ~18° right. The crossbow is held in the trigger fist and turned along the shot (`xbPoint`: level, prod
  horizontal) rather than laid between two fists, which drooped nose-down whenever the fore hand fell short.
- **Juicier blows** (`src/armpose.js`): every blow exaggerated a little (×1.1), finishers and heavy blows more
  (+0.4 / +0.6), and a smear stretch: through the fastest part of the strike the hand is thrown wider on its arc.

- **RPG clips** (`src/rpg.js`, `src/rpg/`): three new categories, `melee`, `ranged` and `magic`. Each family has an
  idle loop, and every one-shot begins and ends on that idle's pose. Impacts fire `hit` events, bows `loose`,
  spells and throws `release`.
  56 clips:
  - *melee* (24): `sword_idle`, `sword_slash`, `sword_backhand`, `sword_thrust`, `sword_combo`, `shield_block`,
    `shield_bash`, `parry_riposte`, `sword_draw`, `warcry`, `leap_strike`, `greatsword_idle`, `greatsword_cleave`,
    `greatsword_sweep`, `greatsword_spin`, `hammer_slam`, `axe_chop`, `mace_bash`, `dagger_idle`, `dagger_flurry`,
    `dagger_backstab`, `spear_idle`, `spear_thrust`, `spear_sweep`
  - *ranged* (13): `bow_idle`, `bow_draw`, `bow_aim`, `bow_shoot`, `bow_rapid`, `bow_volley`, `crossbow_idle`,
    `crossbow_aim`, `crossbow_fire`, `crossbow_reload`, `throw_knife`, `throw_javelin`, `throw_flask`
  - *magic* (19): `cast_idle`, `cast_idle_orb`, `staff_idle`, `cast_bolt`, `staff_bolt`, `wand_flick`, `cast_channel`,
    `cast_charge` → `cast_release`, `cast_nova`, `cast_ward`, `cast_heal`, `cast_buff`, `cast_summon`, `cast_meteor`,
    `cast_cone`, `cast_ritual`, `cast_levitate`, `cast_blink`
- **Props** (`src/rpg/props.js`): blades, hafts, shields, a bow whose string follows the drawing hand, crossbow,
  thrown weapons, staff, wand, tome, quiver and scabbard. Unlit spell effects (`orb`, `fireball`, `frost`, `spark`,
  `rune`, `beam`, `ward`, `halo`, `smear`) can be recoloured with `tintSpell(anim, colour)`.
- `anims.js`: `defineClip()`, `addCategory()` and `KIT` for clips written in other modules. Clip meta can carry
  `gaze`. New aim axis `'w+'` keeps a blade from swapping ends. New prop spec `loose: true` holds a two-hand prop
  without turning the hands to it (a nocked arrow). New `Poser.pull(id, k)`, plus a prop builder's
  `userData.follow(P, rec, mirrored)` hook, called each time props are placed.
- `animprops.js`: `registerProps({ hand, torso, set, fx, hold })` adds whole families of props. `PROP_IDS` now reflects
  props registered later.
- Tools: `tools/sheet.mjs` and `examples/sheet.html` render headless contact sheets. `motioncheck` and `selftest`
  cover the RPG clips. `viewer.html` groups clips by category, replays one-shots, and has spell colours and mirroring.

## Unreleased — the animation review

Nothing a game already calls has changed, except `Animator.capture()` (internal), which now returns a flat
`Float64Array` rather than per-part objects. Everything new is opt-in.

**Animator** (`anims.js`, `popfilter.js`)
- A clip fading out keeps its own props in hand, posed as it poses them, until the fade ends (a glass no longer
  vanishes mid-gesture); props both clips hold are shared.
- Crossfades put each hand and foot on the blend of both clips' ends, so planted feet don't slide and two-handed holds
  stay together (worst hand drift on a fade 14 → 8 cm; worst pop 5.7× → 1.3×).
- New `anim.locomote(speed, { run, style, turnRate })`: the shared gait at any speed, with smooth speed changes, a lean
  into turns, crossfades in and out of clips, and footsteps.
- New layers: `anim.layer(name, clip, { mask, weight, fade, mirror })`, e.g. walking while smoking on the right arm.
- New `play(id, { mirror: true })` mirrors any clip, props and gaze included.
- New clip `events: [{ u, ev, ...data }]`, `anim.on()` / `anim.off()` / `anim.events`, automatic `footstep` events; new
  `anim.rootDelta` and `anim.rootMotion`.
- **Feet that hold**: `anim.footLock = true` keeps each planted foot where it came down, facing the same way, while the
  game turns or moves the figure in ways the gait doesn't expect (turning at 1.5 rad/s: 8 cm of drift → 0.3 cm). The
  hold eases off at the start of the swing; a foot the leg can't keep slides rather than pops.
- **Ground**: `anim.ground = (x, z) => y` (and optionally `groundNormal`) puts the feet on the ground and stands them to
  the slope within the ankle's range; swinging feet clear the higher of the two heights, and the hips drop for the
  lower foot. Works with locomote, the walk and step clips and `{ lockFeet: true }` clips (`idle`, `stand`); ignored
  when unset. `people.js`: `gaitIO()` and an optional 7th `io` argument to `poseGait`.
- `locomote()` no longer slides the planted foot on a change of speed (1.2 → 0.3 m/s mid-step: 4.4 cm → 0.15 cm).
- New `anim.lod` (1: cheaper solves; 2: also poses every `lodStep`-th update and skips the face) and `anim.faceLod`.
- One pop safety net (`popfilter.js`) shared with `armpose.js`; trips are counted (`anim.popCount`, `anim.pops`) and
  `tools/motioncheck.mjs` reports them as `net`.
- About 3× less garbage per update (16 → 7–8 KB); `key()` binary-searches and allocates nothing, with identical
  results. The clip length `ease()` / `win()` read now lives on the Poser (`Poser.dur`; 1 s outside a clip).

**Clips** (`anims.js`, `people.js`, `mocap.js`)
- `tools/motioncheck.mjs`: all 150 clips smooth (18 were flagged), and the safety net never fires (it did in bat,
  drop_kick and dodge_roll: an elbow pole the reach passed through, and captured feet turned into the floor — `mocapPose`
  now rocks them on the heel or ball as `Poser.foot` does, and `footOff` / `levelAngle` no longer flip or wrap).
- `tools/selftest.mjs` also runs every `tools/test-*.mjs` (animator, face, feet, merge).
- Loop seams removed from beckon, argue, knuckles, count_money, bongos, mambo and fire_pistol: each loop now starts
  mid-movement rather than on a strike or a tap.
- Elbow flips fixed in idle_heat, salute, toast, dominoes, molotov, pitch, bat and death_crumple (steady poles, keyed
  paths; new clip helper `thru()`, a Catmull-Rom through points, for sweeping arcs).
- `poseGait`: hip height and leg reach rounded off, so the run and sprint knees no longer kink; the sprint's arms ease
  into their stop. `footLevel`: the ankle fades out as its turn nears half round, instead of wrapping in a frame
  (drop_kick).
- `mocap.js`: the torso turn is interpolated as quaternions, so a tumbling take can't twist; the channels are unchanged.

**Crowds** (`merge.js`, new)
- `mergePerson(person, opts)`: folds a figure's rigid parts into one skinned mesh per material, using the rig itself as
  bones: a crowd figure goes from 16 draw calls to 5, a hero's body from 27 to 16 (8 with `{ head: true }`). Hand
  shapes carry over (the original hand meshes stay as the data holders), nothing that reads the rig changes, and
  `undo()` restores the figure.

**Faces and speech** (`lipsync.js`, `visemes.js`, `gaze.js`, `moods.js`, `expressions.js`, `facemesh.js`)
- The mouth stays on the heard sound to the end: it no longer stops up to 300 ms early on high-latency outputs.
- Mouth tracks save and load (`toJSON` / `MouthTrack.fromJSON`) and can be built from TTS timings (`fromCues` for the
  package's, Oculus or Azure visemes; `fromAlignment` for ElevenLabs). `talker.say` plays any track with `.audio`.
- `Talker` takes an optional `clock` and `rng` for repeatable captures; `sayText` takes `start`; `setMoodRng()`.
- Faces read better while talking: no smile on sad or angry faces, emphasis goes into the brow the face is wearing, the
  lips round ahead of the coming vowel, and stressed syllables are stronger.
- Eyes: blinks close fast and open slowly, sometimes only half way, and come at pauses and big eye shifts; small eye
  jumps every 0.5–2 s; eyes move between the viewer's eyes and mouth, and often glance away as a line starts.
- Live lip-sync behaves the same at any frame rate, and `stop()` unplugs its analyser (`dispose()`).
- Cheaper heads: one head world-matrix update per talker per frame, partial crowd morph uploads (`addUpdateRange`),
  shared face materials, and alignment cost that grows only with the line's length.
- Fixes: a negative `wide` turning lips inside out, crowd owls ignoring their beak, `*asides*` shifting the timing of
  every later word, fast lines (`rate`) mistiming repeated sounds, `parseEx` rejecting names with digits or `_`.

## Unreleased — moving like motion capture

Nothing a game already calls has changed. The clips move the way motion-captured takes do:
no jolts where a move starts and stops, no corners in a hand's path, no joint that flips between one frame and the
next. `tools/motioncheck.mjs` measures it (pops, kinks in m/s, loop seams): against the clips before this, the worst kink of the
median clip is down from 0.39 to 0.14 m/s, and the 2-rad ankle snaps, 10–16 cm elbow flips and hand jumps are gone.

- **Motion-captured clips** (`mocap.js`, new; `anims.js` `mocapPose`): six motion-captured takes retargeted onto the rig as its
  own targets — torso, hip line, hands from the shoulders, elbow and knee ways, feet and their pitch, the hands'
  turn — so the IK plays them on any figure (broader cartoon shoulders keep the take's reach; the bigger head and
  deeper trunk are kept out of the floor). `jump`, `block` and `dodge_roll` are now the captured takes (longer: 2.07,
  1.7 and 1.2 s; the roll's `move` is 4.9 m/s, from a sprint); new clips `excited` (social), `drop_kick` and
  `knee_combo` (brawl).
- **Eases are minimum-jerk** (`sm`: 6t⁵ − 15t⁴ + 10t³, was smoothstep): speed and acceleration start and end at nothing.
  New `pos(x)` / `mag(x)`: max(0, x) and |x| rounded off at 0 — the clips' 41 half-wave sines and 13 bounces, and the
  walk's hip dip, run landing, arm drive and elbow lift (`people.js`), no longer have a corner twice a cycle.
- **`key()` is C2**: a quintic through each key's value, slope and an acceleration shared by the pieces either side,
  so a hand's path has no jolt at every key (still monotone: no overshoot, holds stay held).
- **A move takes time**: `win()` and a clip's time eases (`ease(a, b, u)`, new; the clips' `sm(a, b, u)` now use it)
  last at least 0.14 s at the clip's own length (`CLIP_DUR`, set by the Animator), widened about their middles and
  never across the ends of a loop. A front kick's foot peaked at 22 m/s, a laugh's slap at 16, a salute at 8.6; now
  11, 8 and 5.4 (the takes: 5–11 for a whole leaping body).
- **Fixes to pops**: an ankle wrapping round past ±π (`footLevel`, `levelAngle`: measured from the middle of its range,
  and faded out where up lies along the hinge or the leg is turned over); a foot flipping from pointed to flexed
  (`footOff` blends the two and checks the sole's edges); the foot's second solve no longer switched on by a threshold;
  an elbow swinging round as a forearm's roll passes half a turn (`setHandQ`); the body bulk now closed off at the neck
  and hips, and the elbow eased off it over a depth, by how much of the way out is still in it (`clear`). Clips: `dice`
  (the throw unwinds the reach), `bat` (lead elbow), `pitch` (the hand round the side), `idle_heat` (the hand turned at
  the brow), `laugh`, `salute`, `reload`, `machete_attack`, `pistol_whip` (more time for the fastest moves).
- `tools/motioncheck.mjs [clips]`: the smoothness report. `FACE0` (faceless figures) gains `back` and `crown`.

## Unreleased — feet on the ground

Nothing a game already calls has changed. Every sculpted figure gets ankles, and everything that poses legs uses them.

- **Phonemes timed to the voice** (`lipsync.js` `AlignedLipSync`, new): give it a line's text and the recording of it
  (an `AudioBuffer`, or `{ audio, sr }`) and the mouth gets the text's phonemes, with their timing stretched onto the
  recording by dynamic time warping (expected loudness of each phoneme against the clip's measured loudness). The
  audio is never changed. It's a `MouthTrack` like `LipSync`, so `talker.say(track, ctx, dest)` plays it.
  `AlignedLipSync.load(ctx, urlOrArrayBuffer, text)`; `timeAt(charIndex)` says when the voice reaches a character.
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
