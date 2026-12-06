// The eight peoples the example pages show (pages-src/*.html): humans and seven fantasy folk, as looks for makePerson.
// This is sample data for the pages, not part of the package: a game keeps its own races (CozyHearth src/art/races.js,
// The Night is Dark src/data/races.js — these are that game's peoples, with its lore, stats, skills, factions, weapons
// and gear tables left out). Pure data plus raceLook(); no three.js.
//
// A race:
//   name, plural
//   body      { ht: [min, max] (1 = an average human), builds: [...] (people.js BUILDS), shape: body-slider multipliers
//               (bodies.js BODY_SHAPES), head: [min, max] head scale }
//   face      { shape: offsets on the face mesh's sliders (facemesh.js SHAPES), style: its features (ears, tusks, beak,
//               snout, crest, pupil, pattern…: facemesh.js folkFeatures) }
//   tail      null | 'cat' | 'owl' | 'lizard';  wings: null | 'owl'   (appendages.js)
//   skins, hairs, greys, eyes   palettes; marks: marking colours; and a people's own: muzzles, discs, beaks, bellies,
//                               crests, crestKinds (facemesh.js CREST_KINDS), spineKinds (armour.js SPINE_KINDS)
//   hair      { f: [...], m: [...] } haircuts (people.js HAIRSTYLES); styles: more a creator may pick;  beard: { odds, femOdds, kinds }
//   look      what raceLook leans on for a people's clothes (colours, odds)
//   names     { f, m, family } → raceName(id, seed, fem)
//
// Each people is drawn as a figurine: FIGURE (big heads on short legs, a silhouette each) and KIT (its own clothes and
// feet). raceLook(id, seed, o) → a look for makePerson: race, name, skin, hair, eyes, height and build, face shape
// offsets (faceShape) and features (feat), tail, wings, and its clothes resolved for the rig (gearV).
// o: { fem, old, custom: a creator's choices, crest, spines }.

export const RACES = {
  // ------------------------------------------------------------ HUMANS
  human: {
    name: 'Human',
    plural: 'Humans',
    tail: null,
    wings: null,
    body: { ht: [0.92, 1.08], builds: ['slim', 'average', 'athletic', 'stocky', 'portly', 'petite', 'curvy'], shape: {}, head: [1, 1] },
    face: { shape: {}, style: {} },
    skins: ['#f8e2cc', '#f3d4b8', '#e8c0a0', '#d9a77c', '#b8845a', '#8a5a3c', '#5e3a26', '#3e2618'],
    hairs: ['#2a1a14', '#5a3a24', '#8a5a30', '#c8964a', '#e0c070', '#1a1410', '#8a3a1e', '#ece0c0'],
    greys: ['#c8c8c0', '#e0dcd4'],
    eyes: ['#3a2a1a', '#4f7fb0', '#5a7a4a', '#6a4a2a', '#8a7040', '#8a96a0', '#b07a30', '#1e1612'],
    hair: { f: ['long', 'bob', 'ponytail', 'bun', 'curly', 'braids'], m: ['short', 'sidepart', 'messy', 'buzz', 'balding', 'quiff'] },
    styles: ['slick', 'victory', 'afro', 'puffs', 'wild', 'bald', 'pigtails', 'mohawk', 'locs', 'topknot', 'fringe', 'mullet', 'spiky'], // (more a creator may pick; never rolled)
    beard: { odds: 0.25, kinds: ['stubble', 'short', 'full'] },
    hats: [],
    names: {
      f: ['Alex', 'Robin', 'Jo', 'Maya', 'Priya', 'Ellie', 'Nia', 'Sam'],
      m: ['Sam', 'Tom', 'Dev', 'Ravi', 'Jack', 'Leo', 'Ben', 'Alex'],
      family: ['Smith', 'Jones', 'Patel', 'Taylor', 'Brown', 'Okafor', 'Walker', 'Evans'],
    },
  },
  // ------------------------------------------------------------ DARK ELVES
  darkelf: {
    name: 'Dark Elf',
    plural: 'Dark Elves',
    tail: null,
    wings: null,
    body: { ht: [1.02, 1.1], builds: ['slim', 'lanky', 'athletic', 'slim'], shape: { legs: 1.08, neck: 1.06, shoulders: 0.96, chest: 0.94 }, head: [0.96, 1] },
    face: { shape: { cheekbones: 0.5, jawW: -0.1, chinProj: 0.25, eyeTilt: 0.35, noseW: -0.35, noseBridge: 0.2, browArch: 0.3, eyeSize: 0.2 }, style: { ears: 'drow', pattern: 'runes' } },
    skins: ['#9a86b8', '#a890c4', '#8070a0', '#8a8a96', '#6e7a9a', '#7a5a7e', '#4e4a72', '#3a3448'],
    hairs: ['#f2f0f6', '#d8d6e4', '#c8c4d8', '#b8a8e0', '#ecdcec', '#8a9ab8', '#2a2436', '#a83a4a'],
    greys: ['#f2f0f6'],
    eyes: ['#c8b8ff', '#f0f0ff', '#ff6a6a', '#ffb040', '#7ae0e0', '#b0ff9a', '#e070d0', '#f0d860'],
    marks: '#b878ff',
    hair: { f: ['long', 'long', 'ponytail', 'braids', 'slick', 'waves'], m: ['long', 'slick', 'ponytail', 'long', 'braids', 'sidepart'] },
    beard: { odds: 0, kinds: [] },
    hats: ['circlet', 'hood'],
    look: { clothCols: ['#4a3266', '#3e2a58', '#563a74'], trimCol: '#9a6aff' },
    names: {
      f: ['Vaelith', 'Zhaira', 'Ilphara', 'Nyxara', 'Seluné', 'Ethiryn', 'Myrrha', 'Quavra', 'Sorvaleth', 'Ilvae', 'Driss', 'Talindra'],
      m: ['Velkyn', 'Zaereth', 'Ryld', 'Ilvarax', 'Dhaunar', 'Malaggar', 'Szordrin', 'Tebryn', 'Vorn', 'Quenthel', 'Nalfein', 'Orlyth'],
      family: ['of House Lumenor', 'of House Vey', 'of House Sarrow', 'of House Ithil-Daen', 'of House Morrowglass', 'of House Quell', 'of no house'],
    },
  },
  // ------------------------------------------------------------ DWARVES
  dwarf: {
    name: 'Dwarf',
    plural: 'Dwarves',
    tail: null,
    wings: null,
    body: { ht: [0.76, 0.84], builds: ['stocky', 'muscular', 'portly', 'stocky', 'heavy'], shape: { shoulders: 1.2, chest: 1.25, arms: 1.15, legs: 0.84, neck: 1.18, hips: 1.08 }, head: [1.08, 1.14] },
    face: { shape: { noseW: 0.45, noseTip: 0.35, noseLen: 0.15, browRidge: 0.45, cheekFull: 0.3, browThick: 0.5, headW: 0.06, eyeSize: -0.05 }, style: { ears: 'round', pattern: 'freckle' } },
    skins: ['#f0c8a0', '#e2b08a', '#d09670', '#b87a52', '#9a6040', '#7a4a30', '#5a3624', '#e8b0a0'],
    hairs: ['#b8501e', '#d0702a', '#e0b050', '#8a3a1e', '#5a3a24', '#3a2418', '#1a1410', '#f0dca0'],
    greys: ['#c8c8c0', '#a8a49c', '#e0dcd4'],
    eyes: ['#3a2a1a', '#6a4a2a', '#4f7fb0', '#5a7a4a', '#8aa0b8', '#a8742a', '#2f5a6a', '#9a5a2a'],
    hair: { f: ['braids', 'braids', 'bun', 'pigtails', 'long', 'topknot'], m: ['braids', 'balding', 'short', 'topknot', 'long', 'bald'] },
    beard: { odds: 0.95, femOdds: 0.08, kinds: ['full', 'full', 'full', 'muttonchops', 'vandyke', 'short'] },
    hats: ['dwarfhelm', 'nasal', 'kettle', 'dwarfhelm'],
    look: { hatOdds: 0.8 },
    names: {
      f: ['Brunhild', 'Dagna', 'Helga', 'Ingrith', 'Kathra', 'Torva', 'Vistra', 'Eldrid', 'Gerda', 'Hilde', 'Sigrun', 'Marta'],
      m: ['Thorvin', 'Balgrim', 'Durgan', 'Bruni', 'Gimrik', 'Torvald', 'Hargrim', 'Dolgrin', 'Brokk', 'Fundin', 'Orsik', 'Rurik'],
      family: ['Ironbeard', 'Gritstone', 'Deepdelver', 'Copperpot', 'Anvilsong', 'Barrelhelm', 'Stoutheart', 'Peakhammer'],
    },
  },
  // ------------------------------------------------------------ GOBLINS
  goblin: {
    name: 'Goblin',
    plural: 'Goblins',
    tail: null,
    wings: null,
    body: { ht: [0.62, 0.72], builds: ['petite', 'slim', 'average', 'portly'], shape: { arms: 1.18, legs: 0.86, shoulders: 0.92, neck: 0.9 }, head: [1.26, 1.36] },
    face: { shape: { noseLen: 0.8, noseTip: 0.45, noseW: 0.2, eyeSize: 0.4, mouthW: 0.55, chinLen: -0.5, headW: 0.08, eyeTilt: 0.15, browArch: 0.4, mouthCorners: 0.55 }, style: { ears: 'goblin' } },
    skins: ['#8fae5a', '#6f8f52', '#a3b86a', '#b0b070', '#5a8a6a', '#c8a860', '#2e4a2a', '#1e201c'],
    hairs: ['#1a1410', '#3a3a2a', '#5a3a24', '#c8642a', '#d8d0a0', '#e8e4dc', '#8a2a2a', '#5a5a7a'],
    greys: ['#c8c8c0', '#a8a49c', '#e0dcd4'],
    eyes: ['#e8b020', '#d88a20', '#c8402a', '#b8c830', '#e0d040', '#f0f0d0', '#40b0a0', '#a050c0'],
    hair: { f: ['puffs', 'pigtails', 'bun', 'messy', 'bob', 'topknot'], m: ['messy', 'mohawk', 'bald', 'topknot', 'spiky', 'wild'] },
    beard: { odds: 0.1, kinds: ['stubble', 'goatee'] },
    hats: ['flat', 'beret', 'bowler', 'tophat', 'headscarf'],
    look: { ragged: 0.55 },
    names: {
      f: ['Nib', 'Tansy', 'Grizzle', 'Pip', 'Snicket', 'Wobble', 'Fizz', 'Midge', 'Tilly', 'Ratchet', 'Mabble', 'Sprocket'],
      m: ['Grub', 'Snag', 'Bodkin', 'Nack', 'Fennick', 'Skitter', 'Gristle', 'Tock', 'Wiggin', 'Burble', 'Scrap', 'Hob'],
      family: ['Cogsworth', 'Puddlejump', 'Rustbucket', 'Bentspoon', 'Muddlefoot', 'Tinpot', 'Gearwhistle', 'Knackery'],
    },
  },
  // ------------------------------------------------------------ ORCS
  orc: {
    name: 'Orc',
    plural: 'Orcs',
    tail: null,
    wings: null,
    body: { ht: [1.05, 1.16], builds: ['athletic', 'muscular', 'stocky', 'muscular', 'portly'], shape: { shoulders: 1.12, chest: 1.1, arms: 1.12, neck: 1.15 }, head: [1, 1.05] },
    face: { shape: { jawW: 0.22, browRidge: 0.6, noseW: 0.45, noseUp: 0.4, chinProj: 0.5, lowerLip: 0.3, eyeSize: -0.05, cheekbones: 0.2 }, style: { ears: 'orc', tusks: 'big' } },
    skins: ['#7a9a5a', '#5a7a4a', '#8a9a6a', '#9aa070', '#8a8a7a', '#a87a5a', '#4a5a4a', '#1e1c1a'],
    hairs: ['#1a1410', '#2a1a12', '#3a2418', '#4a3020', '#6a3a1e', '#9a3a1e', '#8a8a88', '#d8ccb0'],
    greys: ['#c8c8c0', '#a8a49c', '#e0dcd4'],
    eyes: ['#3a2010', '#5a3a1a', '#8a5a20', '#c8902a', '#c8402a', '#e8c030', '#6a8a9a', '#4a6a3a'],
    hair: { f: ['braids', 'topknot', 'mohawk', 'ponytail', 'locs'], m: ['mohawk', 'topknot', 'mohawk', 'buzz', 'braids', 'bald'] },
    beard: { odds: 0.35, kinds: ['stubble', 'goatee', 'short', 'chinstrap'] },
    hats: ['flat', 'headscarf', 'boater'],
    look: { spikes: 0.6, scars: 0.5 },
    names: {
      f: ['Grasha', 'Urzula', 'Bolga', 'Murga', 'Shagra', 'Yazga', 'Durza', 'Rokha', 'Ogma', 'Thrakka', 'Bashka', 'Zogna'],
      m: ['Grokk', 'Thrag', 'Durnok', 'Muzgash', 'Brug', 'Ugruk', 'Gorran', 'Krell', 'Mogbar', 'Rukk', 'Oskar', 'Barnak'],
      family: ['Stonefist', 'Pumpkinheart', 'Broadfurrow', 'Ironkettle', 'Oakshoulder', 'Mudboot', 'Hearthfire', 'Wheelbarrow'],
    },
  },
  // ------------------------------------------------------------ FELARI (cat-folk)
  felari: {
    name: 'Felari',
    plural: 'Felari',
    tail: 'cat',
    wings: null,
    body: { ht: [0.9, 1], builds: ['slim', 'athletic', 'petite', 'average'], shape: { legs: 1.06, waist: 0.94, shoulders: 0.96 }, head: [1.02, 1.08] },
    face: { shape: { noseLen: -0.7, noseW: -0.8, eyeSize: 0.4, eyeTilt: 0.6, mouthW: -0.4, chinLen: -0.5, headW: 0.18, cheekFull: 0.5, irisSize: 0.15, cheekbones: 0.45, headH: -0.3, jawW: -0.2, eyeSpacing: 0.15, browThick: -1, noseBridge: -0.5, noseTip: -0.5 }, style: { topEars: 'cat', whiskers: true, pupil: 'slit', muzzle: true, noseTip: '#d8828a', pattern: 'tabby' } },
    skins: ['#d98a42', '#e8c890', '#8a8a90', '#3a3434', '#9a6a44', '#b8b8b8', '#6a4a3a', '#f2e8d8'],
    hairs: null,
    greys: ['#d8d8d0'],
    eyes: ['#d8b020', '#8ab030', '#e0902a', '#5aa0c8', '#c8c040', '#c86a28', '#3aa890', '#ecd468'],
    marks: { '#d98a42': '#a85a22', '#e8c890': '#c89a5a', '#8a8a90': '#5a5a64', '#3a3434': '#24201f', '#9a6a44': '#4a3020', '#b8b8b8': '#6a6a6a', '#6a4a3a': '#3a2418', '#f2e8d8': '#d8a870' },
    muzzles: ['#f6efe2', '#ecd6a8', '#eaa868', '#d98a42', '#c8c8c8', '#8a8a90', '#6a4a3a', '#2a2626'],
    hair: { f: ['bald', 'bald', 'pixie'], m: ['bald', 'bald', 'messy'] },
    beard: { odds: 0, kinds: [] },
    hats: [],
    names: {
      f: ['Mittens', 'Saffron', 'Purrdita', 'Clementine', 'Juniper', 'Mochi', 'Velvet', 'Tabitha', 'Biscuit', 'Nutmeg', 'Luna', 'Pepper'],
      m: ['Whiskers', 'Marmalade', 'Tomkin', 'Felix', 'Rufus', 'Smudge', 'Sardine', 'Ginger', 'Oscar', 'Tobias', 'Pounce', 'Sootie'],
      family: ['Sunwindow', 'Softpaw', 'Velvetear', 'Creamtail', 'Purrington', 'Lightfoot', 'Nappington', 'Fishwick'],
    },
  },
  // ------------------------------------------------------------ STRIX (owl-folk)
  strix: {
    name: 'Strix',
    plural: 'Strix',
    tail: 'owl',
    wings: 'owl',
    body: { ht: [0.94, 1.04], builds: ['average', 'stocky', 'slim', 'portly'], shape: { shoulders: 0.94, neck: 0.8, legs: 0.9, chest: 1.08 }, head: [1.1, 1.16] },
    face: { shape: { eyeSize: 0.45, irisSize: 0.35, noseLen: -0.4, mouthW: -0.4, chinLen: -0.45, headW: 0.12, cheekFull: 0.45, browThick: -2 }, style: { ears: 'none', beak: 'owl', disc: true, tufts: true, pupil: 'big', pattern: 'feather' } },
    skins: ['#9a7350', '#8a6444', '#b08a62', '#6e5238', '#8a8278', '#a89070', '#a8603a', '#5a524c'],
    hairs: null,
    greys: ['#d8d4cc'],
    eyes: ['#e8a020', '#f0b030', '#d88a10', '#e8c040', '#1a1410', '#f07020', '#f0e070', '#5a2a14'],
    marks: { '#9a7350': '#5a3a22', '#8a6444': '#4a301c', '#b08a62': '#6a4a2a', '#6e5238': '#3a2616', '#8a8278': '#4a443e', '#a89070': '#6a5236', '#a8603a': '#6a3418', '#5a524c': '#2e2a26' },
    discs: ['#f6f2ea', '#f0d8a0', '#e0b070', '#d89058', '#c06a3a', '#b8b4ae', '#5a524e', '#221e1c'],
    beaks: ['#3a3430', '#5a4a3a', '#c8b07a', '#2a2622'],
    hair: { f: ['bald'], m: ['bald'] },
    beard: { odds: 0, kinds: [] },
    hats: [],
    names: {
      f: ['Quilla', 'Hootenanny', 'Strigella', 'Inkwell', 'Tyto', 'Athene', 'Vellum', 'Plumea', 'Scrivia', 'Nocta', 'Folia', 'Margin'],
      m: ['Archivus', 'Bubo', 'Footnote', 'Glaux', 'Quillon', 'Otus', 'Errata', 'Codex', 'Hollis', 'Talon', 'Ledger', 'Ascender'],
      family: ['of the Seventh Shelf', 'Inkfeather', 'Longquill', 'of the Upper Stacks', 'Tallglass', 'Wingfold', 'Marginalia', 'Nightread'],
    },
  },
  // ------------------------------------------------------------ LIZARD-FOLK
  lizardfolk: {
    name: 'Lizard-folk',
    plural: 'Lizard-folk',
    tail: 'lizard',
    wings: null,
    body: { ht: [1, 1.12], builds: ['athletic', 'lanky', 'average', 'muscular'], shape: { neck: 1.2, legs: 0.98, arms: 1.04, shoulders: 1.02 }, head: [1.04, 1.1] },
    face: { shape: { eyeSize: 0.2, noseLen: -0.5, mouthW: 0.2, chinLen: -0.3, headW: -0.04, browRidge: 0.5, cheekFull: -0.2 }, style: { ears: 'none', snout: 'lizard', crest: 'spines', pupil: 'slit', pattern: 'scales', teeth: true } },
    skins: ['#7aa868', '#6a9a5a', '#5a8a4a', '#4f8a7a', '#9aa060', '#5a7a9a', '#b8945a', '#8a5a4a'],
    hairs: null,
    greys: ['#a8a898'],
    eyes: ['#e8c030', '#d8a020', '#c8d040', '#e09a30', '#e86a20', '#d8e8a0', '#c83020', '#60c0b0'],
    marks: { '#7aa868': '#4a7038', '#88b070': '#587a40', '#6a9a5a': '#3a6030', '#5a8a4a': '#2f5528', '#4f8a7a': '#2a5a50', '#9aa060': '#6a7038', '#7a8a4a': '#4a5a2a', '#8a7a4a': '#5a4a28', '#5a7a9a': '#34506a', '#b8945a': '#7a5a30', '#8a5a4a': '#5a3428' },
    bellies: ['#e8dca0', '#dcd29a', '#d8e0b0', '#f0e2b0'],
    crests: ['#c89a3a', '#d8a848', '#b8582a', '#3a7a5a', '#e8d860', '#c83a4a', '#3a6ab8', '#8a4ab0'],
    crestKinds: ['spines', 'sail', 'double', 'frill', 'horns', 'nubs', 'crown'],
    spineKinds: ['ridge', 'twin', 'mantle', 'studs'],
    hair: { f: ['bald'], m: ['bald'] },
    beard: { odds: 0, kinds: [] },
    hats: [],
    look: { necklace: 0.7 },
    names: {
      f: ['Ssera', 'Thessaly', 'Veshka', 'Issilth', 'Moru', 'Kessa', 'Lishaal', 'Oszra', 'Tavesh', 'Ulmira', 'Sythe', 'Nessith'],
      m: ['Kaszh', 'Tolmek', 'Vessk', 'Ithrak', 'Ossu', 'Grenth', 'Sarrik', 'Zhul', 'Morrow', 'Keth', 'Ulvath', 'Tsavor'],
      family: ['of the Ninth Clutch', 'of the Deep Terrace', 'Stillwater', 'of the Old Lake', 'Glowfin', 'of the Long Record', 'Coldspring', 'of the Shallows'],
    },
  },
};
export const RACE_IDS = Object.keys(RACES);
export const FOLK_IDS = RACE_IDS.filter((id) => id !== 'human'); // the seven fantasy peoples, in line-up order
// what a people is, in a word, where its name doesn't say
export const KIND = { felari: 'cat-folk', strix: 'owl-folk' };

// ---------------------------------------------------------------- dressing one
// ---------------------------------------------------------------- dressing one
function rng(seed) { let s = (seed * 6271 + 101) % 2147483647 || 1; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647); R(); R(); R(); return R; }
const pick = (a, r) => a[Math.floor(r * a.length) % a.length];
const tint = (hex, f) => { const n = parseInt(hex.slice(1), 16), c = (v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0'); return '#' + c((n >> 16) & 255) + c((n >> 8) & 255) + c(n & 255); };
const mix = (a, b, t) => { const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), c = (s) => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t); return '#' + ((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0'); };
export function raceName(id, seed, fem) {
  const r = RACES[id]; if (!r) return ''; const R = rng(seed + 977);
  return `${pick(fem ? r.names.f : r.names.m, R())} ${pick(r.names.family, R())}`;
}

// ---------------------------------------------------------------- the line-up's figures and kit
// The seven fantasy peoples are drawn as stout little figures: big heads on short legs, each with a silhouette
// of its own and its people's clothes. FIGURE gives the proportions — ht: the whole figure; head: × a plain person's head;
// legLen / armLen: the bones themselves (lib/characters people.js stands a short-legged figure back on the ground);
// x: the body's sliders past their ranges (rigparts.js bodyX; belly is added on) — and KIT dresses one (below).
export const FIGURE = {
  // humans sit halfway between a plain lib/characters person (Nan, the train's survivors) and the figurine line-up:
  // a head a little up (×~1.07, not ×1.14), eyes much smaller (×1.1, not ×2.05) with ordinary pupils,
  // and half the figurine face
  human: { head: [0.93, 0.95], eyes: 1.1, iris: 1.0, pupil: 'round', faceK: 0.5 },
  darkelf: { sexed: true, m: { x: { shoulders: 1.04, chest: 1.02, waist: 0.96, hips: 0.94 } }, f: { x: { shoulders: 0.92, chest: 1.0, waist: 0.9, hips: 1.06, arms: 0.84, legs: 0.92 } }, ht: [0.98, 1.05], head: [1.2, 1.26], legLen: 0.84, armLen: 0.94, x: { shoulders: 0.96, arms: 0.9, legs: 0.94 } },
  dwarf: { smooth: true, ht: [0.88, 0.95], head: [1.4, 1.48], legLen: 0.58, armLen: 0.86, x: { shoulders: 1.18, chest: 1.16, waist: 0.98, hips: 1.18, belly: -0.1, arms: 1.22, legs: 1.28, neck: 1.15 } },
  goblin: { sexed: true, m: { x: { shoulders: 0.96, belly: 0.3 } }, f: { x: { shoulders: 0.88, chest: 0.96, waist: 0.9, hips: 1.08, arms: 0.8, belly: 0.1 } }, ht: [0.7, 0.77], head: [1.26, 1.34], legLen: 0.7, armLen: 0.94, x: { shoulders: 0.92, arms: 0.86, legs: 0.9, belly: 0.25, neck: 0.8 } },
  orc: { smooth: true, sexed: true, ht: [1.26, 1.34], head: [1.2, 1.26], legLen: 0.74, armLen: 1, x: { shoulders: 1.36, chest: 1.26, waist: 0.9, hips: 1.04, belly: -0.25, arms: 1.5, legs: 1.3, neck: 1.3 },
    f: { ht: [1.2, 1.28], x: { shoulders: 1.12, chest: 1.1, waist: 0.88, hips: 1.0, belly: -0.25, arms: 1.25, legs: 1.12, neck: 1.12 } } },
  felari: { sexed: true, m: { x: { shoulders: 1.02, chest: 1.04, hips: 0.96 } }, f: { x: { shoulders: 0.9, chest: 0.98, waist: 0.88, hips: 1.1, arms: 0.88, legs: 0.96 } }, ht: [0.88, 0.95], head: [1.42, 1.5], legLen: 0.78, armLen: 0.92, x: { shoulders: 0.95, arms: 0.95 } },
  strix: { smooth: true, ht: [0.88, 0.95], head: [1.46, 1.54], legLen: 0.68, armLen: 0.9, x: { shoulders: 0.96, chest: 0.9, waist: 1.06, hips: 1.2, belly: 0.25, neck: 0.9 } },
  lizardfolk: { ht: [0.94, 1.01], head: [1.3, 1.36], legLen: 0.78, armLen: 0.95, x: { neck: 1.25, arms: 1.06, legs: 1.1 } },
};
// and the face every one of them gets on top of its race's: wide-set round eyes sitting a little low, wide open under
// fine brows, a small mouth and a button nose — the figurine line-up's faces
// the height range a figure is drawn at: a sexed people's woman's own, if it has one
export const figHt = (fig, fem) => (fig && fig.sexed && fig[fem ? 'f' : 'm'] && fig[fem ? 'f' : 'm'].ht) || (fig && fig.ht);
const HEAD_K = 1.14; // every head a size up on the line-up's: a third of the figure, as the figurines have it
const FIG_FACE = { lidDroop: -0.6, eyeTilt: -0.25, eyeSpacing: 0.55, eyeHeight: -0.35, browThick: -0.55, browHeight: 0.4, noseLen: -0.35, mouthW: -0.35, cheekFull: 0.25, chinLen: -0.2 };
// a resolved gear made by hand (what src/armour.js builds from: a look's gearV). q: 0 ragged … 3 superior
const METAL = ['#7d6e60', '#8f908e', '#a9adb2', '#c3c8ce'];
function kitV(type, q, c) {
  return { type, q, mods: [], cloth: c.cloth, cloth2: c.cloth2 || tint(c.cloth, 0.8), metal: c.metal || METAL[q], leather: c.leather || '#5a3e2a', trim: c.trim || null,
    under: c.under || '#d8ccb0', accent: c.accent || c.trim || '#d8a830', body: null, pieces: new Set(), arm: {}, leg: {}, sleeves: c.cloth, sleeveRolled: false, boots: 0, sabatons: false, gloves: null, dress: false, hat: null,
    bootCol: c.boot || c.leather || '#5a3e2a', trousers: c.trousers || '#3a3430', engraved: false, worn: q === 0, motifs: [], overlays: [], auras: [], glow: c.glow || null, glow2: c.glow2 || c.glow || null };
}
// Each people's own clothes, as the line-up has them: KIT[id](L, rc, R, G) dresses the look L (garment, sleeves, legs,
// feet, hat, what's held) and returns the resolved gear. G: the ground under the feet in the torso's space (hips 0.9).
const KIT = {
  // night-dark tunic to the knee under a violet tabard of glowing house-glyphs, bracers, tall boots
  darkelf(L, rc, R) {
    const c = pick(rc.look.clothCols, R()), V = kitV('ranger', 3, { cloth: c, cloth2: pick(['#3a2a6e', '#44287a', '#2e2a62', '#3a2458'], R()), leather: '#2a2230', trim: rc.look.trimCol, glow: rc.marks, metal: '#8a86a0', trousers: tint(c, 0.8), boot: '#2a2028' });
    V.body = { from: 1.44, to: 0.74, out: 0.009, flare: 0.035, pattern: 'plain', col: c }; V.pieces = new Set(['belt', 'tabard', 'glyphs', 'collar']); V.arm = { vamb: '#2a2230' }; V.boots = 0.26; V.overlays = ['runes'];
    Object.assign(L, { garment: 'shirt', sleeves: 'long', top: tint(c, 1.15), bottom: V.trousers, legs: 'trousers', shoes: V.bootCol, boots: true });
    if (R() < 0.25) { L.hat = 'circlet'; L.hatCol = '#c8c0e8'; }
    return V;
  },
  // a mail hauberk to the knee, steel on the shoulders, a war belt and a baldric, a banded helm
  dwarf(L, rc, R) {
    const metal = pick(['#8f949a', '#9a9ea4', '#7d8288', '#8a8478'], R()), leather = pick(['#5a3e2a', '#4a3424', '#6e4a2e'], R()), brass = pick(['#b88a3a', '#c89a44', '#a87a34'], R());
    const V = kitV('chain', 2, { cloth: pick(['#6a3a2a', '#4a5a6a', '#5a4a2a', '#7a2a2a'], R()), metal, leather, trim: brass, trousers: '#4a3a2a', boot: tint(leather, 0.85) });
    V.body = { from: 1.43, to: 0.6, out: 0.014, flare: 0.035, pattern: 'mail', col: metal }; V.pieces = new Set(['warbelt', 'pauldrons', 'bandolier', 'pouch']); V.ring = brass; V.arm = { vamb: leather, couter: true }; V.leg = { greave: leather }; V.boots = 0.2; V.gloves = tint(leather, 0.8);
    Object.assign(L, { garment: 'shirt', sleeves: 'long', top: tint(metal, 0.82), bottom: V.trousers, legs: 'trousers', shoes: V.bootCol, boots: true, gloves: V.gloves });
    L.body = { ...L.body, belly: 0.3 }; // (a barrel, not a ball: the hauberk hangs straight)
    if (R() < (rc.look.hatOdds || 0.8)) { L.hat = R() < 0.8 ? 'dwarfhelm' : pick(['nasal', 'kettle'], R()); L.hatCol = metal; L.bandCol = brass; }
    return V;
  },
  // a sleeveless rag of a tunic, patched, hacked off at the thigh, a strap and a pouch; bare arms, legs and feet
  goblin(L, rc, R) {
    const c = pick(['#6a6238', '#5a5a3a', '#6a5a3a', '#4f5a3a', '#7a6a44', '#5a4a34'], R()), V = kitV('tunic', 0, { cloth: c, leather: '#5a4630', trousers: tint(c, 0.7) });
    V.body = { from: 1.43, to: 0.74, out: 0.008, flare: 0.05, pattern: 'ragged', col: c }; V.pieces = new Set(['belt', 'pouch', 'bandolier', 'tatters', 'patches']);
    Object.assign(L, { garment: 'singlet', top: c, bottom: V.trousers, legs: 'shorts', paws: 'paw', pawCol: L.skin });
    return V;
  },
  // a leather cuirass under crossed straps, great spiked pauldrons, a war belt hung with hide, bracers; bare arms
  orc(L, rc, R) {
    const leather = pick(['#5a4030', '#4a3424', '#6a4a30', '#54402e'], R()), V = kitV('studded', 1, { cloth: '#4a3a2a', leather, metal: pick(['#7a7a80', '#6a6a70', '#8a8478'], R()), trousers: pick(['#3a3430', '#4a3a2a', '#3a3a40'], R()), boot: tint(leather, 0.8) });
    V.body = { from: 1.39, to: 0.9, out: 0.012, flare: 0.006, pattern: 'panels', col: leather }; V.pieces = new Set(['pauldronsBig', 'harness', 'warbelt', 'strips']); if (R() < (rc.look.spikes || 0.6) + 0.25) V.pieces.add('spikes');
    V.strip = tint(leather, 0.85); V.stripLen = 0.3; V.pauldronX = 1.3; V.arm = { vamb: tint(leather, 0.8) }; V.leg = { greave: tint(leather, 0.8) }; V.boots = 0.24;
    Object.assign(L, { garment: 'singlet', top: tint(leather, 0.75), bottom: V.trousers, legs: 'trousers', shoes: V.bootCol, boots: true });
    return V;
  },
  // a leather jerkin over a shirt, a pale cowl, belt, pouches and a strap, bracers and leg wraps; bare paws
  felari(L, rc, R) {
    const leather = pick(['#7a5232', '#6e4a2e', '#8a5e36', '#5a3e2a'], R()), c = pick(['#8a6a48', '#6a5a44', '#7a6a50', '#5a6a4a', '#6a4a3a'], R());
    const V = kitV('leather', 2, { cloth: c, cloth2: pick(['#d8c8a8', '#c8b894', '#e0d4b8'], R()), leather, trim: '#8a5a2a', trousers: tint(c, 0.75) });
    V.body = { from: 1.405, to: 0.78, out: 0.01, flare: 0.03, pattern: 'panels', col: leather }; V.pieces = new Set(['belt', 'pouch', 'bandolier', 'hoodDown', 'lacing']); V.arm = { vamb: tint(leather, 0.85) }; V.leg = { greave: tint(leather, 0.9) };
    Object.assign(L, { garment: 'shirt', sleeves: 'long', top: c, bottom: V.trousers, legs: 'trousers', paws: 'paw', pawCol: L.skin });
    R(); // (the game rolls a shield here: kept, so a seed gives the same person in both)
    return V;
  },
  // a scholar's robe to the shins, open over a pale under-robe, a capelet clasped at the throat, a sash; talons
  strix(L, rc, R, G) {
    const c = pick(['#7a5a38', '#6a4a30', '#5a4a3a', '#4a4a5e', '#6a3a2e', '#4a5a4a'], R()), gold = pick(['#c8a040', '#d8b050', '#b89038'], R());
    const V = kitV('robe', 3, { cloth: c, cloth2: pick(['#8a2a2a', '#7a2a3a', '#2a4a6a', '#6a3a1e'], R()), trim: gold, under: '#efe6d0', trousers: tint(c, 0.7) });
    V.body = { from: 1.44, to: G + 0.15, out: 0.012, flare: 0.09, pattern: 'robe', col: c }; V.pieces = new Set(['capelet', 'sash', 'frontPanel']); V.cape = mix(c, '#e0cfa0', 0.3); V.capeTo = 1.2; V.clasp = gold; V.panel = pick(['#efe6d0', '#e8dcc0', '#f2ead8'], R()); V.sash = V.cloth2;
    Object.assign(L, { garment: 'shirt', sleeves: 'long', top: c, bottom: V.trousers, legs: 'trousers', paws: 'claw', pawCol: L.feat.beakCol === '#c8b07a' ? '#c8a050' : '#b8944a', clawCol: '#3a3028' });
    return V;
  },
  // bare scaled hide, pale down the belly; a loincloth and a fringe of hide on a belt, wrist wraps, a necklace of teeth
  lizardfolk(L, rc, R) {
    const loin = pick(['#8a6a3a', '#7a5a34', '#9a7a48', '#6a5a3a'], R()), V = kitV('tunic', 1, { cloth: loin, leather: loin, trim: L.crestCol, trousers: L.skin });
    V.body = { from: 1.45, to: 0.9, out: 0.004, flare: 0, pattern: 'hide', col: L.skin, col2: L.tailBelly }; V.pieces = new Set(['belt', 'loincloth', 'strips']); V.loin = loin; V.loinTrim = pick(['#c86a2a', '#b8582a', '#3a7a5a', '#c89a3a'], R()); V.loinTo = 0.5; V.strip = tint(loin, 0.85); V.stripLen = 0.2; V.arm = { vamb: tint(loin, 0.9) };
    Object.assign(L, { garment: 'singlet', top: L.skin, bottom: L.skin, legs: 'bare', paws: 'claw', pawCol: L.skin, clawCol: '#e8dcc0' });
    if (R() < (rc.look.necklace || 0.7) + 0.2) { L.necklace = 'beads'; L.beadCols = ['#efe6cc', L.crestCol, '#efe6cc', '#c86a2a']; }
    if (L.spines) { V.pieces.add('dorsal'); V.spines = { kind: L.spines, col: L.spineCol || L.crestCol }; V.arm = { ...V.arm, spines: V.spines }; } // (armour.js: down the back, along the arms)
    return V;
  },
};

// ---------------------------------------------------------------- a human's wardrobe
// Plain modern clothes, in the fields makePerson reads (people.js, rigparts.js): top, bottom, shoes, coat + coatCol, legs,
// boots, hat + hatCol, and the accessories in acc.
export const WARDROBE = {
  cloth: ['#e8e4d8', '#2a2a2e', '#4a4a4a', '#4a6a8a', '#2a3a5a', '#3a7a6a', '#2a4a2a', '#e8b030', '#c8642a', '#8a1a1a', '#8a3a5a', '#6a4a7a', '#c8a070', '#5a3a24'],
  shoes: ['#e8e8e8', '#2a2a2a', '#3a2418', '#6a4a2a', '#8a1a1a', '#2a3a5a'],
  coats: ['none', 'jacket', 'hoodie', 'cardigan', 'gilet', 'blazer', 'longcoat', 'hiviz'],
  legs: { f: ['trousers', 'skirt', 'longskirt', 'pencil', 'dress'], m: ['trousers', 'shorts', 'overalls'] },
  hats: ['none', 'fedora', 'flat', 'beret', 'bowler', 'boater', 'panama', 'sunhat', 'headscarf', 'bandana', 'hood'],
  extras: ['glasses', 'earrings', 'scarf', 'necklace', 'watch', 'tie', 'backpack'],
};
function dressHuman(L, R, C) {
  const W = WARDROBE, legs = L.fem ? W.legs.f : W.legs.m, one = (list, v, d) => (list.includes(v) ? v : d), col = (v, d) => (hexOk(v) ? v.toLowerCase() : d);
  // (everything rolled first, in one order, so a piece chosen by hand leaves the rest as they were)
  const roll = { top: pick(W.cloth, R()), bottom: pick(W.cloth.slice(1, 7), R()), shoes: pick(W.shoes, R()), coat: R() < 0.45 ? pick(W.coats.slice(1, 7), R()) : 'none', coatCol: pick(W.cloth, R()),
    legs: R() < 0.7 ? 'trousers' : pick(legs, R()), boots: R() < 0.3, acc: W.extras.filter(() => R() < 0.12) };
  L.top = col(C.top, roll.top); L.bottom = col(C.bottom, roll.bottom); L.shoes = col(C.shoes, roll.shoes);
  const coat = one(W.coats, C.coat, roll.coat);
  if (coat !== 'none') { L.coat = coat; L.coatCol = col(C.coatCol, coat === 'hiviz' ? '#d8e020' : roll.coatCol); }
  L.legs = one(legs, C.legs, roll.legs);
  if (C.boots !== undefined ? C.boots : roll.boots) L.boots = true;
  const hat = one(W.hats, C.hat, 'none'); if (hat !== 'none') { L.hat = hat; if (hexOk(C.hatCol)) L.hatCol = C.hatCol.toLowerCase(); }
  L.acc = [...new Set(Array.isArray(C.acc) ? C.acc.filter((a) => W.extras.includes(a)) : roll.acc)];
}
const hexOk = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export function raceLook(id, seed = 1, o = {}) {
  const rc = RACES[id] || RACES.human, R = rng(seed + id.length * 131), fig = FIGURE[id] || {};
  const fem = o.fem !== undefined ? !!o.fem : R() < 0.5, old = o.old !== undefined ? o.old : R() < 0.1;
  const span = ([a, b]) => a + (b - a) * (R() + R()) / 2;
  // o.custom: a character creator's own choices over what the seed rolled (pages-src/creator.html) — skin, hair,
  // eyeCol, style, beard, build, ht, eyeSize, irisSize, faceSeed, faceTweak, and a people's own (crest, crestCol, discCol,
  // muzzleCol, pattern, spines). Each is checked here and put in after its roll, so the rest of the look rolls as it did.
  const C = o.custom && typeof o.custom === 'object' ? o.custom : {};
  const num = (v, a, b) => Math.max(a, Math.min(b, +v));
  const skin0 = pick(rc.skins, R()), skin = hexOk(C.skin) ? C.skin.toLowerCase() : skin0, furry = !rc.hairs;
  let hair = old ? pick(rc.greys || ['#c8c8c0'], R()) : furry ? tint(skin, 0.82) : pick(rc.hairs, R());
  if (!furry && hexOk(C.hair)) hair = C.hair.toLowerCase();
  const L = {
    race: id, seed, fem, name: raceName(id, seed, fem), skin, hair, eyeCol: pick(rc.eyes, R()), style: pick(fem ? rc.hair.f : rc.hair.m, R()),
    ht: span(figHt(fig, fem) || rc.body.ht), build: pick(rc.body.builds, R()), body: { ...(rc.body.shape || {}) }, headScale: span(fig.head || rc.body.head || [1, 1]) * HEAD_K, acc: [],
    faceShape: { ...rc.face.shape }, tail: rc.tail || undefined, wings: rc.wings || undefined,
  };
  // the figurine line-up's eyes: big, round and glossy, mostly pupil (past the face sliders: rigparts.js faceOf eyeScale)
  L.eyeScale = fig.eyes || 2.05; L.irisScale = fig.iris || 1.25;
  if (hexOk(C.eyeCol)) L.eyeCol = C.eyeCol.toLowerCase();
  if (isFinite(C.eyeSize) && C.eyeSize) L.eyeScale *= num(C.eyeSize, 0.75, 1.25);
  if (isFinite(C.irisSize) && C.irisSize) L.irisScale *= num(C.irisSize, 0.75, 1.25);
  if (isFinite(C.ht) && C.ht) { const [a, b] = figHt(fig, fem) || rc.body.ht; L.ht = num(C.ht, a, b); }
  if (rc.body.builds.includes(C.build)) L.build = C.build;
  if (Number.isFinite(C.faceSeed)) L.faceSeed = C.faceSeed >>> 0;
  if (C.faceTweak && typeof C.faceTweak === 'object') { const t = {}; for (const k in C.faceTweak) if (isFinite(C.faceTweak[k]) && +C.faceTweak[k]) t[k] = num(C.faceTweak[k], -1, 1); if (Object.keys(t).length) L.faceTweak = t; }
  for (const [k, d] of Object.entries(FIG_FACE)) L.faceShape[k] = (L.faceShape[k] || 0) + d * (fig.faceK ?? 1);
  if (fig.smooth) L.smoothBody = true;
  if (fig.legLen) L.legLen = fig.legLen; if (fig.armLen) L.armLen = fig.armLen; if (fig.x) L.bodyX = { ...fig.x };
  // a people cut as men and women (fig.sexed: the man's and the woman's own proportions over the people's, fig.m / fig.f)
  const sexFig = fig.sexed ? fig[fem ? 'f' : 'm'] : null;
  if (sexFig && sexFig.x) L.bodyX = { ...(L.bodyX || {}), ...sexFig.x };
  if (fem && L.build === 'muscular' && id !== 'orc') L.build = 'athletic';
  if (old && L.style !== 'bald') L.style = pick(fem ? ['bun', 'long', ...rc.hair.f] : ['balding', 'short', ...rc.hair.m], R());
  const style0 = L.style, ownStyle = rc.hair.f.includes(C.style) || rc.hair.m.includes(C.style) || (rc.styles || []).includes(C.style); // (a chosen style is kept: the people's habits below leave it be)
  if (ownStyle) L.style = C.style;
  const bo = fem ? (rc.beard.femOdds || 0) : rc.beard.odds;
  L.beard = R() < bo && rc.beard.kinds.length ? pick(rc.beard.kinds, R()) : false;
  if (C.beard === 'none') L.beard = false; else if (rc.beard.kinds.includes(C.beard)) L.beard = C.beard;
  L.moustache = L.beard === 'full' || L.beard === 'vandyke' ? (old ? 'walrus' : true) : false;
  // the face's features, in this person's colours
  const feat = { ...rc.face.style };
  const mark = typeof rc.marks === 'string' ? rc.marks : rc.marks ? rc.marks[skin] || tint(skin, 0.6) : tint(skin, 0.72);
  if (feat.pattern) {
    feat.markCol = mark;
    if (id === 'felari') { feat.pattern = R() < 0.8 ? 'tabby' : undefined; if (C.pattern !== undefined) feat.pattern = C.pattern ? 'tabby' : undefined; }
    if (id === 'dwarf') feat.pattern = R() < 0.4 ? 'freckle' : undefined;
    if (id === 'darkelf') feat.pattern = R() < 0.85 ? 'runes' : undefined;
  }
  if (feat.muzzle) { feat.muzzleCol = pick(rc.muzzles || ['#f2e8d6'], R()); if (hexOk(C.muzzleCol)) feat.muzzleCol = C.muzzleCol.toLowerCase(); }
  if (id === 'darkelf') { // long ears swept back, a glowing drop in each, white hair worn long
    L.browCol = L.hair; feat.earrings = R() < 0.7 ? 'drop' : 'studs'; feat.earCol = rc.marks;
    if (!old && R() < 0.7 && !ownStyle) L.style = 'long';
  }
  if (id === 'dwarf') { // the beard: plaited in three and ringed, down over the chest (most of the men; a rare proud woman)
    if (L.beard && L.beard !== 'short') { L.beard = 'full'; L.moustache = false; feat.braidBeard = true; feat.ringCol = pick(['#c8a040', '#b8bcc4', '#b87a3a'], R()); }
    L.browCol = tint(L.hair, 0.85);
  }
  if (id === 'goblin') { // bald as an egg between those ears, a gold ring in one of them, a grin
    if (R() < 0.8 && !ownStyle) L.style = 'bald'; L.beard = false; L.moustache = false;
    if (R() < 0.75) { feat.earrings = 'hoops'; feat.earCol = '#d8a830'; }
    feat.earTint = mix(skin, '#c86a4a', 0.5);
  }
  if (id === 'orc') { // the sides shaved: a crest or a knot of black hair; tusks; a scar
    const crested = style0 === 'mohawk' || style0 === 'topknot' || (!fem && R() < 0.5); // (rolled from the seed's own style, so a chosen one doesn't move the rolls after it)
    if (ownStyle ? L.style === 'mohawk' || L.style === 'topknot' : crested) { feat.crestHair = L.style === 'topknot' ? 'topknot' : 'mohawk'; L.style = 'bald'; }
    feat.tuskCol = pick(['#efe6cc', '#e8dcc0', '#f4ecd8'], R()); feat.tusks = fem ? 'big' : 'huge';
    if (rc.look.scars && R() < rc.look.scars + 0.2) { feat.scar = true; feat.scarCol = '#b8402a'; }
    L.beard = L.beard === 'full' ? 'short' : L.beard;
  }
  if (id === 'felari') {
    feat.noseTip = pick(['#d8828a', '#e8a0a0', '#5a3a3a', '#3a2a2a'], R()); feat.whiskerCol = skin === '#f2e8d8' || skin === '#e8c890' ? '#8a7a6a' : '#f8f4ec'; feat.innerCol = pick(['#e8a8a8', '#f0c0b8'], R());
    feat.muzzle3d = true; feat.earScale = 1.7; L.style = 'bald'; feat.noBrows = true;
    L.tail = { kind: 'cat', len: 0.72, r0: 0.036, r1: 0.027 }; L.tailCol = skin; L.tailTip = R() < 0.5 ? mark : feat.muzzleCol; if (feat.pattern) L.tailStripe = mark;
  }
  if (id === 'strix') {
    feat.discCol = pick(rc.discs, R()); if (hexOk(C.discCol)) feat.discCol = C.discCol.toLowerCase(); feat.rimCol = tint(skin, 0.55); feat.beakCol = pick(rc.beaks, R()); feat.tuftCol = tint(skin, 0.9);
    feat.disc3d = true; feat.tufts = 'big'; feat.beakScale = 1.35;
    if (fem) { feat.fewFeathers = true; feat.tufts = 'mid'; feat.markCol = mix(feat.markCol || mark, skin, 0.5); } // the women: a lighter ruff round the face, smaller tufts, the crown's feathering fainter
    const pale = mix(skin, '#f2ead8', 0.22);
    L.wingCol = pale; L.wingTip = tint(skin, 0.7); L.wingBar = mix(skin, '#f2ead8', 0.5); L.wingScale = 1.2; L.tail = { kind: 'owl', len: 0.24 }; L.tailCol = skin; L.tailTip = tint(skin, 0.62);
    L.style = 'bald'; L.hair = tint(skin, 0.9); L.browCol = feat.discCol;
  }
  if (id === 'lizardfolk') {
    const belly = pick(rc.bellies, R()), crest0 = pick(rc.crests, R()), crest = hexOk(C.crestCol) ? C.crestCol.toLowerCase() : crest0;
    feat.snout = 'croc'; feat.snoutCol = skin; feat.jawCol = belly; feat.crestCol = crest; feat.crestScale = 1.5; L.crestCol = crest;
    L.tail = { kind: 'lizard', len: 0.98, r0: 0.1, r1: 0.016 }; L.tailCol = skin; L.tailTip = tint(skin, 0.85); L.tailBelly = belly; L.style = 'bald'; L.hair = skin; L.browCol = tint(skin, 0.7);
  }
  if (!feat.pupil || feat.pupil === 'slit') feat.pupil = fig.pupil || 'big';
  feat.figurine = true; // (facemesh.js: the line-up's softer muzzles, brows and snouts)
  if (id === 'lizardfolk') { feat.snoutLen = 0.62; feat.teeth = false; feat.crestScale = 1.05; feat.browSpikes = true; } // (brows of spikes in the crest's colour, men and women alike)
  if (rc.crestKinds) feat.crest = o.crest || (rc.crestKinds.includes(C.crest) ? C.crest : pick(rc.crestKinds, rng(seed + 4513)())); // (a stream of its own, so the rest of the look rolls as it did)
  if (rc.spineKinds && fem) { // a lizard-folk woman: no crest on the head; spines down her back and along her arms
    delete feat.crest;
    L.spines = o.spines || (rc.spineKinds.includes(C.spines) ? C.spines : pick(rc.spineKinds, rng(seed + 4513)()));
    L.spineCol = feat.crestCol;
  }
  if (id === 'orc') feat.tusks = 'big';
  if (id === 'strix') feat.beakScale = 1.05;
  L.feat = feat;
  // what they wear: their own people's clothes (KIT). custom.kitSeed rolls the clothes again and leaves the person as
  // they were. Humans dress from WARDROBE: rolled from the seed, each piece the creator's to change.
  if (KIT[id]) {
    L.unisex = !fig.sexed; // (most of the line-up's figures are cut alike, one stout body whoever wears it; a sexed people's men and women are cut as such)
    const V = KIT[id](L, rc, Number.isFinite(C.kitSeed) ? rng(C.kitSeed) : R, 0.9 - 0.88 * (L.legLen || 1));
    L.gear = { type: V.type, q: V.q, seed: seed * 13 + 7, mods: [] }; L.gearV = V;
  } else dressHuman(L, rng(Number.isFinite(C.kitSeed) ? C.kitSeed : seed + 7919), C);
  return L;
}
