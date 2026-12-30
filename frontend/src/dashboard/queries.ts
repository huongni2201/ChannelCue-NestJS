import { api, get } from "./api";
import type { AppState, CareMode, Packs } from "./types";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isDashboard(data: unknown): data is AppState {
  return record(data) && record(data.bridge) && record(data.settings)
    && Array.isArray(data.accounts) && data.accounts.every(a => record(a) && typeof a.id === "string" && typeof a.platform === "string")
    && Array.isArray(data.jobs) && data.jobs.every(record)
    && Array.isArray(data.platforms) && data.platforms.every(record)
    && Array.isArray(data.logs) && data.logs.every(record)
    && Array.isArray(data.posts) && data.posts.every(record);
}

/** Lượt tải gần nhất: máy chủ báo không đổi thì dùng lại đúng đối tượng này, trang không phải vẽ lại. */
let latest: { version: string; data: AppState } | null = null;

export async function readDashboard(signal: AbortSignal) {
  const data = await get(`/api/state?compact=1&version=${latest?.version ?? ""}`, signal);
  if (latest && record(data) && data.unchanged === true && data.version === latest.version) return latest.data;
  if (!isDashboard(data)) throw new Error("Dữ liệu tổng quan không hợp lệ");
  const { version } = data as { version?: unknown };
  latest = typeof version === "string" ? { version, data } : null;
  return data;
}

export async function readPacks(signal: AbortSignal) {
  const data = await get("/api/ops", signal);
  if (!record(data) || !Object.values(data).every(pack => record(pack) && Array.isArray(pack.ops))) {
    throw new Error("Danh sách tính năng không hợp lệ");
  }
  return data as Packs;
}

function careState(value: unknown): { mode: CareMode; pending: number; label: string } {
  if (!record(value) || (value.mode !== "manual" && value.mode !== "review" && value.mode !== "automatic")
    || typeof value.pending !== "number") throw new Error("Chế độ chăm sóc không hợp lệ");
  return { mode: value.mode, pending: value.pending, label: typeof value.label === "string" ? value.label : value.mode };
}

export const readCare = async (signal: AbortSignal) => careState(await get("/api/customer-care", signal));
export const saveCare = async (mode: CareMode) => careState(await api<unknown>("POST", "/api/customer-care", { mode }));

export async function readActivity(signal: AbortSignal) {
  const data = await get("/api/orchestrator/badges", signal);
  if (!record(data) || typeof data.live !== "number") throw new Error("Thiếu số tác vụ đang chạy");
  return { orchestrator: data.live };
}

export async function readMarketing(signal: AbortSignal) {
  const data = await get("/api/mk/badges", signal);
  if (!record(data)) throw new Error("Dữ liệu tìm khách không hợp lệ");
  const counts: Record<string, number> = {};
  for (const [key, n] of Object.entries(data)) if (typeof n === "number") counts["mk-" + key] = n;
  return counts;
}
