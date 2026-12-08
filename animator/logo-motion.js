/*!
 * logo-motion.js — logo reveals in code (any SVG logo).
 *
 * Three recipes, rebuilt from a frame-by-frame study of three After Effects logo templates
 * (numbers in references/measured-motion.md):
 *   trace    — glowing comet strokes chase the outline, then a white-hot fill draws along the path
 *              and the brand colour follows (dark stage).                       ~4.7 s
 *   prism    — pieces fly in from 2.4x with RGB split + bloom, hold as white chrome, then a colour
 *              wipe rolls through the hue wheel and lands on the brand colours (dark stage). ~5.5 s
 *   assemble — the outline is cut into extruded 3D ribbons that fly in under a low camera with long
 *              shadows, lock together, turn to glass, then solid, then a sheen (light stage). ~6 s
 *
 * Every recipe returns { duration, seek(t) }. seek is a pure function of time (seeded randomness
 * only), so preview, frame-seek and export always match. Page contract for scripts/render.mjs:
 * window.__kinetic = { tl: { duration }, seek } and document.title = 'ready'.
 *
 * Input: SVG text. Paths, circles, ellipses, rects, polygons, polylines and lines are read with
 * their computed fill/stroke and full transform. Gradients in <defs> are carried over.
 * Text elements are NOT supported: outline fonts first.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LogoMotion = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- math ----------
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const ease = {
    linear: (t) => t,
    expoOut: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
    expoInOut: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2),
    cubicOut: (t) => 1 - Math.pow(1 - t, 3),
    cubicInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    sineInOut: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
    quartOut: (t) => 1 - Math.pow(1 - t, 4),
    cubicIn: (t) => t * t * t,
    // pen: constant speed with short soft ends (trapezoid velocity, 18% ramps). Measured 12/8: template brush
    // strokes travel their path at near-constant speed (linear fit rms 0.035), which is what reads as a smooth hand.
    pen: (t, e = 0.18) => { const v = 1 / (1 - e); return t < e ? v * t * t / (2 * e) : t > 1 - e ? 1 - v * (1 - t) * (1 - t) / (2 * e) : v * (t - e / 2); },
  };
  const prog = (t, start, dur, e = ease.linear) => e(clamp((t - start) / dur));
  const bell = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * (t - a) / (b - a)));
  const rand = (seed) => { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
  const f2 = (v) => Math.round(v * 100) / 100;

  // ---------- measured constants (seconds; sizes as fractions of stage H) ----------
  const M = {
    PREROLL: 0.3,         // empty frame before anything moves (all three templates)
    LOGO_H: 0.20,         // settled logo height / frame height (p1 0.20, p2 0.19, p3 0.20)
    LOGO_MAX_W: 0.42,     // width cap for wide logos (fraction of frame W)
    TAG_SIZE: 0.034,      // tagline cap+x height ≈ 0.034 H, Montserrat 700
    TAG_GAP: 0.035,       // gap logo bottom → tagline top (fraction of H)
    CREEP: 0.075,         // hold push-out: logo keeps shrinking ~7.5 % over ~2 s, decelerating
    TRACE: { start: 0.1, fillAt: 2.4, fillDur: 0.47, colourLag: 0.12, comet: 0.16, laps: 1.15, hold: 2.3 },
    PRISM: { assembled: 0.8, chrome: 2.1, flipAt: 1.93, wipe: 0.18, settle: 2.4, hold: 3.1, hueSpan: 240 },
    ASSEMBLE: { segments: 10, flyDur: 0.95, stagger: 0.055, glassAt: 1.42, solidAt: 1.92, sheenAt: 2.4, hold: 3.7,
      camAx: 58, camAz: -24, camScale: 2.6, endScale: 1.08, layers: 7 },
    // Canva samples (800x800, 30 fps): build done by ~1.7 s, then a static hold with small loops
    POP: { icon: 0.07, iconDur: 0.33, partStagger: 0.2, letters: 0.47, line2: 0.75, stagger: 0.067, letterDur: 0.2,
      rollDur: 0.33, irisIntro: 0.33, glintIntro: 0.95, loopStart: 2.27, loopEvery: 1.95, hold: 5.0 },
  };

  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  let uid = 0;
  const id = (p) => `lm-${p}-${++uid}`;

  // ---------- logo loading ----------
  const GEOM = ['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'points', 'x1', 'y1', 'x2', 'y2'];
  function loadLogo(svgText) {
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-20000px;top:0;width:1000px;height:1000px;opacity:0;pointer-events:none;';
    holder.innerHTML = svgText;
    document.body.appendChild(holder);
    const src = holder.querySelector('svg');
    if (!src) throw new Error('No <svg> in logo text');
    if (!src.getAttribute('width')) { src.setAttribute('width', '1000'); src.setAttribute('height', '1000'); }
    const rootInv = src.getScreenCTM().inverse();
    const shapes = [];
    for (const e of src.querySelectorAll('path,circle,ellipse,rect,polygon,polyline,line')) {
      if (e.closest('defs,clipPath,mask,symbol,pattern,marker')) continue;
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const hasFill = cs.fill && cs.fill !== 'none' && e.tagName !== 'line' && e.tagName !== 'polyline';
      const hasStroke = cs.stroke && cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0;
      if (!hasFill && !hasStroke) continue;
      const m = rootInv.multiply(e.getScreenCTM());
      const bb = e.getBBox();
      const pts = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]]
        .map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
      const geom = {};
      for (const g of GEOM) if (e.hasAttribute(g)) geom[g] = e.getAttribute(g);
      let len = 0; try { len = e.getTotalLength(); } catch (_) {}
      const sample = (u) => { const p = e.getPointAtLength(u * len); return [m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f]; };
      const samples = []; for (let i = 0; i <= 64; i++) samples.push(sample(i / 64));
      shapes.push({
        tag: e.tagName.toLowerCase(), geom, matrix: [m.a, m.b, m.c, m.d, m.e, m.f].map((v) => +v.toFixed(5)),
        paint: hasFill ? cs.fill : cs.stroke, fill: hasFill ? cs.fill : 'none', stroke: hasStroke ? cs.stroke : 'none',
        strokeWidth: hasStroke ? parseFloat(cs.strokeWidth) : 0, fillRule: cs.fillRule, opacity: +cs.opacity * +(cs.fillOpacity || 1),
        len, localBox: { w: bb.width, h: bb.height }, samples,
        box: { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) },
      });
    }
    const defs = [...src.querySelectorAll('defs')].map((d) => d.innerHTML).join('\n');
    holder.remove();
    if (!shapes.length) throw new Error('Logo has no drawable shapes (text must be outlined first)');
    const x0 = Math.min(...shapes.map((s) => s.box.x0)), y0 = Math.min(...shapes.map((s) => s.box.y0));
    const x1 = Math.max(...shapes.map((s) => s.box.x1)), y1 = Math.max(...shapes.map((s) => s.box.y1));
    return { shapes, defs, x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }

  // Clone one logo shape into `parent` with its transform and the given presentation attributes.
  function shapeNode(s, parent, attrs = {}) {
    const n = mk(s.tag, { ...s.geom, transform: `matrix(${s.matrix.join(' ')})`, 'fill-rule': s.fillRule }, parent);
    for (const k in attrs) if (attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    return n;
  }
  const paintAttrs = (s) => ({ fill: s.fill, stroke: s.stroke, 'stroke-width': s.strokeWidth || undefined, opacity: s.opacity });

  // ---------- stage + layout ----------
  function frame(host, W, H, bg) {
    host.innerHTML = '';
    host.style.cssText += `;position:relative;width:${W}px;height:${H}px;overflow:hidden;background:${bg};`;
  }
  function layout(logo, W, H, o) {
    const k = Math.min((o.size || M.LOGO_H) * H / logo.h, M.LOGO_MAX_W * W / logo.w);
    const cy = H * (o.tagline ? 0.47 : 0.5);
    return { k, cx: W / 2, cy, w: logo.w * k, h: logo.h * k };
  }
  // transform string placing the logo (root coords) at stage centre with extra scale s about its centre
  const place = (logo, L, s = 1, dx = 0, dy = 0) => `translate(${f2(L.cx + dx)} ${f2(L.cy + dy)}) scale(${(L.k * s).toFixed(5)}) translate(${-logo.cx} ${-logo.cy})`;
  function svgLayer(host, W, H, z = 0) {
    const s = mk('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    s.style.cssText = `position:absolute;left:0;top:0;overflow:visible;z-index:${z}`;
    host.appendChild(s);
    return s;
  }
  function tagline(host, text, o, L, H) {
    const size = (o.tagSize || M.TAG_SIZE) * H * 1.35; // font-size so cap height ≈ TAG_SIZE*H... close enough for Montserrat caps+lower
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;left:0;width:100%;top:${f2(L.cy + L.h / 2 + M.TAG_GAP * H)}px;text-align:center;` +
      `font:700 ${f2(size)}px Montserrat, 'Helvetica Neue', Arial, sans-serif;letter-spacing:0.02em;white-space:pre;color:${o.tagColor};z-index:20;line-height:1`;
    const chars = [...text].map((c) => { const sp = document.createElement('span'); sp.textContent = c; sp.style.display = 'inline-block'; d.appendChild(sp); return sp; });
    host.appendChild(d);
    return { el: d, chars, size };
  }
  const holdScale = (t, from, amount = M.CREEP, dur = 2.2) => 1 - amount * prog(t, from, dur, ease.cubicOut);
  // Canva-style tagline: letters drop in one every ~2 frames (usable in every recipe via tagStyle:'pop')
  function popTag(tag, t, start, extra = '') {
    tag.el.style.opacity = 1; tag.el.style.filter = ''; tag.el.style.transform = extra;
    tag.chars.forEach((c, i) => {
      const a = start + i * M.POP.stagger, q = prog(t, a, M.POP.letterDur, ease.expoOut);
      c.style.opacity = t < a ? 0 : Math.min(1, q * 2.5).toFixed(3);
      c.style.transform = `translateY(${f2(-(1 - q) * 0.45 * tag.size)}px)`;
    });
  }

  // ======================================================================================
  // 1) TRACE — comet strokes + path-following white-hot fill (template "Logo Animation")
  // ======================================================================================
  function trace(host, logo, o = {}) {
    const W = o.W || 1920, H = o.H || 1080, T = { ...M.TRACE, ...o.timing };
    o = { bg: '#000000', tagColor: '#f2f2f2', ...o };
    frame(host, W, H, o.bg);
    const L = layout(logo, W, H, o);
    const svg = svgLayer(host, W, H);
    const defs = mk('defs', {}, svg); defs.innerHTML = logo.defs;
    const fGlow = id('glow'), fStreak = id('streak'), fSoft = id('soft'), fSoftHot = id('softhot');
    defs.insertAdjacentHTML('beforeend',
      `<filter id="${fGlow}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
      `<filter id="${fStreak}" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="70 5"/><feOffset dx="70" dy="0"/></filter>` +
      `<filter id="${fSoft}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter>` +
      `<filter id="${fSoftHot}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.5"/></filter>`);
    const scaleG = mk('g', {}, svg);
    // light streak: blur along an axis rotated -30° (rays fly up-right, like the reference)
    const rayOuter = mk('g', { transform: `rotate(-30 ${L.cx} ${L.cy})`, opacity: 0.4 }, scaleG);
    const rayF = mk('g', { filter: `url(#${fStreak})` }, rayOuter);
    const rayIn = mk('g', { transform: `rotate(30 ${L.cx} ${L.cy})` }, rayF);
    const glowG = mk('g', { filter: `url(#${fGlow})` }, scaleG);
    const groups = [rayIn, glowG].map((p) => mk('g', {}, p));
    const comets = [[], []];
    logo.shapes.forEach((s, si) => {
      for (let c = 0; c < 2; c++) groups.forEach((g, gi) => {
        comets[gi].push({ si, c, n: shapeNode(s, g, { fill: 'none', stroke: '#ffffff', 'stroke-width': gi ? 2.4 : 5, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke', pathLength: 1 }) });
      });
    });
    // fills: white-hot layer under the colour layer, each revealed by a thick stroke drawn along the outline
    const mkMask = (filterId) => {
      const mid = id('mask');
      const m = mk('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: -W, y: -H, width: 3 * W, height: 3 * H }, defs);
      const g = mk('g', { filter: `url(#${filterId})` }, m);
      const inner = mk('g', {}, g);
      const strokes = logo.shapes.map((s) => shapeNode(s, inner, { fill: 'none', stroke: '#fff', 'stroke-width': Math.max(s.localBox.w, s.localBox.h) * (o.revealWidth || 0.75), 'stroke-linecap': 'round', pathLength: 1 }));
      const solids = logo.shapes.map((s) => shapeNode(s, inner, { fill: '#fff', stroke: '#fff', opacity: 0 }));
      return { mid, inner, strokes, solids };
    };
    const hotMask = mkMask(fSoftHot), colMask = mkMask(fSoft);
    const hotG = mk('g', { mask: `url(#${hotMask.mid})` }, scaleG);
    const hotIn = mk('g', {}, hotG);
    logo.shapes.forEach((s) => shapeNode(s, hotIn, { ...paintAttrs(s), fill: s.fill === 'none' ? 'none' : '#ffffff', stroke: s.stroke === 'none' ? 'none' : '#ffffff' }));
    const colG = mk('g', { mask: `url(#${colMask.mid})` }, scaleG);
    const colIn = mk('g', {}, colG);
    logo.shapes.forEach((s) => shapeNode(s, colIn, paintAttrs(s)));
    const tag = o.tagline ? tagline(host, o.tagline, o, L, H) : null;
    const end = T.fillAt + T.fillDur + T.hold;

    function seek(t) {
      const intro = lerp(0.86, 1, prog(t, T.start, 0.7, ease.expoOut));
      const s = intro * holdScale(t, T.fillAt + 0.2, M.CREEP, 2.2);
      const tr = place(logo, L, s);
      for (const g of [...groups, hotIn, colIn, hotMask.inner, colMask.inner]) g.setAttribute('transform', tr);
      // comets
      const run = prog(t, T.start, T.fillAt - T.start, ease.sineInOut);
      const len = t < T.fillAt - 0.3 ? lerp(0.02, T.comet, prog(t, T.start, 0.5, ease.cubicOut)) : lerp(T.comet, 0.06, prog(t, T.fillAt - 0.3, 0.3));
      const cometOp = t < T.start ? 0 : 1 - prog(t, T.fillAt, 0.35);
      for (const set of comets) for (const { si, c, n } of set) {
        const head = (T.laps * run + c * 0.5 + si * 0.13) % 1;
        n.setAttribute('stroke-dasharray', `${len.toFixed(4)} ${(1 - len).toFixed(4)}`);
        n.setAttribute('stroke-dashoffset', (-(head - len)).toFixed(4));
        n.setAttribute('opacity', cometOp.toFixed(3));
      }
      // fill reveal along the path (white leads, colour follows)
      const setMask = (mm, p) => {
        mm.strokes.forEach((n) => { n.setAttribute('stroke-dasharray', `${p.toFixed(4)} 2`); n.setAttribute('opacity', p > 0 ? 1 : 0); });
        const solid = prog(p, 0.75, 0.25);
        mm.solids.forEach((n) => n.setAttribute('opacity', solid.toFixed(3)));
      };
      setMask(hotMask, prog(t, T.fillAt, T.fillDur, ease.cubicInOut));
      setMask(colMask, prog(t, T.fillAt + T.colourLag, T.fillDur, ease.cubicInOut));
      if (tag && o.tagStyle === 'pop') popTag(tag, t, T.fillAt + 0.3, `translateY(${f2(-(1 - s) * L.h * 0.5)}px)`);
      else if (tag) {
        const p = prog(t, T.fillAt + 0.3, 0.45, ease.cubicOut);
        tag.el.style.opacity = p; tag.el.style.filter = `blur(${f2((1 - p) * 8)}px)`;
        tag.el.style.transform = `translateY(${f2((1 - p) * 14 - (1 - s) * L.h * 0.5)}px) scale(${f2(0.96 + 0.04 * p)})`;
      }
    }
    seek(0);
    return { duration: end, seek };
  }

  // ======================================================================================
  // 2) PRISM — fly-in pieces with RGB split + bloom, chrome hold, hue-wheel colour flip (template "Logo Reveal")
  // ======================================================================================
  function prism(host, logo, o = {}) {
    const W = o.W || 1920, H = o.H || 1080, T = { ...M.PRISM, ...o.timing };
    o = { bg: '#0e1011', tagColor: '#eef2f5', seed: 7, ...o };
    frame(host, W, H, o.bg);
    const L = layout(logo, W, H, o);
    const svg = svgLayer(host, W, H);
    const defs = mk('defs', {}, svg); defs.innerHTML = logo.defs;
    const gHalo = id('halo'), gBeam = id('beam'), fBeam = id('fbeam'), fBloom = id('bloom'), gWipe = id('wipe');
    defs.insertAdjacentHTML('beforeend',
      `<radialGradient id="${gHalo}"><stop offset="0" stop-color="#22302f" stop-opacity="0.9"/><stop offset="1" stop-color="#22302f" stop-opacity="0"/></radialGradient>` +
      `<linearGradient id="${gBeam}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
      `<filter id="${fBeam}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22"/></filter>` +
      `<filter id="${fBloom}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur in="SourceGraphic" stdDeviation="16" result="b"/>` +
      `<feComponentTransfer in="b" result="bb"><feFuncA type="linear" slope="1"/></feComponentTransfer><feMerge><feMergeNode in="bb"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
      `<linearGradient id="${gWipe}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>`);
    const bloomA = defs.querySelector(`#${fBloom} feFuncA`);
    const halo = mk('ellipse', { cx: L.cx, cy: L.cy, rx: H * 0.42, ry: H * 0.38, fill: `url(#${gHalo})` }, svg);
    const beam = mk('g', { filter: `url(#${fBeam})` }, svg);
    const beamPoly = mk('polygon', { points: `0,-18 ${W * 0.55},-70 ${W * 0.55},70 0,18`, fill: `url(#${gBeam})` }, beam);
    const bloomG = mk('g', { filter: `url(#${fBloom})` }, svg);
    // pieces: each shape cut into K wedges around the logo centre (a single shape still breaks apart)
    const K = o.pieces || (logo.shapes.length >= 6 ? 1 : logo.shapes.length >= 3 ? 2 : 3);
    const r = rand(o.seed), pieces = [];
    logo.shapes.forEach((s, si) => {
      for (let w = 0; w < K; w++) {
        const a0 = (w / K) * Math.PI * 2 + si * 0.7 - 0.03, a1 = ((w + 1) / K) * Math.PI * 2 + si * 0.7 + 0.03, am = (a0 + a1) / 2;
        const fly = mk('g', {}, bloomG), plc = mk('g', {}, fly);
        let clip = plc;
        if (K > 1) {
          const cid = id('wedge'), R = Math.max(logo.w, logo.h) * 2;
          const cp = mk('clipPath', { id: cid, clipPathUnits: 'userSpaceOnUse' }, defs);
          const pts = [[logo.cx, logo.cy]]; for (let i = 0; i <= 8; i++) { const a = lerp(a0, a1, i / 8); pts.push([logo.cx + R * Math.cos(a), logo.cy + R * Math.sin(a)]); }
          mk('polygon', { points: pts.map((p) => p.map(f2).join(',')).join(' ') }, cp);
          clip = mk('g', { 'clip-path': `url(#${cid})` }, plc);
        }
        const body = shapeNode(s, clip, { fill: s.fill === 'none' ? 'none' : '#2a3034', stroke: s.stroke === 'none' ? 'none' : '#2a3034', 'stroke-width': s.strokeWidth || undefined, opacity: 0.9 });
        const rimAttrs = (c, wdt) => ({ fill: 'none', stroke: c, 'stroke-width': wdt, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' });
        const shifts = ['#ff3434', '#2c62ff'].map((c) => { const g = mk('g', { style: 'mix-blend-mode:screen' }, clip); shapeNode(s, g, rimAttrs(c, 4)); return g; });
        const rim = shapeNode(s, clip, rimAttrs('#ffffff', 3.4));
        pieces.push({ fly, plc, body, rim, shifts, dir: [Math.cos(am), Math.sin(am)],
          rot: (r() < 0.5 ? -1 : 1) * lerp(30, 70, r()), sc: lerp(2.2, 2.8, r()), dist: lerp(0.35, 0.6, r()) * H, delay: r() * 0.12 });
      }
    });
    // final colour layer, revealed by a soft left→right wipe
    const mid = id('cmask');
    const mask = mk('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H }, defs);
    const soft = L.w * 0.5; // soft leading edge of the colour wipe
    const wipeSolid = mk('rect', { x: -W, y: 0, height: H, width: 0, fill: '#fff' }, mask);
    const wipeRect = mk('rect', { y: 0, height: H, width: soft, fill: `url(#${gWipe})` }, mask);
    const colOuter = mk('g', { mask: `url(#${mid})` }, svg);
    const colG = mk('g', {}, colOuter), colIn = mk('g', {}, colG);
    logo.shapes.forEach((s) => shapeNode(s, colIn, paintAttrs(s)));
    const tag = o.tagline ? tagline(host, o.tagline, o, L, H) : null;
    const end = T.settle + T.hold;

    function seek(t) {
      // global scale: big chrome logo → settle → creep
      let S = T.chrome;
      if (t > T.assembled) S = lerp(T.chrome, T.chrome * 0.93, prog(t, T.assembled, 1.7 - T.assembled));
      if (t > 1.7) S = lerp(T.chrome * 0.93, 1, prog(t, 1.7, T.settle - 0.05 - 1.7, ease.cubicInOut));
      S *= holdScale(t, T.settle - 0.05, M.CREEP, 1.8);
      const tr = place(logo, L, S);
      const flipP = prog(t, T.flipAt + 0.1, T.settle - T.flipAt - 0.05);
      let chroma = 2 + 6 * bell(t, T.flipAt, T.settle) ;
      for (const p of pieces) {
        const f = prog(t, M.PREROLL + p.delay, T.assembled - M.PREROLL, ease.expoOut);
        const u = 1 - f, dx = p.dir[0] * p.dist * u, dy = p.dir[1] * p.dist * u, sc = lerp(p.sc, 1, f);
        p.fly.setAttribute('transform', `translate(${f2(dx)} ${f2(dy)}) rotate(${f2(p.rot * u)} ${L.cx} ${L.cy}) translate(${L.cx} ${L.cy}) scale(${sc.toFixed(4)}) translate(${-L.cx} ${-L.cy})`);
        p.plc.setAttribute('transform', tr);
        const vis = t < M.PREROLL + p.delay ? 0 : Math.min(1, f * 6);
        p.fly.setAttribute('opacity', (vis * (1 - flipP)).toFixed(3));
        const c = (chroma + 16 * u) / (L.k * S);
        p.shifts[0].setAttribute('transform', `translate(${f2(c * p.dir[0])} ${f2(c * p.dir[1])})`);
        p.shifts[1].setAttribute('transform', `translate(${f2(-c * p.dir[0])} ${f2(-c * p.dir[1])})`);
      }
      bloomA.setAttribute('slope', (t < T.assembled ? 1.1 : lerp(0.7, 0.35, prog(t, T.assembled, 1)) + 0.7 * bell(t, T.flipAt, T.settle)).toFixed(3));
      // beam + halo
      const beamOp = t < M.PREROLL ? 0 : 0.5 * prog(t, M.PREROLL, 0.4) * (1 - 0.7 * prog(t, T.flipAt, 0.5));
      beam.setAttribute('opacity', beamOp.toFixed(3));
      beamPoly.setAttribute('transform', `translate(${L.cx} ${L.cy}) rotate(${f2(-38 + 6 * prog(t, 0, end))}) scale(${f2(0.6 + 0.4 * S / T.chrome)})`);
      halo.setAttribute('opacity', (0.5 + 0.5 * prog(t, M.PREROLL, 1)).toFixed(3));
      // colour flip: wipe in, then roll hue back to the brand colours
      colG.setAttribute('transform', tr);
      const wp = prog(t, T.flipAt, T.wipe, ease.cubicInOut);
      const left = L.cx - (L.w * S) / 2 - 40, right = L.cx + (L.w * S) / 2 + 40;
      const edge = lerp(left - soft, right, wp);
      wipeSolid.setAttribute('width', f2(edge + W));
      wipeRect.setAttribute('x', f2(edge));
      const cp = prog(t, T.flipAt, T.settle + 0.05 - T.flipAt, ease.cubicOut);
      colOuter.setAttribute('opacity', t < T.flipAt ? 0 : 1);
      colOuter.style.filter = `hue-rotate(${f2(T.hueSpan * (1 - cp))}deg) saturate(${f2(lerp(1.7, 1, cp))}) brightness(${f2(lerp(1.7, 1, cp))})`;
      if (tag && o.tagStyle === 'pop') popTag(tag, t, T.flipAt + 0.08, `translateY(${f2((S - 1) * L.h * 0.5)}px)`);
      else if (tag) {
        const p = prog(t, T.flipAt + 0.08, 0.32, ease.cubicOut), d = 7 * (1 - p);
        tag.el.style.opacity = p; tag.el.style.filter = `blur(${f2((1 - p) * 9)}px)`;
        tag.el.style.textShadow = `${f2(d)}px 0 rgba(255,90,40,${0.7 * (1 - p)}), ${f2(-d)}px 0 rgba(40,120,255,${0.7 * (1 - p)})`;
        tag.el.style.transform = `translateY(${f2((1 - p) * 10 + (S - 1) * L.h * 0.5)}px)`;
      }
    }
    seek(0);
    return { duration: end, seek };
  }

  // ======================================================================================
  // 3) ASSEMBLE — extruded 3D ribbons fly in under a low camera, glass, solid, sheen (template "Logo Reveal 2")
  // ======================================================================================
  function assemble(host, logo, o = {}) {
    const W = o.W || 1920, H = o.H || 1080, T = { ...M.ASSEMBLE, ...o.timing };
    o = { bg: 'radial-gradient(ellipse at 28% 18%, #ffffff 0%, #f0f2f4 45%, #dfe3e7 100%)', tagColor: '#1d2024', seed: 11, ...o };
    frame(host, W, H, o.bg);
    const L = layout(logo, W, H, o);
    const pad = Math.max(logo.w, logo.h) * 0.12;
    const vb = `${logo.x - pad} ${logo.y - pad} ${logo.w + 2 * pad} ${logo.h + 2 * pad}`;
    const bw = (logo.w + 2 * pad) * L.k, bh = (logo.h + 2 * pad) * L.k;
    const ox = (logo.cx - (logo.x - pad)) * L.k, oy = (logo.cy - (logo.y - pad)) * L.k; // logo centre inside the box
    const cam = document.createElement('div');
    cam.style.cssText = `position:absolute;inset:0;perspective:${H * 1.5}px;perspective-origin:50% 45%;`;
    host.appendChild(cam);
    const rig = document.createElement('div');
    rig.style.cssText = `position:absolute;left:${L.cx}px;top:${L.cy}px;width:0;height:0;transform-style:preserve-3d;`;
    cam.appendChild(rig);
    const box = (z = 0) => {
      const s = mk('svg', { width: f2(bw), height: f2(bh), viewBox: vb });
      s.style.cssText = `position:absolute;left:${f2(-ox)}px;top:${f2(-oy)}px;overflow:visible;`;
      return s;
    };
    const defHost = box(); defHost.style.visibility = 'hidden'; rig.appendChild(defHost);
    const defs = mk('defs', {}, defHost); defs.innerHTML = logo.defs;
    // ribbons
    const totalLen = logo.shapes.reduce((a, s) => a + s.len, 0) || 1;
    const sw = Math.max(logo.w, logo.h) * (o.ribbon || 0.05);
    const r = rand(o.seed), segs = [];
    const dz = (o.depth || 0.006) * H; // per-layer extrude step in stage px (AE template: (index-2) * Extrude slider)
    logo.shapes.forEach((s, si) => {
      const n = Math.max(2, Math.round(T.segments * s.len / totalLen));
      for (let j = 0; j < n; j++) {
        const a = j / n, b = (j + 1) / n - 0.003;
        const mi = s.samples[Math.round(((a + b) / 2) * 64)];
        const mx = (mi[0] - logo.cx) * L.k, my = (mi[1] - logo.cy) * L.k;
        const wrap = document.createElement('div');
        wrap.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;transform-style:preserve-3d;`;
        rig.appendChild(wrap);
        const layers = [];
        for (let l = T.layers - 1; l >= 0; l--) {
          const sv = box(); wrap.appendChild(sv);
          shapeNode(s, sv, { fill: 'none', stroke: s.paint, 'stroke-width': sw, pathLength: 1, 'stroke-dasharray': `0 ${a.toFixed(4)} ${(b - a).toFixed(4)} 2`, 'stroke-linejoin': 'round' });
          if (l === 0) shapeNode(s, sv, { fill: 'none', stroke: '#ffffff', 'stroke-opacity': 0.85, 'stroke-width': sw * 0.22, pathLength: 1, 'stroke-dasharray': `0 ${a.toFixed(4)} ${(b - a).toFixed(4)} 2` });
          sv.style.transform = `translateZ(${f2(-l * dz)}px)`;
          sv.style.filter = l === 0 ? '' : `brightness(${f2(0.72 - l * 0.035)})`;
          layers.push({ sv, l });
        }
        const bottom = layers[0].sv;
        // speed line trailing the ribbon
        const line = document.createElement('div');
        line.style.cssText = `position:absolute;left:${f2(mx)}px;top:${f2(my)}px;height:2px;transform-origin:0 50%;background:linear-gradient(90deg, ${s.paint.startsWith('url') ? '#888' : s.paint}, transparent);`;
        wrap.appendChild(line);
        const dir = r() * Math.PI * 2, far = lerp(0.7, 1.3, r()) * W;
        segs.push({ wrap, bottom, line, mx, my, dx: Math.cos(dir) * far, dy: Math.sin(dir) * far * 0.6, dz: lerp(-900, 300, r()),
          rz: (r() < 0.5 ? -1 : 1) * lerp(50, 150, r()), rx: lerp(-40, 40, r()), rank: r() });
      }
    });
    segs.slice().sort((p, q) => p.rank - q.rank).forEach((sg, i) => (sg.t0 = M.PREROLL + i * T.stagger * (10 / Math.max(10, segs.length))));
    // glass + solid + sheen layers (flat, on top)
    const glass = box(); rig.appendChild(glass); glass.style.transform = 'translateZ(2px)';
    logo.shapes.forEach((s) => { shapeNode(s, glass, { ...paintAttrs(s), 'fill-opacity': 0.35 }); shapeNode(s, glass, { fill: 'none', stroke: '#ffffff', 'stroke-width': 1.6, 'vector-effect': 'non-scaling-stroke', opacity: 0.95 }); });
    const solid = box(); rig.appendChild(solid); solid.style.transform = 'translateZ(3px)';
    const solidG = mk('g', {}, solid);
    logo.shapes.forEach((s) => shapeNode(s, solidG, paintAttrs(s)));
    const sheenMask = id('sheenmask'), sheenGrad = id('sheengrad');
    defs.insertAdjacentHTML('beforeend', `<linearGradient id="${sheenGrad}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
    const sm = mk('mask', { id: sheenMask, maskUnits: 'userSpaceOnUse', x: logo.x - pad, y: logo.y - pad, width: logo.w + 2 * pad, height: logo.h + 2 * pad }, defs);
    logo.shapes.forEach((s) => shapeNode(s, sm, { fill: '#fff', stroke: s.stroke === 'none' ? 'none' : '#fff', 'stroke-width': s.strokeWidth || undefined }));
    const sheen = mk('rect', { y: logo.y - pad, height: logo.h + 2 * pad, width: logo.w * 0.35, fill: `url(#${sheenGrad})`, mask: `url(#${sheenMask})` }, solid);
    const tag = o.tagline ? tagline(host, o.tagline, o, L, H) : null;
    const end = T.sheenAt + T.hold;

    function seek(t) {
      const rot = prog(t, 0.55, T.solidAt + 0.08 - 0.55, ease.cubicInOut);
      const zoom = prog(t, 1.0, T.solidAt + 0.13 - 1.0, ease.cubicInOut);
      let s = lerp(T.camScale, T.endScale, zoom);
      if (t > T.solidAt + 0.13) s = lerp(T.endScale, 1, prog(t, T.solidAt + 0.13, 1.25, ease.cubicOut));
      s *= holdScale(t, T.solidAt + 1.4, 0.02, 2);
      rig.style.transform = `translateY(${f2((1 - rot) * H * 0.08)}px) rotateX(${f2(T.camAx * (1 - rot))}deg) rotateZ(${f2(T.camAz * (1 - rot))}deg) scale(${s.toFixed(4)})`;
      const shadowK = 1 - rot; // long shadows while the camera is low
      const ribbonOp = 1 - prog(t, T.solidAt + 0.03, 0.3);
      for (const g of segs) {
        const f = prog(t, g.t0, T.flyDur, ease.expoOut), u = 1 - f;
        g.wrap.style.transform = `translate3d(${f2(g.mx + g.dx * u)}px, ${f2(g.my + g.dy * u)}px, ${f2(g.dz * u)}px) rotateZ(${f2(g.rz * u)}deg) rotateX(${f2(g.rx * u)}deg) translate(${f2(-g.mx)}px, ${f2(-g.my)}px)`;
        g.wrap.style.opacity = (t < g.t0 ? 0 : Math.min(1, f * 8) * ribbonOp).toFixed(3);
        g.bottom.style.filter = `brightness(0.6) drop-shadow(${f2(-90 * shadowK - 4)}px ${f2(110 * shadowK + 8)}px ${f2(14 + 10 * shadowK)}px rgba(0,0,0,${f2(0.28 * shadowK + 0.06)}))`;
        const ang = Math.atan2(g.dy, g.dx) * 180 / Math.PI, lineLen = Math.hypot(g.dx, g.dy) * 0.45 * u;
        g.line.style.width = `${f2(lineLen)}px`;
        g.line.style.transform = `rotate(${f2(ang)}deg)`;
        g.line.style.opacity = (0.8 * bell(f, 0.02, 0.9)).toFixed(3);
      }
      glass.style.opacity = (prog(t, T.glassAt, 0.28) * (1 - prog(t, T.solidAt + 0.1, 0.25))).toFixed(3);
      const sp = prog(t, T.solidAt, 0.3, ease.cubicOut);
      solid.style.opacity = sp.toFixed(3);
      solid.style.filter = `drop-shadow(0 ${f2(10 * sp)}px ${f2(16)}px rgba(0,0,0,${f2(0.13 * sp)}))`;
      const shp = prog(t, T.sheenAt, 0.55, ease.sineInOut);
      sheen.setAttribute('x', f2(lerp(logo.x - logo.w * 0.4, logo.x + logo.w * 1.05, shp)));
      sheen.setAttribute('opacity', bell(t, T.sheenAt, T.sheenAt + 0.55).toFixed(3));
      if (tag && o.tagStyle === 'pop') popTag(tag, t, 1.72, `translateY(${f2((s / T.endScale - 1) * L.h * 0.5)}px)`);
      else if (tag) {
        const tagS = s / T.endScale; // tagline rides the settle zoom a little
        tag.el.style.transform = `translateY(${f2((tagS - 1) * L.h * 0.5)}px)`;
        tag.chars.forEach((c, i) => {
          const p = prog(t, 1.72 + i * 0.085, 0.4, ease.cubicOut);
          c.style.opacity = p.toFixed(3); c.style.filter = `blur(${f2((1 - p) * 10)}px)`;
          c.style.transform = `translateX(${f2((1 - p) * 16)}px) scaleX(${f2(1 + 0.3 * (1 - p))})`;
        });
      }
    }
    seek(0);
    return { duration: end, seek };
  }

  // ======================================================================================
  // 4) POP — flat Canva-style build: icon blur-rises in, letters drop in one by one, static hold
  //    with small ambient loops (iris blink, lens glint, pulse, background ripple). (Canvas Samples)
  // ======================================================================================
  // Split shapes into icon parts and wordmark letters: letters = small shapes sitting in a row of ≥3.
  function classify(logo) {
    const items = logo.shapes.map((s, i) => ({ s, i, cx: (s.box.x0 + s.box.x1) / 2, cy: (s.box.y0 + s.box.y1) / 2, w: s.box.x1 - s.box.x0, h: s.box.y1 - s.box.y0 }));
    const inside = (a, b) => a !== b && a.s.box.x0 >= b.s.box.x0 && a.s.box.x1 <= b.s.box.x1 && a.s.box.y0 >= b.s.box.y0 && a.s.box.y1 <= b.s.box.y1;
    const small = items.filter((it) => it.h < 0.7 * logo.h && !items.some((o) => inside(it, o))); // parts inside another shape belong to the icon
    const rows = [];
    for (const it of small.sort((a, b) => a.cy - b.cy)) {
      const row = rows.find((r) => Math.abs(r.cy - it.cy) < 0.5 * Math.max(r.h, it.h) && it.h < 2.2 * r.h && r.h < 2.2 * it.h);
      if (row) { row.items.push(it); row.cy = row.items.reduce((a, b) => a + b.cy, 0) / row.items.length; row.h = Math.max(row.h, it.h); }
      else rows.push({ cy: it.cy, h: it.h, items: [it] });
    }
    const letterRows = rows.filter((r) => r.items.length >= 3).sort((a, b) => a.cy - b.cy);
    letterRows.forEach((r) => r.items.sort((a, b) => a.cx - b.cx));
    const isLetter = new Set(letterRows.flatMap((r) => r.items.map((it) => it.i)));
    const icon = items.filter((it) => !isLetter.has(it.i)).sort((a, b) => a.s.box.y0 - b.s.box.y0);
    return { icon, rows: letterRows };
  }
  function pop(host, logo, o = {}) {
    const W = o.W || 1920, H = o.H || 1080, T = { ...M.POP, ...o.timing };
    o = { bg: '#0b0b0b', tagColor: '#ffffff', loops: [], ripple: false, tagStyle: 'pop', ...o };
    if (typeof o.loops === 'string') o.loops = o.loops.split(',');
    frame(host, W, H, o.bg);
    const L = layout(logo, W, H, o);
    const svg = svgLayer(host, W, H);
    const defs = mk('defs', {}, svg); defs.innerHTML = logo.defs;
    // background: slow concentric ripple + bottom vignette (Canva animated backgrounds)
    const rings = [];
    if (o.ripple) {
      const rg = mk('g', { opacity: 0.04 }, svg);
      for (let i = 0; i < 9; i++) rings.push(mk('circle', { cx: W * 0.5, cy: H * 0.42, fill: 'none', stroke: '#000', 'stroke-width': H * 0.035 }, rg));
      const vg = id('vig');
      defs.insertAdjacentHTML('beforeend', `<radialGradient id="${vg}" cx="0.5" cy="0.4" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></radialGradient>`);
      mk('rect', { width: W, height: H, fill: `url(#${vg})` }, svg);
    }
    const root = mk('g', { transform: place(logo, L) }, svg);
    const C = classify(logo);
    const wrapOf = (it) => { const g = mk('g', {}, root); const inner = mk('g', {}, g); shapeNode(it.s, inner, paintAttrs(it.s)); return { g, inner, it }; };
    const iconParts = C.icon.map(wrapOf);
    const iconBox = C.icon.length ? { cx: logo.cx, cy: (Math.min(...C.icon.map((i) => i.s.box.y0)) + Math.max(...C.icon.map((i) => i.s.box.y1))) / 2 } : { cx: logo.cx, cy: logo.cy };
    const letters = [];
    C.rows.forEach((r, ri) => r.items.forEach((it, li) => {
      const w = wrapOf(it);
      const roll = o.roll !== false && li === r.items.length - 1 && r.items.length >= 3 && Math.abs(it.w / it.h - 1) < 0.2;
      letters.push({ ...w, row: ri, idx: li, rowH: r.h, roll, t0: (ri === 0 ? T.letters : T.line2) + li * T.stagger });
    }));
    // accent for loops (blink/glint): the largest roughly-round icon part that isn't the whole badge
    const round = C.icon.filter((it) => Math.abs(it.w / it.h - 1) < 0.25 && it.h < 0.8 * logo.h).sort((a, b) => b.h - a.h);
    const acc = o.accent !== undefined ? C.icon.find((it) => it.i === o.accent) : round[0]; // largest round icon part (lens, dot)
    let glint = null, iris = null;
    if (acc && o.loops.includes('glint')) {
      const R = acc.h * 0.34;
      glint = mk('circle', { cx: acc.cx, cy: acc.cy, r: R, fill: 'none', stroke: '#ffffff', 'stroke-width': Math.max(1.5 / L.k, acc.h * 0.035), 'stroke-linecap': 'round', pathLength: 1, opacity: 0 }, root);
    }
    if (acc && o.loops.includes('blink')) {
      // iris: a disc in the accent's own colour with a hexagonal hole that closes and reopens
      const R = acc.h * 0.42, mid = id('iris');
      const m = mk('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: acc.cx - R * 2, y: acc.cy - R * 2, width: R * 4, height: R * 4 }, defs);
      mk('rect', { x: acc.cx - R * 2, y: acc.cy - R * 2, width: R * 4, height: R * 4, fill: '#fff' }, m);
      const hex = mk('polygon', { fill: '#000' }, m);
      const disc = mk('circle', { cx: acc.cx, cy: acc.cy, r: R, fill: acc.s.stroke !== 'none' ? acc.s.stroke : acc.s.fill, mask: `url(#${mid})`, opacity: 0 }, root);
      iris = { hex, disc, R };
    }
    const tag = o.tagline ? tagline(host, o.tagline, o, L, H) : null;
    if (tag && o.tagStyle === 'rise') tag.el.style.clipPath = 'inset(-20% -5% 0 -5%)';
    const end = T.hold;
    const loopT = (t) => (t < T.loopStart ? -1 : (t - T.loopStart) % T.loopEvery);

    function seek(t) {
      rings.forEach((c, i) => c.setAttribute('r', f2(((i + (t * 0.18) % 1) / 9) * H * 1.1)));
      // icon parts: blur + rise + scale, top part first
      iconParts.forEach((p, i) => {
        const a = T.icon + i * Math.min(T.partStagger, 0.4 / Math.max(1, iconParts.length - 1));
        const q = prog(t, a, T.iconDur, ease.cubicOut), u = 1 - q;
        const cx = (p.it.s.box.x0 + p.it.s.box.x1) / 2, cy = (p.it.s.box.y0 + p.it.s.box.y1) / 2;
        const sc = lerp(0.86, 1, q), dy = u * logo.h * 0.12;
        p.g.setAttribute('transform', `translate(${f2(cx)} ${f2(cy + dy)}) scale(${sc.toFixed(4)}) translate(${f2(-cx)} ${f2(-cy)})`);
        p.g.style.opacity = t < a ? 0 : q.toFixed(3);
        p.g.style.filter = u > 0.01 ? `blur(${f2(u * 14 / L.k)}px)` : '';
      });
      // letters: drop in from above, one every ~2 frames; a round last letter rolls in from the right
      for (const l of letters) {
        const cx = (l.it.s.box.x0 + l.it.s.box.x1) / 2, cy = (l.it.s.box.y0 + l.it.s.box.y1) / 2;
        if (l.roll) {
          const q = prog(t, T.letters, T.rollDur, ease.cubicOut), u = 1 - q;
          l.g.setAttribute('transform', `translate(${f2(u * logo.w * 0.45)} 0) rotate(${f2(u * 300)} ${f2(cx)} ${f2(cy)})`);
          l.g.style.opacity = t < T.letters ? 0 : Math.min(1, q * 3).toFixed(3);
          l.g.style.filter = u > 0.05 ? `blur(${f2(u * 6 / L.k)}px)` : '';
          continue;
        }
        const q = prog(t, l.t0, T.letterDur, ease.expoOut), u = 1 - q;
        l.g.setAttribute('transform', `translate(0 ${f2(-u * l.rowH * 0.45)})`);
        l.g.style.opacity = t < l.t0 ? 0 : Math.min(1, q * 2.5).toFixed(3);
      }
      // ambient loops in the hold
      const lt = loopT(t);
      if (iris) {
        const first = prog(t, T.irisIntro, 0.34), inLoop = lt >= 0 && lt < 0.34;
        let open = 1; // 1 = fully open (hole as big as the disc), 0 = closed
        if (t >= T.irisIntro && t < T.irisIntro + 0.34) open = first < 0.6 ? 1 - first / 0.6 : (first - 0.6) / 0.4; // closes then opens
        if (inLoop) { const p = lt / 0.34; open = p < 0.7 ? 1 - p / 0.7 : (p - 0.7) / 0.3; }
        const show = (t >= T.irisIntro && t < T.irisIntro + 0.34) || inLoop;
        iris.disc.setAttribute('opacity', show ? 1 : 0);
        const hr = Math.max(0.06, open) * iris.R * 1.08, rot = 30 * (1 - open);
        iris.hex.setAttribute('points', Array.from({ length: 6 }, (_, k) => { const a = (k / 6) * Math.PI * 2 + rot * Math.PI / 180; return `${f2(acc.cx + hr * Math.cos(a))},${f2(acc.cy + hr * Math.sin(a))}`; }).join(' '));
      }
      if (glint) {
        const g0 = lt - 0.56; // glint follows each blink
        const on = (lt >= 0 && g0 >= 0 && g0 < 0.6) || (t >= T.glintIntro && t < T.glintIntro + 0.6);
        const p = t < T.glintIntro + 0.6 && t >= T.glintIntro ? (t - T.glintIntro) / 0.6 : g0 / 0.6;
        const len = 0.22 * Math.sin(Math.PI * clamp(p));
        glint.setAttribute('opacity', on ? 1 : 0);
        glint.setAttribute('stroke-dasharray', `${len.toFixed(4)} ${(1 - len).toFixed(4)}`);
        glint.setAttribute('stroke-dashoffset', f2(-(0.62 + 0.7 * ease.sineInOut(clamp(p)))));
      }
      if (o.loops.includes('pulse') && lt >= 0) {
        const s = 1 + 0.035 * bell(lt, 0, 0.5);
        iconParts.forEach((p) => p.inner.setAttribute('transform', `translate(${iconBox.cx} ${iconBox.cy}) scale(${s.toFixed(4)}) translate(${-iconBox.cx} ${-iconBox.cy})`));
      }
      if (tag) {
        const start = letters.length ? T.line2 + (C.rows[0] ? C.rows[0].items.length * T.stagger * 0.5 : 0) : T.letters;
        if (o.tagStyle === 'rise') {
          const q = prog(t, start, 0.2, ease.cubicOut);
          tag.el.style.opacity = t < start ? 0 : 1;
          tag.chars.forEach((c) => { c.style.transform = `translateY(${f2((1 - q) * 110)}%)`; });
        } else {
          tag.chars.forEach((c, i) => {
            const a = start + i * T.stagger, q = prog(t, a, T.letterDur, ease.expoOut);
            c.style.opacity = t < a ? 0 : Math.min(1, q * 2.5).toFixed(3);
            c.style.transform = `translateY(${f2(-(1 - q) * 0.45 * tag.size)}px)`;
          });
        }
      }
    }
    seek(0);
    return { duration: end, seek };
  }

  // ======================================================================================
  // SHOWCASE RECIPES (2026-12-07, first built for a real brand logo). Each mixes the studied
  // grammars: coin = assemble lighting + 3D letter-drop; ink = trace path-fill + Canva rise; vortex =
  // particles + trace comets + prism flash/RGB split + Canva glint. All work on any icon + wordmark SVG.
  // ======================================================================================
  const unionBox = (items) => ({
    x0: Math.min(...items.map((i) => i.s.box.x0)), y0: Math.min(...items.map((i) => i.s.box.y0)),
    x1: Math.max(...items.map((i) => i.s.box.x1)), y1: Math.max(...items.map((i) => i.s.box.y1)),
  });
  const toStage = (logo, L, x, y) => [L.cx + (x - logo.cx) * L.k, L.cy + (y - logo.cy) * L.k];
  // a standalone <svg> (HTML-positioned) that draws `items` in logo coordinates, cropped to box b
  function partSvg(logo, L, items, b, paint, pad = 0.02) {
    const p = Math.max(b.x1 - b.x0, b.y1 - b.y0) * pad;
    const x0 = b.x0 - p, y0 = b.y0 - p, w = b.x1 - b.x0 + 2 * p, h = b.y1 - b.y0 + 2 * p;
    const s = mk('svg', { width: f2(w * L.k), height: f2(h * L.k), viewBox: `${x0} ${y0} ${w} ${h}` });
    const [sx, sy] = toStage(logo, L, x0, y0);
    s.style.cssText = `position:absolute;left:${f2(sx)}px;top:${f2(sy)}px;overflow:visible;`;
    items.forEach((it) => shapeNode(it.s, s, paint ? paint(it) : paintAttrs(it.s)));
    return { s, x0, y0, w, h, sw: w * L.k, sh: h * L.k, sx, sy };
  }
  const biggest = (items) => items.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const showcaseLayout = (logo, W, H, o) => {
    const L = layout(logo, W, H, { ...o, size: o.size || (o.tagline ? 0.5 : 0.56) });
    L.cy = H * (o.tagline ? 0.46 : 0.5); L.h = logo.h * L.k; return L;
  };

  // ---- COIN: the icon becomes a thick 3D coin that spins in and lands; letters flip up in 3D ----
  function coin(host, logo, o = {}) {
    const W = o.W || 1920, H = o.H || 1080;
    o = { bg: 'radial-gradient(ellipse at 50% 30%, #ffffff 0%, #eef0f3 45%, #d5dae0 100%)', layers: 18, ...o };
    const T = { start: 0.25, land: 2.0, letters: 1.95, stagger: 0.045, letterDur: 0.6, sheen: 3.0, end: 6.0, ...o.timing };
    frame(host, W, H, o.bg);
    const L = showcaseLayout(logo, W, H, o);
    const C = classify(logo), letters = C.rows.flatMap((r) => r.items);
    const icon = C.icon.length ? C.icon : letters.splice(0);
    const ib = unionBox(icon), main = biggest(icon);
    const cam = document.createElement('div');
    cam.style.cssText = `position:absolute;inset:0;perspective:${H * 1.6}px;perspective-origin:50% 40%;`;
    host.appendChild(cam);
    const world = document.createElement('div');
    world.style.cssText = 'position:absolute;inset:0;transform-style:preserve-3d;';
    cam.appendChild(world);
    const [icx, icy] = toStage(logo, L, (ib.x0 + ib.x1) / 2, (ib.y0 + ib.y1) / 2);
    const coinW = (ib.x1 - ib.x0) * L.k;
    // floor shadow
    const shadow = document.createElement('div');
    shadow.style.cssText = `position:absolute;left:${f2(icx - coinW * 0.5)}px;top:${f2(icy + coinW * 0.47)}px;width:${f2(coinW)}px;height:${f2(coinW * 0.12)}px;border-radius:50%;background:radial-gradient(closest-side, rgba(10,25,35,0.45), rgba(10,25,35,0));filter:blur(6px);`;
    world.appendChild(shadow);
    const coinEl = document.createElement('div');
    coinEl.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;transform-style:preserve-3d;`;
    world.appendChild(coinEl);
    const thick = (o.thickness || 0.09) * coinW, n = o.layers;
    const faces = [];
    for (let l = 0; l < n; l++) {
      const z = thick / 2 - (l / (n - 1)) * thick, isFace = l === 0 || l === n - 1;
      const part = partSvg(logo, L, isFace ? icon : [main], ib, isFace ? null : (it) => ({ ...paintAttrs(it.s), fill: it.s.fill === 'none' ? 'none' : it.s.paint, stroke: it.s.stroke }));
      part.s.style.left = `${f2(part.sx - icx)}px`; part.s.style.top = `${f2(part.sy - icy)}px`;
      part.s.style.transform = `translateZ(${f2(z)}px)` + (l === n - 1 ? ' rotateY(180deg)' : '');
      if (!isFace) part.s.style.filter = `brightness(${f2(0.45 + 0.3 * Math.sin(Math.PI * l / (n - 1)))})`;
      if (isFace) part.s.style.backfaceVisibility = 'hidden';
      coinEl.appendChild(part.s);
      if (isFace) faces.push(part);
    }
    // sheen on the front face, masked to the icon
    const front = faces[0], mid = id('coinmask'), gid = id('coinsheen');
    const fdefs = mk('defs', {}, front.s); fdefs.innerHTML = logo.defs +
      `<linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
    const fm = mk('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: front.x0, y: front.y0, width: front.w, height: front.h }, fdefs);
    icon.forEach((it) => shapeNode(it.s, fm, { fill: '#fff' }));
    const sg = mk('g', { mask: `url(#${mid})` }, front.s);
    const sheen = mk('rect', { y: front.y0 - front.h * 0.3, height: front.h * 1.6, width: front.w * 0.4, fill: `url(#${gid})`, transform: `rotate(18 ${front.x0 + front.w / 2} ${front.y0 + front.h / 2})` }, sg);
    // letters: each its own svg, flipping up around its baseline
    const lets = letters.map((it, i) => {
      const b = it.s.box, part = partSvg(logo, L, [it], b, null, 0.05);
      part.s.style.transformOrigin = '50% 100%';
      world.appendChild(part.s);
      return { part, i };
    });
    const end = T.end;
    function seek(t) {
      const p = prog(t, T.start, T.land - T.start, ease.cubicOut), u = 1 - p;
      const pr = prog(t, T.start, T.land - T.start, (x) => 1 - (1 - x) * (1 - x)), ur = 1 - pr;
      const dx = u * W * 0.5, dy = -u * H * 0.32, dz = -u * H * 2.2;
      const ry = -1080 * ur + 6 * Math.exp(-7 * Math.max(0, t - T.land)) * Math.sin(Math.max(0, t - T.land) * 14);
      const rx = 28 * ur;
      coinEl.style.transform = `translate3d(${f2(icx + dx)}px, ${f2(icy + dy)}px, ${f2(dz)}px) rotateY(${f2(ry)}deg) rotateX(${f2(rx)}deg)`;
      coinEl.style.opacity = t < T.start + 0.03 ? 0 : Math.min(1, (t - T.start) * 8).toFixed(3);
      shadow.style.opacity = (0.9 * ease.cubicOut(p)).toFixed(3);
      shadow.style.transform = `translateX(${f2(dx * 0.6)}px) scale(${f2(0.3 + 0.7 * p)}, ${f2(0.3 + 0.7 * p)})`;
      // sheen tracks the spin, then one clean pass in the hold
      const spinPhase = ((ry % 360) + 360) % 360 / 360;
      const pass = prog(t, T.sheen, 0.7, ease.sineInOut);
      const sx = t < T.land + 0.2 ? lerp(-0.5, 1.1, spinPhase) : lerp(-0.5, 1.1, pass);
      sheen.setAttribute('x', f2(front.x0 + sx * front.w));
      sheen.setAttribute('opacity', (t < T.land + 0.2 ? 0.9 * u + 0.1 : bell(t, T.sheen, T.sheen + 0.7)).toFixed(3));
      for (const { part, i } of lets) {
        const a = T.letters + i * T.stagger, q = prog(t, a, T.letterDur, ease.expoOut);
        part.s.style.opacity = t < a ? 0 : Math.min(1, q * 3).toFixed(3);
        part.s.style.transform = `translateY(${f2((1 - q) * 18)}px) rotateX(${f2(-95 * (1 - q))}deg)`;
      }
      const creep = 1 - 0.04 * prog(t, T.land + 0.4, 3.2, ease.sineInOut);
      world.style.transform = `translate(${W / 2}px, ${H / 2}px) scale(${creep.toFixed(4)}) translate(${-W / 2}px, ${-H / 2}px)`;
    }
    seek(0);
    return { duration: end, seek };
  }

  // ---- INK: hairline draws the main shape, colour floods from the centre, inner marks write themselves,
  //      wordmark rises from a baseline. Ivory stage, slow push-in. ----
  // v3 (12/8, from the frame study of the reference montage): constant-speed pen with a soft glowing tip,
  // feathered flood edge, white-hot leading edge on the inner-mark write with the colour ~2 frames behind,
  // gentler letter ease. Render with --shutter 4 for motion blur. `o.v2: true` restores the v2 look.
  function ink(host, logo, o = {}) {
    const W = o.W || 1920, H = o.H || 1080;
    o = { bg: '#F4F0E8', tip: '#4F8FB3', lead: '#FFFFFF', leadOnLight: '#B4D3E4', ...o }; // line: defaults to the main shape's own colour (below)
    const v3 = !o.v2;
    const T = { draw: 0.3, drawDur: v3 ? 1.05 : 0.95, floodDur: v3 ? 0.6 : 0.5, writeDur: v3 ? 0.9 : 0.8, lag: 0.05,
      letters: 2.2, stagger: v3 ? 0.045 : 0.04, letterDur: v3 ? 0.75 : 0.6, end: 5.5, ...o.timing };
    const penE = v3 ? ease.pen : ease.sineInOut;
    frame(host, W, H, o.bg);
    const L = showcaseLayout(logo, W, H, o);
    const svg = svgLayer(host, W, H);
    const defs = mk('defs', {}, svg); defs.innerHTML = logo.defs;
    const C = classify(logo), letters = C.rows.flatMap((r) => r.items);
    const icon = C.icon.length ? C.icon : [];
    const main = icon.length ? biggest(icon) : null, inner = icon.filter((it) => it !== main);
    if (!o.line) o.line = main && /^(#|rgb)/i.test(String(main.s.fill).trim()) ? String(main.s.fill).trim() : '#1E2A38';
    const fSoft = id('soft'), fShadow = id('shadow'), fTip = id('tip'), fFeather = id('feather');
    const featherPx = main ? Math.max(main.s.box.x1 - main.s.box.x0, main.s.box.y1 - main.s.box.y0) * 0.03 : 6;
    defs.insertAdjacentHTML('beforeend', `<filter id="${fSoft}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${v3 ? f2(featherPx * 0.6) : 6}"/></filter>` +
      `<filter id="${fFeather}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f2(featherPx)}"/></filter>` +
      `<filter id="${fTip}" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${f2(3.5 / L.k)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
      `<filter id="${fShadow}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="${f2(H * 0.02)}" stdDeviation="${f2(H * 0.025)}" flood-color="${o.line}" flood-opacity="0.22"/></filter>`);
    T.flood = T.flood ?? T.draw + T.drawDur - (v3 ? 0.12 : 0.08); // overlap: no dead frames on the empty ring
    T.write = T.write ?? T.flood + T.floodDur * 0.45;
    const P = mk('g', {}, svg);
    const shadowG = mk('g', { filter: `url(#${fShadow})` }, P);
    let ring = null, tip = null, floodCircle = null;
    if (main) {
      const mb = main.s.box;
      const mcx = (mb.x0 + mb.x1) / 2, mcy = (mb.y0 + mb.y1) / 2, R = Math.hypot(mb.x1 - mb.x0, mb.y1 - mb.y0) / 2;
      const mmid = id('flood');
      const m = mk('mask', { id: mmid, maskUnits: 'userSpaceOnUse', x: logo.x - logo.w, y: logo.y - logo.h, width: logo.w * 3, height: logo.h * 3 }, defs);
      // v3: blurred mask circle = feathered flood edge (template colour wipes have soft edges, never a hard line)
      floodCircle = mk('circle', { cx: mcx, cy: mcy, r: 0, fill: '#fff', ...(v3 ? { filter: `url(#${fFeather})` } : {}) }, m);
      const fillG = mk('g', { mask: `url(#${mmid})` }, shadowG);
      shapeNode(main.s, fillG, paintAttrs(main.s));
      floodCircle._R = R + (v3 ? featherPx * 2.5 : 0);
      // no non-scaling-stroke here: it breaks pathLength dash maths (ring closed ~0.45 s early in v1)
      ring = shapeNode(main.s, P, { fill: 'none', stroke: o.line, 'stroke-width': f2(2.2 / L.k), pathLength: 1, 'stroke-linecap': 'round' });
      if (v3) tip = shapeNode(main.s, P, { fill: 'none', stroke: o.tip, 'stroke-width': f2(3.2 / L.k), pathLength: 1, 'stroke-linecap': 'round', filter: `url(#${fTip})`, opacity: 0 });
    }
    // inner marks: a clock wipe around the main shape's centre, starting in the mark's widest opening (for a C:
    // its open side) and turning counter-clockwise, so it writes the mark like a pen and never leaves a half-lit edge.
    // v3: two passes, a white-hot lead and the real colour `lag` seconds behind (measured: colour trails ~2 frames).
    const TAU = Math.PI * 2;
    const writes = inner.map((it) => {
      const b = main ? main.s.box : it.s.box, wx = (b.x0 + b.x1) / 2, wy = (b.y0 + b.y1) / 2;
      const ib = it.s.box, Rw = 1.25 * Math.max(Math.hypot(ib.x0 - wx, ib.y0 - wy), Math.hypot(ib.x1 - wx, ib.y0 - wy), Math.hypot(ib.x0 - wx, ib.y1 - wy), Math.hypot(ib.x1 - wx, ib.y1 - wy));
      const angs = it.s.samples.map(([x, y]) => Math.atan2(y - wy, x - wx)).sort((a, c) => a - c);
      const dir = o.writeDir === 'cw' ? 1 : -1, edge = 0.05;
      let gap = -1, a0 = 0;
      angs.forEach((a, i) => { const nx = i + 1 < angs.length ? angs[i + 1] : angs[0] + TAU; if (nx - a > gap) { gap = nx - a; a0 = dir < 0 ? a + edge : nx - edge; } });
      if (o.writeFrom != null) a0 = o.writeFrom * Math.PI / 180;
      const layer = (paint) => {
        const mid = id('write');
        const m = mk('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: logo.x - logo.w, y: logo.y - logo.h, width: logo.w * 3, height: logo.h * 3 }, defs);
        const wedge = mk('path', { fill: '#fff', d: '' }, mk('g', { filter: `url(#${fSoft})` }, m));
        shapeNode(it.s, mk('g', { mask: `url(#${mid})` }, P), paint);
        return (p) => {
          const th = p * (TAU + 0.35);
          if (th <= 0) return wedge.setAttribute('d', '');
          if (th >= TAU) return wedge.setAttribute('d', `M${f2(wx - Rw)} ${f2(wy)}a${f2(Rw)} ${f2(Rw)} 0 1 0 ${f2(2 * Rw)} 0a${f2(Rw)} ${f2(Rw)} 0 1 0 ${f2(-2 * Rw)} 0Z`);
          const a1 = a0 + dir * th, pt = (a) => `${f2(wx + Rw * Math.cos(a))} ${f2(wy + Rw * Math.sin(a))}`;
          wedge.setAttribute('d', `M${f2(wx)} ${f2(wy)}L${pt(a0)}A${f2(Rw)} ${f2(Rw)} 0 ${th > Math.PI ? 1 : 0} ${dir > 0 ? 1 : 0} ${pt(a1)}Z`);
        };
      };
      // lead colour: white-hot on a dark mark; on a light mark (white would be invisible) use the tip blue
      const light = /^#?f{3}(f{3})?$/i.test(String(it.s.fill).trim()) || /255,\s*255,\s*255/.test(String(it.s.fill));
      const lead = v3 ? layer({ ...paintAttrs(it.s), fill: o.leadColor || (light ? o.leadOnLight : o.lead) }) : null;
      const col = layer(paintAttrs(it.s));
      return { lead, col };
    });
    // wordmark: letters rise through a baseline clip
    let lets = [];
    if (letters.length) {
      const rb = unionBox(letters), cid = id('baseline');
      const cp = mk('clipPath', { id: cid, clipPathUnits: 'userSpaceOnUse' }, defs);
      mk('rect', { x: rb.x0 - logo.w, y: rb.y0 - (rb.y1 - rb.y0) * 0.6, width: logo.w * 3, height: (rb.y1 - rb.y0) * 1.62 }, cp);
      const lg = mk('g', { 'clip-path': `url(#${cid})` }, P);
      lets = letters.map((it, i) => { const g = mk('g', {}, lg); shapeNode(it.s, g, paintAttrs(it.s)); return { g, i, h: rb.y1 - rb.y0 }; });
    }
    function seek(t) {
      const drift = lerp(1.06, 1.0, prog(t, 0, T.end, ease.sineInOut));
      P.setAttribute('transform', place(logo, L, drift));
      if (ring) {
        const d = prog(t, T.draw, T.drawDur, penE);
        ring.setAttribute('stroke-dasharray', `${d.toFixed(4)} 2`);
        ring.setAttribute('opacity', t < T.draw ? 0 : (1 - prog(t, T.flood + T.floodDur * 0.8, 0.25)).toFixed(3));
        if (tip) {
          const len = 0.06 * Math.min(1, d * 6);
          tip.setAttribute('stroke-dasharray', `${len.toFixed(4)} 2`);
          tip.setAttribute('stroke-dashoffset', (-(d - len)).toFixed(4));
          tip.setAttribute('opacity', t < T.draw ? 0 : (Math.min(1, d * 8) * (1 - prog(t, T.draw + T.drawDur - 0.1, 0.3, ease.sineInOut))).toFixed(3));
        }
        floodCircle.setAttribute('r', f2(floodCircle._R * 1.02 * prog(t, T.flood, T.floodDur, ease.cubicOut)));
      }
      writes.forEach((w, i) => {
        const a = T.write + i * 0.12;
        if (w.lead) w.lead(prog(t, a, T.writeDur, penE));
        w.col(prog(t, a + (w.lead ? T.lag : 0), T.writeDur, penE));
      });
      for (const l of lets) {
        const a = T.letters + l.i * T.stagger, q = prog(t, a, T.letterDur, v3 ? ease.quartOut : ease.expoOut);
        l.g.setAttribute('transform', `translate(0 ${f2((1 - q) * l.h * 1.1)})`);
        l.g.setAttribute('opacity', t < a ? 0 : v3 ? Math.min(1, q * 2.5).toFixed(3) : 1);
      }
    }
    seek(0);
    return { duration: T.end, seek };
  }

  // ---- VORTEX: the logo's own pixels become ~3k particles spiralling in like a galaxy, comets orbit the
  //      main shape, then a bloom flash + RGB split resolves to the crisp vector logo, glint + dust hold ----
  async function vortex(host, logo, o = {}) {
    const W = o.W || 1920, H = o.H || 1080;
    o = { bg: 'radial-gradient(ellipse at 50% 46%, #18394a 0%, #0b1820 38%, #04070a 100%)', accent: '#FF3600', count: 3200, seed: 5, ...o };
    const T = { start: 0.2, fly: 1.65, spread: 0.45, hit: 2.05, end: 6.0, glint: 3.1, ...o.timing };
    frame(host, W, H, o.bg);
    const L = showcaseLayout(logo, W, H, o);
    const lum = (c) => { const m = String(c).match(/\d+(\.\d+)?/g); return m ? (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 : 1; };
    const letterSet = new Set(classify(logo).rows.flatMap((r) => r.items.map((it) => it.s)));
    const paintV = (s) => (o.reverse !== false && letterSet.has(s) && s.fill !== 'none' && lum(s.fill) < 0.3 ? { ...paintAttrs(s), fill: o.reverseColor || '#EEF2F5' } : paintAttrs(s));
    // rasterise the logo to sample particle targets + colours
    const lw = Math.ceil(logo.w * L.k), lh = Math.ceil(logo.h * L.k);
    const tmp = mk('svg', { xmlns: NS, width: lw, height: lh, viewBox: `${logo.x} ${logo.y} ${logo.w} ${logo.h}` });
    mk('defs', {}, tmp).innerHTML = logo.defs;
    logo.shapes.forEach((s) => shapeNode(s, tmp, paintV(s)));
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(tmp));
    await img.decode();
    const oc = document.createElement('canvas'); oc.width = lw; oc.height = lh;
    const ox = oc.getContext('2d'); ox.drawImage(img, 0, 0, lw, lh);
    const data = ox.getImageData(0, 0, lw, lh).data;
    let filled = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 128) filled++;
    const gap = Math.max(2, Math.sqrt(filled / o.count));
    const r = rand(o.seed), parts = [];
    const ox0 = L.cx - lw / 2, oy0 = L.cy - lh / 2;
    for (let y = gap / 2; y < lh; y += gap) for (let x = gap / 2; x < lw; x += gap) {
      const jx = x + (r() - 0.5) * gap * 0.6, jy = y + (r() - 0.5) * gap * 0.6;
      const i = (Math.floor(jy) * lw + Math.floor(jx)) * 4;
      if (data[i + 3] < 128) continue;
      const tx = ox0 + jx - L.cx, ty = oy0 + jy - L.cy;
      const ta = Math.atan2(ty, tx), tr = Math.hypot(tx, ty);
      parts.push({ ta, tr, col: [data[i], data[i + 1], data[i + 2]], r0: lerp(0.35, 1.05, Math.pow(r(), 0.7)) * W * 0.55,
        a0: ta + lerp(2.2, 4.2, r()), d: r() * T.spread + (tr / (lh * 0.9)) * 0.2, sz: lerp(1.2, 2.6, r()), tw: r() * 6.28 });
    }
    const dust = parts.filter((_, i) => i % 18 === 0);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    cv.style.cssText = 'position:absolute;left:0;top:0;';
    host.appendChild(cv);
    const cx = cv.getContext('2d');
    // vector logo + RGB split + comets + glint (SVG on top)
    const svg = svgLayer(host, W, H, 2);
    const defs = mk('defs', {}, svg); defs.innerHTML = logo.defs;
    const fGlow = id('vglow'), gFlash = id('vflash'), gGlint = id('vglint'), mGl = id('vgm');
    defs.insertAdjacentHTML('beforeend',
      `<filter id="${fGlow}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
      `<radialGradient id="${gFlash}"><stop offset="0" stop-color="#fff" stop-opacity="0.95"/><stop offset="0.35" stop-color="#bfe3ff" stop-opacity="0.45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
      `<linearGradient id="${gGlint}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
    const P = mk('g', {}, svg);
    const shifts = ['#ff2e2e', '#2e6bff'].map((c) => { const g = mk('g', { style: 'mix-blend-mode:screen' }, P); logo.shapes.forEach((s) => shapeNode(s, g, { fill: c, opacity: 0.85 })); return g; });
    const crisp = mk('g', {}, P); logo.shapes.forEach((s) => shapeNode(s, crisp, paintV(s)));
    const C = classify(logo), main = C.icon.length ? biggest(C.icon) : null;
    const rim = main ? shapeNode(main.s, P, { fill: 'none', stroke: '#cfe6f5', 'stroke-width': 1.6, 'vector-effect': 'non-scaling-stroke', opacity: 0, filter: `url(#${fGlow})` }) : null;
    const comets = main ? [0, 0.5].map((ph) => ({ ph, n: shapeNode(main.s, P, { fill: 'none', stroke: o.accent, 'stroke-width': 4, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke', pathLength: 1, filter: `url(#${fGlow})` }) })) : [];
    const gm = mk('mask', { id: mGl, maskUnits: 'userSpaceOnUse', x: logo.x, y: logo.y, width: logo.w, height: logo.h }, defs);
    logo.shapes.forEach((s) => shapeNode(s, gm, { fill: '#fff' }));
    const glg = mk('g', { mask: `url(#${mGl})` }, P);
    const glint = mk('rect', { y: logo.y - logo.h * 0.4, height: logo.h * 1.8, width: logo.w * 0.25, fill: `url(#${gGlint})`, transform: `rotate(20 ${logo.cx} ${logo.cy})` }, glg);
    const flash = mk('ellipse', { cx: L.cx, cy: L.cy, rx: lw * 0.9, ry: lh * 0.75, fill: `url(#${gFlash})`, opacity: 0 }, svg);
    const pos = (p, t) => {
      const q = prog(t, T.start + p.d, T.fly, ease.cubicInOut), u = 1 - q;
      const a = p.ta + (p.a0 - p.ta) * u * u, rr = lerp(p.tr, p.r0, u);
      return [L.cx + rr * Math.cos(a), L.cy + rr * Math.sin(a) * 0.82, q];
    };
    function seek(t) {
      const creep = 1 - 0.045 * prog(t, T.hit + 0.3, 3, ease.cubicOut);
      const punch = 1 + 0.05 * bell(t, T.hit - 0.05, T.hit + 0.35);
      const S = creep * punch;
      P.setAttribute('transform', `translate(${L.cx} ${L.cy}) scale(${S.toFixed(4)}) translate(${-L.cx} ${-L.cy}) ` + place(logo, L));
      cx.clearRect(0, 0, W, H);
      const pOp = 1 - prog(t, T.hit, 0.3);
      if (pOp > 0 && t >= T.start) {
        cx.globalCompositeOperation = 'lighter';
        for (const p of parts) {
          const [x, y, q] = pos(p, t);
          if (t < T.start + p.d) continue;
          const [x0, y0] = pos(p, t - 0.035);
          const lift = 1 - q; // particles glow brighter while they fly
          const c = p.col.map((v) => Math.round(lerp(v, 255, 0.25 + 0.55 * lift)));
          const al = Math.min(1, prog(t, T.start + p.d, 0.25)) * pOp * (0.55 + 0.45 * Math.sin(p.tw + t * 9) * lift);
          cx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${al.toFixed(3)})`;
          cx.lineWidth = p.sz; cx.lineCap = 'round';
          cx.beginPath(); cx.moveTo(L.cx + (x0 - L.cx) * S, L.cy + (y0 - L.cy) * S); cx.lineTo(L.cx + (x - L.cx) * S + 0.01, L.cy + (y - L.cy) * S); cx.stroke();
        }
      }
      // ambient dust in the hold
      if (t > T.hit) {
        cx.globalCompositeOperation = 'lighter';
        for (const p of dust) {
          const a = p.a0 + (t - T.hit) * 0.12 * (p.tw > 3 ? 1 : -1), rr = p.r0 * 0.75;
          cx.fillStyle = `rgba(200,225,240,${(0.18 * prog(t, T.hit, 0.8) * (0.5 + 0.5 * Math.sin(p.tw + t * 2))).toFixed(3)})`;
          cx.beginPath(); cx.arc(L.cx + rr * Math.cos(a), L.cy + rr * Math.sin(a) * 0.6, p.sz * 0.7, 0, 6.283); cx.fill();
        }
      }
      // comets race the main outline, accelerating into the hit
      const run = prog(t, T.start + 0.25, T.hit - T.start - 0.25, ease.cubicIn);
      comets.forEach(({ ph, n }) => {
        const len = 0.12 + 0.1 * run, head = (2.6 * run + ph) % 1;
        n.setAttribute('stroke-dasharray', `${len.toFixed(4)} ${(1 - len).toFixed(4)}`);
        n.setAttribute('stroke-dashoffset', (-(head - len)).toFixed(4));
        n.setAttribute('opacity', (t < T.start + 0.25 ? 0 : 1 - prog(t, T.hit, 0.2)).toFixed(3));
      });
      // resolve: flash + RGB split collapsing onto the crisp logo
      const res = prog(t, T.hit - 0.08, 0.3, ease.cubicOut);
      crisp.setAttribute('opacity', res.toFixed(3));
      const d = (14 * bell(t, T.hit - 0.1, T.hit + 0.45)) / (L.k * S);
      shifts[0].setAttribute('transform', `translate(${f2(d)} 0)`); shifts[1].setAttribute('transform', `translate(${f2(-d)} 0)`);
      shifts.forEach((g) => g.setAttribute('opacity', (bell(t, T.hit - 0.1, T.hit + 0.45)).toFixed(3)));
      flash.setAttribute('opacity', (0.85 * bell(t, T.hit - 0.06, T.hit + 0.4)).toFixed(3));
      if (rim) rim.setAttribute('opacity', (0.55 * prog(t, T.hit + 0.1, 0.5)).toFixed(3));
      const gp = prog(t, T.glint, 0.8, ease.sineInOut);
      glint.setAttribute('x', f2(logo.x - logo.w * 0.3 + gp * logo.w * 1.35));
      glint.setAttribute('opacity', bell(t, T.glint, T.glint + 0.8).toFixed(3));
    }
    seek(0);
    return { duration: T.end, seek };
  }

  const recipes = { trace, prism, assemble, pop, coin, ink, vortex };
  // Showcase styles (coin, ink, vortex) get their tagline here: it blurs in (or pops, tagStyle:'pop') after the
  // build, at timing.tag seconds. Colour: tagColor, else the logo's darkest colour on light stages.
  const SHOWCASE_TAG = { coin: { at: 2.75, light: true }, ink: { at: 3.0, light: true }, vortex: { at: 2.45, light: false } };
  function withTagline(anim, style, host, logo, o) {
    const W = o.W || 1920, H = o.H || 1080, cfg = SHOWCASE_TAG[style];
    const lum = (c) => { const m = String(c).match(/\d+(\.\d+)?/g); return m && m.length >= 3 ? (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 : 1; };
    const fills = logo.shapes.map((x) => x.fill).filter((f) => f && /^(#|rgb)/i.test(String(f)));
    const darkest = fills.sort((a, b) => lum(a) - lum(b))[0] || '#1E2A38';
    const color = o.tagColor || (cfg.light ? (lum(darkest) < 0.6 ? darkest : '#1E2A38') : '#EEF2F5');
    const tag = tagline(host, o.tagline, { ...o, tagColor: color }, showcaseLayout(logo, W, H, o), H);
    const at = (o.timing && o.timing.tag) ?? cfg.at;
    const seek = (t) => {
      anim.seek(t);
      if (o.tagStyle === 'pop') return popTag(tag, t, at);
      const p = prog(t, at, 0.5, ease.cubicOut);
      tag.el.style.opacity = p; tag.el.style.filter = `blur(${f2((1 - p) * 8)}px)`;
      tag.el.style.transform = `translateY(${f2((1 - p) * 14)}px) scale(${f2(0.96 + 0.04 * p)})`;
    };
    seek(0);
    return { duration: anim.duration, seek };
  }
  function create(style, host, logo, opts = {}) {
    if (!recipes[style]) throw new Error(`Unknown style "${style}". Use: ${Object.keys(recipes).join(', ')}`);
    const lg = typeof logo === 'string' ? loadLogo(logo) : logo;
    const r = recipes[style](host, lg, opts);
    if (!SHOWCASE_TAG[style] || !opts.tagline) return r;
    return Promise.resolve(r).then((anim) => withTagline(anim, style, host, lg, opts));
  }
  return { M, ease, prog, rand, loadLogo, classify, create, trace, prism, assemble, pop, coin, ink, vortex, styles: Object.keys(recipes) };
});
