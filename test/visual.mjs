import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "screenshots");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || "http://127.0.0.1:8830";

const cases = [
  { name: "land-2480x1860", w: 2480, h: 1860, dsf: 1 },
  { name: "land-1240x930-dsf2", w: 1240, h: 930, dsf: 2 },
  { name: "land-1024x768", w: 1024, h: 768, dsf: 1 },
  { name: "land-800x600", w: 800, h: 600, dsf: 1 },
  { name: "port-1860x2480", w: 1860, h: 2480, dsf: 1 },
  { name: "port-930x1240-dsf2", w: 930, h: 1240, dsf: 2 },
  { name: "port-768x1024", w: 768, h: 1024, dsf: 1 },
  { name: "land-1240x930-debug", w: 1240, h: 930, dsf: 2, debug: true }
];

const browser = await chromium.launch();
const results = [];
for (const c of cases) {
  const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: c.dsf });
  const page = await ctx.newPage();
  const url = BASE + (c.debug ? "/?debug=1" : "/");
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForSelector(".site-pv", { timeout: 15000 }).catch(() => {});
  await page.waitForSelector(".date-main .day", { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2500); // let fonts + images decode/swap
  const metrics = await page.evaluate(() => {
    const de = document.documentElement;
    const board = document.getElementById("board");
    const q = (s) => document.querySelector(s);
    const txt = (s) => (q(s) ? q(s).textContent.trim().slice(0, 40) : null);
    return {
      pageScroll: de.scrollHeight > window.innerHeight + 1 || de.scrollWidth > window.innerWidth + 1,
      boardOverflowY: board.scrollHeight > board.clientHeight + 1,
      boardOverflowX: board.scrollWidth > board.clientWidth + 1,
      day: txt(".date-main .day"),
      sites: document.querySelectorAll(".site").length,
      aiRows: document.querySelectorAll(".ai-row").length,
      hwRows: document.querySelectorAll(".hw-row").length,
      wallLoaded: !!(q(".wall-img") && q(".wall-img").getAttribute("data-src")),
      spCover: !!(q(".sp-cover") && q(".sp-cover").getAttribute("data-src"))
    };
  });
  const file = join(OUT, c.name + ".png");
  await page.screenshot({ path: file });
  results.push({ ...c, ...metrics });
  console.log(`${c.name.padEnd(22)} overflow[page:${metrics.pageScroll} board:${metrics.boardOverflowX ? "X" : "-"}${metrics.boardOverflowY ? "Y" : "-"}] sites:${metrics.sites} ai:${metrics.aiRows} hw:${metrics.hwRows} wall:${metrics.wallLoaded} cover:${metrics.spCover} day:${metrics.day}`);
  await ctx.close();
}
await browser.close();
const bad = results.filter((r) => r.pageScroll || r.boardOverflowX || r.boardOverflowY);
console.log(bad.length ? `\n⚠ OVERFLOW in ${bad.length} case(s): ${bad.map((b) => b.name).join(", ")}` : "\n✓ no overflow in any case");
