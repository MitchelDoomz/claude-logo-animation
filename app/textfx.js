/* textfx.js: time-driven text reveal presets for the Video Review Player + gallery.
 *
 * Every preset is a pure function of time.
 *   TextFX.render(layer, el, t, opts) -> { op, dx, dy, sx, sy, flash, shake }
 * No timers, no CSS keyframes: scrub, pause and seek always give the same frame,
 * and a frame-by-frame renderer can reuse the same maths.
 *
 * Layer data lives in projects/<name>/text_layers.json:
 *   animation.in       preset id (see PRESETS)
 *   animation.params   that preset's parameters (missing ones fall back to defaults)
 *   animation.in_duration_s   kept in sync with params.duration (older tools read it)
 *   animation.out      { preset: "none" | "fade" | "reverse" | <preset id>, duration }
 */
(function () {
  const BEAT = 0.5; // default word gap for word-by-word slam (one beat at 120 BPM)
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, e) => a + (b - a) * e;

  // ---------- easing ----------
  const EASES = {
    linear: (p) => p,
    outCubic: (p) => 1 - Math.pow(1 - p, 3),
    outQuart: (p) => 1 - Math.pow(1 - p, 4),
    outExpo: (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)),
    inCubic: (p) => p * p * p,
    inOutCubic: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
    outBack: (p, s = 1.7) => 1 + (s + 1) * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2),
    spring: (p) => (p >= 1 ? 1 : 1 - Math.exp(-6 * p) * Math.cos(10 * p)), // closed-form damped cosine
    outBounce: (p) => { const n = 7.5625, d = 2.75;
      if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
      if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375; return n * (p -= 2.625 / d) * p + 0.984375; },
  };
  const ease = (name, p, P = {}) => (EASES[name] || EASES.outCubic)(clamp(p), P.overshoot ?? 1.7);
  const EASE_NAMES = ["linear", "outCubic", "outQuart", "outExpo", "inOutCubic", "outBack", "spring", "outBounce"];

  // ---------- seeded randomness (fixed seed = identical every render) ----------
  function hash(a, b = 0, c = 0) {
    let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function order(n, kind, seed) {
    // returns rank[i]: how many stagger steps unit i waits
    const idx = [...Array(n).keys()];
    if (kind === "end") return idx.map((i) => n - 1 - i);
    if (kind === "center") return idx.map((i) => Math.round(Math.abs(i - (n - 1) / 2)));
    if (kind === "random") {
      const perm = idx.slice().sort((a, b) => hash(a, seed) - hash(b, seed));
      const rank = []; perm.forEach((u, r) => (rank[u] = r)); return rank;
    }
    return idx;
  }
  const maxRank = (rank) => rank.reduce((m, r) => Math.max(m, r), 0);

  // ---------- shared parameter schema ----------
  const SPLIT = (opts, def) => ({ k: "split", label: "Split by", type: "select", options: opts, def });
  const DUR = (def) => ({ k: "duration", label: "Length (s)", type: "number", step: 0.05, def });
  const STAG = (def) => ({ k: "stagger", label: "Stagger (s)", type: "number", step: 0.005, def });
  const EASE = (def) => ({ k: "ease", label: "Ease", type: "select", options: EASE_NAMES, def });
  const DELAY = { k: "delay", label: "Delay (s)", type: "number", step: 0.05, def: 0 };
  const ORDER = (def = "start") => ({ k: "order", label: "Order", type: "select", options: ["start", "end", "center", "random"], def });

  // per-unit progress helper for staggered presets
  function unitP(ctx, P, i) {
    const start = ctx.t0 + P.delay + ctx.rank[i] * P.stagger;
    return clamp((ctx.t - start) / Math.max(1e-6, P.duration));
  }
  const stagLen = (ctx, P) => P.delay + maxRank(ctx.rank) * P.stagger + P.duration;

  // ---------- presets ----------
  const PRESETS = {
    none: { label: "None (hard cut)", group: "Basic", split: "none", params: [], length: () => 0, render() {} },

    fade: {
      label: "Fade", group: "Basic", split: "none",
      params: [DUR(0.12), EASE("linear"), DELAY],
      length: (ctx, P) => P.delay + P.duration,
      render(ctx, P, out) { out.op = ease(P.ease, (ctx.t - ctx.t0 - P.delay) / P.duration, P); },
    },

    maskSlideUp: {
      label: "Masked slide-up (line reveal)", group: "Reveal presets", split: "lines",
      aliases: ["mask reveal", "line reveal", "slide-up reveal", "text rise", "animate in from below", "reveal-up"],
      params: [SPLIT(["lines", "words", "chars"], "lines"), DUR(0.8), STAG(0.08), EASE("outExpo"), DELAY,
        { k: "fromY", label: "From Y (%)", type: "number", step: 5, def: 110 },
        { k: "rotate", label: "Tilt (°)", type: "number", step: 1, def: 0 }],
      splitDefaults: { words: { duration: 0.6, stagger: 0.06 }, chars: { duration: 0.4, stagger: 0.01 } },
      length: stagLen,
      render(ctx, P) {
        ctx.units.forEach((U, i) => {
          const p = unitP(ctx, P, i), e = ease(P.ease, p, P);
          if (p < 1) U.m.style.overflow = "hidden";
          U.u.style.transform = `translateY(${lerp(P.fromY, 0, e)}%) rotate(${lerp(P.rotate, 0, e)}deg)`;
        });
      },
      exit(ctx, P, q) { // keeps rising out of the mask
        const e = EASES.inCubic(q);
        ctx.units.forEach((U) => { U.m.style.overflow = "hidden"; U.u.style.transform = `translateY(${-110 * e}%)`; });
      },
    },

    softBlurIn: {
      label: "Soft blur-in", group: "Reveal presets", split: "chars",
      aliases: ["blur fade", "focus-in", "blurry fade on", "soft blur reveal", "blur"],
      params: [SPLIT(["chars", "words", "none"], "chars"), DUR(0.7), STAG(0.03), ORDER("start"), EASE("outCubic"), DELAY,
        { k: "blur0", label: "Blur (px)", type: "number", step: 1, def: 12 },
        { k: "dy", label: "Drift Y (px)", type: "number", step: 1, def: 10 },
        { k: "s0", label: "Start scale", type: "number", step: 0.01, def: 1 }],
      length: stagLen,
      render(ctx, P) {
        const b0 = Math.min(20, P.blur0);
        ctx.units.forEach((U, i) => {
          const e = ease(P.ease, unitP(ctx, P, i), P);
          U.u.style.opacity = e;
          if (e < 1) U.u.style.filter = `blur(${b0 * (1 - e)}px)`;
          U.u.style.transform = `translateY(${P.dy * (1 - e)}px) scale(${lerp(P.s0, 1, e)})`;
        });
      },
    },

    typewriter: {
      label: "Typewriter / type-on", group: "Reveal presets", split: "chars",
      aliases: ["type on", "typing", "terminal text"],
      params: [{ k: "cps", label: "Chars / sec", type: "number", step: 1, def: 18 },
        { k: "cursor", label: "Cursor", type: "select", options: ["▍", "|", "_", "none"], def: "▍" },
        { k: "jitter", label: "Human jitter", type: "number", step: 0.05, def: 0 },
        { k: "holdCursor", label: "Cursor hold (s)", type: "number", step: 0.1, def: 0.6 }, DELAY],
      times(ctx, P) {
        let acc = 0; const out = [];
        for (let i = 0; i < ctx.units.length; i++) {
          out.push(acc);
          acc += (1 / Math.max(1, P.cps)) * (1 + clamp(P.jitter, 0, 0.4) * (2 * hash(i, 7) - 1) * 2.5);
        }
        return { at: out, total: acc };
      },
      length(ctx, P) { return P.delay + this.times(ctx, P).total + P.holdCursor; },
      render(ctx, P) {
        const { at, total } = this.times(ctx, P), local = ctx.t - ctx.t0 - P.delay;
        let n = 0; at.forEach((a, i) => { if (local >= a) n = i + 1; });
        ctx.units.forEach((U, i) => { if (i >= n) U.u.style.visibility = "hidden"; });
        if (P.cursor === "none") return;
        const typing = local < total, blinkOn = Math.floor((ctx.t - ctx.t0) * 2) % 2 === 0;
        const show = typing || (local < total + P.holdCursor && blinkOn);
        if (!show || !ctx.units.length) return;
        const U = n > 0 ? ctx.units[n - 1] : ctx.units[0];
        U.m.classList.add(n > 0 ? "cur" : "cur0"); U.m.dataset.cur = P.cursor;
      },
    },

    trackingIn: {
      label: "Tracking-in (cinematic)", group: "Reveal presets", split: "none",
      aliases: ["tracking expand", "letter-spacing reveal", "tracking and opacity", "cinematic title", "tracking"],
      params: [DUR(1.2), EASE("outQuart"), DELAY,
        { k: "ls0", label: "Start spacing (em)", type: "number", step: 0.05, def: 0.6 },
        { k: "ls1", label: "End spacing (em, blank = layer)", type: "number", step: 0.01, def: null },
        { k: "blur", label: "Blur (px)", type: "number", step: 1, def: 0 },
        { k: "continuous", label: "Keep tightening", type: "select", options: ["off", "on"], def: "off" }],
      live: (P) => P.continuous === "on",
      length: (ctx, P) => P.delay + P.duration,
      render(ctx, P, out) {
        const base = (ctx.L.letter_spacing_px || 0) / ctx.L.font.size_px;
        const ls1 = P.ls1 == null || P.ls1 === "" ? base : P.ls1;
        const local = ctx.t - ctx.t0 - P.delay, e = ease(P.ease, local / P.duration, P);
        let ls = lerp(P.ls0, ls1, e);
        if (P.continuous === "on" && local > P.duration) ls -= 0.01 * (local - P.duration);
        ctx.txt.style.letterSpacing = ls + "em";
        out.op = e;
        if (P.blur && e < 1) ctx.txt.style.filter = `blur(${P.blur * (1 - e)}px)`;
      },
    },

    scramble: {
      label: "Scramble / decode", group: "Reveal presets", split: "chars",
      aliases: ["text scramble", "cipher", "decrypt", "glitch decode", "matrix reveal"],
      params: [{ k: "charset", label: "Glyphs", type: "text", def: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+<>/" },
        STAG(0.04), { k: "scrambleTime", label: "Scramble (s)", type: "number", step: 0.05, def: 0.35 },
        { k: "step", label: "Change every (frames)", type: "number", step: 1, def: 2 },
        { k: "mode", label: "Mode", type: "select", options: ["appear", "full"], def: "appear" },
        { k: "lockColor", label: "Lock flash colour", type: "text", def: "" }, DELAY,
        { k: "seed", label: "Seed", type: "number", step: 1, def: 7 }],
      length: (ctx, P) => P.delay + (ctx.units.length - 1) * P.stagger + P.scrambleTime,
      render(ctx, P) {
        const cs = P.charset || "#", fps = ctx.fps, stepIdx = Math.floor((ctx.t * fps) / Math.max(1, P.step));
        ctx.units.forEach((U, i) => {
          if (U.space) return;
          const start = ctx.t0 + P.delay + i * P.stagger, lock = start + P.scrambleTime;
          if (ctx.t >= lock) {
            if (P.lockColor && ctx.t < lock + 1 / fps) U.u.style.color = P.lockColor;
            return;
          }
          if (P.mode === "appear" && ctx.t < start) { U.u.style.visibility = "hidden"; return; }
          if (U.w == null) U.w = U.u.offsetWidth; // reserve the real glyph's width so the line never jitters
          U.m.style.width = U.w + "px"; U.m.style.textAlign = "center";
          U.u.textContent = cs[Math.floor(hash(i, stepIdx, P.seed) * cs.length)];
        });
      },
    },

    springPop: {
      label: "Spring pop (letters)", group: "Reveal presets", split: "chars",
      aliases: ["pop in", "bounce in", "scale in", "spring scale-in", "elastic letters", "pop", "wave"],
      params: [SPLIT(["chars", "words", "none"], "chars"), DUR(0.5), STAG(0.035), ORDER("start"),
        { k: "ease", label: "Ease", type: "select", options: ["outBack", "spring", "outBounce", "outCubic"], def: "outBack" },
        { k: "overshoot", label: "Overshoot", type: "number", step: 0.1, def: 1.8 },
        { k: "s0", label: "Start scale", type: "number", step: 0.05, def: 0 },
        { k: "dy", label: "Drop Y (px)", type: "number", step: 1, def: 20 },
        { k: "r0", label: "Random tilt (±°)", type: "number", step: 1, def: 0 }, DELAY],
      length: stagLen,
      render(ctx, P) {
        ctx.units.forEach((U, i) => {
          const p = unitP(ctx, P, i), e = ease(P.ease, p, P), lin = EASES.outCubic(p);
          const r = P.r0 ? (2 * hash(i, 3) - 1) * P.r0 : 0;
          U.u.style.transformOrigin = "50% 100%";
          U.u.style.opacity = clamp(p / 0.2);
          U.u.style.transform = `translateY(${P.dy * (1 - lin)}px) scale(${lerp(P.s0, 1, e)}) rotate(${r * (1 - lin)}deg)`;
        });
      },
    },

    wipeSweep: {
      label: "Wipe + light sweep", group: "Reveal presets", split: "none",
      aliases: ["linear wipe", "clip reveal", "gradient reveal", "shine", "text illuminate", "light sweep", "reveal"],
      params: [{ k: "direction", label: "Direction", type: "select", options: ["left→right", "right→left", "top→bottom", "bottom→top"], def: "left→right" },
        { k: "feather", label: "Feather (%)", type: "number", step: 1, def: 12 }, DUR(0.7), EASE("inOutCubic"), DELAY,
        { k: "sweep", label: "Light sweep", type: "select", options: ["on", "off"], def: "on" },
        { k: "sweepWidth", label: "Sweep width (%)", type: "number", step: 1, def: 18 },
        { k: "sweepAngle", label: "Sweep angle (°)", type: "number", step: 1, def: 20 },
        { k: "sweepDuration", label: "Sweep length (s)", type: "number", step: 0.05, def: 0.9 },
        { k: "sweepOpacity", label: "Sweep strength", type: "number", step: 0.05, def: 0.7 }],
      length: (ctx, P) => P.delay + P.duration + (P.sweep === "on" ? 0.1 + P.sweepDuration : 0),
      render(ctx, P) {
        const local = ctx.t - ctx.t0 - P.delay, e = ease(P.ease, local / P.duration, P);
        if (e < 1) {
          const F = Math.max(0.01, P.feather), pos = lerp(-F, 100 + F, e);
          const ang = { "left→right": 90, "right→left": 270, "top→bottom": 180, "bottom→top": 0 }[P.direction] ?? 90;
          const m = `linear-gradient(${ang}deg, #000 ${pos - F}%, transparent ${pos}%)`;
          ctx.txt.style.maskImage = ctx.txt.style.webkitMaskImage = m;
        }
        const sp = (local - P.duration - 0.1) / P.sweepDuration;
        if (P.sweep === "on" && sp >= 0 && sp < 1 && ctx.sheen) {
          const x = lerp(-P.sweepWidth, 100 + P.sweepWidth, EASES.inOutCubic(sp)), w = P.sweepWidth / 2;
          ctx.sheen.style.display = "block";
          ctx.sheen.style.backgroundImage = `linear-gradient(${90 + P.sweepAngle}deg, transparent ${x - w}%, rgba(255,255,255,${P.sweepOpacity}) ${x}%, transparent ${x + w}%)`;
        }
      },
    },

    slam: {
      label: "Slam / impact punch", group: "Reveal presets", split: "none",
      aliases: ["slam in", "punch in", "scale slam", "impact text", "hit", "stomp"],
      params: [SPLIT(["none", "words"], "none"),
        { k: "variant", label: "Variant", type: "select", options: ["slam", "stomp"], def: "slam" },
        { k: "keys", label: "Scale keys", type: "text", def: "1.3, 0.9, 1.06, 1" },
        { k: "stagger", label: "Word gap (s)", type: "number", step: 0.01, def: BEAT },
        { k: "shake", label: "Text shake", type: "select", options: ["on", "off"], def: "on" },
        { k: "shakeVideo", label: "Shake the video", type: "select", options: ["off", "on"], def: "off" },
        { k: "flash", label: "White flash", type: "select", options: ["off", "on"], def: "off" }, DELAY],
      keys(P, L) {
        const k = String(P.keys || "").split(",").map(Number).filter((x) => !isNaN(x) && x > 0);
        return k.length ? k : L.animation.slam_scale_per_frame || [1.3, 0.9, 1.06, 1];
      },
      length(ctx, P) { return P.delay + (ctx.units.length - 1) * P.stagger + (Math.max(this.keys(P, ctx.L).length, 5) + 1) / ctx.fps; },
      frame(ctx, P, k) {
        const keys = this.keys(P, ctx.L), s = keys[Math.min(k, keys.length - 1)];
        const r = { sx: s, sy: s, dx: 0, dy: 0 };
        if (P.variant === "stomp") {
          const ys = [-0.9, 0, 0, 0], sq = [[0.95, 1.12], [1.1, 0.85], [0.98, 1.04], [1, 1]][Math.min(k, 3)];
          r.dy = (ys[Math.min(k, 3)] || 0) * ctx.L.font.size_px; r.sx = sq[0]; r.sy = sq[1];
        }
        if (P.shake === "on" && k <= 4) { r.dx += (2 * hash(k, 11) - 1) * 12; r.dy += (2 * hash(k, 13) - 1) * 12; }
        return r;
      },
      render(ctx, P, out) {
        const fps = ctx.fps;
        const kOf = (i) => Math.floor((ctx.t - ctx.t0 - P.delay - i * P.stagger) * fps + 1e-4);
        if (P.split === "words") {
          ctx.units.forEach((U, i) => {
            const k = kOf(i);
            if (k < 0) { U.u.style.visibility = "hidden"; return; }
            const r = this.frame(ctx, P, k);
            U.u.style.transform = `translate(${r.dx}px, ${r.dy}px) scale(${r.sx}, ${r.sy})`;
          });
        } else {
          const k = kOf(0); if (k < 0) { out.op = 0; return; }
          const r = this.frame(ctx, P, k);
          Object.assign(out, { sx: r.sx, sy: r.sy, dx: r.dx, dy: r.dy });
        }
        const k0 = kOf(0);
        if (P.flash === "on" && k0 === 0) out.flash = true;
        if (P.shakeVideo === "on" && k0 >= 0 && k0 <= 4) out.shake = { x: (2 * hash(k0, 17) - 1) * 14, y: (2 * hash(k0, 19) - 1) * 10 };
      },
    },

    karaoke: {
      label: "Karaoke captions", group: "Reveal presets", split: "words",
      aliases: ["word-by-word captions", "highlight captions", "hormozi captions", "capcut captions", "dynamic subtitles"],
      params: [{ k: "word_times", label: "Word starts (s, blank = even)", type: "text", def: "" },
        { k: "maxWords", label: "Max words / chunk", type: "number", step: 1, def: 3 },
        { k: "uppercase", label: "Uppercase", type: "select", options: ["on", "off"], def: "on" },
        { k: "accent", label: "Accent colour", type: "text", def: "#FFD24A" },
        { k: "box", label: "Box behind word", type: "select", options: ["off", "on"], def: "off" },
        { k: "strokePx", label: "Black outline (px)", type: "number", step: 1, def: 6 }],
      live: () => true,
      timing(ctx, P) {
        const n = ctx.units.length, given = String(P.word_times || "").split(",").map((x) => parseFloat(x)).filter((x) => !isNaN(x));
        const span = Math.max(0.1, ctx.t1 - ctx.t0 - 0.1);
        const starts = given.length === n ? given : ctx.units.map((_, i) => ctx.t0 + (i * span) / n);
        const ends = starts.map((s, i) => (i + 1 < n ? starts[i + 1] : ctx.t1));
        const chunks = []; let cur = [];
        starts.forEach((s, i) => {
          if (cur.length >= Math.max(1, P.maxWords) || (cur.length && s - ends[i - 1] > 0.3)) { chunks.push(cur); cur = []; }
          cur.push(i);
        });
        if (cur.length) chunks.push(cur);
        return { starts, ends, chunks };
      },
      length: () => Infinity,
      render(ctx, P) {
        if (P.uppercase === "on") ctx.txt.style.textTransform = "uppercase";
        if (P.strokePx) { ctx.txt.style.webkitTextStroke = `${P.strokePx}px #000`; ctx.txt.style.paintOrder = "stroke fill"; }
        const { starts, ends, chunks } = this.timing(ctx, P);
        let a = -1; starts.forEach((s, i) => { if (ctx.t >= s) a = i; });
        const chunk = chunks.find((c) => c.includes(Math.max(0, a))) || [];
        const cs = starts[chunk[0]] ?? ctx.t0, cq = clamp((ctx.t - cs) / 0.12);
        ctx.units.forEach((U, i) => {
          if (!chunk.includes(i)) { U.m.style.display = "none"; return; }
          let s = EASES.outBack(cq, 1.7);
          if (i === a) {
            const b = Math.sin(Math.PI * clamp((ctx.t - starts[i]) / Math.min(0.2, ends[i] - starts[i])));
            s *= 1 + 0.12 * b;
            if (P.box === "on") { U.m.style.background = P.accent; U.m.style.borderRadius = "0.15em"; U.m.style.padding = "0 0.12em"; U.m.style.margin = "0 -0.06em"; }
            else U.u.style.color = P.accent;
          }
          U.u.style.transform = `scale(${s})`;
        });
        // hide the inter-word spaces that belong to hidden words so the chunk stays centred
        ctx.gaps.forEach((g) => { g.node.textContent = chunk.includes(g.after) && chunk.includes(g.after + 1) ? g.text : ""; });
      },
    },

    varMorph: {
      label: "Variable-font morph", group: "Reveal presets", split: "chars",
      aliases: ["weight morph", "width morph", "variable type animation", "breathing type", "breathe"],
      params: [{ k: "variant", label: "Variant", type: "select", options: ["reveal", "breathe"], def: "reveal" },
        { k: "w0", label: "From weight", type: "number", step: 50, def: 100 },
        { k: "w1", label: "To weight (blank = layer)", type: "number", step: 50, def: null },
        DUR(0.8), STAG(0.03), ORDER("start"), EASE("inOutCubic"), DELAY,
        { k: "period", label: "Breathe cycle (s)", type: "number", step: 0.1, def: 2 }],
      live: (P) => P.variant === "breathe",
      length: stagLen,
      render(ctx, P) {
        const w1 = P.w1 == null || P.w1 === "" ? ctx.L.font.weight : P.w1;
        ctx.units.forEach((U, i) => {
          if (U.w == null) U.w = U.u.offsetWidth; // width at the final weight, so letters don't push each other
          U.m.style.width = U.w + "px"; U.m.style.textAlign = "center";
          if (P.variant === "breathe") {
            const ph = Math.sin((2 * Math.PI * (ctx.t - ctx.t0)) / P.period - i * 0.35);
            U.u.style.fontWeight = Math.round(lerp(P.w0, w1, (ph + 1) / 2));
            return;
          }
          const e = ease(P.ease, unitP(ctx, P, i), P);
          U.u.style.fontWeight = Math.round(lerp(P.w0, w1, e));
          U.u.style.opacity = e;
        });
      },
    },

    // simple whole-layer moves kept from the first player version
    rise: {
      label: "Rise (slide up + fade)", group: "Simple moves", split: "none",
      params: [DUR(0.35), EASE("outCubic"), { k: "distance", label: "Distance (px)", type: "number", step: 5, def: 90 }, DELAY],
      length: (ctx, P) => P.delay + P.duration,
      render(ctx, P, out) { const p = (ctx.t - ctx.t0 - P.delay) / P.duration, e = ease(P.ease, p, P); out.dy = P.distance * (1 - e); out.op = clamp(p * 3); },
    },
    push: {
      label: "Push in", group: "Simple moves", split: "none",
      params: [{ k: "from", label: "From", type: "select", options: ["left", "right", "top", "bottom"], def: "left" },
        DUR(0.35), EASE("outCubic"), { k: "distance", label: "Distance (px)", type: "number", step: 10, def: 260 }, DELAY],
      length: (ctx, P) => P.delay + P.duration,
      render(ctx, P, out) {
        const p = (ctx.t - ctx.t0 - P.delay) / P.duration, d = P.distance * (1 - ease(P.ease, p, P));
        const v = { left: [-d, 0], right: [d, 0], top: [0, -d], bottom: [0, d] }[P.from] || [-d, 0];
        out.dx = v[0]; out.dy = v[1]; out.op = clamp(p * 3);
      },
    },
    bounce: {
      label: "Bounce (drop in)", group: "Simple moves", split: "none",
      params: [DUR(0.6), { k: "height", label: "Drop height (px)", type: "number", step: 10, def: 280 }, DELAY],
      length: (ctx, P) => P.delay + P.duration,
      render(ctx, P, out) { const p = (ctx.t - ctx.t0 - P.delay) / P.duration; out.dy = -(1 - ease("outBounce", p)) * P.height; out.op = clamp(p * 5); },
    },
  };

  // names from older saves / notes -> preset id + params
  const LEGACY = {
    reveal: ["wipeSweep", { sweep: "off", feather: 1, duration: 0.4, ease: "outCubic" }],
    "reveal-up": ["maskSlideUp", { split: "lines", duration: 0.45 }],
    pop: ["springPop", { split: "none" }],
    blur: ["softBlurIn", { split: "none", blur0: 20 }],
    tracking: ["trackingIn", { duration: 0.6 }],
    "push-right": ["push", { from: "right" }],
  };
  const ALIASES = {};
  for (const [id, pr] of Object.entries(PRESETS)) {
    ALIASES[id.toLowerCase()] = id;
    (pr.aliases || []).forEach((a) => (ALIASES[a.toLowerCase()] = id));
  }

  function normalize(L) {
    const A = (L.animation = L.animation || {});
    if (LEGACY[A.in]) { const [id, p] = LEGACY[A.in]; A.in = id; A.params = { ...p, ...(A.params || {}) }; }
    if (!PRESETS[A.in]) A.in = ALIASES[String(A.in || "").toLowerCase()] || "fade";
    A.params = A.params || {};
    if (typeof A.out !== "object" || !A.out) A.out = { preset: "none", duration: 0.2 };
    return L;
  }

  function paramsOf(L) {
    const A = L.animation, pr = PRESETS[A.in], P = {};
    pr.params.forEach((d) => (P[d.k] = d.def));
    const split = A.params.split ?? pr.params.find((d) => d.k === "split")?.def ?? pr.split;
    Object.assign(P, pr.splitDefaults?.[split] || {});
    if (A.in_duration_s != null && "duration" in P) P.duration = A.in_duration_s; // older saves only had in_duration_s
    for (const [k, v] of Object.entries(A.params)) if (v !== undefined && v !== null && v !== "") P[k] = v;
    P.split = split; P.delay = P.delay || 0; P.stagger = P.stagger ?? 0;
    return P;
  }

  // ---------- splitting ----------
  // el = { box, txt, sheen }  (sheen is created on demand)
  function split(el, text, mode, fontKey = "") {
    const key = mode + "|" + fontKey + "|" + text; // font in the key so measured widths refresh
    if (el._key === key && el._units?.[0]?.m.isConnected !== false && el.txt.dataset.split === key) return;
    const txt = el.txt; txt.textContent = ""; txt.dataset.split = key;
    const units = [], gaps = [];
    let at = 0; // UTF-16 offset of the next unit in the plain string (for kerning measurement)
    const add = (s, space) => {
      const m = document.createElement("span"), u = document.createElement("span");
      m.className = "fx-m"; u.className = "fx-u"; m.setAttribute("aria-hidden", "true");
      u.textContent = s; m.appendChild(u); txt.appendChild(m);
      units.push({ m, u, ch: s, space: !!space, w: null, at, kern: 0 });
      at += s.length;
    };
    if (mode === "chars") [...text].forEach((c) => add(c, c === " "));
    else if (mode === "words") {
      text.split(/(\s+)/).forEach((tok) => {
        if (!tok) return;
        if (/^\s+$/.test(tok)) { const n = document.createTextNode(tok); txt.appendChild(n); gaps.push({ node: n, text: tok, after: units.length - 1 }); at += tok.length; }
        else add(tok);
      });
    } else if (mode === "lines") text.split("\n").forEach((ln, i) => { if (i) { txt.appendChild(document.createTextNode("\n")); at += 1; } add(ln); });
    else add(text);
    txt.setAttribute("aria-label", text);
    el._key = key; el._units = units; el._gaps = gaps;
    if (units.length > 1 && !text.includes("\n")) keepKerning(el, text, units);
  }

  // Separate letter boxes lose the font's kerning (e.g. "w." tucks the period in), so the text would
  // jump when it turns back into plain text at the end. Measure where each unit starts in the plain
  // string and nudge the boxes there, plus the end, so split and plain layouts match exactly.
  let probe = null;
  function keepKerning(el, text, units) {
    if (!el.txt.isConnected) return;
    if (!probe) { probe = document.createElement("div"); probe.setAttribute("aria-hidden", "true");
      probe.style.cssText = "position:absolute;left:-100000px;top:0;white-space:pre;visibility:hidden;line-height:1;"; document.body.appendChild(probe); }
    // measure on an untransformed copy so rotation / player zoom can't distort the numbers (sub-pixel exact)
    const cs = getComputedStyle(el.txt);
    for (const k of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontVariationSettings", "fontFeatureSettings", "fontKerning", "fontSynthesis", "letterSpacing", "wordSpacing", "textTransform"]) probe.style[k] = cs[k];
    probe.textContent = text;
    const node = probe.firstChild, r = document.createRange(), base = probe.getBoundingClientRect().left;
    const want = units.map((U) => { r.setStart(node, U.at); r.setEnd(node, U.at + 1); return r.getBoundingClientRect().left - base; });
    const wantEnd = probe.getBoundingClientRect().width;
    probe.textContent = "";
    const copy = el.txt.cloneNode(true); copy.removeAttribute("style"); copy.style.display = "inline-block";
    copy.querySelectorAll(".fx-m, .fx-u").forEach((n) => n.removeAttribute("style"));
    probe.appendChild(copy);
    const b0 = copy.getBoundingClientRect().left, us = copy.querySelectorAll(".fx-u");
    let shift = 0;
    units.forEach((U, i) => { const have = us[i].getBoundingClientRect().left - b0; U.kern = want[i] - have - shift; shift += U.kern; });
    const lastR = us[us.length - 1].getBoundingClientRect();
    units[units.length - 1].kernEnd = wantEnd - (lastR.right - b0 + shift);
    probe.textContent = "";
  }
  function kernStyle(U) {
    let css = "";
    if (U.kern) css += `margin-left:calc(-0.35em + ${U.kern}px);`;
    if (U.kernEnd) css += `margin-right:calc(-0.35em + ${U.kernEnd}px);`;
    return css;
  }
  function plain(el, text) {
    if (el._key === "plain|" + text && el.txt.textContent === text && !el.txt.querySelector(".fx-m")) return;
    el.txt.textContent = text; el.txt.dataset.split = ""; el._key = "plain|" + text; el._units = []; el._gaps = [];
  }
  function ensureSheen(el) {
    if (el.sheen) return el.sheen;
    const s = document.createElement("span"); s.className = "fx-sheen"; s.setAttribute("aria-hidden", "true");
    el.box.insertBefore(s, el.txt.nextSibling); el.sheen = s; return s;
  }

  // ---------- main entry ----------
  function render(L, el, t, opts = {}) {
    normalize(L);
    const fps = opts.fps || 24, out = { op: 1, dx: 0, dy: 0, sx: 1, sy: 1, flash: false, shake: null };
    const txt = el.txt, sheen = ensureSheen(el);
    txt.style.cssText = "display:inline-block"; sheen.style.display = "none";
    if (sheen.textContent !== L.text) sheen.textContent = L.text;
    if (opts.static) { plain(el, L.text); return out; }

    const t0 = L.start_s, t1 = L.end_s, A = L.animation;
    const outPre = A.out?.preset || "none", outDur = Math.max(0.01, A.out?.duration || 0.2);
    let id = A.in, P = paramsOf(L), tv = t, exitQ = null, fadeOut = 1;
    if (outPre !== "none" && t >= t1 - outDur) {
      const q = clamp((t - (t1 - outDur)) / outDur);
      if (outPre === "fade") fadeOut = 1 - EASES.outCubic(q);
      else {
        if (outPre !== "reverse" && PRESETS[outPre] && outPre !== id) { id = outPre; P = paramsOf({ ...L, animation: { in: id, params: {}, out: A.out } }); }
        if (PRESETS[id].exit && outPre === "reverse") exitQ = q;
        else tv = null; // computed below once the preset's length is known
        if (tv === null) {
          const tmp = { t0, t1, t, L, fps, units: [], rank: [] };
          prepareCtx(tmp, el, L, PRESETS[id], P, true);
          let len = PRESETS[id].length(tmp, P); if (!isFinite(len)) len = outDur;
          tv = t0 + len * (1 - q);
        }
      }
    }

    const pr = PRESETS[id];
    const ctx = { t0, t1, t: tv, L, fps, txt, sheen, units: [], gaps: [], rank: [] };
    prepareCtx(ctx, el, L, pr, P, false);
    const len = pr.length(ctx, P);
    const live = pr.live ? pr.live(P) : false;
    const settled = exitQ === null && !live && tv >= t0 + len;
    if (settled || id === "none") { plain(el, L.text); out.op *= fadeOut; return out; }
    if (exitQ !== null) pr.exit(ctx, P, exitQ); else pr.render(ctx, P, out);
    out.op *= fadeOut;
    return out;
  }
  function prepareCtx(ctx, el, L, pr, P, measureOnly) {
    const mode = pr.split === "none" && !pr.params.some((d) => d.k === "split") ? "none" : P.split || pr.split;
    if (measureOnly) { ctx.units = [...(mode === "chars" ? [...L.text] : mode === "words" ? L.text.split(/\s+/).filter(Boolean) : [L.text])]; ctx.rank = order(ctx.units.length, P.order, 5); return; }
    const F = L.font; split(el, L.text, mode, [F.family, F.size_px, F.weight, F.style, L.letter_spacing_px || 0].join(","));
    ctx.units = el._units; ctx.gaps = el._gaps;
    ctx.units.forEach((U) => { U.m.style.cssText = kernStyle(U); U.u.style.cssText = ""; U.m.className = "fx-m"; if (U.u.textContent !== U.ch) U.u.textContent = U.ch; });
    ctx.gaps.forEach((g) => { if (g.node.textContent !== g.text) g.node.textContent = g.text; });
    ctx.rank = order(ctx.units.length, P.order, 5);
  }

  const CSS = `
  .fx-m { display:inline-block; vertical-align:top; position:relative; padding:0.14em 0.35em 0.22em; margin:-0.14em -0.35em -0.22em; }
  .fx-u { display:inline-block; white-space:pre; }
  .fx-m.cur::after, .fx-m.cur0::before { content: attr(data-cur); position:absolute; top:0.14em; font-style:normal; }
  .fx-m.cur::after { left:calc(100% - 0.35em); } .fx-m.cur0::before { right:calc(100% - 0.35em); }
  .fx-sheen { position:absolute; left:0; top:0; white-space:pre; pointer-events:none; display:none; color:transparent;
    -webkit-text-stroke:0; text-shadow:none; -webkit-background-clip:text; background-clip:text; mix-blend-mode:screen; }`;
  if (typeof document !== "undefined") { const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); }

  window.TextFX = { PRESETS, EASES, EASE_NAMES, ALIASES, LEGACY, BEAT, normalize, paramsOf, render, plain };
})();
