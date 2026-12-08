#!/usr/bin/env python3
"""Turn a logo picture (PNG / JPG / WebP) into a layered SVG the animator can move piece by piece.

    python3 vectorize.py logo.png logo.svg [--colors 6] [--bg auto|#ffffff|transparent]

How it works:
  1. Finds the background (transparent pixels, or the colour in the corners).
  2. Groups the rest into a few flat brand colours.
  3. Traces each colour with potrace. Every separate blob (a letter, a dot, the icon) becomes its own path,
     so letters animate one by one.
  4. Fills the holes that other colours sit in (a white mark on a solid disc keeps the disc whole underneath),
     and stacks the biggest shapes at the back.

A trace is close, not perfect. If you have the real vector file (SVG, AI, EPS, PDF), use that instead.
Needs: potrace on your PATH (Mac: brew install potrace; Windows: choco install potrace; Linux: apt install potrace),
plus numpy and Pillow (python3 -m pip install numpy pillow).
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image, ImageDraw


def load(path, bg_arg):
    im = Image.open(path)
    im = im.convert("RGBA")
    w, h = im.size
    # trace at a comfortable size: small logos get upscaled (smoother curves), huge ones downscaled (speed)
    target = min(1600, max(900, max(w, h)))
    k = target / max(w, h)
    if abs(k - 1) > 0.05:
        im = im.resize((round(w * k), round(h * k)), Image.LANCZOS)
    a = np.asarray(im).astype(np.int32)
    rgb, alpha = a[..., :3], a[..., 3]
    if bg_arg == "transparent" or (bg_arg == "auto" and (alpha < 128).mean() > 0.02):
        bg = alpha < 128
        bg_color = None
    else:
        if bg_arg.startswith("#"):
            bg_color = np.array([int(bg_arg[i:i + 2], 16) for i in (1, 3, 5)])
        else:
            H, W = alpha.shape
            corners = np.concatenate([rgb[:4, :4].reshape(-1, 3), rgb[:4, W - 4:].reshape(-1, 3),
                                      rgb[H - 4:, :4].reshape(-1, 3), rgb[H - 4:, W - 4:].reshape(-1, 3)])
            bg_color = np.median(corners, axis=0)
        cand = (np.sqrt(((rgb - bg_color) ** 2).sum(2)) < 48) | (alpha < 128)
        bg = enclosed_marks(cand)
    return rgb, bg, bg_color


def regions(mask, limit=250):
    """Connected regions of a mask (4-connected), via flood fill. Returns a list of boolean masks."""
    arr = np.where(mask, 255, 0).astype(np.uint8)
    img = Image.fromarray(arr, "L").copy()  # copy: floodfill silently fails on an array-backed image
    out = []
    for v in range(1, limit + 1):
        a = np.asarray(img)
        idx = np.flatnonzero(a == 255)
        if not len(idx):
            break
        y, x = divmod(int(idx[0]), a.shape[1])
        ImageDraw.floodfill(img, (x, y), v)
        out.append(np.asarray(img) == v)
    return out


def enclosed_marks(cand, mark_min=0.004):
    """Background-coloured pixels are background only when they touch the outside, or when they're a small
    enclosed hole (a letter's counter). A big enclosed patch is a mark in the background colour (a white
    symbol on a coloured badge) and stays part of the logo."""
    H, W = cand.shape
    pad = np.zeros((H + 2, W + 2), np.uint8)
    pad[1:-1, 1:-1] = np.where(cand, 255, 0)
    pad[0, :] = pad[-1, :] = pad[:, 0] = pad[:, -1] = 255
    img = Image.fromarray(pad, "L").copy()
    ImageDraw.floodfill(img, (0, 0), 128)
    outside = np.asarray(img)[1:-1, 1:-1] == 128
    bg = outside.copy()
    for r in regions(cand & ~outside):
        if r.sum() < mark_min * H * W:
            bg |= r  # small hole = counter of a letter: leave it empty
    return bg


def palette(rgb, fg, n):
    """A few flat colours for the foreground (median cut, then merge near-duplicates, drop tiny ones)."""
    # sample only flat interior pixels: anti-aliased edges are blends of two colours, not brand colours
    g = np.zeros(fg.shape, np.int32)
    g[:-1] = np.maximum(g[:-1], np.abs(np.diff(rgb, axis=0)).sum(2))
    g[:, :-1] = np.maximum(g[:, :-1], np.abs(np.diff(rgb, axis=1)).sum(2))
    flat = fg & (g < 24)
    flat[1:] &= fg[:-1]; flat[:-1] &= fg[1:]; flat[:, 1:] &= fg[:, :-1]; flat[:, :-1] &= fg[:, 1:]
    px = rgb[flat if flat.sum() > 0.2 * fg.sum() else fg].astype(np.uint8)
    if len(px) == 0:
        sys.exit("No logo found: the whole picture looks like background. Try --bg transparent or --bg '#rrggbb'.")
    sample = px[:: max(1, len(px) // 200000)]
    q = Image.fromarray(sample.reshape(1, -1, 3), "RGB").quantize(colors=max(2, n * 2), method=Image.MEDIANCUT)
    pal = np.array(q.getpalette()[: max(2, n * 2) * 3]).reshape(-1, 3)
    counts = np.bincount(np.asarray(q).ravel(), minlength=len(pal))
    order = np.argsort(-counts)
    kept = []
    for i in order:
        if counts[i] < 0.006 * len(sample):
            continue
        if all(np.sqrt(((pal[i] - pal[j]) ** 2).sum()) > 60 for j in kept):
            kept.append(i)
        if len(kept) >= n:
            break
    return pal[kept]


def fill_holes(mask, fg):
    """Fill enclosed holes of `mask` that are foreground (another colour sits there), not real background."""
    H, W = mask.shape
    pad = np.ones((H + 2, W + 2), np.uint8) * 255
    pad[1:-1, 1:-1] = np.where(mask, 0, 255)
    img = Image.fromarray(pad, "L").copy()
    ImageDraw.floodfill(img, (0, 0), 128)  # everything outside the shapes, reached from the border
    outside = np.asarray(img)[1:-1, 1:-1] == 128
    holes = ~mask & ~outside
    return mask | (holes & fg)


def opening(m, r=2):
    """Erode then dilate by r pixels: removes the 1-2 px slivers anti-aliasing leaves along edges."""
    def shift_all(x, op):
        y = x.copy()
        y[1:] = op(y[1:], x[:-1]); y[:-1] = op(y[:-1], x[1:])
        y[:, 1:] = op(y[:, 1:], x[:, :-1]); y[:, :-1] = op(y[:, :-1], x[:, 1:])
        return y
    for _ in range(r):
        m = shift_all(m, np.logical_and)
    for _ in range(r):
        m = shift_all(m, np.logical_or)
    return m


def trace(mask, turd):
    with tempfile.TemporaryDirectory() as d:
        Image.fromarray(np.where(mask, 0, 255).astype(np.uint8)).convert("1").save(os.path.join(d, "m.pbm"))
        subprocess.run(["potrace", os.path.join(d, "m.pbm"), "-s", "-t", str(turd), "-a", "1.0", "-O", "0.3",
                        "-o", os.path.join(d, "m.svg")], check=True)
        s = open(os.path.join(d, "m.svg")).read()
    tr = re.search(r'<g transform="([^"]+)"', s)
    return (tr.group(1) if tr else ""), re.findall(r'<path d="([^"]+)"', s)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--colors", type=int, default=6, help="most brand colours to keep (default 6)")
    ap.add_argument("--bg", default="auto", help="auto | transparent | #rrggbb (the background to drop)")
    a = ap.parse_args()
    if not shutil.which("potrace"):
        sys.exit("potrace is not installed. Mac: brew install potrace · Windows: choco install potrace · Linux: sudo apt install potrace")

    rgb, bg, _ = load(a.src, a.bg)
    H, W = bg.shape
    fg = ~bg
    pal = palette(rgb, fg, a.colors)
    # every foreground pixel goes to its nearest brand colour
    d = np.stack([np.sqrt(((rgb - c) ** 2).sum(2)) for c in pal])
    label = np.where(fg, d.argmin(0), -1)
    turd = max(8, int(H * W * 0.00015))  # drop specks smaller than this many pixels (anti-alias crumbs)
    layers = []
    for i, c in enumerate(pal):
        m = label == i
        if m.sum() < 0.002 * fg.sum():
            continue
        layers.append((int(m.sum()), c, fill_holes(opening(m), fg)))
    layers.sort(key=lambda t: -t[2].sum())  # biggest (after hole filling) at the back
    hexc = lambda c: "#%02X%02X%02X" % tuple(int(v) for v in c)
    parts, n = [], 0
    for _, c, m in layers:
        tr, paths = trace(m, turd)
        if not paths:
            continue
        body = "\n".join(f'  <path id="p{n + j}" d="{p}" fill="{hexc(c)}"/>' for j, p in enumerate(paths))
        n += len(paths)
        parts.append(f'<g transform="{tr}">\n{body}\n</g>')
    if not parts:
        sys.exit("Nothing traced. Try --bg transparent, --bg '#rrggbb' or more --colors.")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}">\n'
           f'<!-- Traced from {os.path.basename(a.src)} with potrace: {n} shapes in {len(parts)} colours. '
           f'A trace, not the original vector master. -->\n' + "\n".join(parts) + "\n</svg>\n")
    open(a.out, "w").write(svg)
    print(f"traced {n} shapes in {len(parts)} colours ({', '.join(hexc(c) for _, c, _ in layers)}) -> {a.out}")


if __name__ == "__main__":
    main()
