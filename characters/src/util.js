// Small helpers the package needs: copies of the game's util.js hashStr and drain (keep them identical, so a
// person's hashed looks don't change between the game and the package).
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
}
// run a step generator to the end (the builders yield between pieces so a game can spread the work over frames)
export function drain(it) { let r = it.next(); while (!r.done) r = it.next(); return r.value; }
