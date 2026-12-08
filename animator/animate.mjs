#!/usr/bin/env node
// Animate any SVG logo with one of the logo-motion.js styles and render it to MP4.
//
//   node animate.mjs --logo mark.svg --style ink|coin|vortex|trace|prism|assemble|pop --out reveal.mp4
//        [--tag "your tagline"] [--size 1920x1080] [--fps 30] [--bg "#000"] [--logo-size 0.2]
//        [--opts '{"timing":{"fillAt":2.0}}'] [--stills 0.5,1.2,2.4] [--audio track.mp3] [--shutter 4] [--html-only]
//
// Writes <out>.html (self-contained page: library, font and logo inlined; open it in Chrome to preview,
// space = pause, click = scrub), then renders it with render.mjs (headless Chrome + ffmpeg).
// --stills also saves PNGs at those times next to the MP4 (for proofing). Needs Node 22+, Chrome, ffmpeg.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); if (i < 0) return def; const v = args[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
const logo = opt('logo'), out = opt('out'), style = opt('style', 'trace');
if (!logo || !out) { console.error('usage: node animate.mjs --logo mark.svg --style ink|coin|vortex|trace|prism|assemble|pop --out reveal.mp4 [--tag text] [--size WxH] [--fps 30] [--stills t1,t2]'); process.exit(1); }
const [W, H] = String(opt('size', '1920x1080')).split('x').map(Number);
const o = { style, W, H, ...(opt('opts') ? JSON.parse(opt('opts')) : {}) };
if (opt('tag')) o.tagline = opt('tag');
if (opt('bg')) o.bg = opt('bg');
if (opt('logo-size')) o.size = Number(opt('logo-size'));

const svg = readFileSync(logo, 'utf8');
if (/<text[\s>]/i.test(svg)) console.warn('warning: the logo has <text> elements; they are ignored. Outline the type first (Illustrator: Type > Create Outlines).');
if (/<image[\s>]/i.test(svg)) console.warn('warning: the logo embeds a raster <image>; only vector shapes animate. Ask for a true vector file.');
const lib = readFileSync(path.join(here, 'logo-motion.js'), 'utf8');
const font = readFileSync(path.join(here, 'fonts/montserrat-700.woff2')).toString('base64');
let page = readFileSync(path.join(here, 'player.html'), 'utf8')
  .replace('url(fonts/montserrat-700.woff2)', `url(data:font/woff2;base64,${font})`)
  .replace('<script src="logo-motion.js"></script>',
    `<script>window.LOGO_SVG = ${JSON.stringify(svg)}; window.LOGO_OPTS = ${JSON.stringify(o)};</script>\n<script>${lib}</script>`);
const htmlOut = out.replace(/\.[^.]+$/, '') + '.html';
writeFileSync(htmlOut, page);
console.log('page →', htmlOut);
if (opt('html-only')) process.exit(0);

const r = spawnSync(process.execPath, [path.join(here, 'render.mjs'), htmlOut, out, '--size', `${W}x${H}`, '--fps', String(opt('fps', 30)), '--shutter', String(opt('shutter', 1)),
  ...(opt('audio') ? ['--audio', opt('audio')] : [])], { stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status || 1);
if (opt('stills')) {
  for (const t of String(opt('stills')).split(',')) {
    const png = out.replace(/\.[^.]+$/, '') + `_t${Number(t).toFixed(2)}.png`;
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', t, '-i', out, '-frames:v', '1', png], { stdio: 'inherit' });
    console.log('still →', png);
  }
}
