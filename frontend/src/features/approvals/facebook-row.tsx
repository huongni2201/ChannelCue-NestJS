import { useState } from "react";
import { api } from "@/dashboard/api";
import { toLocalInput } from "@/features/planner/post-model";
import { shortDateTime } from "@/shared/lib/time";
import { ActionButton, ConfirmButton } from "@/shared/ui/action-button";
import type { BadgeProps } from "@/shared/ui/badge";
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { ChannelRow } from "./channel-row";

/** Phần app tự đăng của bài. `note`: lý do hoãn hoặc lỗi. */
export interface FacebookState { status: string; scheduledAt: string | null; retryAfter?: string; note: string; urls: string[] }

const isPast = (at?: string | null) => !!at && Date.parse(at) <= Date.now();
/** Đang đăng hoặc đã tới giờ: trạng thái sắp đổi, màn duyệt cần tải lại. */
export const isPosting = (fb?: FacebookState) => fb?.status === "publishing" || (fb?.status === "scheduled" && isPast(fb.scheduledAt) && (!fb.retryAfter || isPast(fb.retryAfter)));

function badgeOf(fb: FacebookState): [NonNullable<BadgeProps["variant"]>, string] {
  if (isPosting(fb)) return ["info", "Đang đăng"];
  switch (fb.status) {
    case "review": return ["warn", "Chờ bạn duyệt"];
    case "scheduled": return fb.retryAfter && !isPast(fb.retryAfter) ? ["warn", `Tạm hoãn, thử lại ${shortDateTime(fb.retryAfter)}`] : ["info", `Tự đăng lúc ${shortDateTime(fb.scheduledAt)}`];
    case "published": return ["ok", "Đã đăng"];
    case "partial": return ["error", "Mới đăng một phần"];
    case "failed": return ["error", "Đăng lỗi"];
    default: return ["default", "Chưa hẹn giờ"];
  }
}

/** Dòng Facebook trên thẻ bài viết: hẹn giờ, đăng ngay, đăng lại. */
export function FacebookRow({ fb, postUrl, names, text, disabled, onReload }: { fb: FacebookState; postUrl: string; names: string[]; text: string; disabled?: boolean; onReload: () => Promise<void> }) {
  const saved = fb.scheduledAt && !isPast(fb.scheduledAt) ? toLocalInput(fb.scheduledAt) : "";
  const [at, setAt] = useState(saved);
  const [busy, setBusy] = useState(false);
  const review = fb.status === "review";
  const retry = fb.status === "failed" || fb.status === "partial";
  const settled = isPosting(fb) || fb.status === "published";
  const off = busy || disabled;

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await work(); toast(done); } catch (e) { toast((e as Error).message); }
    await onReload();
    setBusy(false);
  };
  const approve = (body: { scheduledAt?: string } = {}) => {
    if (!text.trim()) throw new Error("Nội dung đang trống");
    return api("POST", `${postUrl}/approve`, { content: text, ...body });
  };
  const schedule = () => run(async () => {
    const when = new Date(at);
    if (!(when.getTime() > Date.now())) throw new Error("Giờ này đã qua, chọn giờ khác");
    const scheduledAt = when.toISOString();
    await (review ? approve({ scheduledAt }) : api("PATCH", postUrl, { status: "scheduled", scheduledAt }));
  }, `Đã hẹn đăng Facebook lúc ${shortDateTime(at)}`);
  const publish = () => run(async () => {
    if (review) await approve();
    await api("POST", `${postUrl}/publish`, { onlyFailed: retry });
    // Bài đăng lại vẫn ghi "lỗi" tới khi hàng chờ nhận việc: tải thêm một lần để thẻ chuyển sang đang đăng.
    setTimeout(() => void onReload(), 4000);
  }, "Đã đưa vào hàng chờ đăng Facebook");

  const [variant, label] = badgeOf(fb);
  return (
    <ChannelRow channel="facebook" name={names.join(", ")} variant={variant} status={label} note={fb.note}>
      {fb.status === "published" && fb.urls.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-accent underline">Xem bài{fb.urls.length > 1 ? ` ${i + 1}` : ""}</a>)}
      {!settled && !retry && (
        <>
          <Input type="datetime-local" aria-label="Giờ đăng Facebook" className="min-h-8 w-auto py-1 text-[13px]" min={toLocalInput(new Date())} value={at} disabled={off} onChange={(e) => setAt(e.target.value)} />
          <ActionButton size="sm" variant={review ? "default" : "outline"} disabled={off || !at || (!review && at === saved)} onAction={schedule}>{review ? "Duyệt & hẹn giờ" : fb.status === "scheduled" ? "Đổi giờ" : "Hẹn giờ"}</ActionButton>
        </>
      )}
      {!settled && <ConfirmButton size="sm" disabled={off} label={retry ? "Đăng lại" : review ? "Duyệt & đăng ngay" : "Đăng ngay"} armedLabel="Bấm lần nữa để đăng" onConfirm={publish} />}
    </ChannelRow>
  );
}
