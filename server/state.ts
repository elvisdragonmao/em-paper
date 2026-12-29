import { createHash } from "node:crypto";
import { kvGet, kvSet } from "./db.js";

export type ModuleStatus = "ok" | "stale" | "error" | "pending";

export interface ModuleState<T = any> {
  status: ModuleStatus;
  updatedAt: number;   // epoch ms of last successful data
  checkedAt: number;   // epoch ms of last attempt
  version: string;     // content hash; changes only when data changes
  data: T | null;
  error?: string;
}

function hash(data: unknown): string {
  return createHash("sha1").update(JSON.stringify(data) ?? "null").digest("hex").slice(0, 12);
}

/**
 * Per-module store. Keeps last-known-good data across refreshes AND across restarts
 * (persisted to the kv table). Only bumps `version` when the actual payload changes,
 * so the client can skip re-rendering unchanged modules.
 */
export class ModuleStore<T = any> {
  private state: ModuleState<T>;
  constructor(public readonly name: string, persisted = true) {
    const restored = persisted ? kvGet<ModuleState<T>>(`module:${name}`) : null;
    if (restored?.v && restored.v.data != null) {
      this.state = { ...restored.v, status: "stale", checkedAt: restored.v.checkedAt };
    } else {
      this.state = { status: "pending", updatedAt: 0, checkedAt: 0, version: "none", data: null };
    }
  }

  /** Record a successful fetch. Keeps version stable if payload is identical. */
  success(data: T) {
    const v = hash(data);
    const now = Date.now();
    const changed = v !== this.state.version;
    this.state = {
      status: "ok",
      updatedAt: changed ? now : this.state.updatedAt || now,
      checkedAt: now,
      version: v,
      data,
      error: undefined
    };
    kvSet(`module:${this.name}`, this.state);
  }

  /** Record a failed fetch. Retains last-known-good data, marks status stale/error. */
  failure(error: string) {
    const now = Date.now();
    this.state = {
      ...this.state,
      status: this.state.data != null ? "stale" : "error",
      checkedAt: now,
      error
    };
    kvSet(`module:${this.name}`, this.state);
  }

  get(): ModuleState<T> {
    return this.state;
  }
}
