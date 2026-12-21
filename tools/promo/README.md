# Promo film source

`promo.html` is a 1920×1080 timeline with real CSS/JS animation scenes and a
`window.__promo.seek(seconds)` hook. `render.mjs` drives the local Chrome over
CDP, captures every frame deterministically, and encodes the result with
ffmpeg. `make_audio.py` synthesizes the 45-second ambient soundtrack.

## Regenerate the promotional assets

```bash
# 1. Soundtrack (requires Python with numpy).
python3 tools/promo/make_audio.py /tmp/promo-audio.wav

# 2. Films (requires Node 22+, Chrome, and ffmpeg).
node tools/promo/render.mjs video --lang zh --out docs/assets/promo-zh.mp4 --audio /tmp/promo-audio.wav
node tools/promo/render.mjs video --lang en --out docs/assets/promo-en.mp4 --audio /tmp/promo-audio.wav

# 3. Poster stills.
node tools/promo/render.mjs still --lang zh --time 8 --out /tmp/poster-zh.png
node tools/promo/render.mjs still --lang en --time 8 --out /tmp/poster-en.png
ffmpeg -y -i /tmp/poster-zh.png -q:v 2 docs/assets/promo-zh-poster.jpg
ffmpeg -y -i /tmp/poster-en.png -q:v 2 docs/assets/promo-en-poster.jpg

# 4. 1200×630 social covers.
ffmpeg -y -i /tmp/poster-zh.png -vf "scale=1200:675,crop=1200:630" -frames:v 1 docs/assets/og.png
ffmpeg -y -i /tmp/poster-en.png -vf "scale=1200:675,crop=1200:630" -frames:v 1 docs/assets/og-en.png
```

Set `CHROME_BIN` if Chrome is installed outside the default macOS/Linux paths.
The film timeline, scene timings and copy live in `promo.html`; keep the
chapter timestamps in `docs/index.html` and `docs/en/index.html` in sync when
the timeline changes.
