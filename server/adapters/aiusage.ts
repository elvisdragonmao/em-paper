import { readFileSync } from "node:fs";
import { fetchWithRetry } from "../util/http.js";
import { loadConfig, type AiAccountCfg } from "../config.js";
import { insertAiSample, aiSeries } from "../db.js";
import { relativeUntil } from "../util/time.js";

export interface UsageWindow {
  remaining: number | null;   // 0..100 (remaining, not used)
  resetAt: number | null;     // epoch ms
  resetRelative: string | null;
  series: { t: number; v: number }[];
}
export interface AiAccount {
  id: string;
  label: string;
  provider: "codex" | "claude";
  status: "ok" | "stale" | "error";
  low: boolean;
  windows: { "5h": UsageWindow; weekly: UsageWindow };
  note?: string;
}
export interface AiUsageData { accounts: AiAccount[]; }

const LOW_THRESHOLD = 15;

function readToken(authFile: string): string {
  const j = JSON.parse(readFileSync(authFile, "utf8"));
  const t = j.access_token || j.accessToken;
  if (!t) throw new Error("no access_token in auth file");
  return t;
}

async function fetchCodex(token: string): Promise<{ fiveH: { rem: number; reset: number }; weekly: { rem: number; reset: number } }> {
  const res = await fetchWithRetry("https://chatgpt.com/backend-api/wham/usage", {
    headers: { Authorization: `Bearer ${token}`, "User-Agent": "codex-cli", originator: "codex_cli_rs" },
    timeoutMs: 15000, retries: 1
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`codex usage HTTP ${res.status}: ${text.slice(0, 120)}`);
  const d = JSON.parse(text);
  const rl = d.rate_limit || {};
  const prim = rl.primary_window || {};
  const sec = rl.secondary_window || {};
  const mk = (w: any) => ({
    rem: typeof w.used_percent === "number" ? clamp(100 - w.used_percent) : NaN,
    reset: typeof w.reset_at === "number" ? w.reset_at * 1000 : NaN
  });
  const fiveH = mk(prim), weekly = mk(sec);
  if (!Number.isFinite(fiveH.rem) && !Number.isFinite(weekly.rem)) throw new Error("codex usage: no windows");
  return { fiveH, weekly };
}

async function fetchClaude(token: string): Promise<{ fiveH: { rem: number; reset: number }; weekly: { rem: number; reset: number } }> {
  const res = await fetchWithRetry("https://api.anthropic.com/api/oauth/usage", {
    headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", "User-Agent": "claude-cli/2.1.340" },
    timeoutMs: 15000, retries: 0 // this endpoint rate-limits hard; never hammer
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`claude usage HTTP ${res.status}: ${text.slice(0, 120)}`);
  const d = JSON.parse(text);
  const fh = d.five_hour || {}, sd = d.seven_day || {};
  const fiveH = {
    rem: typeof fh.utilization === "number" ? clamp(100 - (fh.utilization_precise ?? fh.utilization)) : NaN,
    reset: fh.resets_at ? Date.parse(fh.resets_at) : NaN
  };
  const weekly = {
    rem: typeof sd.utilization === "number" ? clamp(100 - (sd.utilization_precise ?? sd.utilization)) : NaN,
    reset: sd.resets_at ? Date.parse(sd.resets_at) : NaN
  };
  if (!Number.isFinite(fiveH.rem) && !Number.isFinite(weekly.rem)) throw new Error("claude usage: no windows");
  return { fiveH, weekly };
}

function clamp(n: number): number { return Math.max(0, Math.min(100, n)); }

function downsample(series: { ts: number; v: number }[], max = 48): { t: number; v: number }[] {
  if (series.length <= max) return series.map((s) => ({ t: s.ts, v: s.v }));
  const step = series.length / max;
  const out: { t: number; v: number }[] = [];
  for (let i = 0; i < max; i++) out.push({ t: series[Math.floor(i * step)].ts, v: series[Math.floor(i * step)].v } as any);
  const last = series[series.length - 1];
  out.push({ t: last.ts, v: last.v });
  return out;
}

async function fetchAccount(acc: AiAccountCfg): Promise<AiAccount> {
  const token = readToken(acc.authFile);
  const data = acc.provider === "codex" ? await fetchCodex(token) : await fetchClaude(token);
  const now = Date.now();
  // persist only real samples (never fake 0%)
  if (Number.isFinite(data.fiveH.rem)) insertAiSample({ accountId: acc.id, provider: acc.provider, windowType: "5h", remainingPercent: data.fiveH.rem, resetAt: Number.isFinite(data.fiveH.reset) ? data.fiveH.reset : null, dataStatus: "ok", ts: now });
  if (Number.isFinite(data.weekly.rem)) insertAiSample({ accountId: acc.id, provider: acc.provider, windowType: "weekly", remainingPercent: data.weekly.rem, resetAt: Number.isFinite(data.weekly.reset) ? data.weekly.reset : null, dataStatus: "ok", ts: now });

  const w = (win: "5h" | "weekly", rem: number, reset: number, sinceMs: number): UsageWindow => ({
    remaining: Number.isFinite(rem) ? rem : null,
    resetAt: Number.isFinite(reset) ? reset : null,
    resetRelative: Number.isFinite(reset) ? relativeUntil(reset) : null,
    series: downsample(aiSeries(acc.id, win, sinceMs))
  });
  const fiveH = w("5h", data.fiveH.rem, data.fiveH.reset, 5 * 3600_000 + 600_000);
  const weekly = w("weekly", data.weekly.rem, data.weekly.reset, 7 * 86400_000);
  const low = (fiveH.remaining != null && fiveH.remaining < LOW_THRESHOLD) || (weekly.remaining != null && weekly.remaining < LOW_THRESHOLD);
  return { id: acc.id, label: acc.label, provider: acc.provider, status: "ok", low, windows: { "5h": fiveH, weekly } };
}

export async function fetchAiUsage(prev?: AiUsageData | null): Promise<AiUsageData> {
  const cfg = loadConfig();
  const results = await Promise.allSettled(cfg.aiAccounts.map((a) => fetchAccount(a)));
  const accounts: AiAccount[] = results.map((r, i) => {
    const cfgA = cfg.aiAccounts[i];
    if (r.status === "fulfilled") return r.value;
    const old = prev?.accounts.find((a) => a.id === cfgA.id);
    if (old) return { ...old, status: "stale", note: shortErr(r.reason) };
    return {
      id: cfgA.id, label: cfgA.label, provider: cfgA.provider, status: "error", low: false,
      windows: { "5h": emptyWin(), weekly: emptyWin() }, note: shortErr(r.reason)
    };
  });
  return { accounts };
}

function emptyWin(): UsageWindow { return { remaining: null, resetAt: null, resetRelative: null, series: [] }; }
function shortErr(e: unknown): string { return (e instanceof Error ? e.message : String(e)).slice(0, 80); }
