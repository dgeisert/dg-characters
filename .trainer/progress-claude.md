# dg-characters (lib/characters) — working notes

Procedural three.js people + animation library (git submodule shared by games; parent game here = CoopLitRPG "The Night is Dark"). Key files: src/anims.js (Poser/Animator + Havana clips), people.js, armpose.js (game's layered melee blows), animprops.js. Tests: `node tools/selftest.mjs` (runs test-animator/face/feet/merge too), `node tools/motioncheck.mjs [ids]`. Visual: `node tools/sheet.mjs /tmp/x.png "clips=a,b&n=8&yaw=0.6"` (or cat=melee) — headless Chrome contact sheet of examples/sheet.html, served from the game root (src/three.js → <game>/vendor).

## Status (2026-12-04): two pieces of work, both DONE, NOTHING COMMITTED (all on main; branch first)
1. Animation review "fix everything" (CHANGELOG "Unreleased — the animation review").
2. RPG animations (CHANGELOG "Unreleased — swords, bows and spells", README "Swords, bows and spells"):
   - opt-in `src/rpg.js` → src/rpg/props.js (weapons, shields, bow w/ live string via userData.follow + A.pull, staff/wand/tome, glow FX + tintSpell), kit.js (wield/wield2 with aim 'w+', stance, shieldAt, bowAt), melee.js (24 clips, shared strike() engine), ranged.js (13; registers xbow), magic.js (19; registers spell_cone).
   - Core: defineClip/addCategory/KIT, meta.gaze, aim 'w+', prop spec loose, Poser.pull, follow hook, registerProps, PROP_IDS getters. viewer.html: category groups, tint, mirror, replay, #clip.
   - Verified: motioncheck 206 clips all smooth; selftest all OK; idle→one-shot→idle chaining 0 net trips (bow_rapid starts from bow_aim by design). Visually reviewed all families.
   Known limits: no per-clip head turn (archers rely on face gaze 'ahead'); A.place on an `at:` prop adds the at offset; halo motes scale with ring; staff can't point level at shoulder; leap_strike/greatsword_spin need rootMotion; crossbow_fire ends unloaded; axe bit facing unverified; edge roll of blades follows wrist (could add an edge dir to wield).

## Next (user decides)
Commit/tag; wire the game's combat (castpose/armpose/combat.js) to these clips or layer them; possible: head-turn channel for clips, fantasy hit reactions/knockdowns, wield() edge control.
