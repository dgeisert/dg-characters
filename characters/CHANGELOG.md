# Changelog

Versions are git tags (`v0.1.0`, …). A game pins one by the submodule commit it records. Note anything that changes
what a game has to call or pass (a renamed export, a new required `configure…` call, a different look field) under
**Breaking** so you know to touch the games when you update them.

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
