#!/usr/bin/env python3
"""Claude Logo Animation: animate any logo in code, then review it with frame-accurate notes.

Built on CH Review Player (local server + command line).

Runs entirely on your computer (binds to 127.0.0.1, nothing is uploaded anywhere).
Uses only the Python standard library, so there is nothing to install.

    python3 server.py                         # start the player and open it in your browser
    python3 server.py --port 9000 --no-browser
    python3 server.py add ~/Movies/cut.mp4    # add a video as a new project (copies it)
    python3 server.py add big.mov --link      # add without copying (links to the original file)
    python3 server.py list                    # projects + open-note counts
    python3 server.py open <project>          # open a project (starts the player if needed)
    python3 server.py notes <project>         # print a project's notes as text
    python3 server.py animate logo.svg --style ink --tag "your tagline"   # animate a logo (SVG, PNG or JPG)
    python3 server.py revise <project> --opts '{"timing":{"letters":1.8}}' # re-render a new version after notes
    python3 server.py styles                  # list the animation styles
    python3 server.py doctor                  # check Node, Chrome, ffmpeg, potrace

Each project is a folder in projects/:
    projects/<name>/project.json      title, video file name, fps, optional bpm + shot list
    projects/<name>/<video file>      your video
    projects/<name>/text_layers.json  text layers (positions, fonts, animations)
    projects/<name>/notes.json        timestamped review notes
    projects/<name>/backups/          a copy of text_layers.json from every save
    projects/<name>/animation.json    for logo animations: style, options, logo file, version
    projects/<name>/logo.svg          the (traced) logo that was animated
"""
import argparse
import json
import os
import subprocess
import urllib.request
import mimetypes
import re
import shutil
import sys
import uuid
import threading
import time
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent
PROJECTS = ROOT / "projects"
VIDEO_EXT = {".mp4", ".m4v", ".mov", ".webm", ".ogv"}
mimetypes.add_type("video/mp4", ".m4v")
mimetypes.add_type("font/ttf", ".ttf")


CONFIG = ROOT / "config.json"  # written by the Claude install (reviewer name etc.); optional
ANIMATOR = ROOT / "animator"
RASTER_EXT = {".png", ".jpg", ".jpeg", ".webp"}
LOGO_EXT = {".svg"} | RASTER_EXT
SIZES = {"16x9": "1920x1080", "9x16": "1080x1920", "1x1": "1080x1080", "4k": "3840x2160"}
STYLES = [
    {"id": "ink", "name": "Elegant Ink", "stage": "ivory", "secs": 5.5,
     "look": "A thin pen line draws your icon, colour floods in, inner marks write themselves, letters rise. Calm and premium."},
    {"id": "coin", "name": "3D Coin", "stage": "light grey", "secs": 6.0,
     "look": "Your icon becomes a thick 3D coin that spins in, lands with a wobble and a shadow, then the letters flip up."},
    {"id": "vortex", "name": "Particle Vortex", "stage": "deep blue", "secs": 6.0,
     "look": "Your logo breaks into thousands of particles that spiral in like a galaxy, then flash into the real logo. The wow one."},
    {"id": "trace", "name": "Light Trace", "stage": "black", "secs": 4.7,
     "look": "Glowing comets chase the outline, then a white-hot fill draws along it and your colours follow. Precise and techy."},
    {"id": "prism", "name": "Prism Chrome", "stage": "near-black", "secs": 5.5,
     "look": "Pieces fly in with an RGB split and bloom, hold as chrome, then a colour wipe lands on your brand colours. Cinematic."},
    {"id": "assemble", "name": "3D Assemble", "stage": "off-white", "secs": 6.1,
     "look": "3D ribbons fly in under a low camera, lock together, turn to glass, then solid. Friendly and crafted."},
    {"id": "pop", "name": "Quick Pop", "stage": "flat colour", "secs": 5.0,
     "look": "Flat and fast: the icon pops in, letters drop in one by one, a little glint. Great for social posts."},
]
STYLE_IDS = [x["id"] for x in STYLES]
JOBS = {}
JOBS_LOCK = threading.Lock()


def slug(name):
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s[:60] or "project"


def project_dir(name):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,59}", name or ""):
        return None
    d = PROJECTS / name
    return d if d.is_dir() else None


def read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def write_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "/api/" in str(args[0] if args else ""):
            super().log_message(fmt, *args)

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body_json(self):
        length = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(length) or b"null")

    # ---------- GET ----------
    def do_GET(self):
        url = urlparse(self.path)
        if url.path in ("", "/"):
            self.send_response(302)
            self.send_header("Location", "/app/")
            self.end_headers()
            return
        if url.path == "/api/config":
            return self._json(200, read_json(CONFIG, {}))
        if url.path == "/api/styles":
            return self._json(200, {"styles": STYLES, "sizes": list(SIZES), "tools": doctor(quiet=True)})
        m = re.fullmatch(r"/api/jobs/([a-f0-9]{12})", url.path)
        if m:
            with JOBS_LOCK:
                job = dict(JOBS.get(m.group(1)) or {})
            return self._json(200 if job else 404, job or {"error": "no such job"})
        if url.path == "/demo-preview":  # the bundled sample logo, for the animate page
            return self._send_file(ANIMATOR.parent / "examples" / "sample-logo.svg", "image/svg+xml")
        if url.path == "/api/projects":
            out = []
            for d in sorted(PROJECTS.iterdir()) if PROJECTS.exists() else []:
                if d.is_dir() and (d / "project.json").exists():
                    p = read_json(d / "project.json", {})
                    out.append({"name": d.name, "title": p.get("title", d.name), "modified": (d / "project.json").stat().st_mtime})
            return self._json(200, out)
        m = re.fullmatch(r"/api/p/([^/]+)/(project|notes|text_layers)", url.path)
        if m:
            d = project_dir(m.group(1))
            if not d:
                return self._json(404, {"error": "no such project"})
            default = {"notes": [], "text_layers": {"layers": []}, "project": {}}[m.group(2)]
            return self._json(200, read_json(d / f"{m.group(2)}.json", default))
        if url.path.startswith("/projects/") and Path(unquote(url.path)).suffix.lower() in VIDEO_EXT:
            return self._send_video(unquote(url.path))
        return super().do_GET()

    def _send_file(self, file, ctype):
        if not file.is_file():
            return self.send_error(404)
        data = file.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_video(self, path):
        """Serve video with HTTP Range support so the browser can seek without loading the whole file."""
        rel = Path(path.lstrip("/"))
        file = ROOT / rel
        # must sit inside projects/ (it may be a link to a video elsewhere, added with `add --link`)
        if ".." in rel.parts or rel.parts[:1] != ("projects",) or not file.is_file():
            return self.send_error(404)
        size = file.stat().st_size
        start, end = 0, size - 1
        rng = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if rng:
            a, b = rng.groups()
            if a:
                start, end = int(a), (int(b) if b else size - 1)
            elif b:
                start = max(0, size - int(b))
            end = min(end, size - 1)
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(file.name)[0] or "application/octet-stream")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        with open(file, "rb") as fh:
            fh.seek(start)
            left = end - start + 1
            try:
                while left > 0:
                    chunk = fh.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass  # the browser cancels range requests while scrubbing; that's normal

    # ---------- POST ----------
    def do_POST(self):
        url = urlparse(self.path)
        if url.path == "/api/projects/new":
            return self._new_project(parse_qs(url.query))
        if url.path == "/api/animate":
            return self._animate(parse_qs(url.query))
        m = re.fullmatch(r"/api/p/([^/]+)/(project|notes|text_layers)", url.path)
        if not m:
            return self._json(404, {"error": "unknown endpoint"})
        d = project_dir(m.group(1))
        if not d:
            return self._json(404, {"error": "no such project"})
        try:
            data = self._body_json()
        except json.JSONDecodeError:
            return self._json(400, {"error": "bad json"})
        kind = m.group(2)
        if kind == "notes" and not isinstance(data, list):
            return self._json(400, {"error": "notes must be a list"})
        if kind == "text_layers":
            if not isinstance(data, dict) or not isinstance(data.get("layers"), list):
                return self._json(400, {"error": "missing layers"})
            (d / "backups").mkdir(exist_ok=True)
            write_json(d / "text_layers.json", data)
            shutil.copy2(d / "text_layers.json", d / "backups" / f"text_layers_{time.strftime('%Y%m%d-%H%M%S')}.json")
            return self._json(200, {"ok": True})
        if kind == "project" and not isinstance(data, dict):
            return self._json(400, {"error": "project must be an object"})
        write_json(d / f"{kind}.json", data)
        return self._json(200, {"ok": True})

    def _new_project(self, q):
        filename = Path(q.get("filename", ["video.mp4"])[0]).name
        ext = Path(filename).suffix.lower()
        if ext not in VIDEO_EXT:
            return self._json(400, {"error": f"unsupported video type {ext or '(none)'}; use mp4, mov, m4v or webm"})
        d, name = new_project_dir(q.get("title", [Path(filename).stem])[0])
        video = "video" + ext
        left = int(self.headers.get("Content-Length", 0))
        with open(d / video, "wb") as fh:
            while left > 0:
                chunk = self.rfile.read(min(1 << 20, left))
                if not chunk:
                    break
                fh.write(chunk)
                left -= len(chunk)
        write_project_files(d, Path(filename).stem, video, probe_fps(d / video))
        return self._json(200, {"ok": True, "name": name})


    def _animate(self, q):
        """Upload a logo, then animate it in the background. Poll /api/jobs/<id> for progress."""
        get = lambda k, d=None: (q.get(k) or [d])[0]
        filename = Path(get("filename", "logo.svg")).name
        ext = Path(filename).suffix.lower()
        if ext not in LOGO_EXT:
            return self._json(400, {"error": f"Use an SVG, PNG or JPG logo (got {ext or 'no extension'})."})
        style = get("style", "ink")
        if style not in STYLE_IDS:
            return self._json(400, {"error": f"Unknown style {style}. Pick one of: {', '.join(STYLE_IDS)}"})
        missing = [k for k, v in doctor(quiet=True).items() if not v and (k != "potrace" or ext in RASTER_EXT)]
        if missing:
            return self._json(400, {"error": "Missing on this computer: " + ", ".join(missing) + ". Run: python3 server.py doctor"})
        up = PROJECTS / ".uploads" / uuid.uuid4().hex[:12]
        up.mkdir(parents=True)
        src = up / ("logo" + ext)
        left = int(self.headers.get("Content-Length", 0))
        with open(src, "wb") as fh:
            while left > 0:
                chunk = self.rfile.read(min(1 << 20, left))
                if not chunk:
                    break
                fh.write(chunk)
                left -= len(chunk)
        settings = {"style": style, "tag": get("tag", ""), "bg": get("bg") or None, "size": get("size", "16x9"),
                    "logo_size": float(get("logo_size")) if get("logo_size") else None, "opts": {},
                    "shutter": 4 if get("shutter", "4") not in ("1", "0") else 1}
        title = get("title") or f"{Path(filename).stem} {style}"
        job = start_job(src, settings, title, keep_source_name=filename)
        return self._json(200, {"ok": True, "job": job})


# ---------- logo animation ----------
def doctor(quiet=False):
    """Which tools are installed. node + chrome + ffmpeg are required; potrace only for PNG/JPG logos."""
    node = shutil.which("node")
    node_ok = False
    if node:
        try:
            v = subprocess.run([node, "-v"], capture_output=True, text=True, timeout=10).stdout.strip()
            node_ok = int(v.lstrip("v").split(".")[0]) >= 22
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    chrome = os.environ.get("CHROME") or next((p for p in [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"]
        if os.path.exists(p)), None)
    try:
        import numpy, PIL  # noqa: F401  (needed by vectorize.py for PNG/JPG logos)
        pylibs = True
    except ImportError:
        pylibs = False
    tools = {"node 22+": node_ok, "chrome": bool(chrome), "ffmpeg": bool(shutil.which("ffmpeg")),
             "potrace": bool(shutil.which("potrace")) and pylibs}
    if not quiet:
        tips = {"node 22+": "https://nodejs.org (LTS) · Mac: brew install node",
                "chrome": "https://www.google.com/chrome/ (or set CHROME=/path/to/chrome)",
                "ffmpeg": "Mac: brew install ffmpeg · Windows: winget install ffmpeg · Linux: sudo apt install ffmpeg",
                "potrace": "only for PNG/JPG logos. Mac: brew install potrace · Windows: choco install potrace · Linux: sudo apt install potrace; then python3 -m pip install numpy pillow"}
        for k, ok in tools.items():
            print(f"  {'OK  ' if ok else 'MISSING'}  {k}" + ("" if ok else f"   ->  {tips[k]}"))
    return tools


def _set_job(job_id, **kw):
    with JOBS_LOCK:
        JOBS.setdefault(job_id, {}).update(kw)


def animate_project(src, settings, title, job_id=None, parent=None, version=1, keep_source_name=None):
    """Trace (if needed) and animate a logo into a new review project. Returns the project name."""
    log = (lambda **kw: _set_job(job_id, **kw)) if job_id else (lambda **kw: print("  " + kw["step"]) if "step" in kw else None)
    d, name = new_project_dir(title)
    src = Path(src)
    if src.suffix.lower() in RASTER_EXT:
        log(step="Tracing your picture into shapes")
        shutil.copy2(src, d / ("logo-source" + src.suffix.lower()))
        r = subprocess.run([sys.executable, str(ANIMATOR / "vectorize.py"), str(src), str(d / "logo.svg")], capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError("Tracing failed: " + (r.stderr or r.stdout).strip()[-600:])
        log(step="Traced: " + r.stdout.strip().split(" -> ")[0])
    else:
        shutil.copy2(src, d / "logo.svg")
    size = SIZES.get(settings.get("size") or "16x9", settings.get("size") or "1920x1080")
    cmd = [shutil.which("node") or "node", str(ANIMATOR / "animate.mjs"), "--logo", str(d / "logo.svg"), "--style", settings["style"],
           "--out", str(d / "video.mp4"), "--size", size, "--shutter", str(settings.get("shutter", 4))]
    if settings.get("tag"):
        cmd += ["--tag", settings["tag"]]
    if settings.get("bg"):
        cmd += ["--bg", settings["bg"]]
    if settings.get("logo_size"):
        cmd += ["--logo-size", str(settings["logo_size"])]
    if settings.get("opts"):
        cmd += ["--opts", json.dumps(settings["opts"])]
    log(step="Rendering frames (about a minute)", progress=0)
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    tail, buf = [], ""
    while True:
        ch = p.stdout.read(256)
        if not ch:
            break
        buf += ch
        m = re.findall(r"frame (\d+)/(\d+)", buf[-200:])
        if m and job_id:
            a, b = map(int, m[-1])
            _set_job(job_id, progress=round(a / max(b, 1), 3))
        tail = (tail + re.split(r"[\r\n]+", ch))[-30:]
    if p.wait() != 0 or not (d / "video.mp4").exists():
        raise RuntimeError("Render failed: " + " ".join(x for x in tail if x.strip())[-800:])
    write_project_files(d, title, "video.mp4", 30)
    write_json(d / "animation.json", {"style": settings["style"], "tag": settings.get("tag", ""), "bg": settings.get("bg"),
                                      "size": settings.get("size", "16x9"), "logo_size": settings.get("logo_size"),
                                      "opts": settings.get("opts") or {}, "shutter": settings.get("shutter", 4),
                                      "version": version, "parent": parent, "source_file": keep_source_name or src.name,
                                      "created": time.strftime("%Y-%m-%d %H:%M:%S")})
    log(step="Done", progress=1)
    return name


def start_job(src, settings, title, **kw):
    job_id = uuid.uuid4().hex[:12]
    _set_job(job_id, id=job_id, state="running", step="Starting", progress=0, project=None, error=None)

    def run():
        try:
            name = animate_project(src, settings, title, job_id=job_id, **kw)
            _set_job(job_id, state="done", project=name)
        except Exception as e:  # report any failure to the page instead of dying silently
            _set_job(job_id, state="error", error=str(e))
        finally:
            shutil.rmtree(Path(src).parent, ignore_errors=True) if ".uploads" in str(src) else None

    threading.Thread(target=run, daemon=True).start()
    return job_id


def new_project_dir(title):
    base = slug(title)
    name, n = base, 2
    while (PROJECTS / name).exists():
        name, n = f"{base}-{n}", n + 1
    d = PROJECTS / name
    d.mkdir(parents=True)
    return d, name


def probe_fps(video):
    """Frame rate via ffprobe when it's installed; otherwise the browser measures it on first open."""
    if not shutil.which("ffprobe"):
        return None
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate",
                              "-of", "default=nw=1:nk=1", str(video)], capture_output=True, text=True, timeout=20).stdout.strip()
        a, b = out.split("/")
        fps = float(a) / float(b)
        return min([23.976, 24, 25, 29.97, 30, 50, 59.94, 60], key=lambda x: abs(x - fps))
    except (ValueError, ZeroDivisionError, subprocess.SubprocessError, OSError):
        return None


def write_project_files(d, title, video, fps):
    write_json(d / "project.json", {"title": title, "video": video, "fps": fps or 30, "fps_auto": fps is None, "bpm": None, "shots": []})
    write_json(d / "text_layers.json", {"layers": []})
    write_json(d / "notes.json", [])


def running_port(start=8765):
    """Port of an already-running player, if any."""
    for port in range(start, start + 20):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/projects", timeout=0.4) as r:
                if isinstance(json.loads(r.read()), list):
                    return port
        except Exception:
            continue
    return None


def serve(port, browser=True, project=None):
    PROJECTS.mkdir(exist_ok=True)
    server = None
    for p in range(port, port + 20):  # step past ports that are already in use
        try:
            server = ThreadingHTTPServer(("127.0.0.1", p), partial(Handler, directory=str(ROOT)))
            break
        except OSError:
            continue
    if not server:
        raise SystemExit(f"No free port between {port} and {port + 19}")
    has_projects = any((d / "project.json").exists() for d in PROJECTS.iterdir() if d.is_dir())
    page = "/app/" if (project or has_projects) else "/app/animate.html"  # first run: start on the animate page
    url = f"http://127.0.0.1:{server.server_address[1]}{page}" + (f"?p={project}" if project else "")
    print(f"\n  Logo Animation + Review Player is running at {url}\n  Keep this window open while you work. Press Ctrl+C to stop.\n", flush=True)
    if browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")


def cmd_add(args):
    src = Path(os.path.expanduser(args.video)).resolve()
    if not src.is_file():
        raise SystemExit(f"Not found: {args.video}")
    if src.suffix.lower() not in VIDEO_EXT:
        raise SystemExit(f"Unsupported video type {src.suffix}; use mp4, mov, m4v or webm")
    d, name = new_project_dir(args.title or src.stem)
    video = "video" + src.suffix.lower()
    if args.link:
        os.symlink(src, d / video)
    else:
        shutil.copy2(src, d / video)
    fps = args.fps or probe_fps(src)
    write_project_files(d, args.title or src.stem, video, fps)
    print(f"Added project '{name}' ({'linked to' if args.link else 'copied from'} {src.name}, "
          f"{f'{fps} fps' if fps else 'frame rate measured on first open'}).")
    print(f"Open it with:  python3 server.py open {name}")


def cmd_list(_):
    found = False
    for d in sorted(PROJECTS.iterdir()) if PROJECTS.exists() else []:
        if (d / "project.json").exists():
            p, notes = read_json(d / "project.json", {}), read_json(d / "notes.json", [])
            open_n = sum(1 for n in notes if not n.get("resolved"))
            print(f"{d.name:30} {p.get('title', ''):30} {len(notes)} notes ({open_n} open)")
            found = True
    if not found:
        print("No projects yet. Add one with: python3 server.py add <video file>")


def cmd_notes(args):
    d = project_dir(args.project)
    if not d:
        raise SystemExit(f"No project named '{args.project}'. See: python3 server.py list")
    p, notes = read_json(d / "project.json", {}), read_json(d / "notes.json", [])
    layers = {L["id"]: L.get("text", "") for L in read_json(d / "text_layers.json", {"layers": []}).get("layers", [])}
    fps = float(p.get("fps") or 30)
    r = round(fps)
    def tc(f):
        s = int(f // r)
        return f"{s // 3600:02d}:{s // 60 % 60:02d}:{s % 60:02d}:{int(f % r):02d}"
    print(f"Notes for {p.get('title', args.project)} ({fps} fps), file: projects/{d.name}/notes.json")
    for i, n in enumerate(notes, 1):
        if args.open and n.get("resolved"):
            continue
        pin = f", pin {n['pin']['x_pct']}% across / {n['pin']['y_pct']}% down" if n.get("pin") else ""
        on = ", text on screen: " + ", ".join(f'{t} "{layers.get(t, "")}"' for t in n.get("text_layers_on_screen") or []) if n.get("text_layers_on_screen") else ""
        state = " (resolved)" if n.get("resolved") else ""
        print(f"{i}. [{tc(n['frame'])} | frame {n['frame']} | {n['frame'] / fps:.2f} s{pin}{on}]{state} id={n['id']}")
        print(f"   {n.get('author', '')}: {n['text']}")
        if n.get("reply"):
            print(f"   Reply: {n['reply']}")


def cmd_open(args):
    if args.project and not project_dir(args.project):
        raise SystemExit(f"No project named '{args.project}'. See: python3 server.py list")
    port = running_port(args.port)
    if port:
        url = f"http://127.0.0.1:{port}/app/" + (f"?p={args.project}" if args.project else "")
        webbrowser.open(url)
        print(f"Opened {url}")
    else:
        serve(args.port, True, args.project)


def cmd_animate(args):
    src = Path(os.path.expanduser(args.logo)).resolve()
    if not src.is_file():
        raise SystemExit(f"Not found: {args.logo}")
    if src.suffix.lower() not in LOGO_EXT:
        raise SystemExit("Use an SVG, PNG or JPG logo. AI/EPS/PDF: export an SVG first.")
    missing = [k for k, v in doctor(quiet=True).items() if not v and (k != "potrace" or src.suffix.lower() in RASTER_EXT)]
    if missing:
        doctor()
        raise SystemExit("Install the missing tools above, then run this again.")
    settings = {"style": args.style, "tag": args.tag or "", "bg": args.bg, "size": args.size, "logo_size": args.logo_size,
                "opts": json.loads(args.opts) if args.opts else {}, "shutter": args.shutter}
    name = animate_project(src, settings, args.title or f"{src.stem} {args.style}")
    print(f"Animated -> project '{name}'  (video: projects/{name}/video.mp4)")
    if args.open:
        args.project, args.port = name, 8765
        cmd_open(args)
    else:
        print(f"Review it with:  python3 server.py open {name}")


def deep_merge(a, b):
    out = dict(a)
    for k, v in (b or {}).items():
        out[k] = deep_merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def cmd_revise(args):
    d = project_dir(args.project)
    if not d or not (d / "animation.json").exists():
        raise SystemExit(f"'{args.project}' is not a logo animation project. See: python3 server.py list")
    a = read_json(d / "animation.json", {})
    settings = {"style": args.style or a["style"], "tag": a.get("tag", "") if args.tag is None else args.tag,
                "bg": args.bg or a.get("bg"), "size": args.size or a.get("size", "16x9"),
                "logo_size": args.logo_size or a.get("logo_size"), "shutter": a.get("shutter", 4),
                "opts": deep_merge(a.get("opts") or {}, json.loads(args.opts) if args.opts else {})}
    version = int(a.get("version", 1)) + 1
    base = re.sub(r"-v\d+$", "", d.name)
    title = re.sub(r"\s+v\d+$", "", read_json(d / "project.json", {}).get("title", base)) + f" v{version}"
    name = animate_project(d / "logo.svg", settings, title, parent=d.name, version=version, keep_source_name=a.get("source_file"))
    print(f"Revised -> project '{name}' (v{version} of {d.name})")
    if args.open:
        args.project, args.port = name, 8765
        cmd_open(args)


def cmd_styles(_):
    for x in STYLES:
        print(f"{x['id']:9} {x['name']:16} ({x['stage']} stage, {x['secs']} s)  {x['look']}")


def main():
    ap = argparse.ArgumentParser(description="Claude Logo Animation + Review Player")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    sub = ap.add_subparsers(dest="cmd")
    a = sub.add_parser("add", help="add a video as a new project")
    a.add_argument("video"); a.add_argument("--title"); a.add_argument("--fps", type=float)
    a.add_argument("--link", action="store_true", help="link to the file instead of copying it (good for big files)")
    sub.add_parser("list", help="list projects")
    o = sub.add_parser("open", help="open a project in the browser (starts the player if needed)")
    o.add_argument("project", nargs="?")
    n = sub.add_parser("notes", help="print a project's notes")
    n.add_argument("project"); n.add_argument("--open", action="store_true", help="only unresolved notes")
    an = sub.add_parser("animate", help="animate a logo (SVG, PNG or JPG) into a new review project")
    an.add_argument("logo"); an.add_argument("--style", default="ink", choices=STYLE_IDS)
    an.add_argument("--tag", help="tagline under the logo"); an.add_argument("--bg", help="background colour, e.g. '#101820'")
    an.add_argument("--size", default="16x9", help="16x9 | 9x16 | 1x1 | 4k | WxH")
    an.add_argument("--logo-size", type=float, dest="logo_size", help="logo height as a share of the frame (default about 0.2)")
    an.add_argument("--opts", help="JSON of extra options, e.g. '{\"timing\":{\"letters\":1.8}}'")
    an.add_argument("--shutter", type=int, default=4, help="motion blur sub-frames (1 = off, faster)")
    an.add_argument("--title"); an.add_argument("--open", action="store_true", help="open it in the review player after")
    rv = sub.add_parser("revise", help="re-render a logo animation as a new version with changed options")
    rv.add_argument("project"); rv.add_argument("--opts", help="JSON merged into the previous options")
    rv.add_argument("--style", choices=STYLE_IDS); rv.add_argument("--tag"); rv.add_argument("--bg"); rv.add_argument("--size")
    rv.add_argument("--logo-size", type=float, dest="logo_size"); rv.add_argument("--open", action="store_true")
    sub.add_parser("styles", help="list the animation styles")
    sub.add_parser("doctor", help="check that Node, Chrome, ffmpeg and potrace are installed")
    args = ap.parse_args()
    PROJECTS.mkdir(exist_ok=True)
    {"add": cmd_add, "list": cmd_list, "open": cmd_open, "notes": cmd_notes, "animate": cmd_animate, "revise": cmd_revise,
     "styles": cmd_styles, "doctor": lambda a: doctor()}.get(args.cmd, lambda a: serve(a.port, not a.no_browser))(args)


if __name__ == "__main__":
    main()
