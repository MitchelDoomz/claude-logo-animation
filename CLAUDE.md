# Claude Logo Animation: notes for Claude Code

- Asked to **install** this repo? Follow `INSTALL.md` (setup questions first, then the steps in order).
- Animating logos and the notes loop: everything is in `skill/logo-animation/SKILL.md`. Inside this folder, treat `{{INSTALL_DIR}}` as this repo's folder.
- Review player details (text layers, presets, notes JSON): see https://github.com/MitchelDoomz/chreviewplayer `skill/SKILL.md`; the same files and commands work here.
- Code map: `server.py` (local server + CLI, Python standard library), `app/animate.html` (animate page), `app/index.html` (player), `animator/logo-motion.js` (the 7 styles, pure functions of time), `animator/animate.mjs` + `animator/render.mjs` (HTML page → headless Chrome → ffmpeg), `animator/vectorize.py` (PNG/JPG → layered SVG), `animator/study/study_frames.py` (measure a reference animation), `projects/` (user data: never delete it).
- Original work only: take motion from references, never their logos, music or artwork.
