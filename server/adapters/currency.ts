import { fetchJson } from "../util/http.js";
import { loadConfig } from "../config.js";
import { tzDateKey } from "../util/time.js";
import { upsertCurrencyDaily, previousCurrency } from "../db.js";

export interface CurrencyPairData {
  label: string;
  from: string;
  to: string;
  rate: number;          // 1 `from` = rate `to`
  prevRate: number | null;
  changeAbs: number | null;
  changePct: number | null;
  direction: "up" | "down" | "flat" | "na";
}
export interface CurrencyData {
  pairs: CurrencyPairData[];
  sourceUpdated: string | null;
}

// open.er-api.com: free, no key, carries TWD + CNY. Base USD -> rates per 1 USD.
export async function fetchCurrency(): Promise<CurrencyData> {
  const cfg = loadConfig();
  const base = cfg.currency.base || "USD";
  const data = await fetchJson<any>(`https://open.er-api.com/v6/latest/${base}`, { timeoutMs: 12000, retries: 3 });
  if (data.result !== "success" || !data.rates) throw new Error("currency source returned no rates");
  const rates: Record<string, number> = data.rates;
  const todayKey = tzDateKey(cfg.timezone);

  const pairs: CurrencyPairData[] = cfg.currency.pairs.map((p) => {
    // rate of 1 `from` in `to`, derived from a common base.
    const rFrom = p.from === base ? 1 : rates[p.from];
    const rTo = p.to === base ? 1 : rates[p.to];
    if (!rFrom || !rTo) {
      return { label: p.label, from: p.from, to: p.to, rate: NaN, prevRate: null, changeAbs: null, changePct: null, direction: "na" };
    }
    const rate = rTo / rFrom;
    upsertCurrencyDaily(p.label, todayKey, rate);
    const prev = previousCurrency(p.label, todayKey);
    let changeAbs: number | null = null, changePct: number | null = null;
    let direction: CurrencyPairData["direction"] = "na";
    if (prev && Number.isFinite(prev.rate) && prev.rate > 0) {
      changeAbs = rate - prev.rate;
      changePct = (changeAbs / prev.rate) * 100;
      direction = Math.abs(changePct) < 0.005 ? "flat" : changeAbs > 0 ? "up" : "down";
    }
    return { label: p.label, from: p.from, to: p.to, rate, prevRate: prev?.rate ?? null, changeAbs, changePct, direction };
  });

  return { pairs, sourceUpdated: data.time_last_update_utc || null };
}
