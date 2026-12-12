// Bundles the game into one self-contained HTML file: dist/index.html.
// Music in assets/music/<name>.mp3 is embedded as base64 so the game runs
// straight from disk with no server.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('.', import.meta.url).pathname;
const dev = process.argv.includes('--dev');

const result = await build({
  entryPoints: [join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: !dev,
  sourcemap: false,
  write: false,
  target: ['es2020'],
  legalComments: 'none',
});
const js = result.outputFiles[0].text;
const css = readFileSync(join(root, 'src/style.css'), 'utf8');
let html = readFileSync(join(root, 'src/index.html'), 'utf8');

const music = {};
const musicDir = join(root, 'assets/music');
if (existsSync(musicDir)) {
  for (const f of readdirSync(musicDir)) {
    const m = f.match(/^(title|game)\.(mp3|ogg|m4a)$/);
    if (m) music[m[1]] = readFileSync(join(musicDir, f)).toString('base64');
  }
}
const musicJs = `window.__MUSIC__ = ${JSON.stringify(music)};`;

// Function replacers so "$" in the bundle is never treated as a pattern.
html = html.replace('/*__STYLES__*/', () => css);
html = html.replace('/*__MUSIC__*/', () => musicJs);
html = html.replace('/*__SCRIPT__*/', () => js.replace(/<\/script/gi, '<\\/script'));

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/index.html'), html);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`dist/index.html  ${kb(Buffer.byteLength(html))}  (js ${kb(js.length)}, music: ${Object.keys(music).join(', ') || 'none'})`);
