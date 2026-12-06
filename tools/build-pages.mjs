// The pages, built: node tools/build-pages.mjs  →  pages/*.html
//
// The pages' sources (pages-src/, examples/) are ES modules, which a browser only loads from a web server, and they find
// three.js in the game the package sits in. This builds each into pages/ as one HTML file with its styles, the
// package, three.js and the page's own script all inside it, so index.html and everything it links to open with a
// double-click.
//
// Run it again after changing src/ or a page: pages/ is built, not edited. It needs esbuild, which is not kept in the
// repo:   npm install --no-save esbuild   (here, or anywhere above this folder), then run this from the package's
// folder inside a game (three.js is read from <game>/vendor/three.module.js, as src/three.js has it).
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'pages');
async function findEsbuild() {
  for (const from of [import.meta.url, pathToFileURL(join(process.cwd(), 'x')).href, process.env.ESBUILD_FROM && pathToFileURL(join(process.env.ESBUILD_FROM, 'x')).href]) {
    if (!from) continue; try { return createRequire(from)('esbuild'); } catch (e) { /* the next place */ }
  }
  console.error('esbuild was not found. Install it (it is not kept in the repo):\n  npm install --no-save esbuild'); process.exit(1);
}
const esbuild = await findEsbuild();

// every page: where its source is (all of them are built side by side into pages/)
const PAGES = ['pages-src/creator.html', 'pages-src/talk.html', 'pages-src/moods.html', 'pages-src/anims.html', 'pages-src/styles.html', 'examples/viewer.html', 'examples/strip.html', 'examples/sheet.html'];
const MODULE = /<script type="module">([\s\S]*?)<\/script>/, SHEET = /<link rel="stylesheet" href="([^"]+)">/g;
const NOTE = '<!-- Built by tools/build-pages.mjs: edit the page it was made from (pages-src/, examples/), not this file. -->';

// Licences. Each built page has three.js inside it, and the MIT licence asks for its copyright and permission notice to
// go with every copy, so the notice is written into each page as a comment (the bundle's own comments are minified
// away) and kept beside the pages as pages/THREE-LICENSE. It is read from <game>/vendor/THREE-LICENSE, the file that
// came with the three.js being bundled; without a game around the package, the copy already in pages/ is used.
async function threeLicence() {
  const kept = join(out, 'THREE-LICENSE'), game = join(root, '..', '..', 'vendor', 'THREE-LICENSE');
  try { await readFile(game); await copyFile(game, kept); } catch (e) { /* no game: the kept copy */ }
  let text; try { text = (await readFile(kept, 'utf8')).trim(); } catch (e) { console.error('The three.js licence was not found at vendor/THREE-LICENSE or pages/THREE-LICENSE: put the LICENSE file from the three.js release there.'); process.exit(1); }
  if (text.includes('--')) throw new Error('THREE-LICENSE has "--" in it, which an HTML comment cannot hold');
  return text;
}
const legal = (three) => `<!--
Story Machine characters (https://github.com/dgeisert/dg-characters). MIT License: see LICENSE in that repository.

This page includes three.js (https://threejs.org), which is used under this licence:

${three}
-->`;

async function inlineCss(html, dir) {
  const links = [...html.matchAll(SHEET)];
  for (const [tag, href] of links) { const css = await readFile(join(dir, href), 'utf8'); html = html.replace(tag, () => `<style>\n${css}</style>`); }
  return html;
}
async function page(rel, three) {
  const file = join(root, rel), dir = dirname(file); let html = await readFile(file, 'utf8');
  const m = html.match(MODULE); if (!m) throw new Error(rel + ': no <script type="module">');
  const r = await esbuild.build({ stdin: { contents: m[1], resolveDir: dir, sourcefile: basename(rel) + '.js', loader: 'js' }, bundle: true, format: 'iife', minify: true, target: 'es2022', write: false, legalComments: 'none', logLevel: 'warning' });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  html = await inlineCss(html, dir);
  html = html.replace(MODULE, () => `<script>\n${js}</script>`).replace(/<html([^>]*)>/, (t, a) => `<html${a}>\n${NOTE}\n${legal(three)}`);
  const name = basename(rel); await writeFile(join(out, name), html);
  return [name, html.length];
}
await mkdir(out, { recursive: true });
const three = await threeLicence();
const done = []; for (const p of PAGES) done.push(await page(p, three));
for (const [name, n] of done) console.log(`pages/${name}`.padEnd(30), (n / 1024).toFixed(0).padStart(6), 'kB');
