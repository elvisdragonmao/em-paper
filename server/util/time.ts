// Timezone-aware helpers. The process runs with TZ set from config (Asia/Taipei),
// but these helpers take an explicit tz so behaviour is deterministic regardless of env.

export function tzParts(tz: string, date = new Date()): {
  year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, weekday: "short"
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour === "24" ? "0" : parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: weekdayMap[parts.weekday as string] ?? 0
  };
}

/** ISO date string YYYY-MM-DD for the given instant in tz. */
export function tzDateKey(tz: string, date = new Date()): string {
  const p = tzParts(tz, date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Epoch ms for local midnight (start of day) of a YYYY-MM-DD in tz. */
export function tzMidnightMs(tz: string, dateKey: string): number {
  // Find the UTC instant whose tz-local wall clock is dateKey 00:00:00.
  const [y, m, d] = dateKey.split("-").map(Number);
  // Start from a guess at UTC midnight, then correct by the tz offset at that moment.
  let guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const p = tzParts(tz, new Date(guess));
    const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const offset = localAsUtc - guess; // tz offset in ms
    const target = Date.UTC(y, m - 1, d, 0, 0, 0) - offset;
    if (target === guess) break;
    guess = target;
  }
  return guess;
}

/** Shift a YYYY-MM-DD key by n days (calendar-safe). */
export function addDaysKey(dateKey: string, n: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

/** Human relative time until a future epoch-ms, compact: "2h 18m", "3d 4h", "now". */
export function relativeUntil(targetMs: number, nowMs = Date.now()): string {
  let s = Math.round((targetMs - nowMs) / 1000);
  const past = s < 0;
  s = Math.abs(s);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  let out: string;
  if (d > 0) out = `${d}d ${h}h`;
  else if (h > 0) out = `${h}h ${m}m`;
  else if (m > 0) out = `${m}m`;
  else out = past ? "just now" : "<1m";
  return past ? `-${out}` : out;
}
