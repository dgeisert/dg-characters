// Default colours for the props people hold and sit on (animprops.js): a copy of Rum, Smoke & Lead's poster palette.
// A game recolours them with configureProps({ palette: { ... } }) before building any props.
export const PAL = {
  // sky & sea
  skyTop: '#5f9fb0', skyMid: '#a9c6b8', skyLow: '#f2c46e', sun: '#fbe7a6', cloud: '#f6e2b8', cloudShade: '#e8a35e',
  sea: '#2f8f98', seaLight: '#5fb8b4', surf: '#f4efe0', seaDeep: '#1f6470',
  // walls (the stucco and stone of the city)
  cream: '#f1dcae', sand: '#e7c48a', ochre: '#d9a25a', apricot: '#eaa66a', salmon: '#e48a62', terracotta: '#c8643c',
  rust: '#a9502f', coral: '#e8765a', rose: '#e9a5a0', mint: '#a8d5b8', seafoam: '#7fc2b0', sky: '#8cc3d4', lemon: '#f2d77a',
  // roofs & trim
  roofTile: '#c25a36', roofTileDark: '#9c4228', trim: '#fbf2dc', shutterGreen: '#3f8f74', shutterBlue: '#4f8fb0',
  // the Gran Teatro's dressed stone and its towers' cupolas
  stone: '#ead7b0', cupola: '#7d6a5a', // (its marble and bronze: PAL.marble, PAL.bronze, below)
  // vegetation
  palm: '#3f7a4c', palmDark: '#2a5a3c', palmLight: '#8aa850', palmGold: '#c9a548', trunk: '#8a6a44',
  // ink: the darkest colour in the game is a warm brown, never black
  ink: '#3a2418', inkSoft: '#6a4630', shadowTeal: '#f2d8d8', // shadowTeal: a tint multiplied into shaded colours by the post (rose: shade leans warm-violet, never grey)
  // people & cars (1950s)
  linen: '#efe6d0', guayabera: '#f4efe2', fedora: '#c9b48a', panama: '#e8d9a8', navy: '#2e3f5c', wine: '#8e2f38',
  cherry: '#c8323a', turquoise: '#3fb0aa', butter: '#f0d68a', chrome: '#e8e4dc', whitewall: '#f6f2e6', tyre: '#3a2a22',
  // interiors (src/interiorstyle.js): limewashed walls, cement tiles and marble, timber, the mediopunto's glass
  limeAqua: '#a9d3c6', limeBlue: '#a6c7d6', limeYellow: '#efd58c', limePeach: '#f0c09a', limeGreen: '#bcd6a4', limeLilac: '#d6b8c4',
  mahogany: '#6e3a26', brass: '#c9a548', cedar: '#9a5a36', beam: '#5a3424', blonde: '#c9a06a',
  tileWhite: '#f3ead6', cobalt: '#2f5f9a', marbleGrey: '#9a8a80', grout: '#b8987a', cementGrey: '#b2a28c', barro: '#c0704a', barroDark: '#a85a3a',
  terrazzo: '#e2d2b2', terrazzoRose: '#e6bca6', terrazzoGreen: '#9cc2a8',
  glassRed: '#c8323a', glassBlue: '#3f72b4', glassAmber: '#eaa83a', glassGreen: '#3f9a6a', glassClear: '#cfe3e0',
  // indoor furniture, 1958 (src/art/furn58/; mahogany, brass and cedar above): the shades of Cuban mahogany, woven cane
  // and rattan, porcelain and enamel, vinyl, bakelite, steel and the glass of a display case
  mahoganyDark: '#5a2c1a', mahoganyLight: '#9a5a32', cane: '#e6c88e', caneDark: '#c9a265',
  rattan: '#d4a462', brassDark: '#a87a2e', porcelain: '#f7f0e2', enamel: '#f3ead6', glass: '#a8d0c8', glassDeep: '#6fa8a4',
  vinyl: '#c43a34', bakelite: '#6a3424', felt: '#3f7a5a', marble: '#efe6d6', marbleVein: '#d8c8b0', steel: '#9aa89a', steelDark: '#6e7c70',
  paper: '#f8f0dc', screenTV: '#8fa89a', cigar: '#8a5a32',
  // the landmarks (src/art/landmarks/): dressed stone, the coral limestone of the old town and the Morro, bronze,
  // window glass seen from the street (and a lit pane), verdigris
  // the arms (src/art/arms.js): blued steel leans navy and parkerized steel olive, so metal reads apart from the wood
  // at a glance; walnut and birch stocks, the nickel of a PPK (chrome), ivory grips, the bright steel of a blade
  gunBlue: '#41475a', gunBlueHi: '#69708a', gunBlueLight: '#565d74', parker: '#5c5a46', parkerHi: '#7c7a5e',
  walnut: '#8a4e2c', walnutDark: '#5e321e', walnutLight: '#a8683a', birch: '#c08a4c', ivory: '#ece0c2',
  oliveDrab: '#6b6a3a', oliveDrabHi: '#86844c', bladeSteel: '#e2ddd0', bottleGreen: '#7fa86a',
  limestone: '#ecdcb8', coralStone: '#d6bb8a', bronze: '#8a6a3a', windowGlass: '#36616a', windowLit: '#f2c46e', patina: '#5fa898',
  // ground plants (src/art/nature.js): the grass of the parques and the verges, flower stems
  grass: '#6f9a44', grassLight: '#8fae52', grassDark: '#4f7d3a', grassDry: '#a8a85a', stem: '#4f7d3a',
  // shores and water plants, 1958 (src/art/nature.js, the tile worker's shoreLife): red mangrove, macío (cattail),
  // malanga, cañabrava (bamboo), water hyacinth, the white water lily, sea grape; the rowboats' paint
  mangroveLeaf: '#3f6e3a', mangroveLeafDark: '#2f5a34', mangroveLeafLight: '#58884a', mangroveBark: '#7a6450', mangroveRoot: '#9a7e5e', mangrovePropagule: '#7a9a44',
  cattail: '#7a9a48', cattailDark: '#5a7e3c', cattailPale: '#a8a862', cattailHead: '#6e4a2c',
  malanga: '#5f9a48', malangaDark: '#3f7a3c', malangaStalk: '#8aa858',
  bamboo: '#8fa84a', bambooDark: '#6e8a3e', bambooGold: '#c9b24e', bambooLeaf: '#6f9a44', bambooLeafDark: '#4f7d3a',
  hyacinthLeaf: '#4f8a44', hyacinthLeafLight: '#6fa24c', hyacinthRoot: '#3f5e3a', hyacinthFlower: '#a68ac8', hyacinthFlowerPale: '#c8b4dc',
  lilyPad: '#4f7d3a', lilyPadDark: '#3f6e36', lilyWhite: '#f8f4ea', lilyCream: '#f2ead0', lilyHeart: '#f2c040',
  seaGrape: '#5f8a3e', seaGrapeDark: '#3f6e36', seaGrapeRed: '#b8503a', seaGrapeBark: '#8a7660',
  coralRock: '#b8ab8e', coralRockDark: '#8a7e68',
  boatWhite: '#f4efe0', boatBlue: '#3f72b4', boatGreen: '#3f8f74', boatRed: '#c8323a', boatOchre: '#d9a25a', boatBottom: '#9c4228', boatPlank: '#c9a06a', boatOar: '#b08a5a',
};
