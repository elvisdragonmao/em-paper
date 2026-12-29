import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "screenshots");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || "http://127.0.0.1:8830";

// grab a real payload to mutate (keeps structure correct)
const base = await (await fetch(BASE + "/api/dashboard")).json();
const clone = () => JSON.parse(JSON.stringify(base));
const series = (a) => a;

function stress() {
  const d = clone(); const m = d.modules;
  m.spotify.data = { isPlaying: true, idle: false, hasTrack: true, trackId: "x",
    track: "超級無敵長的歌名測試 — The Extraordinarily Long Track Title That Should Truncate Gracefully (Extended Deluxe Remastered Edition)",
    artist: "A Very Long Artist Name Feat. Another Collaborator And Someone Else", album: "An Exceptionally Long Album Name For Testing Layout", albumArtUrl: m.spotify.data?.albumArtUrl || null };
  m.spotify.version = "s1";
  m.analytics.data.sites[0] = { ...m.analytics.data.sites[0], pageviews: 1234567, visitors: 456789, changePct: 250.4, series: series([12000,90000,30000,200000,80000,150000,1234567]), status:"ok" };
  m.analytics.data.sites[1] = { ...m.analytics.data.sites[1], pageviews: 0, visitors: 0, prevPageviews: 0, changePct: null, series: series([0,0,0,0,0,0,0]), status:"ok" };
  m.analytics.data.sites[2] = { ...m.analytics.data.sites[2], pageviews: 50, visitors: 50, changePct: 0, series: series([50,50,50,50,50,50,50]), status:"ok" };
  m.analytics.version = "a1";
  const now = Date.now();
  const mkSeries = (base, n) => Array.from({length:n}, (_,i)=>({t: now - (n-i)*300000, v: Math.max(0, base + Math.sin(i/2)*10)}));
  m.ai.data.accounts[0] = { ...m.ai.data.accounts[0], low:true, windows:{ "5h":{remaining:8,resetAt:now+3600000,resetRelative:"58m",series:mkSeries(20,30)}, weekly:{remaining:12,resetAt:now+500000000,resetRelative:"5d 18h",series:mkSeries(30,7)} } };
  m.ai.data.accounts[1] = { ...m.ai.data.accounts[1], windows:{ "5h":{...m.ai.data.accounts[1].windows["5h"],series:mkSeries(85,30)}, weekly:{...m.ai.data.accounts[1].windows.weekly,series:mkSeries(70,7)} } };
  m.ai.version = "ai1";
  m.homework.data.visible = [
    { id:"1", course:"網路程式設計 Introduction to Network Programming", courseShort:"1151.515516", title:"Assignment 7 — An Extremely Long Homework Title That Must Be Truncated Without Breaking The Row Layout At All", dueLabel:"今天 23:59", relative:"3h 12m", overdue:false, urgency:"today", url:"" },
    { id:"2", course:"演算法概論", courseShort:"x", title:"Exercise #4", dueLabel:"明天 18:00", relative:"1d 6h", overdue:false, urgency:"soon", url:"" },
    { id:"3", course:"機率", courseShort:"x", title:"HW 3 Corrections", dueLabel:"12/2 (三) 23:59", relative:"逾期 26d", overdue:true, urgency:"overdue", url:"" }
  ];
  m.homework.data.moreCount = 9; m.homework.data.overdueCount = 7; m.homework.version = "h1";
  d.version = "stress" + Date.now();
  return d;
}
function empty() {
  const d = clone(); const m = d.modules;
  m.spotify.data = { isPlaying:false, idle:true, hasTrack:false, trackId:null, track:null, artist:null, album:null, albumArtUrl:null };
  m.spotify.version = "e-sp";
  m.homework.data = { items:[], visible:[], moreCount:0, total:0, overdueCount:0, dueDates:[] };
  m.homework.version = "e-hw";
  m.ai.data.accounts = m.ai.data.accounts.map(a => ({...a, status:"stale", note:"temp", windows:{ "5h":{...a.windows["5h"]}, weekly:{...a.windows.weekly} } }));
  m.ai.version = "e-ai";
  d.version = "empty" + Date.now();
  return d;
}

const browser = await chromium.launch();
for (const [name, payload] of [["edge-stress", stress()], ["edge-empty", empty()]]) {
  const ctx = await browser.newContext({ viewport:{width:1240,height:930}, deviceScaleFactor:2 });
  const page = await ctx.newPage();
  await page.route("**/api/dashboard", (route) => route.fulfill({ status:200, contentType:"application/json", headers:{ETag:'"'+name+Date.now()+'"'}, body: JSON.stringify(payload) }));
  await page.goto(BASE + "/", { waitUntil:"domcontentloaded" });
  await page.waitForTimeout(3000);
  const ov = await page.evaluate(() => { const b=document.getElementById("board"); const de=document.documentElement; return { page: de.scrollHeight>innerHeight+1||de.scrollWidth>innerWidth+1, board: b.scrollHeight>b.clientHeight+1||b.scrollWidth>b.clientWidth+1 }; });
  await page.screenshot({ path: join(OUT, name+".png") });
  console.log(name, "overflow page:", ov.page, "board:", ov.board);
  await ctx.close();
}
await browser.close();
