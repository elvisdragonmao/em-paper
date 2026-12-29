import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, "..", ".."); // dist/server -> project root

// Load .env (non-fatal) so `npm start` / systemd both work.
try {
  const envPath = process.env.EM_PAPER_ENV || join(ROOT, ".env");
  if (existsSync(envPath)) (process as any).loadEnvFile(envPath);
} catch {
  /* ignore */
}

export interface WebsiteCfg { label: string; domain: string; id: string; }
export interface CurrencyPair { label: string; from: string; to: string; }
export interface AiAccountCfg { id: string; label: string; provider: "codex" | "claude"; authFile: string; }
export interface WallpaperProcessing {
  maxWidth: number; maxHeight: number; quality: number;
  brightness: number; saturation: number; contrast: number; sharpenSigma: number; gamma: number;
  smartCrop?: boolean; cropAspect?: number;
}
export interface Config {
  timezone: string;
  server: { port: number; host: string; trustedCidrs: string[] };
  umami: { baseUrl: string; apiKey: string; websites: WebsiteCfg[] };
  currency: { base: string; pairs: CurrencyPair[] };
  aiAccounts: AiAccountCfg[];
  spotify: { hermesAuthPath: string };
  homework: { moodleBin: string; maxVisible: number };
  wallpaper: { dir: string; rotationHours: number; rotationMinutes?: number; reindexHours: number; cacheDir: string; dataDir: string; processing: WallpaperProcessing };
  intervals: {
    spotifySeconds: number; umamiMinutes: number; currencyMinutes: number;
    homeworkMinutes: number; aiUsageMinutes: number; wallpaperHours: number;
  };
  dataDir: string;
}

function readJson(path: string): any {
  return JSON.parse(readFileSync(path, "utf8"));
}

let cached: Config | null = null;

export function loadConfig(): Config {
  if (cached) return cached;
  const cfgPath = process.env.EM_PAPER_CONFIG || join(ROOT, "config.json");
  const base = existsSync(cfgPath) ? readJson(cfgPath) : readJson(join(ROOT, "config.example.json"));
  const dataDir = process.env.EM_PAPER_DATA || join(ROOT, "data");

  const apiKey = process.env.UMAMI_API_KEY || "";
  const port = Number(process.env.PORT || base.server?.port || 8830);

  cached = {
    timezone: process.env.TZ || base.timezone || "Asia/Taipei",
    server: {
      port,
      host: process.env.HOST || base.server?.host || "0.0.0.0",
      trustedCidrs: base.server?.trustedCidrs || ["127.0.0.0/8", "::1/128"]
    },
    umami: {
      baseUrl: (process.env.UMAMI_BASE_URL || base.umami?.baseUrl || "").replace(/\/$/, ""),
      apiKey,
      websites: base.umami?.websites || []
    },
    currency: {
      base: base.currency?.base || "USD",
      pairs: base.currency?.pairs || []
    },
    aiAccounts: base.aiAccounts || [],
    spotify: { hermesAuthPath: process.env.SPOTIFY_HERMES_AUTH || base.spotify?.hermesAuthPath || "/home/em/.hermes/auth.json" },
    homework: {
      moodleBin: process.env.MOODLE_BIN || base.homework?.moodleBin || "/home/em/.local/bin/moodle",
      maxVisible: base.homework?.maxVisible ?? 6
    },
    wallpaper: {
      dir: process.env.WALLPAPER_DIR || base.wallpaper?.dir || "",
      rotationHours: base.wallpaper?.rotationHours ?? 6,
      rotationMinutes: base.wallpaper?.rotationMinutes,
      reindexHours: base.wallpaper?.reindexHours ?? 12,
      cacheDir: join(dataDir, "wallpaper-cache"),
      dataDir,
      processing: {
        maxWidth: base.wallpaper?.processing?.maxWidth ?? 1600,
        maxHeight: base.wallpaper?.processing?.maxHeight ?? 2000,
        quality: base.wallpaper?.processing?.quality ?? 90,
        brightness: base.wallpaper?.processing?.brightness ?? 1.04,
        saturation: base.wallpaper?.processing?.saturation ?? 1.1,
        contrast: base.wallpaper?.processing?.contrast ?? 1.06,
        sharpenSigma: base.wallpaper?.processing?.sharpenSigma ?? 0.6,
        gamma: base.wallpaper?.processing?.gamma ?? 1.0,
        smartCrop: base.wallpaper?.processing?.smartCrop ?? true,
        cropAspect: base.wallpaper?.processing?.cropAspect ?? 0.75
      }
    },
    intervals: {
      spotifySeconds: base.intervals?.spotifySeconds ?? 20,
      umamiMinutes: base.intervals?.umamiMinutes ?? 60,
      currencyMinutes: base.intervals?.currencyMinutes ?? 120,
      homeworkMinutes: base.intervals?.homeworkMinutes ?? 5,
      aiUsageMinutes: base.intervals?.aiUsageMinutes ?? 5,
      wallpaperHours: base.intervals?.wallpaperHours ?? 6
    },
    dataDir
  };
  return cached;
}
