export function $(sel: string): HTMLElement {
  const el = document.querySelector(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el as HTMLElement;
}

/** Replace innerHTML only if changed (avoids needless repaint / layout shift on e-ink). */
export function setHTML(el: HTMLElement, html: string): boolean {
  if (el.getAttribute("data-h") === html) return false;
  el.setAttribute("data-h", html);
  el.innerHTML = html;
  return true;
}

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Integer with thin separators; compact for very large values to protect layout. */
export function fmtInt(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1) + "M";
  if (n >= 100_000) return (n / 1000).toFixed(0) + "k";
  return n.toLocaleString("en-US");
}

export function fmtPct(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return sign + n.toFixed(digits) + "%";
}

export function fmtRate(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 100) return n.toFixed(2);
  if (n >= 10) return n.toFixed(3);
  return n.toFixed(4);
}

/** Preload+decode an image, then swap its src atomically (no flash / partial paint). */
export function swapImage(img: HTMLImageElement, url: string): void {
  if (img.getAttribute("data-src") === url) return;
  const next = new Image();
  next.onload = () => {
    img.src = url;
    img.setAttribute("data-src", url);
  };
  next.onerror = () => { /* keep previous image; no blank */ };
  next.src = url;
}
