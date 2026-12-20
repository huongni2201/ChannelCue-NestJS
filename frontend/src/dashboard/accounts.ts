import type { Account } from "@/dashboard/types";
import { createStore } from "@/shared/lib/store";
import { pollUntil } from "@/shared/lib/poll-until";
import { ApiError } from "@/shared/lib/http";
import { api, get } from "@/dashboard/api";

export const STATUS_TEXT: Record<string, string> = { ok: "Đang hoạt động", bad: "Hết phiên", blocked: "Bị chặn", unknown: "Chưa kiểm tra" };
export const STATUS_PILL: Record<string, [text: string, className: string]> = {
  ok: ["OK", "bg-primary-soft text-success"], bad: ["Lỗi", "bg-destructive-soft text-destructive"], unknown: ["Chưa check", "bg-muted text-muted-foreground"], blocked: ["Bị chặn", "bg-warning-soft text-warning"],
};
const SHORT_PLATFORM: Record<string, string> = { facebook: "Facebook", tiktok: "TikTok", zalo: "Zalo", chatgpt: "ChatGPT", gemini: "Gemini", muse: "Muse" };
export const shortPlatform = (p: string, labels: { platform: string; label: string }[] = []) => SHORT_PLATFORM[p] || labels.find((x) => x.platform === p)?.label || p;
export const maskProxy = (proxy?: string) => (proxy ? proxy.replace(/\/\/.*@/, "//***@") : "");
const localDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short" });
const localTime = new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium", hour12: false });
export function isoDateTime(iso?: string, timeOnly = false) {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return timeOnly ? localTime.format(date) : localDate.format(date) + " " + localTime.format(date);
}
export const channelSub = (a: Account, labels: { platform: string; label: string }[]) =>
  [shortPlatform(a.platform, labels), a.pageCount && `${a.pageCount} trang`, a.groupCount && `${a.groupCount} nhóm`].filter(Boolean).join(", ");

/** Mở Chrome riêng để người dùng tự đăng nhập, chờ server lưu cookie. Trả thông báo kết quả; `ok` = đã đăng nhập xong. */
export async function browserLogin(
  body: { accountId?: string; platform?: string; label?: string; proxy?: string },
  onOpened?: (msg: string) => void,
  signal?: AbortSignal,
  onProgress?: (message: string) => void,
) {
  const r = await api<{ id: string; message?: string }>("POST", "/api/login-sessions", body);
  signal?.throwIfAborted();
  onOpened?.(r.message || "Đã mở cửa sổ đăng nhập");
  const terminal = new Set(["done", "error", "timeout", "cancelled", "closed"]);
  const result = await pollUntil({
    signal, intervalMs: 2000, timeoutMs: 11 * 60_000,
    read: token => get<{ status: string; message?: string }>("/api/login-sessions/" + encodeURIComponent(r.id), token),
    done: session => {
      if (terminal.has(session.status)) return true;
      onProgress?.(session.message || "Đang chờ đăng nhập…");
      return false;
    },
    retry: error => !(error instanceof ApiError) || error.status === 0 || error.status >= 500,
  });
  if (!result) return { ok: false, message: "Hết thời gian chờ" };
  const ok = result.status === "done";
  return { ok, message: result.message || (ok ? "Đăng nhập thành công" : "Đăng nhập thất bại") };
}

/** Platform chosen on the "Tính năng" page; "Tạo job" starts from it too. */
export const selectedPlatform = createStore("");

/** Dialogs for account CRUD, mounted once in the shell (<AccountDialogsHost/>). */
export type AccountDialog = { kind: "add" } | { kind: "bulk" } | { kind: "edit"; id: string } | { kind: "channel"; id: string; tab?: "info" | "groups" } | { kind: "job" };
export const accountDialog = createStore<AccountDialog | null>(null);
