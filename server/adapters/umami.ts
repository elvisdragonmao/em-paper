import { fetchJson } from "../util/http.js";
import { loadConfig } from "../config.js";
import { tzDateKey, tzMidnightMs, addDaysKey } from "../util/time.js";

export interface UmamiSite {
  label: string;
  domain: string;
  websiteId: string;
  pageviews: number | null;     // yesterday
  visitors: number | null;      // yesterday
  prevPageviews: number | null; // day-before
  changePct: number | null;     // yesterday vs day-before (pageviews)
  series: number[];             // D-7..D-1 daily pageviews
  status: "ok" | "stale" | "error";
}
export interface UmamiData {
  sites: UmamiSite[];
  dateKey: string; // the D-1 (yesterday) key the figures represent
}

function headers() {
  const cfg = loadConfig();
  return { Authorization: `Bearer ${cfg.umami.apiKey}` };
}

async function fetchSite(siteCfg: { label: string; domain: string; id: string }, tz: string): Promise<UmamiSite> {
  const cfg = loadConfig();
  const base = cfg.umami.baseUrl;
  const todayKey = tzDateKey(tz);
  const yKey = addDaysKey(todayKey, -1);
  const y0 = tzMidnightMs(tz, yKey);
  const y1 = tzMidnightMs(tz, todayKey); // start of today = end of yesterday
  const s7 = tzMidnightMs(tz, addDaysKey(todayKey, -7));

  const statsUrl = `${base}/api/websites/${siteCfg.id}/stats?startAt=${y0}&endAt=${y1 - 1}&timezone=${encodeURIComponent(tz)}&compare=prev`;
  const pvUrl = `${base}/api/websites/${siteCfg.id}/pageviews?startAt=${s7}&endAt=${y1 - 1}&unit=day&timezone=${encodeURIComponent(tz)}`;

  const [stats, pv] = await Promise.all([
    fetchJson<any>(statsUrl, { headers: headers(), timeoutMs: 12000, retries: 2 }),
    fetchJson<any>(pvUrl, { headers: headers(), timeoutMs: 12000, retries: 2 })
  ]);

  const pageviews = numOf(stats.pageviews);
  const visitors = numOf(stats.visitors);
  const prevPageviews = numOf(stats.comparison?.pageviews);
  let changePct: number | null = null;
  if (prevPageviews != null && prevPageviews > 0 && pageviews != null) {
    changePct = ((pageviews - prevPageviews) / prevPageviews) * 100;
  }

  // Take daily pageviews buckets strictly before today, last 7.
  const buckets: { x: string; y: number }[] = Array.isArray(pv.pageviews) ? pv.pageviews : [];
  const series = buckets
    .filter((b) => (b.x || "").slice(0, 10) < todayKey)
    .map((b) => Number(b.y) || 0)
    .slice(-7);

  return {
    label: siteCfg.label, domain: siteCfg.domain, websiteId: siteCfg.id,
    pageviews, visitors, prevPageviews, changePct, series, status: "ok"
  };
}

function numOf(v: any): number | null {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (typeof v === "object" && typeof v.value === "number") return v.value; // older umami shape
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Fetch all sites with per-site fallback to previous data on failure. */
export async function fetchUmami(prev?: UmamiData | null): Promise<UmamiData> {
  const cfg = loadConfig();
  const tz = cfg.timezone;
  if (!cfg.umami.apiKey) throw new Error("UMAMI_API_KEY not set");
  const todayKey = tzDateKey(tz);
  const results = await Promise.allSettled(cfg.umami.websites.map((w) => fetchSite(w, tz)));
  let anyOk = false;
  const sites: UmamiSite[] = results.map((r, i) => {
    const w = cfg.umami.websites[i];
    if (r.status === "fulfilled") { anyOk = true; return r.value; }
    const old = prev?.sites.find((s) => s.websiteId === w.id);
    if (old) return { ...old, status: "stale" };
    return { label: w.label, domain: w.domain, websiteId: w.id, pageviews: null, visitors: null, prevPageviews: null, changePct: null, series: [], status: "error" };
  });
  if (!anyOk) throw new Error("all umami sites failed");
  return { sites, dateKey: addDaysKey(todayKey, -1) };
}
