import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { readFile } from "node:fs/promises";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { loadConfig, ROOT } from "./config.js";
import { IpAllowlist } from "./util/ipallow.js";
import { fetchWithRetry } from "./util/http.js";
import { startDashboard, buildDashboard, dashboardStatuses, refreshAll } from "./dashboard.js";
import { getProcessedPath, getCurrentMeta } from "./adapters/wallpaper.js";
import { artSourceFor } from "./adapters/spotify.js";

const cfg = loadConfig();
process.env.TZ = cfg.timezone;

const WEB_DIR = join(ROOT, "web", "dist");
const ART_DIR = join(cfg.dataDir, "art-cache");
const allow = new IpAllowlist(cfg.server.trustedCidrs);

const app = Fastify({ logger: { level: "warn" }, trustProxy: false, bodyLimit: 1024 * 64 });

// ---- IP allowlist: only trusted internal networks ----
app.addHook("onRequest", async (req, reply) => {
  if (!allow.allows(req.ip)) {
    reply.code(403).type("text/plain").send("EM Paper is restricted to the local network.");
    return reply;
  }
});

// ---- API: aggregate dashboard with ETag ----
app.get("/api/dashboard", async (req, reply) => {
  const payload = buildDashboard();
  const etag = `"${payload.version}"`;
  if (req.headers["if-none-match"] === etag) {
    reply.code(304).header("ETag", etag).send();
    return;
  }
  reply.header("ETag", etag).header("Cache-Control", "no-cache").send(payload);
});

app.get("/api/health", async () => ({ ok: true, ...dashboardStatuses(), ts: Date.now() }));

app.post("/api/refresh", async (req) => {
  const q = req.query as Record<string, string>;
  await refreshAll(q.wallpaper === "1" || q.wallpaper === "true");
  return { ok: true, ...dashboardStatuses() };
});

// ---- Wallpaper image (processed, cached on disk) ----
app.get("/api/wallpaper", async (req, reply) => {
  const q = req.query as Record<string, string>;
  const current = getCurrentMeta();
  const id = q.v || current?.id;
  const path = id ? getProcessedPath(id) : null;
  if (!path) { reply.code(404).send({ error: "no wallpaper" }); return; }
  const buf = await readFile(path);
  reply.header("Content-Type", "image/jpeg")
    .header("ETag", `"${id}"`)
    .header("Cache-Control", "public, max-age=86400, immutable")
    .send(buf);
});

// ---- Album art proxy (Spotify CDN -> processed -> cached). Client never sees Spotify URLs. ----
const ART_HOST = /(^|\.)scdn\.co$/i;
app.get("/api/art", async (req, reply) => {
  const q = req.query as Record<string, string>;
  const tid = q.tid;
  if (!tid) { reply.code(400).send({ error: "tid required" }); return; }
  mkdirSync(ART_DIR, { recursive: true });
  const cachePath = join(ART_DIR, `${tid.replace(/[^a-zA-Z0-9]/g, "")}.jpg`);
  if (existsSync(cachePath)) {
    reply.header("Content-Type", "image/jpeg").header("Cache-Control", "public, max-age=86400").send(readFileSync(cachePath));
    return;
  }
  const src = artSourceFor(tid);
  if (!src) { reply.code(404).send({ error: "unknown track art" }); return; }
  try {
    const host = new URL(src.url).hostname;
    if (!ART_HOST.test(host)) { reply.code(400).send({ error: "art host not allowed" }); return; }
    const res = await fetchWithRetry(src.url, { headers: { Accept: "image/*" }, timeoutMs: 10000, retries: 2 });
    if (!res.ok) { reply.code(502).send({ error: "art fetch failed" }); return; }
    const input = Buffer.from(await res.arrayBuffer());
    const out = await sharp(input, { failOn: "none" })
      .resize(600, 600, { fit: "inside", withoutEnlargement: true })
      .modulate({ brightness: 1.03, saturation: 1.08 })
      .linear(1.05, -(128 * 0.05))
      .sharpen({ sigma: 0.5 })
      .jpeg({ quality: 88, chromaSubsampling: "4:4:4" })
      .toBuffer();
    writeFileSync(cachePath, out);
    reply.header("Content-Type", "image/jpeg").header("Cache-Control", "public, max-age=86400").send(out);
  } catch (e) {
    reply.code(502).send({ error: "art processing failed" });
  }
});

// ---- Static frontend (production build) ----
if (existsSync(WEB_DIR)) {
  await app.register(fastifyStatic, { root: WEB_DIR, index: ["index.html"], wildcard: true });
  app.setNotFoundHandler((req, reply) => {
    if (req.raw.url && req.raw.url.startsWith("/api/")) { reply.code(404).send({ error: "not found" }); return; }
    reply.type("text/html").send(readFileSync(join(WEB_DIR, "index.html")));
  });
} else {
  app.get("/", async (_req, reply) => reply.type("text/plain").send("EM Paper server running. Frontend not built yet (run `npm run build`)."));
}

const start = async () => {
  await startDashboard();
  await app.listen({ port: cfg.server.port, host: cfg.server.host });
  console.log(`EM Paper listening on http://${cfg.server.host}:${cfg.server.port} (tz=${cfg.timezone})`);
};
start().catch((err) => { console.error("fatal:", err); process.exit(1); });
