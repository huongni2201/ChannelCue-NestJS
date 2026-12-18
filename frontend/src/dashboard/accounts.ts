import type { Account } from "@/dashboard/types";
import { createStore } from "@/shared/lib/store";
import { api } from "@/dashboard/api";

export const STATUS_TEXT: Record<string, string> = { ok: "Đang hoạt động", bad: "Hết phiên", blocked: "Bị chặn", unknown: "Chưa kiểm tra" };
export const STATUS_PILL: Record<string, [text: string, className: string]> = {
  ok: ["OK", "bg-primary-soft text-success"], bad: ["Lỗi", "bg-destructive-soft text-destructive"], unknown: ["Chưa check", "bg-muted text-muted-foreground"], blocked: ["Bị chặn", "bg-warning-soft text-warning"],
};
const SHORT_PLATFORM: Record<string, string> = { facebook: "Facebook", tiktok: "TikTok", zalo: "Zalo", chatgpt: "ChatGPT", gemini: "Gemini", muse: "Muse" };
export const shortPlatform = (p: string, labels: { platform: string; label: string }[] = []) => SHORT_PLATFORM[p] || labels.find((x) => x.platform === p)?.label || p;
export const maskProxy = (proxy?: string) => (proxy ? proxy.replace(/\/\/.*@/, "//***@") : "");
export const isoDateTime = (iso?: string) => (iso ? iso.slice(0, 19).replace("T", " ") : "");
export const channelSub = (a: Account, labels: { platform: string; label: string }[]) =>
  [shortPlatform(a.platform, labels), a.pageCount && `${a.pageCount} trang`, a.groupCount && `${a.groupCount} nhóm`].filter(Boolean).join(", ");

/** Mở Chrome riêng để người dùng tự đăng nhập, chờ server lưu cookie. Trả thông báo kết quả; `ok` = đã đăng nhập xong. */
export async function browserLogin(body: { accountId?: string; platform?: string; label?: string; proxy?: string }, onOpened?: (msg: string) => void) {
  const r = await api<{ id: string; message?: string }>("POST", "/api/login-sessions", body);
  onOpened?.(r.message || "Đã mở cửa sổ đăng nhập");
  const end = Date.now() + 11 * 60_000;
  while (Date.now() < end) {
    await new Promise((ok) => setTimeout(ok, 2000));
    const s = await api<{ status: string; message?: string }>("GET", `/api/login-sessions/${r.id}`);
    if (s.status === "done") return { ok: true, message: s.message || "Đăng nhập thành công" };
    if (["error", "timeout", "cancelled", "closed"].includes(s.status)) return { ok: false, message: s.message || "Đăng nhập thất bại" };
  }
  return { ok: false, message: "Hết thời gian chờ" };
}

/** Platform chosen on the "Tính năng" page; "Tạo job" starts from it too. */
export const selectedPlatform = createStore("");

/** Dialogs for account CRUD, mounted once in the shell (<AccountDialogsHost/>). */
export type AccountDialog = { kind: "add" } | { kind: "bulk" } | { kind: "edit"; id: string } | { kind: "channel"; id: string; tab?: "info" | "groups" } | { kind: "job" };
export const accountDialog = createStore<AccountDialog | null>(null);
