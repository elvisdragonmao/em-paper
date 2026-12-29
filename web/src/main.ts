import "./styles.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/noto-sans-tc/400.css";
import "@fontsource/noto-sans-tc/500.css";
import "@fontsource/noto-sans-tc/700.css";

import { renderDate, renderCalendar, renderWallpaper, renderFx, renderSpotify, renderAnalytics, renderAi, renderHomework } from "./modules.ts";

const POLL_MS = 15000;
let etag: string | null = null;
let lastSuccess = 0;
const versions: Record<string, string> = {};
let lastDate: any = null;
let lastHwDue: string[] = [];

function changed(name: string, v: string | undefined): boolean {
  if (v == null) return false;
  if (versions[name] === v) return false;
  versions[name] = v;
  return true;
}

function apply(payload: any) {
  const m = payload.modules;
  const dateChg = changed("date", m.date?.version);
  if (dateChg) { lastDate = m.date.data; renderDate(m.date.data); }
  if (changed("spotify", m.spotify?.version)) renderSpotify(m.spotify.data);
  if (changed("analytics", m.analytics?.version)) renderAnalytics(m.analytics.data);
  if (changed("currency", m.currency?.version)) renderFx(m.currency.data);
  const hwChg = changed("homework", m.homework?.version);
  if (hwChg) { lastHwDue = m.homework.data?.dueDates || []; renderHomework(m.homework.data); }
  if (changed("ai", m.ai?.version)) renderAi(m.ai.data);
  if (changed("wallpaper", m.wallpaper?.version)) renderWallpaper(m.wallpaper.data);
  // calendar depends on date (grid) + homework (dots)
  if (dateChg || hwChg) renderCalendar(lastDate, lastHwDue);
  updateDebug(payload);
}

async function poll() {
  try {
    const res = await fetch("/api/dashboard", { headers: etag ? { "If-None-Match": etag } : {} });
    if (res.status === 304) { lastSuccess = Date.now(); markFresh(); return; }
    if (!res.ok) throw new Error("HTTP " + res.status);
    etag = res.headers.get("ETag") || etag;
    const payload = await res.json();
    apply(payload);
    lastSuccess = Date.now();
    markFresh();
  } catch {
    markStale(); // keep last DOM; never blank the page
  }
}

function markFresh() { document.body.classList.remove("offline"); }
function markStale() {
  if (Date.now() - lastSuccess > 90000) document.body.classList.add("offline");
}

// ---- orientation class ----
function updateOrient() {
  const board = document.getElementById("board")!;
  board.setAttribute("data-orient", window.innerHeight > window.innerWidth ? "portrait" : "landscape");
}

// ---- manual refresh (hidden): keys + corner hotzone ----
async function manualRefresh(wallpaper = false) {
  try { await fetch("/api/refresh" + (wallpaper ? "?wallpaper=1" : ""), { method: "POST" }); } catch { /* ignore */ }
  etag = null; await poll();
}
window.addEventListener("keydown", (e) => {
  if (e.key === "r") manualRefresh(false);
  else if (e.key === "w") manualRefresh(true);
  else if (e.key === "d") toggleDebug();
});
// invisible top-left hotzone: double-tap to refresh all data
let taps = 0, tapT = 0;
document.addEventListener("pointerdown", (e) => {
  if (e.clientX < window.innerWidth * 0.12 && e.clientY < window.innerHeight * 0.12) {
    const now = Date.now();
    taps = now - tapT < 600 ? taps + 1 : 1; tapT = now;
    if (taps >= 2) { taps = 0; manualRefresh(false); }
  }
});

// tap the wallpaper to change the photo (debounced)
let wallBusy = false;
document.addEventListener("pointerup", (e) => {
  if (!(e.target as HTMLElement)?.closest(".blk-wall")) return;
  if (wallBusy) return;
  wallBusy = true;
  manualRefresh(true).finally(() => setTimeout(() => { wallBusy = false; }, 1500));
});

// ---- debug overlay ----
function debugOn(): boolean {
  return new URLSearchParams(location.search).get("debug") === "1" || document.body.classList.contains("debug-on");
}
function toggleDebug() {
  document.body.classList.toggle("debug-on");
  const el = document.getElementById("debug")!;
  el.hidden = !debugOn();
  if (debugOn()) updateDebug(null);
}
function updateDebug(payload: any) {
  const el = document.getElementById("debug")!;
  el.hidden = !debugOn();
  if (el.hidden) return;
  const vv = window.visualViewport;
  const board = document.getElementById("board")!;
  const overflowX = board.scrollWidth > board.clientWidth + 1;
  const overflowY = board.scrollHeight > board.clientHeight + 1;
  const pageOverflow = document.documentElement.scrollHeight > window.innerHeight + 1 || document.documentElement.scrollWidth > window.innerWidth + 1;
  const mods = payload?.modules;
  const freshness = mods ? Object.entries(mods).map(([k, v]: any) =>
    `${k}: ${v.status} ${v.updatedAt ? new Date(v.updatedAt).toLocaleTimeString() : "-"}`).join("<br>") : "(waiting)";
  el.innerHTML = `
    <b>EM Paper · debug</b><br>
    window: ${window.innerWidth}×${window.innerHeight}<br>
    visualViewport: ${vv ? Math.round(vv.width) + "×" + Math.round(vv.height) + " @scale " + vv.scale.toFixed(2) : "n/a"}<br>
    devicePixelRatio: ${window.devicePixelRatio}<br>
    screen: ${screen.width}×${screen.height} (avail ${screen.availWidth}×${screen.availHeight})<br>
    orientation: ${(screen.orientation && screen.orientation.type) || (window.innerHeight > window.innerWidth ? "portrait" : "landscape")}<br>
    board layout: ${board.clientWidth}×${board.clientHeight}<br>
    overflow: board ${overflowX ? "X" : "-"}${overflowY ? "Y" : "-"} · page ${pageOverflow ? "YES" : "no"}<br>
    wallpaperIndex: ${payload?.wallpaperIndexCount ?? "?"}<br>
    <hr>${freshness}`;
}

window.addEventListener("resize", () => { updateOrient(); updateDebug(null); });
window.visualViewport?.addEventListener("resize", () => updateDebug(null));

updateOrient();
if (debugOn()) document.getElementById("debug")!.hidden = false;
poll();
setInterval(poll, POLL_MS);
