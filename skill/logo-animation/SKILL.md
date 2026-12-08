---
name: logo-animation
description: Animate any logo in code (no After Effects) in 7 styles, then review it with frame-accurate notes and revise it. Styles are ink (elegant pen draw, colour flood, letters rise), coin (3D coin spins in), vortex (particles spiral in, the wow one), trace (glowing comets, white-hot fill), prism (RGB split, chrome, colour wipe), assemble (3D ribbons, glass, solid) and pop (flat, fast, social). Takes SVG, PNG or JPG; renders MP4 in 16:9, 9:16, square or 4K with motion blur. Use when the user asks to animate a logo, make a logo reveal, logo sting, intro or outro, animated end card, logo options, "check my notes" on a logo animation, "make it smoother / slower / faster", or to study a reference animation they like and copy its timing.
---

# Logo animation

Installed at: `{{INSTALL_DIR}}`. Run every command from there (Windows: `py -3` instead of `python3`).
The page for people who'd rather click: `http://127.0.0.1:8765/app/animate.html` (drop a logo, pick a style, it opens in the review player).

## Commands

| Need | Command |
|---|---|
| Check the tools are installed | `python3 server.py doctor` |
| List styles | `python3 server.py styles` |
| Animate a logo into a review project | `python3 server.py animate "<logo>" --style ink --tag "tagline" --open` |
| Options | `--size 16x9 \| 9x16 \| 1x1 \| 4k` · `--bg "#101820"` · `--opts '<json>'` · `--shutter 1` (fast draft, no motion blur) · `--title "Name"` |
| Re-render after notes (new version, keeps the old one) | `python3 server.py revise <project> --opts '<json changes>' --open` (also `--style`, `--tag`, `--bg`, `--size`) |
| Read notes | `python3 server.py notes <project> --open` |
| Open the player | `python3 server.py open [project]` (starts it if needed: **run in the background**) |
| Study a reference animation | `python3 animator/study/study_frames.py <video or frames folder> <out_dir>` |

A render takes about 30–60 s for 6 s at 1080p with motion blur. Each project folder (`projects/<name>/`) holds `video.mp4`, `logo.svg`, `animation.json` (style + options + version + parent) and `notes.json`.

## Workflow

1. **Get the logo.** Best is an SVG with outlined text and separate shapes (icon, inner mark, each letter). A PNG/JPG is traced automatically (`animator/vectorize.py`: flat colours, one path per blob, holes under inner marks filled). Tell the user a trace is close, not their master file. AI/EPS/PDF: ask them to export SVG.
2. **Pick a style.** If they don't say, suggest two that fit and render drafts with `--shutter 1`, or ask. Fit: `ink` for elegant/premium brands; `coin` for bold round icons; `vortex` for a wow intro on dark; `trace` for line or geometric marks; `prism` for cinematic dark intros; `assemble` for friendly corporate; `pop` for social posts and simple lockups.
3. **Render** with `animate ... --open`. Look at stills before calling it done: `ffmpeg -v error -ss 1.5 -i projects/<p>/video.mp4 -frames:v 1 /tmp/s.png` at the build, the colour moment and the settle, and read the PNGs.
4. **Notes loop.** When the user says "check my notes": read them, map each note to an option change (table below), `revise` into a new version, reply to each note in `notes.json` (`reply` + `resolved: true`, back it up first, never delete notes) and tell them to reload the player. Notes you can't fix with options: say what would fix it.
5. **Report** what you checked (stills) and what you didn't (real-time playback feel, audio).

## Notes → options

Timing keys live in `opts.timing`. The ones that matter most:

| Note | Change |
|---|---|
| "too slow / too fast" overall | scale the style's timing keys, e.g. ink `{"timing":{"drawDur":0.8,"floodDur":0.45,"writeDur":0.7,"letters":1.8,"end":4.5}}` |
| "dead frames / it sits there" | start the next stage earlier (ink: `timing.flood`, `timing.write`, `timing.letters`; coin: `timing.letters`, `timing.land`) |
| "letters come in too late / too early" | ink and coin `timing.letters`; `timing.stagger` for the gap between letters |
| "tagline too early / late" | `timing.tag` (coin, ink, vortex) |
| "tagline should pop in" | `"tagStyle":"pop"` |
| "smoother" | keep `--shutter 4`; ink is already v3 (constant pen speed, feathered edges); raise `timing.lag` slightly for a softer lead edge |
| "different background" | `--bg "#hex"` (or a CSS gradient string) |
| "logo too big / small" | `"size"` in opts: showcase styles (ink, coin, vortex) default 0.56 of frame height (0.5 with a tagline); others 0.2 |
| "line colour" (ink) | `"line":"#hex"` (defaults to the main shape's colour), `"tip"` for the pen glow |
| particles (vortex) | `"count"` (default 3200), `"accent":"#hex"` for the flash |
| pieces layout (prism, assemble) | `"seed"`: any number gives a new layout |

All defaults and every timing key per style: `animator/logo-motion.js` (search the style's function, e.g. `function ink(`). The measured rules behind them: [references/measured-motion.md](references/measured-motion.md). Read it before inventing new motion.

## Copy a style the user likes

They give a video of an animation they like: run `study_frames.py` on it, read `report.md` and the sheets, then map it onto the closest style and timing (build length → the style's main duration keys; linear fit → keep the pen ease; cubicOut wipe → flood or colour stage). Use the motion only. Never copy someone else's logo, music or artwork.

## Gotchas

- `<text>` in an SVG is ignored: outline the type first. A raster `<image>` inside an SVG won't animate.
- Letters are found automatically (small shapes in a row of 3 or more). A whole word saved as one compound path moves as one piece.
- A dark logo on a dark style (trace, prism, vortex) needs a lighter `--bg` or a light-stage style. Vortex reverses dark letters to light on its own.
- Very thin line logos look best in `trace` or `ink`.
- Render needs Node 22+, Google Chrome (or Chromium/Edge; or set `CHROME=`), ffmpeg. Tracing PNG/JPG needs potrace + numpy + Pillow.

## Rules

- Everything stays on the user's computer. Don't upload their logo anywhere.
- Never delete projects or notes. `revise` always makes a new version.
- Don't claim playback is smooth or audio is synced without the user watching it.
