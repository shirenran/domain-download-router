#!/usr/bin/env python3
"""Generate simple brand icons for the extension."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "icons"
OUT.mkdir(exist_ok=True)


def draw_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = max(1, size // 16)
    # background rounded square
    d.rounded_rectangle(
        [pad, pad, size - pad - 1, size - pad - 1],
        radius=size // 4,
        fill=(24, 40, 32, 255),
    )
    # folder body
    left = size * 0.18
    top = size * 0.34
    right = size * 0.82
    bottom = size * 0.78
    d.rounded_rectangle([left, top, right, bottom], radius=size // 12, fill=(79, 191, 134, 255))
    # folder tab
    tab_w = size * 0.28
    d.rounded_rectangle(
        [left, size * 0.24, left + tab_w, top + size * 0.08],
        radius=size // 20,
        fill=(127, 212, 168, 255),
    )
    # route arrow / split mark
    cx, cy = size * 0.52, size * 0.56
    stroke = max(2, size // 14)
    d.line([(size * 0.34, cy), (size * 0.68, cy)], fill=(15, 28, 22, 255), width=stroke)
    d.polygon(
        [
            (size * 0.66, cy - size * 0.1),
            (size * 0.78, cy),
            (size * 0.66, cy + size * 0.1),
        ],
        fill=(15, 28, 22, 255),
    )
    return img


for s in (16, 32, 48, 128):
    draw_icon(s).save(OUT / f"icon{s}.png")
    print("wrote", OUT / f"icon{s}.png")
