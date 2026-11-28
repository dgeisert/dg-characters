// Pixel portraits (20x20, drawn scaled up) generated from a character's look: skin, hair style, hat, extras.
import { bodyOf, coatOf, coatColOf } from './people.js';
const cache = new Map();
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) * f) | 0, g = Math.min(255, ((n >> 8) & 255) * f) | 0, b = Math.min(255, (n & 255) * f) | 0;
  return `rgb(${r},${g},${b})`;
}
export function portrait(look, bg = '#3a4a3a', size = 80) {
  const key = JSON.stringify(look) + bg + size;
  if (cache.has(key)) return cache.get(key);
  const N = 20, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const acc = look.acc || [];
  px(0, 0, N, N, shade(bg, 0.55)); px(0, 14, N, 6, shade(bg, 0.45));
  for (let i = 0; i < 12; i++) px((i * 7) % N, (i * 11) % 13, 1, 1, shade(bg, 0.7));
  if (look.robot) { robotPortrait(px, look); return finish(cv, key, size); }
  const skin = look.skin || '#d6a882', hair = look.hair || '#3a2a20', top = look.top || '#556b3e';
  const B = bodyOf(look), coat = coatOf(look), cc = coatColOf(look);
  // shoulders / clothes: wider for broad builds, narrower for slim ones
  const sx = B.sw >= 1.25 ? 0 : B.sw >= 1.1 ? 1 : B.sw <= 0.9 ? 3 : 2;
  px(sx + 1, 16, N - 2 * sx - 2, 4, top); px(sx, 17, N - 2 * sx, 3, top);
  if (look.pattern === 'stripes') { px(sx, 17, N - 2 * sx, 1, look.patCol || '#e8e4d8'); px(sx, 19, N - 2 * sx, 1, look.patCol || '#e8e4d8'); }
  if (coat === 'jacket' || coat === 'blazer' || coat === 'longcoat' || coat === 'cardigan') { px(sx, 16, 7 - sx, 4, cc); px(13, 16, 7 - sx, 4, cc); px(sx + 1, 16, 6 - sx, 1, cc); px(7, 16, 1, 3, shade(cc, coat === 'blazer' ? 0.7 : 1.2)); px(12, 16, 1, 3, shade(cc, coat === 'blazer' ? 0.7 : 1.2)); }
  else if (coat === 'hoodie') { px(sx + 1, 16, N - 2 * sx - 2, 4, cc); px(sx, 17, N - 2 * sx, 3, cc); px(5, 15, 10, 1, cc); px(8, 17, 1, 2, '#e8e4d8'); px(11, 17, 1, 2, '#e8e4d8'); }
  else if (coat === 'gilet') { px(sx, 16, 6 - sx, 4, cc); px(14, 16, 6 - sx, 4, cc); px(sx, 18, 6 - sx, 1, shade(cc, 0.75)); px(14, 18, 6 - sx, 1, shade(cc, 0.75)); }
  else if (coat === 'hiviz') { px(sx, 16, 6 - sx, 4, cc); px(14, 16, 6 - sx, 4, cc); px(sx, 18, 6 - sx, 1, '#e8e8e0'); px(14, 18, 6 - sx, 1, '#e8e8e0'); }
  else if (coat === 'poncho') { px(1, 16, 18, 4, cc); px(3, 15, 14, 1, cc); px(1, 18, 18, 1, shade(cc, 0.65)); }
  if ((look.legs === 'overalls')) { px(6, 17, 8, 3, look.bottom || '#3a3a40'); px(6, 16, 1, 1, look.bottom || '#3a3a40'); px(13, 16, 1, 1, look.bottom || '#3a3a40'); }
  px(8, 15, 4, 2, shade(skin, 0.9));
  if (B.sw >= 1.25) px(7, 15, 6, 1, shade(skin, 0.9));
  if (acc.includes('robe') || acc.includes('cape')) { px(2, 16, 3, 4, shade(top, 0.6)); px(15, 16, 3, 4, shade(top, 0.6)); }
  if (acc.includes('waistcoat')) { px(6, 17, 2, 3, '#3a2a20'); px(12, 17, 2, 3, '#3a2a20'); }
  if (acc.includes('apron')) px(7, 17, 6, 3, '#e8e4d8');
  if (acc.includes('tie')) { px(9, 16, 2, 4, look.tieCol || '#8a2a2a'); }
  if (acc.includes('necklace')) { px(8, 16, 4, 1, '#d8b040'); }
  if (acc.includes('scarf')) px(6, 15, 8, 2, look.scarfCol || '#c84a3a');
  if (acc.includes('satchel')) { px(3, 16, 1, 4, '#7a5a3a'); px(13, 18, 4, 2, '#7a5a3a'); }
  if (acc.includes('backpack')) { px(sx, 16, 1, 4, look.packCol || '#5a6a3a'); px(N - sx - 1, 16, 1, 4, look.packCol || '#5a6a3a'); }
  // head: a heavy build gets fuller cheeks
  px(6, 5, 8, 10, skin); px(5, 7, 1, 5, skin); px(14, 7, 1, 5, skin);
  if (B.belly > 0.6) { px(5, 11, 1, 3, skin); px(14, 11, 1, 3, skin); px(6, 14, 8, 1, skin); px(7, 15, 6, 1, shade(skin, 0.85)); }
  else px(6, 14, 8, 1, shade(skin, 0.85));
  if (B.sw <= 0.9) { px(5, 11, 1, 1, shade(skin, 0.85)); px(14, 11, 1, 1, shade(skin, 0.85)); }
  // hair styles
  const H = (x, y, w, h, c = hair) => px(x, y, w, h, c);
  switch (look.style) {
    case 'bald': H(5, 8, 1, 2); H(14, 8, 1, 2); px(8, 5, 2, 1, shade(skin, 1.15)); break;
    case 'bun': H(6, 4, 8, 2); H(5, 5, 2, 4); H(13, 5, 2, 4); H(8, 2, 4, 2); break;
    case 'long': H(6, 4, 8, 2); H(5, 5, 2, 10); H(13, 5, 2, 10); break;
    case 'braids': H(6, 4, 8, 2); H(5, 5, 1, 12); H(14, 5, 1, 12); H(4, 9, 1, 8); H(15, 9, 1, 8); break;
    case 'afro': H(4, 2, 12, 5); H(3, 4, 2, 6); H(15, 4, 2, 6); break;
    case 'puffs': H(6, 4, 8, 2); H(3, 2, 4, 4); H(13, 2, 4, 4); break;
    case 'curly': H(5, 3, 10, 3); H(4, 5, 2, 5); H(14, 5, 2, 5); px(7, 3, 1, 1, shade(hair, 1.2)); px(11, 4, 1, 1, shade(hair, 1.2)); break;
    case 'wild': H(4, 2, 12, 4); H(3, 4, 2, 7); H(15, 4, 2, 7); H(2, 3, 1, 2); H(17, 5, 1, 2); break;
    case 'messy': H(5, 3, 10, 3); H(5, 5, 1, 3); H(14, 5, 1, 3); H(6, 2, 2, 1); H(11, 2, 2, 1); break;
    case 'ponytail': H(6, 4, 8, 2); H(5, 5, 1, 4); H(14, 5, 1, 4); H(15, 6, 2, 1, look.tieCol || '#c84a3a'); H(16, 7, 2, 7); break;
    case 'pigtails': H(6, 4, 8, 2); H(5, 5, 1, 3); H(14, 5, 1, 3); H(3, 6, 2, 6); H(15, 6, 2, 6); H(3, 6, 2, 1, '#c84a3a'); H(15, 6, 2, 1, '#c84a3a'); break;
    case 'bob': H(5, 3, 10, 3); H(4, 5, 2, 8); H(14, 5, 2, 8); H(6, 6, 8, 1); break;
    case 'mohawk': H(9, 0, 2, 5); H(8, 2, 4, 2); px(6, 5, 8, 1, shade(skin, 0.85)); break;
    case 'locs': H(6, 4, 8, 2); H(4, 5, 2, 12); H(14, 5, 2, 12); H(3, 8, 1, 9); H(16, 8, 1, 9); px(4, 9, 1, 1, shade(hair, 1.3)); px(15, 12, 1, 1, shade(hair, 1.3)); break;
    case 'topknot': H(6, 4, 8, 2); H(5, 5, 1, 3); H(14, 5, 1, 3); H(8, 1, 4, 3); break;
    case 'buzz': px(6, 4, 8, 2, shade(hair, 0.9)); px(5, 5, 1, 2, shade(hair, 0.9)); px(14, 5, 1, 2, shade(hair, 0.9)); break;
    case 'fringe': H(5, 3, 10, 3); H(6, 6, 8, 2); H(5, 5, 1, 4); H(14, 5, 1, 4); break;
    case 'mullet': H(6, 4, 8, 2); H(5, 5, 1, 3); H(14, 5, 1, 3); H(4, 9, 2, 7); H(14, 9, 2, 7); break;
    case 'quiff': H(6, 3, 8, 3); H(7, 1, 6, 2); H(5, 5, 1, 3); H(14, 5, 1, 3); break;
    case 'sidepart': H(6, 3, 8, 3); H(5, 4, 4, 3); px(9, 3, 1, 1, shade(hair, 1.4)); H(5, 5, 1, 3); H(14, 5, 1, 3); break;
    case 'balding': H(5, 6, 1, 4); H(14, 6, 1, 4); H(6, 5, 1, 1); H(13, 5, 1, 1); px(8, 5, 3, 1, shade(skin, 1.12)); break;
    case 'spiky': H(6, 4, 8, 2); H(5, 5, 1, 3); H(14, 5, 1, 3); H(6, 2, 1, 2); H(8, 1, 1, 3); H(10, 2, 1, 2); H(12, 1, 1, 3); break;
    default: H(6, 4, 8, 2); H(5, 5, 1, 3); H(14, 5, 1, 3);
  }
  // face
  px(7, 9, 2, 1, '#1a1410'); px(11, 9, 2, 1, '#1a1410');
  px(9, 11, 2, 1, shade(skin, 0.75));
  px(8, 13, 4, 1, shade(skin, 0.6));
  const fh = hair === '#d8d8d0' ? '#e8e8e0' : shade(hair, 1.1);
  if (acc.includes('stubble')) { px(6, 12, 8, 3, shade(skin, 0.78)); px(8, 13, 4, 1, shade(skin, 0.55)); }
  if (acc.includes('beard')) { px(6, 12, 8, 3, fh); px(8, 13, 4, 1, shade(skin, 0.6)); }
  if (acc.includes('moustache')) px(7, 12, 6, 1, fh);
  if (acc.includes('goatee')) { px(8, 12, 4, 1, fh); px(9, 14, 2, 1, fh); }
  if (acc.includes('sideburns')) { px(5, 8, 1, 4, fh); px(14, 8, 1, 4, fh); }
  if (acc.includes('earrings')) { px(5, 12, 1, 1, '#e8c040'); px(14, 12, 1, 1, '#e8c040'); }
  if (acc.includes('eyepatch')) { px(6, 8, 3, 3, '#141414'); px(4, 7, 12, 1, '#141414'); }
  if (acc.includes('monocle')) { px(11, 8, 3, 3, '#e8c040'); px(12, 9, 1, 1, '#c8e0e8'); px(13, 11, 1, 5, '#e8c040'); }
  if (acc.includes('glasses')) { px(6, 8, 3, 3, '#2a2a2a'); px(11, 8, 3, 3, '#2a2a2a'); px(7, 9, 1, 1, '#8ab0c0'); px(12, 9, 1, 1, '#8ab0c0'); px(9, 9, 2, 1, '#2a2a2a'); }
  if (acc.includes('goggles')) { px(5, 6, 10, 2, '#5a4a3a'); px(6, 6, 3, 2, '#8ab0c0'); px(11, 6, 3, 2, '#8ab0c0'); }
  if (acc.includes('mask')) { px(5, 8, 10, 3, '#1a1a1e'); px(7, 9, 2, 1, '#e8e8f0'); px(11, 9, 2, 1, '#e8e8f0'); }
  if (acc.includes('binoculars')) { px(15, 15, 3, 3, '#2a2a2a'); }
  if (acc.includes('leek')) { px(17, 5, 2, 9, '#e8e8d8'); px(17, 2, 2, 4, '#5a8a2a'); }
  if (acc.includes('tool')) { px(16, 15, 1, 5, '#8a8a8a'); px(15, 15, 3, 1, '#8a8a8a'); }
  // hats
  const hat = look.hat;
  const C = (x, y, w, h, c) => px(x, y, w, h, c);
  if (hat === 'postcap') { C(5, 3, 10, 3, '#2a3a5a'); C(4, 6, 12, 1, '#1a2a4a'); C(9, 4, 2, 1, '#d8a03a'); }
  else if (hat === 'flat') { const c = look.hatCol || '#5a4a3a'; C(5, 3, 10, 3, c); C(5, 6, 12, 1, shade(c, 0.8)); }
  else if (hat === 'beanie') { const c = look.hatCol || '#c84a3a'; C(5, 2, 10, 4, c); C(5, 5, 10, 1, shade(c, 0.8)); C(9, 1, 2, 1, '#e8e8e0'); }
  else if (hat === 'cap') { const c = look.hatCol || '#3a5a8a'; C(5, 3, 10, 3, c); C(5, 6, 13, 1, shade(c, 0.8)); C(9, 2, 2, 1, c); }
  else if (hat === 'patrol') { const c = look.hatCol || '#56603a'; C(5, 2, 10, 4, c); C(5, 5, 10, 1, shade(c, 0.85)); C(6, 6, 9, 1, shade(c, 0.7)); }
  else if (hat === 'garrison') { const c = look.hatCol || '#a8946a'; C(5, 3, 10, 2, c); C(6, 2, 7, 1, c); C(5, 4, 10, 1, shade(c, 0.85)); }
  else if (hat === 'bucket') { const c = look.hatCol || '#8a8a5a'; C(6, 2, 8, 3, c); C(4, 5, 12, 2, shade(c, 0.85)); }
  else if (hat === 'beret') { const c = look.hatCol || '#2a2a3a'; C(5, 3, 11, 2, c); C(6, 2, 9, 1, c); C(5, 5, 9, 1, shade(c, 0.8)); }
  else if (hat === 'bandana') { const c = look.hatCol || '#c83a2a'; C(5, 4, 10, 2, c); C(15, 5, 2, 2, c); px(8, 4, 1, 1, '#e8e4d8'); px(12, 5, 1, 1, '#e8e4d8'); }
  else if (hat === 'tophat') { const c = look.hatCol || '#1a1a1a'; C(6, 0, 8, 5, c); C(6, 3, 8, 1, '#8a2a2a'); C(4, 5, 12, 1, c); }
  else if (hat === 'helmet') { const c = look.hatCol || '#3aa8a0'; C(5, 2, 10, 4, c); C(4, 5, 12, 1, shade(c, 0.8)); C(9, 2, 2, 3, '#1a1a1e'); }
  else if (hat === 'straw') { C(3, 5, 14, 1, '#d8c070'); C(6, 2, 8, 3, '#e8d080'); C(6, 4, 8, 1, '#3aa8a0'); }
  else if (hat === 'crown') { C(6, 2, 8, 3, '#e8c040'); C(6, 1, 1, 1, '#e8c040'); C(9, 0, 2, 2, '#e8c040'); C(13, 1, 1, 1, '#e8c040'); C(9, 3, 2, 1, '#c83a8a'); }
  else if (hat === 'crownmag') { C(6, 2, 8, 3, '#c8c8d0'); C(6, 0, 1, 2, '#1a1a1e'); C(9, 0, 2, 2, '#e8e8f0'); C(13, 0, 1, 2, '#1a1a1e'); C(8, 3, 1, 1, '#3a6aa8'); C(11, 3, 1, 1, '#3a6aa8'); }
  else if (hat === 'hardhat') { const c = look.hatCol || '#e8c020'; C(5, 3, 10, 3, c); C(4, 6, 12, 1, shade(c, 0.85)); }
  else if (hat === 'wimple') { C(4, 3, 12, 3, '#f0ece0'); C(4, 5, 2, 10, '#f0ece0'); C(14, 5, 2, 10, '#f0ece0'); C(6, 4, 8, 1, '#4a5aa8'); }
  else if (hat === 'headscarf') { const c = look.hatCol || '#c86a2a'; C(5, 3, 10, 3, c); C(4, 5, 2, 5, c); C(14, 5, 2, 5, c); }
  else if (hat === 'tudor') { C(4, 4, 12, 2, '#1e2430'); C(6, 2, 8, 3, '#1e2430'); C(9, 2, 2, 1, '#c83a2a'); }
  else if (hat === 'beekeeper') { C(3, 4, 14, 1, '#e8e4d8'); C(6, 1, 8, 4, '#e8e4d8'); C(5, 5, 10, 7, 'rgba(40,40,40,0.45)'); }
  else if (hat === 'pith') { C(4, 4, 12, 2, '#d8c8a0'); C(6, 1, 8, 4, '#e8d8b0'); }
  else if (hat === 'hood') { const c = look.hatCol || '#3a4a8a'; C(4, 3, 12, 3, c); C(4, 5, 2, 10, c); C(14, 5, 2, 10, c); }
  else if (hat === 'bowler') { C(5, 2, 10, 4, '#1a1a1a'); C(4, 5, 12, 1, '#1a1a1a'); }
  else if (hat === 'bearskin') { C(5, 0, 10, 6, '#3a7a3a'); C(6, 1, 1, 1, '#4a8a4a'); C(11, 3, 1, 1, '#4a8a4a'); }
  else if (hat === 'tricorn') { C(3, 4, 14, 2, '#1a1a1e'); C(5, 2, 10, 2, '#1a1a1e'); C(9, 3, 2, 1, '#e8e4dc'); }
  else if (hat === 'bicorne') { C(2, 3, 16, 3, '#1a1a1e'); C(5, 1, 10, 2, '#1a1a1e'); C(12, 2, 2, 2, '#c8302a'); }
  else if (hat === 'tophat') { C(4, 5, 12, 1, '#1a1a1a'); C(6, 0, 8, 5, '#1a1a1a'); C(6, 4, 8, 1, '#6a2a2a'); }
  else if (hat === 'wig') { C(4, 2, 12, 4, '#ece8e0'); C(3, 5, 3, 9, '#ece8e0'); C(14, 5, 3, 9, '#ece8e0'); C(4, 13, 2, 2, '#d8d4cc'); C(14, 13, 2, 2, '#d8d4cc'); }
  else if (hat === 'aero') { C(4, 2, 12, 4, '#e8302a'); C(14, 3, 3, 2, '#e8302a'); C(5, 6, 10, 1, '#1a1a1e'); }
  else if (hat === 'peaked') { C(4, 2, 12, 3, '#f0ece0'); C(4, 5, 12, 1, '#1a1a2a'); C(5, 6, 10, 1, '#1a1a1e'); C(9, 3, 2, 1, '#e8c040'); }
  else if (hat === 'toque') { C(5, 0, 10, 5, '#f4f2ec'); C(5, 5, 10, 1, '#d8d6d0'); }
  else if (hat === 'flying') { C(4, 2, 12, 5, '#6a4a2a'); C(5, 5, 4, 2, '#a8c8d8'); C(11, 5, 4, 2, '#a8c8d8'); C(4, 7, 2, 4, '#6a4a2a'); C(14, 7, 2, 4, '#6a4a2a'); }
  else if (hat === 'bandage') { C(4, 2, 12, 14, '#d8d0b8'); C(4, 6, 12, 1, '#b8b098'); C(4, 11, 12, 1, '#b8b098'); C(6, 8, 3, 1, '#1a1a1a'); C(11, 8, 3, 1, '#1a1a1a'); }
  else if (hat === 'cap') { C(5, 2, 10, 4, '#2a6ad8'); C(10, 5, 7, 1, '#1a4aa8'); }
  else if (hat === 'railway') { C(4, 2, 12, 3, '#1a2a4a'); C(5, 5, 10, 1, '#1a1a1e'); C(9, 3, 2, 1, '#e8c040'); }
  return finish(cv, key, size);
}
function finish(cv, key, size) {
  const out = document.createElement('canvas'); out.width = out.height = size;
  const o = out.getContext('2d'); o.imageSmoothingEnabled = false; o.drawImage(cv, 0, 0, size, size);
  const url = out.toDataURL();
  cache.set(key, url);
  return url;
}

function robotPortrait(px, L) {
  const sh = L.top || '#8a9aa0', dk = '#3a4044', eye = L.eye || '#4ac0d0', brass = '#c8a050', moss = '#4d7438';
  if (L.robot === 'duster') {
    px(4, 9, 12, 9, sh); px(3, 11, 14, 7, sh); px(6, 7, 8, 3, sh); px(5, 11, 10, 3, dk); px(7, 12, 2, 1, eye); px(11, 12, 2, 1, eye);
    px(9, 3, 2, 4, dk); px(9, 2, 2, 2, eye); px(3, 17, 14, 2, '#c8b060'); px(14, 9, 2, 2, moss); return;
  }
  if (L.robot === 'guide') {
    px(4, 4, 12, 9, dk); px(5, 5, 10, 7, '#1a2a30'); px(7, 7, 2, 2, eye); px(11, 7, 2, 2, eye); px(7, 10, 6, 1, eye); px(6, 10, 1, 1, eye); px(13, 10, 1, 1, eye);
    px(8, 13, 4, 2, dk); px(3, 15, 14, 5, sh); px(4, 16, 12, 2, eye); px(7, 16, 6, 2, '#f0ece0'); return;
  }
  if (L.robot === 'arm') {
    px(2, 14, 16, 6, sh); px(1, 13, 18, 2, brass); px(5, 5, 10, 8, dk); px(6, 8, 8, 2, eye); px(10, 1, 1, 4, dk); px(10, 0, 1, 1, '#e84a3a'); px(2, 12, 4, 2, moss); px(15, 15, 2, 5, '#3f5e2e'); return;
  }
  px(3, 16, 14, 4, sh); px(2, 15, 16, 2, brass); px(8, 13, 4, 3, dk);
  px(5, 4, 10, 10, sh); px(4, 6, 1, 6, sh); px(15, 6, 1, 6, sh); px(6, 3, 8, 1, sh);
  px(5, 8, 10, 3, '#1a2a30'); px(6, 9, 8, 1, eye); px(9, 15, 2, 2, eye);
  if ((L.acc || []).includes('ivy')) { px(14, 3, 2, 4, moss); px(15, 6, 1, 6, '#3f5e2e'); px(13, 2, 1, 2, moss); }
  if ((L.acc || []).includes('sash')) { px(5, 16, 2, 4, brass); px(7, 17, 2, 3, brass); }
}
