import { createHash } from "node:crypto";
import { loadConfig } from "./config.js";
import { ModuleStore } from "./state.js";
import { pruneAiSamples } from "./db.js";
import { computeDateTime, type DateTimeData } from "./adapters/datetime.js";
import { fetchSpotify, type SpotifyData } from "./adapters/spotify.js";
import { fetchUmami, type UmamiData } from "./adapters/umami.js";
import { fetchCurrency, type CurrencyData } from "./adapters/currency.js";
import { fetchHomework, type HomeworkData } from "./adapters/homework.js";
import { fetchAiUsage, type AiUsageData } from "./adapters/aiusage.js";
import { selectIfDue, getCurrentMeta, indexCount, type WallpaperMeta } from "./adapters/wallpaper.js";

const stores = {
  date: new ModuleStore<DateTimeData>("date", false),
  spotify: new ModuleStore<SpotifyData>("spotify"),
  analytics: new ModuleStore<UmamiData>("analytics"),
  currency: new ModuleStore<CurrencyData>("currency"),
  homework: new ModuleStore<HomeworkData>("homework"),
  ai: new ModuleStore<AiUsageData>("ai"),
  wallpaper: new ModuleStore<WallpaperMeta>("wallpaper")
};

const timers: NodeJS.Timeout[] = [];

async function guard(name: string, fn: () => Promise<void>) {
  try { await fn(); } catch (err) { console.error(`[refresh:${name}]`, err instanceof Error ? err.message : err); }
}

function refreshDate() {
  const cfg = loadConfig();
  stores.date.success(computeDateTime(cfg.timezone));
}
async function refreshSpotify() {
  try { stores.spotify.success(await fetchSpotify()); }
  catch (e) { stores.spotify.failure(msg(e)); }
}
async function refreshAnalytics() {
  try { stores.analytics.success(await fetchUmami(stores.analytics.get().data)); }
  catch (e) { stores.analytics.failure(msg(e)); }
}
async function refreshCurrency() {
  try { stores.currency.success(await fetchCurrency()); }
  catch (e) { stores.currency.failure(msg(e)); }
}
async function refreshHomework() {
  try { stores.homework.success(await fetchHomework()); }
  catch (e) { stores.homework.failure(msg(e)); }
}
async function refreshAi() {
  try { stores.ai.success(await fetchAiUsage(stores.ai.get().data)); }
  catch (e) { stores.ai.failure(msg(e)); }
}
async function refreshWallpaper(force = false) {
  try {
    const meta = await selectIfDue(force);
    if (meta) stores.wallpaper.success(meta);
    else stores.wallpaper.failure("no wallpaper available");
  } catch (e) { stores.wallpaper.failure(msg(e)); }
}

function msg(e: unknown): string { return e instanceof Error ? e.message : String(e); }

function msUntilNextTaipeiMidnight(tz: string): number {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const h = Number(parts.hour === "24" ? 0 : parts.hour), m = Number(parts.minute), s = Number(parts.second);
  const elapsed = (h * 3600 + m * 60 + s) * 1000;
  return 24 * 3600_000 - elapsed + 2000; // +2s cushion past midnight
}

export async function startDashboard() {
  const cfg = loadConfig();
  const iv = cfg.intervals;

  // initial fetches (sequential-ish so first dashboard is populated fast)
  refreshDate();
  await Promise.allSettled([refreshWallpaper(false), refreshSpotify(), refreshCurrency(), refreshHomework(), refreshAnalytics(), refreshAi()]);

  // periodic refreshers
  timers.push(setInterval(refreshDate, 60_000));
  timers.push(setInterval(() => guard("spotify", refreshSpotify), iv.spotifySeconds * 1000));
  timers.push(setInterval(() => guard("analytics", refreshAnalytics), iv.umamiMinutes * 60_000));
  timers.push(setInterval(() => guard("currency", refreshCurrency), iv.currencyMinutes * 60_000));
  timers.push(setInterval(() => guard("homework", refreshHomework), iv.homeworkMinutes * 60_000));
  timers.push(setInterval(() => guard("ai", refreshAi), iv.aiUsageMinutes * 60_000));
  const wallMs = (cfg.wallpaper.rotationMinutes && cfg.wallpaper.rotationMinutes > 0)
    ? cfg.wallpaper.rotationMinutes * 60_000
    : cfg.wallpaper.rotationHours * 3600_000;
  const wallCheckMs = Math.max(60_000, Math.min(wallMs, 30 * 60_000));
  timers.push(setInterval(() => guard("wallpaper", () => refreshWallpaper(false)), wallCheckMs));
  timers.push(setInterval(() => pruneAiSamples(14 * 86400_000), 6 * 3600_000));

  // local-midnight boundary: date rolls over, "yesterday" analytics changes, homework relative labels
  const armMidnight = () => {
    const t = setTimeout(() => {
      refreshDate();
      guard("analytics", refreshAnalytics);
      guard("homework", refreshHomework);
      armMidnight();
    }, msUntilNextTaipeiMidnight(cfg.timezone));
    timers.push(t);
  };
  armMidnight();
}

export function stopDashboard() { timers.forEach(clearInterval); timers.length = 0; }

/** Force-refresh everything (manual refresh). */
export async function refreshAll(forceWallpaper = false) {
  refreshDate();
  await Promise.allSettled([
    guard("wallpaper", () => refreshWallpaper(forceWallpaper)),
    guard("spotify", refreshSpotify), guard("currency", refreshCurrency),
    guard("homework", refreshHomework), guard("analytics", refreshAnalytics), guard("ai", refreshAi)
  ]);
}

function wrap<T>(s: ModuleStore<T>) {
  const st = s.get();
  return { status: st.status, updatedAt: st.updatedAt, version: st.version, error: st.error, data: st.data };
}

export function buildDashboard() {
  const cfg = loadConfig();
  const modules = {
    date: wrap(stores.date),
    spotify: wrap(stores.spotify),
    analytics: wrap(stores.analytics),
    currency: wrap(stores.currency),
    homework: wrap(stores.homework),
    ai: wrap(stores.ai),
    wallpaper: { ...wrap(stores.wallpaper), data: getCurrentMeta() }
  };
  const version = createHash("sha1")
    .update(Object.values(modules).map((m) => m.version).join("|"))
    .digest("hex").slice(0, 16);
  return {
    generatedAt: Date.now(),
    tz: cfg.timezone,
    version,
    wallpaperIndexCount: indexCount(),
    modules
  };
}

export function dashboardStatuses() {
  const d = buildDashboard();
  return Object.fromEntries(Object.entries(d.modules).map(([k, v]) => [k, { status: v.status, updatedAt: v.updatedAt, error: (v as any).error }]));
}
