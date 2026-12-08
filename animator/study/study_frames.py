#!/usr/bin/env python3
"""Study a logo animation you like, frame by frame, so its timing can be copied into your own.

    python3 study_frames.py reference.mp4 out_dir/          # a video (needs ffmpeg)
    python3 study_frames.py frames_folder/ out_dir/ --fps 30 # or a folder of PNG/JPG frames

Writes to out_dir/:
  sections.json   where the clip cuts from one animation to the next (for montages of several)
  sheet_NN.png    a contact sheet per section (12 frames, timestamped) to look at
  report.md       per section: how long the build takes, when it settles, and which easing curve the
                  reveal follows (linear = constant speed, cubicOut = fast then gentle, sineInOut = soft both ends)

Use the report to set timing options, e.g. a 0.9 s linear build -> {"timing": {"writeDur": 0.9}} with the
ink style, or to choose between styles. Needs numpy + Pillow.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image, ImageDraw

EASES = {
    "linear": lambda t: t,
    "sineInOut": lambda t: 0.5 - 0.5 * np.cos(np.pi * t),
    "quadOut": lambda t: 1 - (1 - t) ** 2,
    "cubicOut": lambda t: 1 - (1 - t) ** 3,
    "quartOut": lambda t: 1 - (1 - t) ** 4,
    "expoOut": lambda t: 1 - 2 ** (-10 * t),
    "cubicInOut": lambda t: np.where(t < .5, 4 * t ** 3, 1 - (-2 * t + 2) ** 3 / 2),
    "quadIn": lambda t: t * t,
}


def frames_from(src, fps, tmp):
    if os.path.isdir(src):
        fs = sorted(f for f in os.listdir(src) if f.lower().endswith((".png", ".jpg", ".jpeg")))
        return [os.path.join(src, f) for f in fs], fps
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is needed to read a video. Or export the frames as PNGs and pass the folder.")
    subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-vf", f"fps={fps},scale=480:-2", os.path.join(tmp, "f%05d.png")], check=True)
    return sorted(os.path.join(tmp, f) for f in os.listdir(tmp)), fps


def small(path, w=320):
    im = Image.open(path).convert("RGB")
    return np.asarray(im.resize((w, max(1, round(w * im.height / im.width))), Image.BILINEAR), dtype=np.float32) / 255


def fit(curve):
    v = np.asarray(curve, float)
    if len(v) < 4 or v[-1] - v[0] < 1e-6:
        return None
    v = (v - v[0]) / (v[-1] - v[0])
    s = int(np.argmax(v > 0.02)); e = len(v) - int(np.argmax(v[::-1] < 0.98))
    v = v[max(s - 1, 0):e + 1]
    if len(v) < 4:
        return None
    v = (v - v[0]) / (v[-1] - v[0] + 1e-9)
    t = np.linspace(0, 1, len(v))
    score = {k: float(np.sqrt(((f(t) - v) ** 2).mean())) for k, f in EASES.items()}
    best = sorted(score, key=score.get)
    return {"frames": len(v), "best": best[0], "rms": round(score[best[0]], 3), "runner_up": best[1]}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src"); ap.add_argument("out")
    ap.add_argument("--fps", type=float, default=30)
    ap.add_argument("--cut", type=float, default=0.12, help="frame difference that counts as a cut (0-1)")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        files, fps = frames_from(a.src, a.fps, tmp)
        if len(files) < 2:
            sys.exit("Found fewer than 2 frames.")
        arr = [small(f) for f in files]
        diff = [0.0] + [float(np.abs(arr[i] - arr[i - 1]).mean()) for i in range(1, len(arr))]
        cuts = [0] + [i for i, d in enumerate(diff) if d > a.cut] + [len(arr)]
        sections = [(s, e) for s, e in zip(cuts, cuts[1:]) if e - s >= int(fps * 0.5)]
        report = [f"# Frame study of {os.path.basename(a.src.rstrip('/'))}", "",
                  f"{len(files)} frames at {fps:g} fps ({len(files) / fps:.2f} s), {len(sections)} section(s).", ""]
        out_sections = []
        for n, (s, e) in enumerate(sections, 1):
            seg = arr[s:e]
            final = seg[-1]
            # how much of the final frame is "revealed" at each frame: 1 - distance to the settled frame
            dist = np.array([np.abs(f - final).mean() for f in seg])
            reveal = 1 - dist / (dist.max() + 1e-9)
            motion = np.array([0.0] + [float(np.abs(seg[i] - seg[i - 1]).mean()) for i in range(1, len(seg))])
            moving = np.nonzero(motion > max(motion.max() * 0.005, 2e-5))[0] if motion.max() > 0 else np.array([0])
            start, settle = int(moving.min()), int(moving.max())
            f = fit(reveal[start:settle + 1])
            sec = {"section": n, "from_frame": s, "to_frame": e - 1, "seconds": round((e - s) / fps, 2),
                   "motion_starts_s": round(start / fps, 2), "settles_s": round(settle / fps, 2), "reveal_curve": f}
            out_sections.append(sec)
            report += [f"## Section {n}: frames {s}-{e - 1} ({sec['seconds']} s)",
                       f"- Motion starts at {sec['motion_starts_s']} s and settles at {sec['settles_s']} s.",
                       (f"- The reveal follows **{f['best']}** (rms {f['rms']}, runner-up {f['runner_up']}) over {f['frames'] / fps:.2f} s."
                        if f else "- Too short or too static to fit a curve."), f"- Contact sheet: sheet_{n:02d}.png", ""]
            # contact sheet: 12 frames across the section
            idx = np.linspace(s, e - 1, 12).round().astype(int)
            W, H = 320, round(320 * Image.open(files[s]).height / Image.open(files[s]).width)
            sheet = Image.new("RGB", (4 * W, 3 * (H + 18)), "#202020")
            dr = ImageDraw.Draw(sheet)
            for k, i in enumerate(idx):
                im = Image.open(files[i]).convert("RGBA")
                bg = Image.new("RGBA", im.size, (128, 128, 128, 255)); bg.alpha_composite(im)
                x, y = (k % 4) * W, (k // 4) * (H + 18)
                sheet.paste(bg.convert("RGB").resize((W, H)), (x, y + 18))
                dr.text((x + 4, y + 3), f"f{i}  {i / fps:.2f}s", fill="#ffd400")
            sheet.save(os.path.join(a.out, f"sheet_{n:02d}.png"))
        json.dump(out_sections, open(os.path.join(a.out, "sections.json"), "w"), indent=1)
        open(os.path.join(a.out, "report.md"), "w").write("\n".join(report))
    print("\n".join(report))


if __name__ == "__main__":
    main()
