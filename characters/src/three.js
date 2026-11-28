// The one place the package finds three.js, so every module here shares the game's single copy of it (two copies break
// instanceof checks and materials). The package expects to sit at <game>/lib/characters/ with three.js at
// <game>/vendor/three.module.js. A plain relative path (not a bare 'three' with an import map) because the game's
// tile worker loads these modules too, and module workers don't get the page's import map; Node tools need no flags.
export * from '../../../vendor/three.module.js';
