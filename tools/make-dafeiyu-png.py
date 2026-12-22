from collections import deque
from pathlib import Path
import sys

import numpy as np
from PIL import Image

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/tmp/dafeiyu-source.jpg')
OUT = Path(__file__).resolve().parents[1] / 'docs' / 'assets' / 'dafeiyu.png'

img = Image.open(SRC).convert('RGB')
a = np.asarray(img).astype(np.int16)
h, w = a.shape[:2]
mn = a.min(axis=2)
mx = a.max(axis=2)
sat = mx - mn
yy = np.arange(h)[:, None]

strict = (mn >= 235) & (sat <= 18)
loose = (mn >= 160) & (sat <= 42) & (yy >= 500)
candidate = strict | loose

visited = np.zeros((h, w), dtype=bool)
q = deque()

def push(y, x):
    if candidate[y, x] and not visited[y, x]:
        visited[y, x] = True
        q.append((y, x))

for x in range(w):
    push(0, x)
    push(h - 1, x)
for y in range(h):
    push(y, 0)
    push(y, w - 1)

while q:
    y, x = q.popleft()
    if y > 0: push(y - 1, x)
    if y + 1 < h: push(y + 1, x)
    if x > 0: push(y, x - 1)
    if x + 1 < w: push(y, x + 1)

fg = ~visited

# Strip the light JPEG fringe along the cutout edge without eating thin dark outlines.
for _ in range(2):
    near_bg = np.zeros_like(fg)
    near_bg[1:, :] |= ~fg[:-1, :]
    near_bg[:-1, :] |= ~fg[1:, :]
    near_bg[:, 1:] |= ~fg[:, :-1]
    near_bg[:, :-1] |= ~fg[:, 1:]
    light = (mn >= 185) & (sat <= 60)
    remove = fg & near_bg & light
    if not remove.any():
        break
    fg = fg & ~remove

mask_img = Image.fromarray((fg.astype(np.uint8) * 255), mode='L')
rgba = img.convert('RGBA')
rgba.putalpha(mask_img)

bbox = mask_img.getbbox()
x0, y0, x1, y1 = bbox
pad = 14
x0 = max(0, x0 - pad); y0 = max(0, y0 - pad)
x1 = min(w, x1 + pad); y1 = min(h, y1 + pad)
rgba = rgba.crop((x0, y0, x1, y1))

target_w = 560
target_h = round(rgba.height * target_w / rgba.width)
rgba = rgba.resize((target_w, target_h), Image.LANCZOS)
rgba.save(OUT, optimize=True)
print('bbox', bbox, 'crop', rgba.size, 'bytes', OUT.stat().st_size)

# Preview composites at a realistic 2x display size.
for name, bgc in (('dark', (5, 8, 15, 255)), ('light', (246, 248, 251, 255))):
    b = Image.new('RGBA', rgba.size, bgc)
    b.alpha_composite(rgba)
    b.convert('RGB').save(f'/tmp/dafeiyu-cutout2-{name}.png')
    crop = b.convert('RGB').crop((0, 0, 260, 220)).resize((780, 660), Image.NEAREST)
    crop.save(f'/tmp/dafeiyu-cutout2-edge-{name}.png')
