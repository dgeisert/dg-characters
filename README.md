# Story Machine characters

Low-poly people for three.js games: sculpted, dressed bodies with shape sliders, faces with morph targets, hair, hats
and jewellery, expressions, lip-sync, crowd moods, the five-part people rig, and its animation library (140 clips with
the props they hold). Plain ES modules with no build step, shared between games as a **git submodule**.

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
- **Animation:** `anims.js` (`Poser`, `Animator`, `CLIPS`), `animprops.js` (the things people hold, sit on and lean
  on), `armpose.js` (how weapons are held and swung).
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
