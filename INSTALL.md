# Installing Claude Logo Animation with Claude Code

**For Claude.** The user pasted this repo's link and asked you to install it. Follow these steps in order. Speak plainly: the user may not be technical. Don't skip the questions, and don't invent extra steps.

## 1. Ask the setup questions first (one round)

Ask these together (use your question tool if you have one), each with a sensible default:

1. **Where should I install it?** Default: a folder called `claude-logo-animation` in their home folder (`~/claude-logo-animation`; Windows `%USERPROFILE%\claude-logo-animation`).
2. **What name should appear on your review notes?** Default: their first name if you know it, otherwise "Reviewer".
3. **Do you have a logo to animate now?** Options: "Yes, here's the file" (get the path: SVG, PNG or JPG) / "No, show me the sample first".
4. **May I install missing free tools for you** (Node.js, ffmpeg, potrace) with the system package manager? Default: yes, ask before each one.

## 2. Download

```
git clone https://github.com/MitchelDoomz/claude-logo-animation.git "<install folder>"
```

No git? Download and unzip `https://github.com/MitchelDoomz/claude-logo-animation/archive/refs/heads/main.zip` (it unpacks to `claude-logo-animation-main/`; move its contents up one level).
If the folder already has an install, run `git pull` inside it instead. Never delete the user's `projects/` folder.

## 3. Check and install the tools

Run `python3 server.py doctor` in the install folder (Windows: `py -3 server.py doctor`). It checks:

| Tool | Needed for | Install |
|---|---|---|
| Python 3.8+ | everything | python.org (Windows: tick "Add python.exe to PATH") |
| Node.js 22+ | rendering | Mac `brew install node` · Windows `winget install OpenJS.NodeJS.LTS` · or nodejs.org |
| Google Chrome (or Chromium / Edge) | rendering | google.com/chrome · or set the `CHROME` env var to a Chromium-based browser |
| ffmpeg | rendering | Mac `brew install ffmpeg` · Windows `winget install ffmpeg` · Linux `sudo apt install ffmpeg` |
| potrace + numpy + Pillow | PNG/JPG logos only | Mac `brew install potrace` · Windows `choco install potrace` · Linux `sudo apt install potrace`; then `python3 -m pip install numpy pillow` |

Install only what's missing, and only with the user's OK (question 4). No Homebrew on a Mac? Ask before installing it. If something can't be installed, say which feature won't work (for example, without potrace only SVG logos work) and carry on.

## 4. Save their settings

Write `<install folder>/config.json`:

```json
{ "author": "<name from question 2>" }
```

## 5. Install the skill

1. Create `~/.claude/skills/logo-animation/` (Windows: `%USERPROFILE%\.claude\skills\logo-animation\`).
2. Copy everything in `<install folder>/skill/logo-animation/` into it (`SKILL.md` and `references/`).
3. In the copied `SKILL.md`, replace every `{{INSTALL_DIR}}` with the **absolute** install path (e.g. `/Users/sam/claude-logo-animation`). Leave the repo's own copy untouched.

That skill lets the user say "animate my logo", "check my notes on the logo animation" or "make it smoother" in any future Claude Code session.

## 6. First animation

From the install folder:

```
python3 server.py animate "<their logo>" --style ink        # or examples/sample-logo.svg
```

It takes about a minute and prints the new project's name. If they didn't pick a style, use `ink` (it suits most logos). For a PNG/JPG, tell them it was traced into shapes and that the original vector file gives the cleanest result.
Look at a still before showing them: `ffmpeg -v error -ss 4.5 -i projects/<project>/video.mp4 -frames:v 1 <scratch>/check.png`, then read the PNG. If the logo is missing or invisible (dark logo on a dark style), re-run with a lighter `--bg` or another style.

## 7. Start it

Start it **in the background** so it keeps running (a small local web server at `http://127.0.0.1:8765`):

```
python3 server.py open <project name>
```

If you can't run background processes, tell the user to double-click `start.command` (Mac) or `start.bat` (Windows).
Check: `http://127.0.0.1:8765/api/styles` returns JSON, and `python3 server.py list` shows the project.

## 8. Tell the user what they can do now

Keep it short. Show them [`PROMPTS.md`](PROMPTS.md) and say:
- The animator is at http://127.0.0.1:8765/app/animate.html and the review player at http://127.0.0.1:8765.
- Drop a logo on the animate page, or ask Claude: "animate <file> in the coin style".
- Leave notes on any frame, then say "check my notes on <project> and make v2".
- Everything stays on their computer.
