import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadConfig } from "../config.js";
import { tzParts, tzDateKey, addDaysKey } from "../util/time.js";

const pExecFile = promisify(execFile);

export interface HomeworkItem {
  id: string;
  course: string;
  courseShort: string;
  title: string;
  dueAt: number;        // epoch ms
  dueLabel: string;     // "今天 23:59" / "明天 18:00" / "12/30 (三) 18:00"
  relative: string;     // "2d 4h" / "逾期 3d"
  overdue: boolean;
  urgency: "overdue" | "today" | "soon" | "normal";
  url: string;
}
export interface HomeworkData {
  items: HomeworkItem[];
  visible: HomeworkItem[];
  moreCount: number;
  total: number;
  overdueCount: number;
  dueDates: string[]; // dateKeys that have >=1 deadline (for calendar dots)
}

let courseCache: { map: Map<string, string>; ts: number } | null = null;

async function runMoodle(args: string[], timeoutMs = 45000): Promise<any> {
  const cfg = loadConfig();
  const { stdout } = await pExecFile(
    cfg.homework.moodleBin,
    ["--credential-store", "file", "--read-only", ...args],
    { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, env: process.env }
  );
  const parsed = JSON.parse(stdout);
  return parsed?.data ?? parsed;
}

async function courseMap(): Promise<Map<string, string>> {
  if (courseCache && Date.now() - courseCache.ts < 6 * 3600_000) return courseCache.map;
  const map = new Map<string, string>();
  try {
    const list = await runMoodle(["course", "list", "--json"]);
    for (const c of list as any[]) {
      const name = c.display_name || c.full_name || c.short_name;
      if (c.id != null && name) map.set(String(c.id), String(name));
    }
    courseCache = { map, ts: Date.now() };
  } catch {
    if (courseCache) return courseCache.map; // keep stale
  }
  return map;
}

function labelFor(tz: string, dueMs: number, nowKey: string): { dueLabel: string; relative: string } {
  const p = tzParts(tz, new Date(dueMs));
  const dueKey = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  const hhmm = `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  const wd = ["日", "一", "二", "三", "四", "五", "六"][p.weekday];
  let dueLabel: string;
  if (dueKey === nowKey) dueLabel = `今天 ${hhmm}`;
  else if (dueKey === addDaysKey(nowKey, 1)) dueLabel = `明天 ${hhmm}`;
  else dueLabel = `${p.month}/${p.day} (${wd}) ${hhmm}`;

  const now = Date.now();
  let diff = Math.round((dueMs - now) / 1000);
  const past = diff < 0;
  diff = Math.abs(diff);
  const d = Math.floor(diff / 86400), h = Math.floor((diff % 86400) / 3600), m = Math.floor((diff % 3600) / 60);
  let core = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
  const relative = past ? `逾期 ${core}` : core;
  return { dueLabel, relative };
}

export async function fetchHomework(): Promise<HomeworkData> {
  const cfg = loadConfig();
  const tz = cfg.timezone;
  const nowKey = tzDateKey(tz);
  const now = Date.now();
  const graceDays = 30;
  const graceFloor = now - graceDays * 86400_000;

  const [events, cmap] = await Promise.all([runMoodle(["calendar", "upcoming", "--json"]), courseMap()]);
  const raw: any[] = Array.isArray(events) ? events : [];

  const items: HomeworkItem[] = [];
  for (const e of raw) {
    if (!e.due_at) continue;
    const dueAt = Date.parse(e.due_at);
    if (!Number.isFinite(dueAt)) continue;
    if (dueAt < graceFloor) continue; // drop ancient overdue leftovers
    const overdue = dueAt < now;
    const { dueLabel, relative } = labelFor(tz, dueAt, nowKey);
    const hoursLeft = (dueAt - now) / 3600_000;
    const urgency: HomeworkItem["urgency"] = overdue ? "overdue" : hoursLeft < 24 ? "today" : hoursLeft < 72 ? "soon" : "normal";
    items.push({
      id: String(e.id ?? e.cmid ?? e.url),
      course: cmap.get(String(e.course_id)) || e.course_short_name || "課程",
      courseShort: e.course_short_name || "",
      title: e.title || e.activity || "作業",
      dueAt, dueLabel, relative, overdue, urgency,
      url: e.url || ""
    });
  }
  items.sort((a, b) => a.dueAt - b.dueAt);

  const overdueCount = items.filter((i) => i.overdue).length;
  const maxVisible = cfg.homework.maxVisible;
  const visible = items.slice(0, maxVisible);
  const moreCount = Math.max(0, items.length - visible.length);

  // calendar dots: deadline dateKeys (any kept item)
  const dueDates = Array.from(new Set(items.map((i) => {
    const p = tzParts(tz, new Date(i.dueAt));
    return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  })));

  return { items, visible, moreCount, total: items.length, overdueCount, dueDates };
}
