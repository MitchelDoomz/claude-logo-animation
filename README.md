# Claude Logo Animation

Animate your logo in 7 styles without opening After Effects. Drop in an SVG, PNG or JPG, pick a style, and about a minute later you have an MP4. Then leave frame-accurate notes on it in the built-in review player, and Claude turns those notes into the next version.

![One frame from each style, on the sample logo](docs/styles.png)

The motion comes from a frame-by-frame study of three After Effects logo templates and three Canva logo animations. Claude measured when each piece moves, how fast and on which easing curve, then rewrote all of it as code. Those measurements are in [`skill/logo-animation/references/measured-motion.md`](skill/logo-animation/references/measured-motion.md). No template files, sample logos or music are included, only the motion rules.

| Style | Looks like | Good for |
|---|---|---|
| **ink** | A thin pen line draws your icon, colour floods in, inner marks write themselves, letters rise. | Elegant, premium brands |
| **coin** | Your icon turns into a thick 3D coin, spins in, lands with a wobble. Letters flip up. | Bold round icons |
| **vortex** | Thousands of particles spiral in like a galaxy, then flash into your logo. | Wow intros |
| **trace** | Glowing comets chase the outline, then a white-hot fill draws along it. | Line and geometric marks, tech |
| **prism** | Pieces fly in with an RGB split, hold as chrome, then a colour wipe lands on your colours. | Cinematic dark intros |
| **assemble** | 3D ribbons fly in under a low camera and lock together, then turn to glass and then solid. | Friendly, corporate |
| **pop** | Flat and fast: the icon pops in, letters drop in one by one. | Social posts |

Every style renders at 16:9, 9:16, square or 4K, with motion blur, and an optional tagline.

## Install with Claude Code (easiest)

Paste this into Claude Code:

```
Install https://github.com/MitchelDoomz/claude-logo-animation
```

Claude reads [`INSTALL.md`](INSTALL.md), asks you a few quick questions, checks you have the free tools it needs (it can install them for you), adds a `logo-animation` skill and opens the animator. After that you can say *"animate my logo at ~/Desktop/logo.svg in the ink style"* or *"check my notes on the logo animation"* in any Claude Code chat. More prompts are in [`PROMPTS.md`](PROMPTS.md).

## Install by hand

You need these, all free:

- **Python 3** ([python.org](https://www.python.org/downloads/)). On Windows, tick "Add python.exe to PATH".
- **Node.js 22 or newer** ([nodejs.org](https://nodejs.org), pick LTS).
- **Google Chrome** (Chromium or Edge works too). It renders the frames, invisibly.
- **ffmpeg**. Mac: `brew install ffmpeg`. Windows: `winget install ffmpeg`. Linux: `sudo apt install ffmpeg`.
- Only for PNG/JPG logos: **potrace** (Mac: `brew install potrace`, Windows: `choco install potrace`, Linux: `sudo apt install potrace`) and `python3 -m pip install numpy pillow`.

Then:

1. Download this repo (green **Code** button → **Download ZIP**, unzip it) or `git clone https://github.com/MitchelDoomz/claude-logo-animation.git`.
2. In that folder run `python3 server.py doctor`. It tells you if anything is missing and where to get it.
3. Start it. Mac: double-click `start.command` (the first time, right-click → **Open** → **Open**). Windows: double-click `start.bat`. Or run `python3 server.py`.
4. Your browser opens the review player. Click **✦ Animate a logo**.

![The animate page](docs/animate-page.png)

## How to use it

1. **Drop your logo** on the page, or click **Use the sample logo** to try it first.
2. **Pick a style** and add a tagline if you want one. Choose the format: 16:9 for YouTube and end cards, 9:16 for Reels, TikTok and Shorts, square for posts.
3. Click **Animate it**. When the render is done, the video opens in the review player.
4. **Leave notes.** Pause on a frame, type a note (and click the frame to pin a spot). For example: "the circle sits empty too long here" or "letters should come in sooner".
5. **Let Claude make the next version.** In Claude Code: *"Check my notes on the logo animation and make v2."* It reads every note, changes the timing or colours, renders v2 as a new project (v1 stays), and replies under each note.

The finished MP4 is in `projects/<project name>/video.mp4`.

### Which logo file works best

- **SVG is best.** Export it from Illustrator, Figma, Affinity or Canva (Download → SVG). Turn text into outlines first (Illustrator: Type → Create Outlines). Keep the icon, any inner symbol, and each letter as separate shapes so they can move one by one.
- **PNG or JPG works too.** It gets traced into flat-colour shapes automatically. A clean logo on a plain or transparent background traces best. A trace is close to your logo, but it isn't your original file. Use the real vector when you have it.
- A dark logo on a dark style (trace, prism) disappears. Pick a light style or set a lighter background.

## Command line

From the folder:

| Command | Does |
|---|---|
| `python3 server.py` | start the animator + review player and open it |
| `python3 server.py animate logo.svg --style ink --tag "your tagline" --open` | animate a logo into a new project |
| `... --size 9x16` · `--bg "#101820"` · `--shutter 1` | vertical · background colour · fast draft without motion blur |
| `python3 server.py revise <project> --opts '{"timing":{"letters":1.8}}' --open` | render a new version with changed options |
| `python3 server.py notes <project>` | print the notes on a project |
| `python3 server.py styles` | list the styles |
| `python3 server.py doctor` | check the tools are installed |
| `python3 animator/study/study_frames.py reference.mp4 out/` | study an animation you like: cuts, contact sheets, and the easing curve of each reveal |

Every timing value can be changed with `--opts`. The defaults for each style are at the top of its function in [`animator/logo-motion.js`](animator/logo-motion.js).

## What's inside

```
server.py                 local server + command line (Python standard library)
app/animate.html          the drag-and-drop animate page
app/index.html            the review player (frame-accurate notes, pins, text layers)
animator/logo-motion.js   the 7 styles; every frame is a pure function of time
animator/animate.mjs      logo + style -> self-contained HTML page -> MP4
animator/render.mjs       headless Chrome, frame by frame, into ffmpeg (with motion blur)
animator/vectorize.py     PNG/JPG -> layered SVG (potrace)
animator/study/           study_frames.py: measure any reference animation
skill/logo-animation/     the Claude Code skill + the measured-motion reference
examples/sample-logo.svg  a made-up logo to try it with
projects/                 your projects (stay on your computer, never uploaded)
```

## Good to know

- Everything runs on your computer. The server only listens on `127.0.0.1`, and your logo is never uploaded anywhere.
- A 6 second 1080p render with motion blur takes about 30 to 60 seconds. Use `--shutter 1` for quick drafts.
- Claude checks still frames, but it can't hear music. If you want the colour moment on a beat, that's on you (the hit lands at about 2 seconds in most styles).
- The review player is [CH Review Player](https://github.com/MitchelDoomz/chreviewplayer). Its text layers, presets and shortcuts all work here too.

## License

Code: MIT (see `LICENSE`). Fonts: SIL Open Font License 1.1 (see `fonts/licenses/`). Montserrat is used for taglines.

Made by [Mitchel Dumlao](https://github.com/MitchelDoomz) / Creative Haven.
