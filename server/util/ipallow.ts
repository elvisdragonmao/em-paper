// Minimal CIDR allowlist (IPv4 + IPv6 loopback / IPv4-mapped). No deps.

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    const o = Number(p);
    if (!Number.isInteger(o) || o < 0 || o > 255) return null;
    n = (n << 8) | o;
  }
  return n >>> 0;
}

export class IpAllowlist {
  private rules: ({ kind: "v4"; base: number; mask: number } | { kind: "loopback6" })[] = [];
  constructor(cidrs: string[]) {
    for (const c of cidrs) {
      if (c === "::1" || c === "::1/128") { this.rules.push({ kind: "loopback6" }); continue; }
      const [addr, bitsStr] = c.split("/");
      const bits = bitsStr == null ? 32 : Number(bitsStr);
      const base = ipv4ToInt(addr);
      if (base == null || !Number.isInteger(bits) || bits < 0 || bits > 32) continue;
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      this.rules.push({ kind: "v4", base: (base & mask) >>> 0, mask });
    }
  }

  private normalize(ip: string): { v4?: string; loopback6?: boolean } {
    if (!ip) return {};
    if (ip === "::1") return { loopback6: true };
    // IPv4-mapped IPv6 (::ffff:10.1.2.3) or plain IPv4
    const mapped = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return { v4: mapped[1] };
    if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return { v4: ip };
    return {}; // other IPv6 — not in allowlist unless loopback
  }

  allows(ip: string): boolean {
    const n = this.normalize(ip);
    if (n.loopback6) return this.rules.some((r) => r.kind === "loopback6");
    if (n.v4) {
      const val = ipv4ToInt(n.v4);
      if (val == null) return false;
      return this.rules.some((r) => r.kind === "v4" && ((val & r.mask) >>> 0) === r.base);
    }
    return false;
  }
}
