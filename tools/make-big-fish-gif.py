#!/usr/bin/env python3
"""Generate docs/assets/big-fish.gif (transparent animated mascot).

Run with the DSH bundled Python (Pillow + numpy):
  python3 tools/make-big-fish-gif.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "docs" / "assets" / "big-fish.gif"
STILL = OUT.with_name("big-fish-still.png")

SIZE = 160
SCALE = 4
CANVAS = SIZE * SCALE
FRAMES = 30
DURATION_MS = 90

INK = (8, 58, 74, 255)
BODY = (62, 210, 198, 255)
BODY_LIGHT = (128, 235, 222, 255)
BELLY = (212, 252, 242, 255)
FIN = (40, 172, 193, 255)
FIN_DARK = (24, 132, 155, 255)
BLUSH = (255, 150, 174, 255)
WHITE = (255, 255, 255, 255)
PUPIL = (9, 36, 52, 255)


def s(value: float) -> float:
    return value * SCALE


def ellipse(draw: ImageDraw.ImageDraw, box, fill=None, outline=None, width=0):
    draw.ellipse(tuple(int(s(v)) for v in box), fill=fill, outline=outline, width=max(1, int(s(width))))


def polygon(draw: ImageDraw.ImageDraw, points, fill=None, outline=None):
    draw.polygon([(int(s(x)), int(s(y))) for x, y in points], fill=fill, outline=outline)


def line(draw: ImageDraw.ImageDraw, points, fill, width):
    draw.line([(int(s(x)), int(s(y))) for x, y in points], fill=fill, width=max(1, int(s(width))), joint="curve")


def rotate(points, pivot, degrees):
    px, py = pivot
    angle = math.radians(degrees)
    cos_a, sin_a = math.cos(angle), math.sin(angle)
    result = []
    for x, y in points:
        dx, dy = x - px, y - py
        result.append((px + dx * cos_a - dy * sin_a, py + dx * sin_a + dy * cos_a))
    return result


def draw_fish(draw: ImageDraw.ImageDraw, phase: float, closed: bool):
    bob = 4.0 * math.sin(phase * math.tau)
    tail_wag = 14.0 * math.sin(phase * math.tau * 2)
    fin_wave = 9.0 * math.sin(phase * math.tau * 2 + 0.8)

    def b(x, y):
        return x, y + bob

    # Tail fin (behind the body). It swings from the base at the right.
    tail_root = b(112, 90)
    tail = [b(118, 62), b(154, 40), b(146, 88), b(154, 138), b(116, 118), b(112, 90)]
    tail = rotate(tail, tail_root, tail_wag)
    polygon(draw, tail, fill=FIN, outline=INK)
    tail_inner = [b(122, 74), b(142, 56), b(137, 88), b(142, 122), b(121, 106)]
    tail_inner = rotate(tail_inner, tail_root, tail_wag)
    polygon(draw, tail_inner, fill=FIN_DARK)

    # Dorsal and bottom fins (partly covered by the body).
    polygon(
        draw,
        [b(58, 62), b(78, 28), b(100, 62)],
        fill=FIN,
        outline=INK,
    )
    polygon(
        draw,
        [b(62, 116), b(80, 144), b(98, 116)],
        fill=FIN,
        outline=INK,
    )

    # Body.
    ellipse(draw, (b(34, 48)[0], b(34, 48)[1], b(118, 126)[0], b(118, 126)[1]), fill=BODY, outline=INK, width=3.4)
    # Lighter upper-left sheen and pale belly.
    ellipse(draw, (b(46, 55)[0], b(46, 55)[1], b(98, 82)[0], b(98, 82)[1]), fill=BODY_LIGHT)
    ellipse(draw, (b(50, 94)[0], b(50, 94)[1], b(110, 123)[0], b(110, 123)[1]), fill=BELLY)
    # Re-stroke the body edge so the sheen does not soften it.
    draw.ellipse(
        tuple(int(s(v)) for v in (b(34, 48)[0], b(34, 48)[1], b(118, 126)[0], b(118, 126)[1])),
        outline=INK,
        width=int(s(3.4)),
    )

    # Cheeks.
    ellipse(draw, (b(42, 92)[0], b(42, 92)[1], b(56, 103)[0], b(56, 103)[1]), fill=BLUSH)
    ellipse(draw, (b(98, 92)[0], b(98, 92)[1], b(112, 103)[0], b(112, 103)[1]), fill=BLUSH)

    # Pectoral fin, waving.
    fin_root = b(66, 98)
    fin = [(74, 96), (58, 110), (78, 118), (88, 104)]
    fin = rotate(fin, fin_root, fin_wave)
    polygon(draw, fin, fill=FIN, outline=INK)
    polygon(draw, rotate([(74, 100), (64, 109), (77, 113)], fin_root, fin_wave), fill=FIN_DARK)

    # Eyes.
    for cx, cy in ((60, 78), (92, 78)):
        if closed:
            line(draw, [b(cx - 11, cy), b(cx - 5, cy + 4), b(cx, cy + 5), b(cx + 5, cy + 4), b(cx + 11, cy)], INK, 2.8)
        else:
            ellipse(draw, (b(cx - 13, cy - 13)[0], b(cx - 13, cy - 13)[1], b(cx + 13, cy + 13)[0], b(cx + 13, cy + 13)[1]), fill=WHITE, outline=INK, width=2.2)
            ellipse(draw, (b(cx - 7, cy - 5)[0], b(cx - 7, cy - 5)[1], b(cx + 2, cy + 7)[0], b(cx + 2, cy + 7)[1]), fill=PUPIL)
            ellipse(draw, (b(cx - 5.5, cy - 4)[0], b(cx - 5.5, cy - 4)[1], b(cx - 1.5, cy - 0.5)[0], b(cx - 1.5, cy - 0.5)[1]), fill=WHITE)

    # Mouth.
    line(draw, [b(80, 101), b(86, 105), b(93, 102)], INK, 2.4)


def draw_bubbles(draw: ImageDraw.ImageDraw, phase: float):
    for i in range(4):
        progress = (phase + i * 0.23) % 1.0
        if progress < 0.12 or progress > 0.94:
            continue
        rise = (progress - 0.12) / 0.82
        x = 42 + 5 * math.sin(progress * math.tau * 1.5 + i * 1.7)
        y = 98 - rise * 74
        radius = 1.6 + rise * 2.6
        alpha = int(255 * (1 - rise * 0.75))
        color = (218, 252, 255, alpha)
        ellipse(draw, (x - radius, y - radius, x + radius, y + radius), outline=color, width=1.1)
        ellipse(draw, (x - radius * 0.55, y - radius * 0.55, x - radius * 0.05, y - radius * 0.05), fill=(255, 255, 255, alpha))


def build_frames():
    frames = []
    for index in range(FRAMES):
        phase = index / FRAMES
        closed = 0.70 <= phase <= 0.80
        frame = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
        draw = ImageDraw.Draw(frame, "RGBA")
        draw_bubbles(draw, phase)
        draw_fish(draw, phase, closed)
        frame = frame.resize((SIZE, SIZE), Image.BOX)
        # GIF supports one transparent color, so convert the soft alpha edge to
        # a clean binary edge and drop the faint resampling halo around it.
        pixels = frame.load()
        for y in range(SIZE):
            for x in range(SIZE):
                r, g, b, a = pixels[x, y]
                pixels[x, y] = (r, g, b, 0) if a < 96 else (r, g, b, 255)
        frames.append(frame)
    return frames


def main():
    frames = build_frames()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(STILL, optimize=True)
    frames[0].save(
        OUT,
        save_all=True,
        append_images=frames[1:],
        duration=DURATION_MS,
        loop=0,
        disposal=2,
        optimize=True,
    )
    print(f"Wrote {OUT} ({OUT.stat().st_size / 1024:.1f} KB, {len(frames)} frames)")
    print(f"Wrote {STILL} ({STILL.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
