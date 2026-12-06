// The RPG clips: sword and shield, two-handed blades, axes, hammers, daggers and spears (melee); bows, crossbows and
// thrown things (ranged); staves, wands, tomes and bare-handed spells (magic). Opt-in — the Havana clips don't need
// them — so a game that wants them imports this once, before it plays any:
//   import './lib/characters/src/rpg.js';
//   anim.play('sword_slash');  anim.play('cast_bolt');  tintSpell(anim, '#ff7a2a');
// Each is a clip like any other (anims.js): found in CLIPS / CLIP_IDS / clipsIn('melee'), mirrorable, layerable (a
// cast over a run: anim.layer('cast', 'cast_bolt', { mask: 'upper' })), with events at the moment a blow lands or a
// spell leaves the hand ({ ev: 'hit' }, { ev: 'release' }, { ev: 'loose' }) for the game to time its hits by.
import { addCategory } from './anims.js';
addCategory('melee', 'Melee: blades, hafts & shields', 'ahead');
addCategory('ranged', 'Ranged: bows & throwing', 'ahead');
addCategory('magic', 'Magic: spells, staves & wands', 'ahead');
import './rpg/props.js';
import './rpg/melee.js';
import './rpg/ranged.js';
import './rpg/magic.js';
export { tintSpell, RPG_PROPS, FX_IDS } from './rpg/props.js';
