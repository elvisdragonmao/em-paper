import { readFileSync } from "node:fs";
import { loadConfig } from "../config.js";
import { fetchWithRetry } from "../util/http.js";

export interface SpotifyData {
  isPlaying: boolean;
  idle: boolean;          // nothing currently playing (showing last track)
  hasTrack: boolean;
  trackId: string | null;
  track: string | null;
  artist: string | null;
  album: string | null;
  albumArtUrl: string | null; // server-proxied path, e.g. /api/art?tid=...
  artW: number | null;
  artH: number | null;
}

// Keep album-art source URLs server-side; client never sees Spotify URLs.
const artSources = new Map<string, { url: string; w: number; h: number }>();
export function artSourceFor(trackId: string): { url: string; w: number; h: number } | undefined {
  return artSources.get(trackId);
}

let accessToken: string | null = null;
let accessExp = 0;
let memRefresh: string | null = null;

function readHermesSpotify(): { refreshToken: string; clientId: string; accountsBase: string; apiBase: string } {
  const cfg = loadConfig();
  const j = JSON.parse(readFileSync(cfg.spotify.hermesAuthPath, "utf8"));
  const s = j?.providers?.spotify;
  if (!s) throw new Error("spotify provider not found in Hermes auth store");
  return {
    refreshToken: memRefresh || s.refresh_token,
    clientId: s.client_id,
    accountsBase: (s.accounts_base_url || "https://accounts.spotify.com").replace(/\/$/, ""),
    apiBase: (s.api_base_url || "https://api.spotify.com/v1").replace(/\/$/, "")
  };
}

async function getAccessToken(): Promise<{ token: string; apiBase: string }> {
  const info = readHermesSpotify();
  if (accessToken && Date.now() < accessExp) return { token: accessToken, apiBase: info.apiBase };
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: info.refreshToken, client_id: info.clientId });
  const res = await fetchWithRetry(`${info.accountsBase}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    timeoutMs: 12000, retries: 2
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`spotify token refresh HTTP ${res.status}: ${text.slice(0, 120)}`);
  const d = JSON.parse(text);
  if (!d.access_token) throw new Error("spotify refresh: no access_token");
  accessToken = d.access_token;
  accessExp = Date.now() + Math.max(60, (d.expires_in || 3600) - 90) * 1000;
  if (d.refresh_token) memRefresh = d.refresh_token; // keep rotated token in memory only; don't clobber Hermes store
  return { token: accessToken!, apiBase: info.apiBase };
}

async function spGet(path: string): Promise<Response> {
  const { token, apiBase } = await getAccessToken();
  return fetchWithRetry(`${apiBase}${path}`, { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 12000, retries: 1 });
}

function pickArt(images: any[]): { url: string; w: number; h: number } | null {
  if (!Array.isArray(images) || !images.length) return null;
  // Prefer the largest (full-quality) cover; we downscale server-side for e-ink.
  const sorted = [...images].sort((a, b) => (b.width || 0) - (a.width || 0));
  const img = sorted[0];
  return img?.url ? { url: img.url, w: img.width || 640, h: img.height || 640 } : null;
}

function fromItem(item: any, isPlaying: boolean, idle: boolean): SpotifyData {
  const trackId: string | null = item?.id || null;
  const art = pickArt(item?.album?.images || []);
  if (trackId && art) artSources.set(trackId, art);
  return {
    isPlaying, idle, hasTrack: Boolean(item),
    trackId,
    track: item?.name || null,
    artist: Array.isArray(item?.artists) ? item.artists.map((a: any) => a.name).join(", ") : null,
    album: item?.album?.name || null,
    albumArtUrl: trackId && art ? `/api/art?tid=${encodeURIComponent(trackId)}` : null,
    artW: art?.w ?? null, artH: art?.h ?? null
  };
}

export async function fetchSpotify(): Promise<SpotifyData> {
  // currently-playing: 200 with item, or 204 (nothing playing)
  const res = await spGet("/me/player/currently-playing?market=from_token");
  if (res.status === 200) {
    const d = await res.json() as any;
    if (d?.item) return fromItem(d.item, Boolean(d.is_playing), false);
  } else if (res.status !== 204) {
    const t = await res.text();
    throw new Error(`spotify currently-playing HTTP ${res.status}: ${t.slice(0, 120)}`);
  }
  // idle: fall back to most recent track
  const rec = await spGet("/me/player/recently-played?limit=1");
  if (rec.status === 200) {
    const d = await rec.json() as any;
    const item = d?.items?.[0]?.track;
    if (item) return fromItem(item, false, true);
  }
  return { isPlaying: false, idle: true, hasTrack: false, trackId: null, track: null, artist: null, album: null, albumArtUrl: null, artW: null, artH: null };
}
