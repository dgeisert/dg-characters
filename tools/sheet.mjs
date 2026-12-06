// node tools/sheet.mjs out.png "clips=sword_slash,bow_shoot&n=8&yaw=0.6"
// A headless contact sheet of clips (examples/sheet.html) as a PNG: serves the package on a spare port for the
// moment it takes and screenshots the page with Chrome (CHROME=path to override where it's looked for). For reading a
// clip by eye without a browser open; one row per clip, n frames along it.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, normalize, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// (served from the game above the package — <game>/lib/characters/ — since src/three.js finds three.js at <game>/vendor/)
const pkg = join(fileURLToPath(import.meta.url), '..', '..'), root = join(pkg, '..', '..');
const out = resolve(process.argv[2] || 'sheet.png'), q = process.argv[3] || 'clips=idle';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try { const b = await readFile(join(root, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const P = new URLSearchParams(q), ids = (P.get('clips') || 'idle').split(','), n = +(P.get('n') || 8), cell = +(P.get('size') || 180);
const rows = P.get('rows') ? +P.get('rows') : P.get('cat') ? 30 : ids.length;
const W = n * cell + 120, H = Math.ceil(rows * cell * 1.25);
const chrome = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) { console.error('no Chrome found (set CHROME)'); process.exit(1); }
try {
  // (Chrome runs async with the server in this process: execFileSync would block the event loop that serves it)
  const { spawn } = await import('node:child_process');
  await new Promise((ok, no) => {
    const c = spawn(chrome, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', `--screenshot=${out}`, `--window-size=${W},${H}`, '--virtual-time-budget=20000', `http://127.0.0.1:${port}/lib/characters/examples/sheet.html?${q}`], { stdio: 'ignore' });
    c.on('exit', (code) => (code === 0 ? ok() : no(new Error('chrome exited ' + code))));
  });
  console.log(out);
} finally { server.close(); }
