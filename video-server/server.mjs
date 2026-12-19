// Ember's video server: turns Ember's uploaded MP4s into HLS (360p and 720p, in 4 second pieces)
// so videos start faster and switch quality as the connection changes. Nothing secret lives here:
// it only reads public video files from Ember's own storage (the hosts in ALLOWED) and serves the
// HLS it makes from this server's disk. Caddy (in front) serves /h/... and handles HTTPS.
//
// GET /hls?src=<video address>   { url } when ready, or { state: "making" } (and starts making it)
// GET /health                     ok
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, statfsSync, readdirSync, statSync } from "node:fs";
import { createServer } from "node:http";

const ROOT = process.env.HLS_DIR || "/srv/hls";
const PUBLIC = process.env.PUBLIC_BASE || "";
const ALLOWED = (process.env.ALLOWED_HOSTS || "").split(",").map((h) => h.trim()).filter(Boolean);
const WORKERS = Number(process.env.WORKERS || 2);
mkdirSync(ROOT, { recursive: true });

const queue = [];
const busy = new Set();
const failed = new Map(); // key -> time, so a broken file isn't retried for an hour

const keyOf = (src) => createHash("sha256").update(src).digest("hex").slice(0, 32);

function allowed(src) {
  try {
    const u = new URL(src);
    return u.protocol === "https:" && ALLOWED.includes(u.host) && /\.(mp4|mov|m4v|webm)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** True when the video has a sound track (some clips have none). */
function hasAudio(src) {
  return new Promise((resolve) => {
    const p = spawn("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", src], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("close", () => resolve(out.trim().length > 0));
  });
}

/** Scales so the shorter side is at most n pixels (portrait reels and landscape videos alike). */
const fit = (n) => `scale=w='if(gt(iw\\,ih)\\,-2\\,min(${n}\\,iw))':h='if(gt(iw\\,ih)\\,min(${n}\\,ih)\\,-2)'`;

/** Two sizes, one master playlist. */
async function transcode(src, out) {
  const audio = await hasAudio(src);
  const args = [
    "-hide_banner", "-loglevel", "error", "-y", "-i", src,
    "-filter_complex", `[0:v]split=2[a][b];[a]${fit(720)}[v720];[b]${fit(360)}[v360]`,
    "-map", "[v720]", ...(audio ? ["-map", "0:a:0"] : []), "-map", "[v360]", ...(audio ? ["-map", "0:a:0"] : []),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-profile:v", "main", "-g", "48", "-sc_threshold", "0",
    "-b:v:0", "2000k", "-maxrate:v:0", "2400k", "-bufsize:v:0", "4000k",
    "-b:v:1", "600k", "-maxrate:v:1", "750k", "-bufsize:v:1", "1200k",
    ...(audio ? ["-c:a", "aac", "-b:a", "96k", "-ac", "2"] : []),
    "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod", "-hls_flags", "independent_segments",
    "-hls_segment_filename", `${out}/%v/%03d.ts`, "-master_pl_name", "master.m3u8",
    "-var_stream_map", audio ? "v:0,a:0 v:1,a:1" : "v:0 v:1", `${out}/%v/index.m3u8`,
  ];
  return new Promise((resolve) => {
    const p = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => {
      if (code !== 0) console.error("ffmpeg failed", src, err.slice(-400));
      resolve(code === 0);
    });
  });
}

function pump() {
  while (busy.size < WORKERS && queue.length) {
    const { src, key } = queue.shift();
    busy.add(key);
    const tmp = `${ROOT}/.tmp-${key}`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(`${tmp}/0`, { recursive: true });
    mkdirSync(`${tmp}/1`, { recursive: true });
    transcode(src, tmp).then((ok) => {
      if (ok) renameSync(tmp, `${ROOT}/${key}`);
      else {
        rmSync(tmp, { recursive: true, force: true });
        failed.set(key, Date.now());
      }
      busy.delete(key);
      pump();
    });
  }
}

/** Keeps the disk under 80% full by removing the least recently made videos (they're remade on demand). */
function tidy() {
  try {
    const fs = statfsSync(ROOT);
    if (1 - fs.bavail / fs.blocks < 0.8) return;
    const dirs = readdirSync(ROOT).filter((d) => !d.startsWith(".")).map((d) => ({ d, t: statSync(`${ROOT}/${d}`).mtimeMs })).sort((a, b) => a.t - b.t);
    for (const { d } of dirs.slice(0, Math.max(1, Math.ceil(dirs.length / 10)))) rmSync(`${ROOT}/${d}`, { recursive: true, force: true });
  } catch (e) {
    console.error("tidy", e);
  }
}
setInterval(tidy, 10 * 60_000);

const send = (res, code, body) => {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/health") return send(res, 200, { ok: true, queue: queue.length, busy: busy.size });
  if (u.pathname !== "/hls" || req.method !== "GET") return send(res, 404, { error: "Not found" });
  const src = u.searchParams.get("src") || "";
  if (!allowed(src)) return send(res, 400, { error: "Not an Ember video" });
  const key = keyOf(src);
  if (existsSync(`${ROOT}/${key}/master.m3u8`)) return send(res, 200, { url: `${PUBLIC}/h/${key}/master.m3u8` });
  const f = failed.get(key);
  if (f && Date.now() - f < 3600_000) return send(res, 200, { state: "failed" });
  if (!busy.has(key) && !queue.some((q) => q.key === key)) {
    if (queue.length > 500) return send(res, 200, { state: "busy" });
    queue.push({ src, key });
    pump();
  }
  return send(res, 200, { state: "making" });
}).listen(8080, "127.0.0.1", () => console.log("ember video server on 8080"));
