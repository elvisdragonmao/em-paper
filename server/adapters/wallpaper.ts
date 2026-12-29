import { readdirSync, statSync, lstatSync, mkdirSync, existsSync, realpathSync, writeFileSync, readFileSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { loadConfig } from "../config.js";
import { kvGet, kvSet, recordWallpaper, recentWallpapers } from "../db.js";

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".tif", ".tiff", ".gif"]);

export interface WallpaperMeta {
  id: string;
  width: number;
  height: number;
  orientation: "portrait" | "landscape" | "square";
  dominant: string;      // #rrggbb for the paper plate backdrop
  since: number;         // epoch ms when selected
  url: string;           // /api/wallpaper?v=<id>
}

function idFor(path: string): string {
  return createHash("sha1").update(path).digest("hex").slice(0, 16);
}

/** Recursively list image files under root, never escaping root via symlinks. */
function scan(root: string): string[] {
  const rootReal = realpathSync(root);
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: string[];
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      const p = join(dir, name);
      let ls;
      try { ls = lstatSync(p); } catch { continue; }
      if (ls.isSymbolicLink()) {
        // only follow if the resolved target stays within root
        try {
          const real = realpathSync(p);
          if (!real.startsWith(rootReal)) continue;
          const st = statSync(real);
          if (st.isDirectory()) walk(p);
          else if (st.isFile() && IMAGE_EXT.has(extname(name).toLowerCase())) out.push(p);
        } catch { /* skip broken symlink */ }
        continue;
      }
      if (ls.isDirectory()) walk(p);
      else if (ls.isFile() && IMAGE_EXT.has(extname(name).toLowerCase())) out.push(p);
    }
  };
  walk(rootReal);
  return out;
}

interface IndexState { files: string[]; ts: number; dir?: string; }

function getIndex(force = false): string[] {
  const cfg = loadConfig();
  const cached = kvGet<IndexState>("wallpaper:index");
  const maxAge = cfg.wallpaper.reindexHours * 3600_000;
  const sameDir = cached?.v?.dir === cfg.wallpaper.dir;
  if (!force && sameDir && cached?.v?.files?.length && Date.now() - cached.v.ts < maxAge) return cached.v.files;
  const files = scan(cfg.wallpaper.dir);
  kvSet("wallpaper:index", { files, ts: Date.now(), dir: cfg.wallpaper.dir } satisfies IndexState);
  return files;
}

async function process(srcPath: string, id: string): Promise<WallpaperMeta> {
  const cfg = loadConfig();
  const pr = cfg.wallpaper.processing;
  mkdirSync(cfg.wallpaper.cacheDir, { recursive: true });
  const input = readFileSync(srcPath);
  const pipeline = sharp(input, { failOn: "none", animated: false })
    .rotate(); // auto-orient from EXIF, then orientation tag is dropped

  if (pr.smartCrop !== false) {
    // Smart crop: frame the salient subject (face/figure) using Sharp's attention
    // strategy, cropped to a portrait target that matches the display plate.
    const aspect = pr.cropAspect && pr.cropAspect > 0 ? pr.cropAspect : 0.75; // width/height
    let tw = pr.maxWidth, th = pr.maxHeight;
    if (tw / th > aspect) tw = Math.round(th * aspect); else th = Math.round(tw / aspect);
    pipeline.resize(tw, th, { fit: "cover", position: sharp.strategy.attention });
  } else {
    pipeline.resize(pr.maxWidth, pr.maxHeight, { fit: "inside", withoutEnlargement: true });
  }

  // e-ink (Kaleido 3) tuning: gentle brightness/sat/contrast + light sharpen
  pipeline
    .modulate({ brightness: pr.brightness, saturation: pr.saturation })
    .linear(pr.contrast, -(128 * (pr.contrast - 1)))
    .gamma(Math.max(1.0, Math.min(3.0, pr.gamma || 1.0)))
    .sharpen({ sigma: pr.sharpenSigma });

  const { data, info } = await pipeline.jpeg({ quality: pr.quality, chromaSubsampling: "4:4:4" }).toBuffer({ resolveWithObject: true });
  const outPath = join(cfg.wallpaper.cacheDir, `${id}.jpg`);
  writeFileSync(outPath, data);

  // dominant colour for the plate backdrop
  let dominant = "#f4f1ea";
  try {
    const st = await sharp(input, { failOn: "none" }).stats();
    const d = (st as any).dominant;
    if (d) dominant = `#${[d.r, d.g, d.b].map((n: number) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
  } catch { /* keep default paper */ }

  const width = info.width, height = info.height;
  const orientation = width > height ? "landscape" : width < height ? "portrait" : "square";
  return { id, width, height, orientation, dominant, since: Date.now(), url: `/api/wallpaper?v=${id}` };
}

export function getCurrentMeta(): WallpaperMeta | null {
  return kvGet<WallpaperMeta>("wallpaper:current")?.v ?? null;
}
export function getProcessedPath(id: string): string | null {
  const cfg = loadConfig();
  const p = join(cfg.wallpaper.cacheDir, `${id}.jpg`);
  return existsSync(p) ? p : null;
}

/** Rotate the wallpaper if the rotation interval elapsed (or forced / none selected). */
export async function selectIfDue(force = false): Promise<WallpaperMeta | null> {
  const cfg = loadConfig();
  const rotMs = (cfg.wallpaper.rotationMinutes && cfg.wallpaper.rotationMinutes > 0)
    ? cfg.wallpaper.rotationMinutes * 60_000
    : cfg.wallpaper.rotationHours * 3600_000;
  const current = getCurrentMeta();
  const due = force || !current || Date.now() - current.since >= rotMs || !getProcessedPath(current.id);
  if (!due) return current;

  const files = getIndex();
  if (!files.length) return current;

  const recent = new Set(recentWallpapers(Math.min(30, Math.floor(files.length / 2))));
  const pool = files.filter((f) => !recent.has(idFor(f)));
  const candidates = pool.length ? pool : files;

  // try a handful of random candidates; skip corrupt/undecodable images
  for (let attempt = 0; attempt < 8; attempt++) {
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const id = idFor(pick);
    try {
      // guard: must still be inside the configured dir
      const real = resolve(pick);
      if (!real.startsWith(realpathSync(cfg.wallpaper.dir))) continue;
      const meta = await process(pick, id);
      kvSet("wallpaper:current", meta);
      recordWallpaper(id);
      return meta;
    } catch {
      continue; // corrupt -> next candidate
    }
  }
  return current;
}

export function indexCount(): number {
  const idx = kvGet<IndexState>("wallpaper:index");
  return idx?.v?.files?.length ?? 0;
}
