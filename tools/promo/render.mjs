#!/usr/bin/env node
/**
 * Render the promotional film with the local Chrome installation.
 *
 * Usage:
 *   node render.mjs still --lang zh --time 8 --out /tmp/title.png
 *   node render.mjs video --lang zh --out docs/assets/promo-zh.mp4 --audio /tmp/promo-audio.wav
 *
 * The source page exposes window.__promo.seek(seconds), which sets every CSS
 * animation to an exact point in time. Each frame is therefore deterministic,
 * and the result is encoded with ffmpeg.
 */
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROMO_HTML = join(SCRIPT_DIR, "promo.html");
const DURATION = 45;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
      args[key] = value;
    } else {
      args._.push(arg);
    }
  }
  return args;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error("Chrome was not found. Set CHROME_BIN to a Chromium-based browser.");
  return found;
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

async function waitForJson(url, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch (error) {
      /* Chrome is still starting. */
    }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class Cdp {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
  }

  connect() {
    return new Promise((resolveConnect, reject) => {
      const socket = new WebSocket(this.url);
      this.socket = socket;
      socket.addEventListener("open", () => resolveConnect());
      socket.addEventListener("error", (event) => reject(new Error(`CDP socket error: ${event.message ?? "unknown"}`)));
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data);
        if (message.id === undefined) return;
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
        else entry.resolve(message.result);
      });
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolveSend, reject) => {
      this.pending.set(id, { resolve: resolveSend, reject, method });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.socket.close();
    } catch (error) {
      /* ignore */
    }
  }
}

async function openPromo(lang, width = 1920, height = 1080) {
  const chromeBin = findChrome();
  const port = await getFreePort();
  const profileDir = mkdtempSync(join(tmpdir(), "promo-chrome-"));
  const chrome = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--force-device-scale-factor=1",
      "--mute-audio",
      `--user-data-dir=${profileDir}`,
      `--window-size=${width},${height}`,
      `--remote-debugging-port=${port}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    await waitForJson(`http://127.0.0.1:${port}/json/version`);
    const target = await (
      await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })
    ).json();
    const cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const url = `${pathToFileURL(PROMO_HTML).href}?lang=${lang}&capture=1`;
    await cdp.send("Page.navigate", { url });

    const started = Date.now();
    let info = null;
    while (Date.now() - started < 30000) {
      try {
        const result = await cdp.send("Runtime.evaluate", {
          expression:
            "window.__promo && window.__promo.ready ? { ready: true, missing: window.__promo.missing } : { ready: false }",
          returnByValue: true,
        });
        const value = result.result?.value;
        if (value?.ready) {
          info = value;
          break;
        }
      } catch (error) {
        /* The document is still navigating. */
      }
      await sleep(100);
    }
    if (!info) throw new Error("Timed out waiting for the promo page to become ready.");
    if (info.missing.length) throw new Error(`Missing i18n keys: ${info.missing.join(", ")}`);

    return { cdp, chrome, profileDir, port };
  } catch (error) {
    try {
      chrome.kill();
    } catch (killError) {
      /* ignore */
    }
    rmSync(profileDir, { recursive: true, force: true });
    throw error;
  }
}

async function seekAndRender(cdp, seconds) {
  await cdp.send("Runtime.evaluate", {
    expression: `(async () => {
      window.__promo.seek(${seconds});
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return true;
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
}

async function capture(cdp, format = "png", quality = 95) {
  const params = { format, fromSurface: true, captureBeyondViewport: false };
  if (format === "jpeg") params.quality = quality;
  const result = await cdp.send("Page.captureScreenshot", params);
  return Buffer.from(result.data, "base64");
}

async function closePromo({ cdp, chrome, profileDir }) {
  cdp.close();
  await new Promise((resolveExit) => {
    if (chrome.exitCode !== null) return resolveExit();
    const timer = setTimeout(() => {
      try {
        chrome.kill("SIGKILL");
      } catch (error) {
        /* ignore */
      }
      resolveExit();
    }, 3000);
    chrome.once("exit", () => {
      clearTimeout(timer);
      resolveExit();
    });
    try {
      chrome.kill();
    } catch (error) {
      clearTimeout(timer);
      resolveExit();
    }
  });
  await sleep(120);
  rmSync(profileDir, { recursive: true, force: true });
}

async function renderStill(args) {
  const lang = args.lang === "en" ? "en" : "zh";
  const time = Number(args.time ?? 8);
  const out = resolve(args.out ?? `promo-${lang}.png`);
  const session = await openPromo(lang);
  try {
    await seekAndRender(session.cdp, time);
    const buffer = await capture(session.cdp, "png");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, buffer);
    console.log(`still ${out} @ ${time}s`);
  } finally {
    await closePromo(session);
  }
}

async function renderVideo(args) {
  const lang = args.lang === "en" ? "en" : "zh";
  const out = resolve(args.out ?? `promo-${lang}.mp4`);
  const fps = Number(args.fps ?? 30);
  const audio = args.audio ? resolve(args.audio) : null;
  const framesDir = mkdtempSync(join(tmpdir(), `promo-frames-${lang}-`));
  const totalFrames = Math.round(DURATION * fps);
  const session = await openPromo(lang);
  const started = Date.now();
  try {
    console.log(`rendering ${totalFrames} frames (${lang}, ${fps} fps)…`);
    for (let i = 0; i < totalFrames; i += 1) {
      await seekAndRender(session.cdp, i / fps);
      const buffer = await capture(session.cdp, "jpeg", 96);
      writeFileSync(join(framesDir, `frame-${String(i).padStart(5, "0")}.jpg`), buffer);
      if (i > 0 && i % 150 === 0) {
        const elapsed = (Date.now() - started) / 1000;
        console.log(`  ${i}/${totalFrames} frames (${elapsed.toFixed(0)}s elapsed)`);
      }
    }
  } finally {
    await closePromo(session);
  }

  const ffmpegArgs = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-framerate",
    String(fps),
    "-i",
    join(framesDir, "frame-%05d.jpg"),
  ];
  if (audio) ffmpegArgs.push("-i", audio);
  ffmpegArgs.push(
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "19",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(fps),
    "-t",
    String(DURATION),
    "-movflags",
    "+faststart"
  );
  if (audio) ffmpegArgs.push("-c:a", "aac", "-b:a", "160k", "-shortest");
  ffmpegArgs.push(out);
  mkdirSync(dirname(out), { recursive: true });
  execFileSync("ffmpeg", ffmpegArgs, { stdio: "inherit" });
  rmSync(framesDir, { recursive: true, force: true });
  console.log(`video ${out}`);
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0] ?? "still";
if (command === "still") await renderStill(args);
else if (command === "video") await renderVideo(args);
else {
  console.error("Usage: render.mjs still|video [--lang zh|en] ...");
  process.exitCode = 1;
}
