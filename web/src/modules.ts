import { $, setHTML, esc, fmtInt, fmtPct, fmtRate, swapImage } from "./util.ts";
import { areaChart, pctLine, svgEl } from "./svg.ts";

// ---------------- DATE ----------------
export function renderDate(d: any) {
  if (!d) return;
  const html = `
    <div class="date-top">
      <span class="mono tracked">${esc(d.year)}</span>
      <span class="mono tabular clock">${esc(d.hhmm)}</span>
    </div>
    <div class="date-main">
      <span class="day tabular">${esc(d.day)}</span>
      <span class="date-mon">
        <span class="mon-en">${esc(d.monthShortEn)}</span>
        <span class="mon-zh">${esc(d.monthZh)}</span>
      </span>
    </div>
    <div class="date-wd">
      <span class="wd-en">${esc(d.weekdayEn.toUpperCase())}</span>
      <span class="wd-zh">${esc(d.weekdayZh)}</span>
    </div>`;
  setHTML($("#m-date"), html);
}

// ---------------- CALENDAR ----------------
export function renderCalendar(d: any, dueDates: string[] = []) {
  if (!d) return;
  const cal = d.calendar;
  const due = new Set(dueDates);
  const head = cal.weekdayHeader.map((w: string, i: number) =>
    `<div class="cal-wd${i === 0 || i === 6 ? " we" : ""}">${esc(w)}</div>`).join("");
  const cells = cal.weeks.flat().map((c: any) => {
    const cls = ["cal-c"];
    if (!c.inMonth) cls.push("out");
    if (c.isToday) cls.push("today");
    if (c.isWeekend && c.inMonth) cls.push("we");
    const dot = c.inMonth && due.has(c.dateKey) ? `<span class="cal-dot"></span>` : "";
    return `<div class="${cls.join(" ")}"><span class="cal-n tabular">${c.day}</span>${dot}</div>`;
  }).join("");
  const html = `
    <div class="cal-head"><span class="mon-en">${esc(d.monthEn)}</span> <span class="mono tracked">${esc(d.year)}</span></div>
    <div class="cal-grid">${head}${cells}</div>`;
  setHTML($("#m-cal"), html);
}

// ---------------- WALLPAPER ----------------
function ensureWall(): HTMLImageElement {
  const host = $("#m-wall");
  let img = host.querySelector(".wall-img") as HTMLImageElement | null;
  if (!img) {
    host.innerHTML = `<div class="plate"><img class="wall-img" alt="" decoding="async" /></div>`;
    img = host.querySelector(".wall-img") as HTMLImageElement;
  }
  return img;
}
export function renderWallpaper(meta: any) {
  const img = ensureWall();
  if (meta?.url) swapImage(img, meta.url + (meta.id ? "" : ""));
}

// ---------------- EXCHANGE RATES ----------------
function arrow(dir: string): string {
  return dir === "up" ? "▲" : dir === "down" ? "▼" : dir === "flat" ? "→" : "·";
}
export function renderFx(d: any) {
  if (!d) return;
  const rows = d.pairs.map((p: any) => {
    const chg = p.changePct == null ? `<span class="fx-chg none">·</span>`
      : `<span class="fx-chg ${p.direction === "down" ? "down" : "up"}">${arrow(p.direction)} ${fmtPct(p.changePct, 2)}</span>`;
    return `
      <div class="fx-row">
        <div class="fx-pair"><span class="fx-from">1 ${esc(p.from)}</span><span class="fx-to">${esc(p.to)}</span></div>
        <div class="fx-val tabular">${fmtRate(p.rate)}</div>
        ${chg}
      </div>`;
  }).join("");
  setHTML($("#m-fx"), `<div class="blk-label">匯率 <span class="lbl-en">RATES</span></div><div class="fx-list">${rows}</div>`);
}

// ---------------- SPOTIFY ----------------
export function renderSpotify(d: any) {
  const host = $("#m-spotify");
  if (!host.querySelector(".sp")) {
    host.innerHTML = `
      <div class="blk-label">正在播放 <span class="lbl-en">NOW PLAYING</span></div>
      <div class="sp">
        <div class="sp-cover-wrap"><img class="sp-cover" alt="" decoding="async" /></div>
        <div class="sp-meta">
          <div class="sp-status mono tracked"></div>
          <div class="sp-track"></div>
          <div class="sp-artist"></div>
          <div class="sp-album"></div>
        </div>
      </div>`;
  }
  const sp = host.querySelector(".sp") as HTMLElement;
  const cover = host.querySelector(".sp-cover") as HTMLImageElement;
  const coverWrap = host.querySelector(".sp-cover-wrap") as HTMLElement;
  if (!d || !d.hasTrack) {
    sp.classList.add("idle");
    coverWrap.classList.add("empty");
    (host.querySelector(".sp-status") as HTMLElement).textContent = "未播放";
    (host.querySelector(".sp-track") as HTMLElement).textContent = "沒有正在播放的音樂";
    (host.querySelector(".sp-artist") as HTMLElement).textContent = "";
    (host.querySelector(".sp-album") as HTMLElement).textContent = "";
    return;
  }
  sp.classList.toggle("idle", !d.isPlaying);
  coverWrap.classList.toggle("empty", !d.albumArtUrl);
  if (d.albumArtUrl) swapImage(cover, d.albumArtUrl);
  (host.querySelector(".sp-status") as HTMLElement).textContent = d.isPlaying ? "播放中 · PLAYING" : (d.idle ? "最近播放 · PAUSED" : "暫停 · PAUSED");
  (host.querySelector(".sp-track") as HTMLElement).textContent = d.track || "";
  (host.querySelector(".sp-artist") as HTMLElement).textContent = d.artist || "";
  (host.querySelector(".sp-album") as HTMLElement).textContent = d.album || "";
}

// ---------------- ANALYTICS ----------------
export function renderAnalytics(d: any) {
  if (!d) return;
  const cells = d.sites.map((s: any) => {
    const spark = buildAreaSpark(s.series);
    const chg = s.changePct == null
      ? `<span class="chg none">—</span>`
      : `<span class="chg ${s.changePct < 0 ? "down" : "up"}">${arrow(s.changePct < 0 ? "down" : "up")} ${fmtPct(s.changePct, 0)}</span>`;
    const stale = s.status !== "ok" ? ` stale` : "";
    return `
      <div class="site${stale}">
        <div class="site-spark">${spark}</div>
        <div class="site-fg">
          <div class="site-head"><span class="dom">${esc(s.domain)}</span>${chg}</div>
          <div class="site-pv tabular">${fmtInt(s.pageviews)}</div>
          <div class="site-vis tabular">${s.visitors == null ? "" : fmtInt(s.visitors) + " 訪客"}</div>
        </div>
      </div>`;
  }).join("");
  setHTML($("#m-analytics"), `<div class="blk-label">網站流量 <span class="lbl-en">ANALYTICS · 昨日</span></div><div class="site-grid">${cells}</div>`);
}

function buildAreaSpark(series: number[]): string {
  const a = areaChart(series || [], 100, 40, 3, 1);
  if (!a) return "";
  return svgEl(100, 40,
    `<path d="${a.area}" class="spk-area"/><path d="${a.line}" class="spk-line"/>`, "spk");
}

// ---------------- AI USAGE ----------------
export function renderAi(d: any) {
  if (!d) return;
  const rows = d.accounts.map((a: any) => {
    return `<div class="ai-row${a.low ? " low" : ""}${a.status !== "ok" ? " stale" : ""}">
      <div class="ai-label">${esc(a.label)}</div>
      ${aiWin("5H", a.windows["5h"])}
      ${aiWin("WEEK", a.windows["weekly"])}
    </div>`;
  }).join("");
  setHTML($("#m-ai"), `<div class="blk-label">AI 額度 <span class="lbl-en">AI USAGE · 剩餘</span></div><div class="ai-list">${rows}</div>`);
}

function aiWin(k: string, w: any): string {
  const rem = w?.remaining;
  const pct = rem == null ? "—" : Math.round(rem) + "%";
  const low = rem != null && rem < 15;
  const reset = w?.resetRelative ? `<span class="ai-reset mono">${esc(w.resetRelative)}</span>` : `<span class="ai-reset mono">—</span>`;
  const pl = pctLine(w?.series?.map((p: any) => p.v) || [], 100, 22, 2, 2);
  const spark = pl.line
    ? svgEl(100, 22, `<path d="${pl.line}" class="aispk-line${low ? " low" : ""}"/>${pl.dot ? `<circle cx="${pl.dot[0]}" cy="${pl.dot[1]}" r="2" class="aispk-dot${low ? " low" : ""}"/>` : ""}`, "aispk")
    : (pl.dot ? svgEl(100, 22, `<circle cx="${pl.dot[0]}" cy="${pl.dot[1]}" r="2.3" class="aispk-dot${low ? " low" : ""}"/>`, "aispk") : "");
  return `<div class="ai-win${low ? " low" : ""}">
      <div class="ai-win-head"><span class="ai-k mono">${k}</span><span class="ai-pct tabular">${pct}</span></div>
      <div class="ai-spark">${spark}</div>
      <div class="ai-win-foot">${reset}</div>
    </div>`;
}

// ---------------- HOMEWORK ----------------
export function renderHomework(d: any) {
  if (!d) return;
  const host = $("#m-hw");
  if (!d.visible || d.visible.length === 0) {
    setHTML(host, `<div class="blk-label">作業 <span class="lbl-en">TODO</span></div>
      <div class="hw-empty"><div class="hw-empty-mark">—</div><div class="hw-empty-t">目前沒有待交作業</div></div>`);
    return;
  }
  const rows = d.visible.map((h: any) => {
    const rel = h.overdue ? `<span class="hw-rel over">逾期 ${esc(h.relative.replace(/^逾期\s*/, ""))}</span>` : `<span class="hw-rel">${esc(h.relative)}</span>`;
    return `<div class="hw-row urg-${esc(h.urgency)}">
      <div class="hw-tick"></div>
      <div class="hw-main">
        <div class="hw-title">${esc(h.title)}</div>
        <div class="hw-course">${esc(h.course)}</div>
      </div>
      <div class="hw-when">
        <div class="hw-due mono tabular">${esc(h.dueLabel)}</div>
        ${rel}
      </div>
    </div>`;
  }).join("");
  const more = d.moreCount > 0 ? `<div class="hw-more">+${d.moreCount} more</div>` : "";
  const badge = d.overdueCount > 0 ? `<span class="hw-over-badge">${d.overdueCount} 逾期</span>` : "";
  setHTML(host, `<div class="blk-label">作業 <span class="lbl-en">TODO</span>${badge}</div><div class="hw-list">${rows}</div>${more}`);
}
