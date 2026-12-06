// A lamp-lit stage for the example pages: a renderer filling the window, a warm key light with shadows, a violet rim
// and a dim hemisphere, a pool of lamplight on the ground fading into the dark, a camera you orbit by dragging (wheel
// to zoom), labels pinned to points in the world — and, on every page, a chip back to the index and one that picks the
// art style the page wears (shared/looks.js).
//
//   const S = stage({ target: [0, 1, 0], dist: 6 });
//   S.onFrame((dt, t) => { ... });       // every frame, before it renders
//   S.pin(el, vec3)                       // keep a DOM element under a world point (S.unpin(el))
//   S.render = () => { ... }               // draw the frame yourself (tiles, scissored viewports); null: the one camera
//   S.look                                 // the art style over it all: S.look.begin / viewport / end for tiles
import * as THREE from '../../src/three.js';
import { Looks, LOOKS } from './looks.js';

export const MAT = new THREE.MeshLambertMaterial({ vertexColors: true });

// ---------------------------------------------------------------- the art style a page wears
// Kept in localStorage, so every page wears the one picked on any of them (and follows a pick in another tab).
// ?look=<id> on the URL pins this page's (?look=none: the models as they are).
const KEY = 'dgCharacters.look';
export const DEFAULT_LOOK = 'figurine';
const known = (id) => LOOKS.some(([k]) => k === id);
export function savedLook() { try { const v = localStorage.getItem(KEY); return known(v) ? v : DEFAULT_LOOK; } catch (e) { return DEFAULT_LOOK; } }
export function saveLook(id) { try { localStorage.setItem(KEY, id); } catch (e) { /* storage off: this page only */ } }
// o.pick: false leaves the chip out (pages-src/styles.html has its own picker)
export function pageLook(renderer, o = {}) {
  const q = new URLSearchParams(location.search), pinned = known(q.get('look')) ? q.get('look') : null;
  const looks = new Looks(renderer, pinned || savedLook());
  let sel = null;
  if (o.pick !== false) {
    const chip = document.createElement('label'); chip.className = 'chip'; chip.style.cssText = 'right:10px;bottom:10px'; chip.textContent = 'Style ';
    sel = document.createElement('select'); sel.title = 'The art style these pages wear (pages-src/styles.html shows them all)';
    for (const [id, name] of LOOKS) sel.add(new Option(name, id));
    sel.value = looks.look; sel.onchange = () => { looks.set(sel.value); if (!pinned) saveLook(sel.value); sel.blur(); };
    chip.appendChild(sel); document.body.appendChild(chip);
  }
  addEventListener('storage', (e) => { if (pinned || e.key !== KEY || !known(e.newValue)) return; looks.set(e.newValue); if (sel) sel.value = e.newValue; });
  return looks;
}
// the chip back to the index (pos: 'bl' | 'br' | 'tl' | 'tr'): one folder up, from a page here or its built copy in pages/
export function indexLink(pos = 'bl') {
  const a = document.createElement('a'); a.className = 'chip'; a.href = '../index.html'; a.textContent = '◂ Index';
  a.style[pos[0] === 't' ? 'top' : 'bottom'] = '10px'; a.style[pos[1] === 'r' ? 'right' : 'left'] = '10px';
  document.body.appendChild(a); return a;
}

function poolTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, '#4a3a2c'); g.addColorStop(0.45, '#2a2018'); g.addColorStop(0.8, '#100c10'); g.addColorStop(1, '#07070a');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function stage(o = {}) {
  const q = new URLSearchParams(location.search);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  (o.parent || document.body).appendChild(renderer.domElement);
  const look = pageLook(renderer, { pick: o.pick });
  if (o.index !== false) indexLink(o.index || 'bl');
  const scene = new THREE.Scene(); scene.background = new THREE.Color(o.bg || '#07070a');
  scene.fog = new THREE.Fog(o.bg || '#07070a', o.fogNear ?? 14, o.fogFar ?? 40);
  const cam = new THREE.PerspectiveCamera(o.fov || 30, innerWidth / innerHeight, 0.05, 200);
  scene.add(new THREE.HemisphereLight('#c8c0e8', '#2a2018', 1.1));
  const key = new THREE.DirectionalLight('#fff0d8', 2.4); key.position.set(3, 6, 6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  const sh = o.shadow || 8; Object.assign(key.shadow.camera, { left: -sh, right: sh, top: sh, bottom: -sh, near: 0.5, far: 40 }); key.shadow.bias = -0.0004; scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#9a8aff', 1.2); rim.position.set(-4, 3, -5); scene.add(rim);
  let ground = null;
  if (o.ground !== false) {
    ground = new THREE.Mesh(new THREE.CircleGeometry(o.groundR || 14, 64), new THREE.MeshLambertMaterial({ map: poolTexture() }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  }
  // the orbit
  const orbit = { yaw: +(q.get('yaw') ?? o.yaw ?? 0), pitch: +(q.get('pitch') ?? o.pitch ?? 0.12), dist: +(q.get('dist') ?? o.dist ?? 6),
    target: new THREE.Vector3(...(o.target || [0, 1, 0])), min: o.min || 0.4, max: o.max || 60, enabled: true };
  let drag = null;
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.addEventListener('pointerdown', (e) => { if (orbit.enabled) drag = { x: e.clientX, y: e.clientY, moved: 0 }; });
  addEventListener('pointerup', () => { drag = null; });
  addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    orbit.yaw -= dx * 0.008; orbit.pitch = Math.max(-0.3, Math.min(1.35, orbit.pitch + dy * 0.006));
  });
  renderer.domElement.addEventListener('wheel', (e) => { if (!orbit.enabled) return; e.preventDefault(); orbit.dist = Math.max(orbit.min, Math.min(orbit.max, orbit.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
  const placeCam = () => {
    const c = Math.cos(orbit.pitch);
    cam.position.set(orbit.target.x + Math.sin(orbit.yaw) * c * orbit.dist, orbit.target.y + Math.sin(orbit.pitch) * orbit.dist, orbit.target.z + Math.cos(orbit.yaw) * c * orbit.dist);
    cam.lookAt(orbit.target);
  };
  // labels
  const pins = new Map(), v = new THREE.Vector3();
  const pin = (el, p) => { pins.set(el, p); if (!el.parentNode) (o.labels || document.body).appendChild(el); };
  const unpin = (el) => { pins.delete(el); el.remove(); };
  const placePins = () => {
    for (const [el, p] of pins) {
      v.copy(p.isObject3D ? p.getWorldPosition(v) : p).project(cam);
      const off = v.z > 1 || Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3;
      el.style.display = off ? 'none' : '';
      if (!off) { el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - v.y) / 2 * innerHeight) + 'px'; }
    }
  };
  const fns = [];
  // o.offsetX: px to slide the picture right (out from under a side panel; wide windows only); S.setOffset(x, y)
  // changes it later (y: px to slide it up, out from under a panel along the bottom)
  const resize = () => { renderer.setSize(innerWidth, innerHeight); look.setSize(); cam.aspect = innerWidth / innerHeight;
    const ox = innerWidth > 900 ? S.offsetX : 0, oy = S.offsetY; if (ox || oy) cam.setViewOffset(innerWidth, innerHeight, -ox, oy, innerWidth, innerHeight); else cam.clearViewOffset(); cam.updateProjectionMatrix(); };
  addEventListener('resize', resize);
  let last = performance.now(), t = 0;
  const S = {
    THREE, renderer, scene, cam, look, key, rim, ground, orbit, MAT, pin, unpin, pins, q, offsetX: o.offsetX || 0, offsetY: 0, resize,
    onFrame(fn) { fns.push(fn); },
    setOffset(px, py = 0) { S.offsetX = px; S.offsetY = py; resize(); },
    get dragged() { return drag && drag.moved > 4; },
    // fit the camera to a width × height box round the target (the current yaw / pitch kept)
    fit(w, h, pad = 1.15) { const vf = THREE.MathUtils.degToRad(cam.fov) / 2, use = innerWidth > 900 ? Math.max(0.4, 1 - 2 * Math.abs(S.offsetX) / innerWidth) : 1, hf = Math.atan(Math.tan(vf) * cam.aspect * use); orbit.dist = Math.max(h / 2 / Math.tan(vf), w / 2 / Math.tan(hf)) * pad; },
  };
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    for (const f of fns) f(dt, t);
    placeCam(); if (S.render) S.render(dt); else look.render(scene, cam, dt); placePins();
    requestAnimationFrame(frame);
  }
  resize(); requestAnimationFrame(frame);
  return S;
}

// a person's head, in world space (for close-ups and labels over them)
export function headOf(g, out = new THREE.Vector3()) { const h = g.userData.head; if (h) return h.getWorldPosition(out); return out.copy(g.position).setY(1.6); }
// between a person's eyes, in world space (where a close-up looks)
export function eyesOf(g, out = new THREE.Vector3()) {
  const F = g.userData.face, E = F && F.eyes && F.eyes.length ? F.eyes : null, v = new THREE.Vector3();
  if (!E) { headOf(g, out); out.y += 0.17; return out; }
  out.set(0, 0, 0); for (const e of E) out.add(e.getWorldPosition(v)); return out.divideScalar(E.length);
}
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export { LOOKS };
