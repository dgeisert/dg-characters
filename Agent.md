# Agent guide: Story Machine characters

This file is for AI coding tools (Claude Code and the like) and anyone who wants the technical detail. `README.md` is
the short introduction. Read this before adding the package to a game or changing it.

The package is low-poly people for three.js games: bodies, faces, hair, hats, expressions, lip-sync, moods, the
five-part people rig and its animation library (150 clips, 206 with the opt-in RPG set). It is plain ES modules with
no build step, shared between games as a **git submodule** at `lib/characters/`.

The pages can be tried without cloning anything at https://dgeisert.github.io/dg-characters/ (the same `index.html`
and `pages/` as in this repo). The character creator's **Copy code** button gives a ready `makePerson(…)` line.

## How a game uses it

The package lives at `lib/characters/` in each game, and expects three.js at `vendor/three.module.js` in that same
game:

```
my-game/
  vendor/three.module.js      ← the game's three.js (the package imports it through src/three.js)
  lib/characters/             ← this repo, as a git submodule
    src/                      ← the modules
    tools/selftest.mjs
    examples/viewer.html
```

To add it to a new game:

```sh
git submodule add https://github.com/dgeisert/dg-characters.git lib/characters
git commit -m "Add the character package"
```

Then import from the package:

```js
import { makePerson } from '../lib/characters/src/people.js';
import { Animator } from '../lib/characters/src/anims.js';

const person = makePerson({ fem: true, legs: 'dress', hat: 'fedora' }, material);
const anim = new Animator(person, material, {});
anim.play('walk');
// every frame:
anim.update(dt);
```

### More from the Animator

```js
anim.play('drink', { fade: 0.25, mirror: true });   // any clip, mirrored left for right (props and gaze too)
anim.locomote(speed, { run, style, turnRate });     // the shared walk/run at any speed, every frame; play() leaves it
anim.layer('smoke', 'smoke_cigar', { mask: 'armR', weight: 1, fade: 0.3 }); // a clip over the base pose
anim.layer('smoke', null, { fade: 0.3 });           // …and off again
anim.on('footstep', (e) => playStep(e.side));       // clip events (meta `events: [{ u, ev, ...data }]`), footsteps
anim.update(dt);
const d = anim.rootDelta, s = person.scale.x;           // root motion: this update's travel, in the figure's frame
person.position.add(v.set(d.x * s, 0, d.z * s).applyQuaternion(person.quaternion)); person.rotation.y += d.ry;
```

- Masks: `upper`, `arms`, `armL`, `armR`, `legs`, `head`, `full`, or a list of rig parts. Arms on a layer ride the
  body under them (a cigar stays at the lips through a walk).
- `anim.rootDelta` is the movement over the last update, in the figure's own frame (from the clip's `move`, the
  locomotion speed, and `root()` travel); `anim.rootMotion = true` takes the `root()` travel out of the pose so the
  game can apply it instead.
- Crossfades keep the outgoing clip's props in hand until the fade ends, and keep hands and planted feet on the blend
  of both clips' positions.
- Feet: `anim.footLock = true` holds each planted foot where it came down (and facing the way it did) while the game
  turns or moves the figure in ways the gait doesn't expect; `anim.ground = (x, z) => y` (world coordinates, plus an
  optional `anim.groundNormal = (x, z, out) => out`) stands the feet on uneven ground and slopes, dropping the hips
  for the lower foot. Both act on `locomote`, the walk and step clips, and clips with `{ lockFeet: true }` (`idle`,
  `stand`), never on clips moved by `root()`, and are skipped at `lod ≥ 1`. `anim.lockAhead` (default true) takes
  the figure's matrix as already moved by this update's `rootDelta`; set it false if the game places the figure
  before `update()`.
- Level of detail: `anim.lod = 1` (cheaper solves, about half the cost of reach-heavy clips), `2` (also poses every
  `anim.lodStep`-th update and skips the face); `anim.faceLod = true` skips the face at any level.
- A shared safety net (`popfilter.js`) eases out a joint that jumps in a frame and counts it: `anim.popCount`,
  `anim.pops`. `tools/motioncheck.mjs` reports it as `net`; a clip that trips it needs fixing.
- **Crowds:** call `mergePerson(person)` (`merge.js`) once after `makePerson`. It folds every rigid part into one
  skinned mesh per material with the rig's own parts as bones, so a passer-by costs 5 draw calls instead of 16. Clips,
  hand shapes, picking and everything that reads the rig work as before. Hide or recolour parts before merging, or
  `undo()` and merge again; `{ head: true }` takes the face too.

### Swords, bows and spells (`src/rpg.js`)

An opt-in set of fantasy RPG clips: melee, ranged and magic. Import it once, before playing any of them:

```js
import { tintSpell } from '../lib/characters/src/rpg.js';
anim.play('sword_idle');
anim.play('sword_slash');                      // a one-shot: starts and ends on sword_idle's pose, so it chains
anim.on('hit', (e) => dealDamage());           // blows fire 'hit', bows and crossbows 'loose', spells and throws 'release'
// (also 'parry', 'block', 'quake', and the crossbow's 'spanned' and 'loaded')
anim.layer('cast', 'cast_bolt', { mask: 'upper' }); // a spell over a run
tintSpell(anim, '#ff7a2a');                    // spell light recoloured (fire, frost, holy…)
```

- 56 clips in three categories (`clipsIn('melee' | 'ranged' | 'magic')`):
  - *melee* (24): `sword_idle`, `sword_slash`, `sword_backhand`, `sword_thrust`, `sword_combo`, `shield_block`,
    `shield_bash`, `parry_riposte`, `sword_draw`, `warcry`, `leap_strike`, `greatsword_idle`, `greatsword_cleave`,
    `greatsword_sweep`, `greatsword_spin`, `hammer_slam`, `axe_chop`, `mace_bash`, `dagger_idle`, `dagger_flurry`,
    `dagger_backstab`, `spear_idle`, `spear_thrust`, `spear_sweep`
  - *ranged* (13): `bow_idle`, `bow_draw`, `bow_aim`, `bow_shoot`, `bow_rapid`, `bow_volley`, `crossbow_idle`,
    `crossbow_aim`, `crossbow_fire`, `crossbow_reload`, `throw_knife`, `throw_javelin`, `throw_flask`
  - *magic* (19): `cast_idle`, `cast_idle_orb`, `staff_idle`, `cast_bolt`, `staff_bolt`, `wand_flick`, `cast_channel`,
    `cast_charge` → `cast_release`, `cast_nova`, `cast_ward`, `cast_heal`, `cast_buff`, `cast_summon`, `cast_meteor`,
    `cast_cone`, `cast_ritual`, `cast_levitate`, `cast_blink`
- Each family has an idle loop, and every one-shot in that family begins and ends on the idle's pose.
- Notes: `leap_strike` travels and `greatsword_spin` turns through `root()`, so set `anim.rootMotion = true` and move
  the figure by `rootDelta`, or they snap back at the end. `crossbow_fire` ends unloaded: follow it with
  `crossbow_reload`. `bow_draw` and `bow_rapid` work from `bow_aim`'s full draw. Archers look down the arrow through
  the face's gaze (`ahead`). A figure without a live face keeps its head on the torso's turn.
- Props: `sword`, `greatsword`, `dagger`, `axe`, `greataxe`, `mace`, `warhammer`, `spear`, `shield`, `kite`,
  `buckler`, `bow` (its string follows the drawing hand: `A.pull('bow', k)`), `arrow`, `crossbow`, `bolt`, `javelin`,
  `xbow` (a crossbow with a working string), `throwing_knife`, `flask`, `staff`, `wand`, `tome`, `quiver`, `scabbard`. Spell effects are unlit and tintable:
  `orb`, `fireball`, `frost`, `spark`, `rune`, `beam`, `ward`, `halo`, `smear`, `spell_cone`. A game can swap in its own meshes with
  `registerProps({ hand: { sword: (m) => … } })` (`animprops.js`).
- Writing more: `defineClip(id, meta, fn)` and `addCategory(id, title, gaze)` (`anims.js`) add clips that every list
  and gallery picks up. `src/rpg/kit.js` has the helpers: `wield(A, side, p, dir)` holds a weapon with its line
  pointed along `dir`, `wield2` puts both hands on a haft (`wieldPole`: a shaft that slides through the front hand),
  then `shieldAt`, `bowAt` and `stance`. A second hand on what the other holds is `A.grip2(side, propId, z, o)` (z
  metres along the prop from the holding hand): it puts the hand's grip on the handle as it really lies, not its
  middle at a mark beside it — `A.hand` alone leaves it a hand's breadth off (`tools/handcheck.mjs` shows it).
- `examples/viewer.html` groups clips by category (`viewer.html#sword_combo` opens one) and replays one-shots, with
  spell colours and mirroring. `node tools/sheet.mjs out.png "cat=melee&n=8"` renders a contact sheet with headless
  Chrome.

### Speech

`Talker` and the mouth tracks in `lipsync.js` take a recording (`LipSync`, `AlignedLipSync`), text (`TextLipSync`), a
browser voice (`sayUtterance`) or a microphone (`LiveLipSync`, `dispose()` when done), and now also a TTS service's
timings: `MouthTrack.fromCues([{ t, viseme }])` (the package's, Oculus or Azure viseme ids) and
`MouthTrack.fromAlignment(alignment)` (ElevenLabs-style character timings). Tracks save and load with `toJSON()` /
`MouthTrack.fromJSON(j, audio)` so they can be baked offline or sent over the network. `new Talker(face, head, {
clock, rng })` takes a clock (ms) and a random source for repeatable replays; `sayText(text, { start })` starts part way.

### The pages

Open `index.html` with a double-click: no server is needed. It links to the pages in `pages/`, each one HTML file with
the package and three.js inside it:

- `pages/creator.html`: a character creator (a people, then body, face, eyes, hair and clothes; Copy code gives the
  `makePerson(raceLook(…))` line).
- `pages/talk.html`: talking heads (the browser's voice, the mouth alone, or the microphone).
- `pages/moods.html`: every mood and expression, on eight faces at once.
- `pages/anims.html`: the animation gallery (every clip, the RPG set included, on all eight peoples).
- `pages/styles.html`: the art styles (`pages-src/shared/looks.js`, a screen pass). The one picked is worn on every page.
- `pages/viewer.html`, `strip.html`, `sheet.html`: the examples below, built the same way.

`pages/` is built, not edited. The sources are `pages-src/` (and `examples/`): plain ES-module pages that also run as
they are when the game is served (`/lib/characters/pages-src/creator.html`). After changing `src/` or a page, run
`npm install --no-save esbuild` once and then `node tools/build-pages.mjs`.

Each built page has three.js inside it, so the build writes three.js's MIT notice into the top of every page and
keeps a copy at `pages/THREE-LICENSE` (taken from the game's `vendor/THREE-LICENSE`). Keep both when publishing the pages.

`pages-src/shared/races.js` is sample data, eight peoples as looks (humans and seven fantasy folk, from The Night is
Dark, without that game's lore, stats, weapons or gear tables), with `raceLook(id, seed, { fem, custom })`.

`examples/viewer.html` is a small working example. Serve the game and open `/lib/characters/examples/viewer.html`.
`examples/strip.html` lays one cycle of a gait or a clip out frame by frame against a ground grid, for checking that
feet stay planted (`strip.html?mode=walk&v=1.4`, `strip.html?clip=sneak`).

## What a game plugs in

The package doesn't import anything from a game. When a game wants its own weapons, colours or car, it passes them
in. The cleanest way is a small binding module in the game: it calls the `configure` function and then re-exports
the package. Every other game file imports from the binding, so the game's settings are always applied before
anything is built. Rum, Smoke & Lead does this in `src/game/anims.js`, `src/game/animprops.js` and
`src/game/armpose.js`.

| Call | Module | What it plugs in | If you don't call it |
|---|---|---|---|
| `registerWeapons({ models, weapons, blows })` | `armpose.js` | `models`: id → `{ two, muzzle, edge, twoGap, pole, line, … }`; `weapons`: id → `{ cal, … }`; `blows`: `'wrist'` (default, 0.1.0's melee) or `'line'` (the weapon's line and edge) | Nothing can be held as a weapon. |
| `configureProps({ palette, weaponGeometry })` | `animprops.js` | the props' colours (`PAL` keys); `weaponGeometry(id)` → a `BufferGeometry` for the held weapons (`m1911`, `m10`, `thompson`, `rifle`, `knife`, `machete`, `molotov`, `bat`, `holster`) | Props use Rum, Smoke & Lead's palette; weapons are plain stand-in blocks. |
| `setCabin({ ... })` | `cabin.js` | where a car's driver sits, puts their feet and holds the wheel (see `CABIN`) | The 1953 convertible's cabin is used. Build your car's cabin to `CABIN`, or set it to match your car. |
| `registerProp(id, build)` | `animprops.js` | extra props a clip can name | None. |
| `setGaitPicker(fn)` | `people.js` | fn(look) → the walk a person gets (`GAIT_STYLES`: sway, swagger, march, paseo, limp, stagger; null: plain). A look's own `gait` wins. | Everybody walks plain. |

The look fields (`build`, `style`, `beard`, `garment`, `legs`, `hat`, …) and the face options are listed in
`rigparts.js`, `bodies.js`, `facemesh.js` and `hats.js`. A game keeps its own cast, roles and outfits.

## Modules

- **Building people:** `people.js` (the rig: `makePerson`, `pose`, joints, hands), `rigparts.js` (cuts the creator's
  body to the rig; `TOON` proportions), `bodies.js` (body shapes and clothes), `facemesh.js` (faces, hair, morphs),
  `hats.js`, `portrait.js` (small canvas portraits).
- **Faces and speech:** `face.js`, `expressions.js` (`EXPR`, timelines), `visemes.js`, `lipsync.js` (`Talker`,
  `LipSync`), `gaze.js`, `moods.js`.
- **Animation:** `anims.js` (`Poser`, `Animator`, `CLIPS`), `popfilter.js` (the shared pop safety net), `merge.js`
  (`mergePerson`: one skinned mesh per figure), `mocap.js` (motion-captured takes, baked into the rig's own targets;
  `anims.js mocapPose` plays them), `animprops.js` (the things people hold, sit on and lean
  on), `armpose.js` (how weapons are held and swung), `rpg.js` + `rpg/` (opt-in fantasy clips: `props.js`, `kit.js`,
  `melee.js`, `ranged.js`, `magic.js`).
- **Other folk:** `appendages.js` (articulated, animated tails and wings: `addAppendages`, `updateAppendages`, `flap`),
  `armour.js` (fantasy clothes and armour from a game's resolved gear, `L.gearV`); race head features live in `facemesh.js`
  (`folkFeatures`, `EAR_SHAPES`) and are asked for by a look's `feat`, `faceShape` and `headScale`. Race data stays in the
  games (CozyHearth `src/art/races.js`, The Night is Dark `src/data/races.js`).
- **Shared builders:** `mb.js` (`MB`, the vertex-coloured mesh builder), `kit.js` (`Kit`, the smooth sculpted kit),
  `seats.js` (`SEAT_Y`: one seat height for every chair, so sitting clips line up), `cabin.js`, `util.js`,
  `palette.js`, `three.js`.

## Changing the package from inside a game

The submodule is a full git checkout, so you can edit it in place in whichever game you're working on:

```sh
cd lib/characters
git switch main                  # a submodule starts on a detached HEAD; get on the branch before you commit
# …edit…
node tools/selftest.mjs          # the package on its own: every clip on three bodies, every prop
node tools/motioncheck.mjs       # how smoothly every clip moves: pops, kinks, loop seams, safety-net trips (or name some clips)
node tools/handcheck.mjs         # are the hands on what they hold: the gap from each hand's grip to its prop, every clip
git commit -am "Describe the change"
git push
cd ../..
git add lib/characters           # record in the game which package commit it now uses
git commit -m "Update characters"
```

To pick up the change in another game:

```sh
git submodule update --remote lib/characters
git add lib/characters && git commit -m "Update characters"
```

Add a line to `CHANGELOG.md` for each change, and tag releases (`git tag v0.2.0 && git push --tags`). Put anything
that changes how a game calls the package under **Breaking**.

## Rules that keep it shareable

- Nothing in `src/` imports a game file. Get three.js through `./three.js` only, and add a `configure…`/`register…`
  hook when the package needs something from a game.
- Keep game data (cast lists, roles, outfits, factions, weapon stats) in the games.
- Run `tools/selftest.mjs` before pushing. Also run each game's own checks, such as Rum, Smoke & Lead's
  `tools/armcheck.mjs`, `tools/smoothcheck.mjs` and `tools/facecheck.mjs`, which test the package with that game's
  cast.
