// Pure SVG path builders for sparklines / area charts. No animation, no libraries.

export interface AreaResult { line: string; area: string; lastX: number; lastY: number; }

/**
 * Area chart path over `values`, own min/max scale, baseline at bottom.
 * Handles: single point (flat), all-equal (flat mid), empty (none).
 */
export function areaChart(values: number[], w: number, h: number, topPad = 2, botPad = 1): AreaResult | null {
  const vals = values.filter((v) => Number.isFinite(v));
  if (vals.length === 0) return null;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min;
  const usable = h - topPad - botPad;
  const yOf = (v: number) => {
    if (range === 0) return topPad + usable * 0.35; // flat: sit in upper third
    return topPad + usable * (1 - (v - min) / range);
  };
  const n = vals.length;
  const xOf = (i: number) => (n === 1 ? w : (i / (n - 1)) * w);

  const pts = vals.map((v, i) => [round(xOf(i)), round(yOf(v))] as const);
  if (n === 1) { pts.unshift([0, pts[0][1]]); } // extend flat line across

  const line = "M" + pts.map((p) => `${p[0]},${p[1]}`).join(" L");
  const first = pts[0], last = pts[pts.length - 1];
  const area = `M${first[0]},${round(h)} L` + pts.map((p) => `${p[0]},${p[1]}`).join(" L") + ` L${last[0]},${round(h)} Z`;
  return { line, area, lastX: last[0], lastY: last[1] };
}

/** Fixed-scale (0..100) line for remaining-percent sparklines. Single point -> dot. */
export function pctLine(values: number[], w: number, h: number, topPad = 2, botPad = 2): { line: string; dot: [number, number] | null } {
  const vals = values.filter((v) => Number.isFinite(v));
  if (vals.length === 0) return { line: "", dot: null };
  const usable = h - topPad - botPad;
  const yOf = (v: number) => topPad + usable * (1 - Math.max(0, Math.min(100, v)) / 100);
  const n = vals.length;
  const xOf = (i: number) => (n === 1 ? w / 2 : (i / (n - 1)) * w);
  const pts = vals.map((v, i) => [round(xOf(i)), round(yOf(v))] as const);
  if (n === 1) return { line: "", dot: [pts[0][0], pts[0][1]] };
  return { line: "M" + pts.map((p) => `${p[0]},${p[1]}`).join(" L"), dot: [pts[pts.length - 1][0], pts[pts.length - 1][1]] };
}

function round(n: number): number { return Math.round(n * 10) / 10; }

export function svgEl(viewW: number, viewH: number, inner: string, cls: string): string {
  return `<svg class="${cls}" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
}
