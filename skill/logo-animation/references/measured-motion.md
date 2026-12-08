# Measured motion: three AE logo-reveal templates (studied 2026-12-07)

Source: three After Effects logo-reveal templates and three Canva logo animations, studied frame by frame (their files are not included; only the measured motion is).
Method: 30 fps frame dumps of the 3 preview MP4s, pixel bounding-box and energy measured every 0.1 s, key moments checked frame by frame, plus effects and expressions read straight out of the `.aep` binaries (AE was not running, so keyframe values were not exported).

## Contents
1. Shared grammar (all three)
2. TRACE: "Logo Animation" (preview (2))
3. PRISM: "Logo Reveal" (preview (1))
4. ASSEMBLE: "Logo Reveal 2" (preview without number)
5. How the AE projects are built (and the code equivalent)
6. POP: Canva samples (added 2026-12-07)
7. Mixing the two families

## 1. Shared grammar
| Beat | Time | Rule |
|---|---|---|
| Pre-roll | 0–0.3 s | empty frame (bg + vignette only). |
| Build | 0.3 → ~2.0 s | the logo is never shown whole until the build ends. Something partial moves: strokes, pieces, ribbons. |
| Hit | 2.0–2.5 s | one transformation into the real colours (fill draw / colour flip / glass→solid). |
| Tagline | hit + 0.1–0.3 s | arrives just after the hit, never before it. It blurs in (8–10 px → 0) and never slides far (≤16 px). |
| Hold | ~2–3.5 s | the logo keeps shrinking slowly (≈7.5 % over 2 s, decelerating). It never freezes dead. |
| Size | settled | logo height ≈ 0.20 × frame H, centred; with a tagline the logo sits at 0.47 H and the text 0.035 H below it, cap height ≈ 0.034 H, bold geometric sans (Montserrat 700). |
| Length | total | 4.7 s (trace), 5.5–6.5 s (prism), 6 s (assemble). |

## 2. TRACE (dark): comet strokes, then a path-following hot fill
- Black bg (#000). Two short white strokes per contour, half a loop apart (phase 0 / 0.5), round caps, about 2 px, soft glow, plus a light streak to the up-right (Radial Fast Blur in AE).
- Comet length grows 2 % → 16 % of the outline in the first 0.5 s, holds, then shrinks to about 6 % just before the fill.
- Travel: about 1.15 laps between 0.1 s and 2.4 s on a sine in/out.
- Intro scale 0.86 → 1 (expo out, 0.7 s).
- **Fill 2.40 → 2.87 s (0.47 s):** the fill draws along the path (it does not wipe straight across): a white-hot layer leads, and the brand gradient follows 0.1–0.12 s behind with a soft edge, so for a moment a white band rides the front. AE: Linear Wipe + CC Light Sweep.
- Comets fade out over 0.35 s as the fill starts. Hold creep 0.219 H → 0.202 H over about 2 s. Hard cut at 4.65 s.

## 3. PRISM (dark): fly-in pieces, chrome hold, hue-wheel colour flip
- Bg #0e1011 with a dim teal halo behind the logo, and one soft light beam to the up-right.
- 0.3 → 0.8 s: pieces fly in from about 2.4× scale, rotated 30–70°, offset 0.35–0.6 H outward, on an expo out. Their edges carry an RGB split (red/blue rims offset along the flight direction, about 16 px early, 2 px at rest) and heavy bloom.
- 0.8 → 1.7 s: "chrome" hold: dark body with a bright white rim and glow, logo about 2.1× its final size, creeping down 7 %.
- 1.7 → 2.35 s: it scales down to the final size (cubic in/out).
- **Colour flip 1.93 → 2.4 s:** a soft left→right colour wipe (0.18 s), then the hue rolls through the wheel (blue → cyan → green → yellow → orange → final, i.e. hue-rotate 240° → 0°) with saturation and brightness 1.7 → 1. The chrome fades out under it, and the RGB split pulses about 8 px at the flip.
- Tagline from 2.0 s: blur 9 → 0, orange/blue chroma ghosts 7 px → 0, 0.32 s.
- AE: Shine (light rays), CC Glass, CC Radial Fast Blur, Glow, Shift Channels (RGB split), Turbulent Displace. 16:9 and 9:16 render comps.

## 4. ASSEMBLE (light): extruded ribbons, low camera, glass, solid
- Bg: off-white radial (#fff top-left → #dfe3e7), very subtle.
- The logo **outline** (not the fill) is cut into about 10 segments ("Number of segments" control). Each segment is a thick ribbon (stroke ≈ 5 % of logo size) extruded by stacked copies, with the sides darker.
- 0.3 → 1.3 s: segments fly in one by one (≈0.055 s apart, 0.95 s each, expo out) from 0.7–1.3 frame widths away, spinning 50–150° on Z, with thin coloured speed lines trailing. Camera starts low: rotateX 58°, rotateZ −24°, 2.6× scale. Long soft cast shadows run down-left from a top-right key light.
- 0.55 → 2.0 s: the camera rotates to frontal (cubic in/out). The scale collapses 2.6 → 1.08 mostly between 1.5 and 2.0 s, then settles 1.08 → 1 by about 3.3 s.
- 1.42 s glass: tinted fill at 35 % plus a white edge. 1.92 s solid: opaque fill, ribbons fade, and a small soft drop shadow stays.
- Tagline per letter from 1.72 s: 0.085 s stagger, 0.4 s each, blur 10 → 0, x +16 → 0, scaleX 1.3 → 1.
- 2.4 → 2.95 s: one sheen sweep across the logo. Copyright line fades in at 3.3 s (optional). Hold to 6 s.
- AE: CC Glass, Camera Lens Blur (depth of field), Venetian Blinds, 4-Color Gradient (bg), CC Light Sweep, Drop Shadow.

## 5. How the AE projects are built → code
| AE technique (from the .aep) | Code equivalent in logo-motion.js |
|---|---|
| Extrude: N copies of the logo layer, expression `[1920,1080,(index-2)*Extrude]` stacks them in Z | `assemble`: 7 SVG layers per ribbon, `translateZ(-l*dz)`, lower layers darkened with `brightness()` |
| "Number of segments" slider cuts the outline stroke into pieces | `pathLength=1` + `stroke-dasharray: 0 a (b-a) 2` per segment |
| Trim Paths comets | `stroke-dasharray: len (1-len)` + animated `dashoffset` |
| Linear Wipe / CC Light Sweep fill | mask = thick outline stroke drawn along the path (`revealWidth`), blurred edge |
| Shift Channels / RGB split | red and blue rim copies, `mix-blend-mode: screen`, offset along flight direction |
| Glow / Shine | SVG feGaussianBlur merge (bloom), axis-rotated blur for streaks |
| Text animator "Blur & Fade In" (per character, Completion / Animator Width) | per-letter spans with staggered blur/opacity/x |
| Controls layer (colours, text, scale, glow, seed) | recipe options: `bg`, `tagline`, `tagColor`, `size`, `seed`, `timing` overrides |
| Render (4K) and Render (Portrait) comps | `--size 3840x2160` or `--size 1080x1920` |

## 6. POP (Canva samples: 3 clips, 800×800, 30 fps, 5–6 s)
Film studio (red, film-reel C + wordmark), photographer (black, line camera + wordmark), fast-food badge (red, flames + ribbon text). Flat 2D, no 3D, no glow.
| Beat | Time | Measured |
|---|---|---|
| Icon in | 0.07 → 0.40 s | blur ≈14 px → 0, opacity 0 → 1, scale 0.86 → 1, rises from +12 % of logo height; cubic out. Multi-part badges: top part first (flames), the rest about 0.2 s later. Line icons go from grey to white as the opacity rises. |
| Accent action | 0.33 → 0.67 s | camera: the lens fills white, then a hexagonal iris opens (closes then reopens, about 0.34 s). |
| Wordmark | from 0.47 s | letters drop in **one every 2 frames (0.067 s)** from about 0.45 of cap height above, expo out about 0.2 s, with no overshoot. A round end letter (film reel "O") **rolls in** from the right, rotating and blurred, 0.47 → 0.8 s. |
| Line 2 | from 0.73–0.8 s | same letter drop at the same stagger, OR (photographer) the whole line rises up through a mask in about 0.1 s. |
| Done | ≈1.7 s | build complete. |
| Hold | to 5–6 s | **static** (no push-out, unlike AE). Life comes from small loops: iris blink every **1.95 s** (0.34 s, at 2.27 / 4.2 s); a lens glint arc orbits the lens about 250° in 0.6 s right after each blink; the background ripple (soft concentric rings at about 4 % contrast, slowly expanding) plus a bottom vignette; the food badge is fully static. |
Code: `pop` recipe. Letters are auto-detected in any SVG (small shapes in a row of ≥3 that aren't inside another shape); the rest is the icon. Loops: `blink`, `glint` (on the largest round icon part, e.g. a lens), `pulse` (icon breathes 3.5 % on the loop beat). Options: `ripple`, `tagStyle: 'pop' | 'rise'`, `roll`, `accent` (shape index).

## 7. Mixing the two families
- AE family = cinematic build (2–2.5 s), one colour "hit", push-out hold. Canva family = fast flat build (1.7 s), static hold, ambient loops.
- Safe mixes: any AE build + Canva letter-drop tagline (`tagStyle:'pop'`, available in every recipe); a Canva build + a single sheen or glint loop; `pop` + `ripple` for social squares.
- Don't mix: chrome/bloom (prism) with the flat ripple background, or the AE push-out with Canva loops (two kinds of motion fighting in the hold).
- Length by use: social loop/square post → pop (5 s); YouTube intro/outro → trace/prism (4.7–5.5 s); client end card → assemble or pop.

## 8. Showcase mixes (first built for a real brand logo; generic)
Not measured from a template: composed from the grammars above. Size 0.56 H (the lockup includes its wordmark), centred.
- **coin** (assemble lighting + 3D): icon shapes stacked 18 layers deep (thickness 0.09 × width, sides darkened), flies from (+0.5 W, −0.32 H, −2.2 H depth), position cubicOut, spin 1080° quadOut + 28° tilt, 0.25 → 2.0 s, damped wobble on landing. Floor shadow grows with approach. Letters flip up (rotateX −95 → 0, origin baseline) from 1.95 s, 0.045 s stagger. Creep 4 % in hold, sheen at 3.0 s.
- **ink** (trace path-fill + Canva rise; v2 after a review round): hairline 0.3 → 1.25 s sineInOut, flood starts 0.08 s BEFORE the ring closes (no dead frames on an empty outline), cubicOut 0.5 s; inner marks = one counter-clockwise clock wipe around the main centre (sineInOut 0.8 s), starting at the edge of the mark's widest opening (`writeFrom`/`writeDir` to override), from flood + 45 %. Never reveal a mark by tracing its outline when the outline zig-zags (jittery, leaves soft unfinished edges). Gotcha: `vector-effect:non-scaling-stroke` breaks `pathLength` dash timing (the ring closed 0.45 s early); scale the stroke width instead. Letters rise from 2.2 s, letters rise through a baseline clip from 2.05 s (0.04 s stagger), drop shadow after flood, push-in 1.06 → 1 over the whole piece.
- **vortex** (particles + trace comets + prism flash/RGB split + Canva glint): particles sampled from a raster of the logo, spiral (angle offset 2.2–4.2 rad, radius 0.35–1.05 × 0.55 W), delays 0–0.45 s, 1.65 s cubicInOut flight, glow while flying. Two orange comets accelerate round the main shape. Hit 2.05 s: flash, RGB split 14 px, punch +5 %, particles fade 0.3 s, rim glow. Glint 3.1 s, ambient dust. Gotcha: a masked rect with its own `transform` rotates the mask too; put the mask on a parent `<g>`.

## 9. Frame-pass study (2026-12-08): what makes a reveal read as smooth

Source: a folder of exported frames (4,762 PNGs, 1920×1080, one 30 fps montage of the reference previews; the AE sections were rendered at 25 fps and conformed, so every 6th frame repeats). To run the same study on any animation you like: `python3 animator/study/study_frames.py <video or frames folder> <out_dir>` (cuts, contact sheets, and the easing fit of each reveal).

Sections: Canva flat intro 0–117 · white glass light-sweep 118–1173 · frosted variant 1174–2670 · dark chrome glow 2671–3303 · black stroke-draw → colour fill (= TRACE) 3304–3723 · white 3D ribbons (= ASSEMBLE) 3724–4440 · flat social/fire 4441–4761.

Measured progress curves (normalised area revealed per frame, best easing fit by RMS):

| Move | Duration | Best fit | Meaning in code |
|---|---|---|---|
| TRACE brush fill along a path | 0.37–0.40 s | **linear** (rms 0.03) | The pen moves at constant speed. Big eases on a path look mechanical. Use `ease.pen` (linear core, 18% soft ends). |
| TRACE colour behind the white-hot head | 0.33–0.40 s | sineInOut / linear | Colour trails the hot head by about 2 frames (0.05–0.07 s). |
| Glass outline build (white light-sweep) | 1.77 s | linear with a slow first 10% | Long, steady and unhurried, which is what reads as elegant. |
| Colour wipe over the glass logo | 0.77 s | cubicOut | Fast start, long settle, soft edge (never a hard line). |

The five smoothness rules (all now in `ink` v3, and they apply to any recipe):
1. **Constant pen speed.** A stroke along a path uses `ease.pen`, not sineInOut or expo.
2. **Lead edge plus trailing colour.** A bright head (white on dark marks; pale `#B4D3E4` on white marks) with the true colour 0.05 s behind.
3. **Feathered reveals.** Mask edges are blurred about 3% of the shape size; wipes get about 1.8%.
4. **Overlap stages.** The next move starts 0.1–0.15 s before the last one ends, so there are no dead frames.
5. **Motion blur.** The templates are rendered with it. Use `--shutter 4 (the default in server.py)`: 4 sub-frames over a 180° trailing shutter, averaged with ffmpeg `tmix`. That is about 4× the render work, but a 5.5 s ink render still took about 45 s.

**Ink v3** (default; `v2:true` restores v2):
- Draw 1.05 s at pen speed, with a soft blue glowing tip (`tip`, 6% of the path long) that fades as the ring closes.
- Flood starts 0.12 s before the close, cubicOut over 0.6 s, through a feathered mask.
- Inner-mark write: lead pass plus colour pass, `lag` 0.05 s, `ease.pen` over 0.9 s.
- Letters: quartOut over 0.75 s, opacity ramp, stagger 0.045.
- Options: `tip`, `lead`, `leadOnLight`, `leadColor`, `timing.lag`.
