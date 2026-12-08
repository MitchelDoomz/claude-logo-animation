#!/usr/bin/env node
// Render a kinetic.js page to MP4 by seeking it frame by frame in one headless Chrome (DevTools protocol) and
// piping PNGs to ffmpeg. Needs Node 22+, Google Chrome, ffmpeg. No npm packages.
//
//   node render.mjs <page.html | http://url> <out.mp4> [--fps 30] [--size 1920x1080] [--from 0] [--to <seconds>] [--audio track.mp3] [--shutter 4]
//
// Page contract (see player.html): with ?t=<s> in the URL the page must wait for fonts, expose
// window.__kinetic = { tl, seek(t) } and set document.title = 'ready'.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i < 0 ? def : args.splice(i, 2)[1]; };
const fps = Number(opt('fps', 30)), [W, H] = opt('size', '1920x1080').split('x').map(Number);
const from = Number(opt('from', 0)), toArg = opt('to', null), audio = opt('audio', null);
// --shutter N: motion blur. Renders N sub-frames per frame across a 180° shutter (half a frame, trailing) and
// averages them in ffmpeg (tmix). Learned from the 12/8 frame study: the AE templates are rendered with motion
// blur, which is most of why their moves read as smooth. Costs N× render time. 1 = off (default).
const shutter = Math.max(1, Number(opt('shutter', 1)) | 0);
const [page, out] = args;
if (!page || !out) { console.error('usage: node render.mjs <page.html> <out.mp4> [--fps 30] [--size 1920x1080] [--from 0] [--to s] [--audio file]'); process.exit(1); }

import { existsSync } from 'node:fs';
// Chrome / Chromium / Edge / Brave: set CHROME=/path/to/browser to override.
const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
].find((p) => existsSync(p));
if (!CHROME) { console.error('Could not find Google Chrome (or Chromium / Edge). Install Chrome, or set CHROME=/path/to/chrome.'); process.exit(1); }
const profile = mkdtempSync(path.join(tmpdir(), 'kinetic-render-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run', '--allow-file-access-from-files', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const cleanup = () => { try { chrome.kill(); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on('exit', cleanup);

const port = await new Promise((resolve, reject) => {
  let buf = '';
  chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) resolve(m[1]); });
  chrome.on('exit', () => reject(new Error('Chrome exited before DevTools was ready')));
  setTimeout(() => reject(new Error('Timed out waiting for Chrome')), 20000);
});
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('Page error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};

await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await cdp('Page.enable');
const base = /^https?:/.test(page) ? page : pathToFileURL(path.resolve(page)).href; // a file path or a served URL
await cdp('Page.navigate', { url: base + (base.includes('?') ? '&' : '?') + `t=${from}&clean=1` });
for (let i = 0; ; i++) {
  if (await evaluate(`document.title === 'ready' && !!window.__kinetic`).catch(() => false)) break;
  if (i > 100) throw new Error("Page never set document.title = 'ready' with window.__kinetic");
  await new Promise((r) => setTimeout(r, 100));
}
const to = toArg !== null ? Number(toArg) : await evaluate('window.__kinetic.tl.duration');
const total = Math.round((to - from) * fps);

const N = shutter;
const blurVf = N > 1 ? ['-vf', `tmix=frames=${N},select='eq(mod(n\\,${N})\\,${N - 1})',setpts=N/(${fps}*TB)`, '-r', String(fps)] : [];
const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps * N), '-c:v', 'png', '-i', '-',
  ...(audio ? ['-i', audio, '-c:a', 'aac', '-shortest'] : []), ...blurVf,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise((res, rej) => ff.on('exit', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exited ' + c)))));
for (let i = 0; i < total; i++) {
  for (let j = 0; j < N; j++) {
    const ts = N > 1 ? Math.max(from, from + (i - 0.5 + 0.5 * j / (N - 1)) / fps) : from + i / fps;
    await evaluate(`window.__kinetic.seek(${ts.toFixed(5)})`);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
  }
  if (i % 60 === 0) process.stderr.write(`\rframe ${i}/${total}`);
}
ff.stdin.end(); await done;
process.stderr.write(`\rrendered ${total} frames (${(to - from).toFixed(2)} s @ ${fps} fps, ${W}x${H}) → ${out}\n`);
ws.close(); cleanup(); process.exit(0);
