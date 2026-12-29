# EM Paper

A personal e-ink desk information board for the **BOOX Note Air4 C**, displayed full-screen
in Fully Kiosk Browser. Single page, one viewport, no scroll. Editorial / Swiss / Japanese-stationery
aesthetic tuned for Kaleido 3 colour e-paper.

- **URL (enter in Fully Kiosk):** `http://<server-lan-ip>:8830/`
- **Project path:** `/opt/em-paper`
- **Runs as:** systemd service `em-paper.service` (user `em`), Node 22, auto-starts on boot.
- **Access:** restricted to the internal/trusted network by an in-app IP allowlist. Not exposed to the Internet, not proxied by Caddy.

## Architecture

- **Backend** — Node + Fastify + TypeScript, `node:sqlite`, `sharp`. A scheduler refreshes each data
  source on its own interval, keeps last-known-good data, and degrades gracefully (timeouts, retry with
  backoff, per-source isolation). Serves the built frontend + a small API.
- **Frontend** — Vite + vanilla TypeScript + native CSS/SVG. Polls `GET /api/dashboard` every 15 s with
  ETag; only modules whose content changed are re-rendered (local DOM updates, no full reloads, no
  animations/transitions — e-ink friendly). Self-hosted fonts (Inter / IBM Plex Mono / Noto Sans TC).
- **Debug mode** — append `?debug=1` (or press `d`) to show viewport / visualViewport / dpr / screen /
  orientation / layout dims / per-source last-updated / overflow flags.

### API
- `GET /api/dashboard` — aggregate payload (all modules, each with `status`, `updatedAt`, `version`). ETag/304.
- `GET /api/wallpaper` — current processed wallpaper JPEG (cached, metadata-stripped).
- `GET /api/art?tid=…` — server-proxied, e-ink-tuned album cover (client never sees Spotify URLs).
- `GET /api/health` — module statuses.
- `POST /api/refresh[?wallpaper=1]` — force refresh. **Tap the wallpaper to change the photo.** Also: key `r` refresh all, `w` new wallpaper, double-tap top-left corner refresh all.

## Data sources (all live on emfox, reused)

| Module | Source | Status |
|---|---|---|
| Spotify Now Playing | Hermes Spotify OAuth token (`~/.hermes/auth.json`), refreshed independently | ✅ live |
| Website Analytics | self-hosted Umami API (`umami.emtech.cc`), read-only API key | ✅ live (4 sites) |
| Exchange Rates | `open.er-api.com` (USD/TWD, CNY/TWD) | ✅ live |
| Date / Mini Calendar | local (Asia/Taipei) | ✅ live |
| Homework / Todo | NYCU E3 Moodle CLI (`calendar upcoming` = unsubmitted deadlines) | ✅ live |
| Wallpaper | `/data/nextcloud/em/files/Photos/20261030-INFURNITY` (344 photos), Sharp attention smart-crop | ✅ live |
| AI Usage | Codex 01/02 + Claude via CLIProxyAPI tokens → official `wham/usage` & `oauth/usage` | ✅ live |

Notes:
- **Exchange-rate change %** appears after the first full day (it compares to the previous quote day,
  accumulated locally; no history API is used).
- **AI usage sparklines** start as single points and fill in as history accrues (5 h window ≈ hours,
  weekly window ≈ days). No fake history is ever generated.

## Operations

```bash
# status / logs
systemctl status em-paper.service
journalctl -u em-paper.service -f           # live logs
journalctl -u em-paper.service -n 100       # recent

# restart / stop / start
sudo systemctl restart em-paper.service
sudo systemctl stop em-paper.service
sudo systemctl start em-paper.service

# update after editing code
cd /opt/em-paper && npm run build && sudo systemctl restart em-paper.service
```

## Configuration

- **Non-secret settings:** `/opt/em-paper/config.json` (port, timezone, website list + IDs, account
  labels, refresh intervals, wallpaper dir / rotation / image-processing params, trusted CIDRs, homework
  max-visible). Edit, then `sudo systemctl restart em-paper.service`. See `config.example.json`.
- **Secrets:** `/opt/em-paper/.env` (only `UMAMI_API_KEY`). Mode 600, gitignored. Spotify and AI tokens
  are read live from their existing stores — nothing copied here.

### Change the layout / design
- Visual design: `web/src/styles.css`. Module markup: `web/src/modules.ts`. Rebuild with `npm run build:web`.
- Wallpaper source dir, rotation (`rotationMinutes` overrides `rotationHours`; currently 5 min), smart-crop (`processing.smartCrop`, `processing.cropAspect` = width/height, default 0.75 portrait), and e-ink look (brightness/contrast/saturation/sharpen): `config.json` → `wallpaper`.

## Data / persistence

- **SQLite:** `/opt/em-paper/data/em-paper.sqlite` — AI usage history samples, daily exchange rates,
  wallpaper selection + recent history, and last-known-good module payloads (so a restart restores the
  board instantly, then re-fetches).
- **Caches:** `data/wallpaper-cache/` (processed wallpapers), `data/art-cache/` (album covers).
- The wallpaper **index** is cached and re-scanned every 12 h, or immediately when the source dir changes (not per request). Originals are only read, never modified/moved/renamed.

## Testing

`node test/visual.mjs` — Playwright across 7 landscape/portrait resolutions + deviceScaleFactors; asserts
no overflow and all modules present; writes screenshots to `test/screenshots/` (gitignored — they contain
private images/usage). `node test/edge.mjs` — long titles, huge numbers, zero traffic, flat series, low
quota, empty states (via response interception; no mock code in production).

## Recommended BOOX / Fully Kiosk settings
- Orientation: **Landscape**, keep plugged in.
- Fully Kiosk: Start URL `http://<server-lan-ip>:8830/`; enable **Keep screen on**, **Fullscreen**,
  **Auto-reload on connection loss** off is fine (the page self-recovers). Disable screensaver/dimming.
- BOOX: set e-ink refresh mode to a normal/clear mode (not "X mode"); the page has no animation so ghosting
  stays minimal. Optionally schedule a full refresh occasionally.
- `?debug=1` once on the device to confirm the real viewport and that no module overflows.

## Security
- In-app IP allowlist (`config.json` → `server.trustedCidrs`) — defaults to loopback + private ranges +
  WARP, so the Internet cannot reach it. **Recommended:** tighten to the BOOX's exact IP once known.
- No tokens/cookies/secrets are logged, returned by the API, embedded in the frontend, or committed.
