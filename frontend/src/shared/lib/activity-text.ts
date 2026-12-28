import type { Activity } from "@shared/activity";

/** "Đang đăng: Nhóm A 3/20 · 1p10s". Thời gian tính từ đầu bước đang làm. */
export function activityText(a: Activity) {
  const sec = Math.max(0, Math.round((Date.now() - Date.parse(a.stepAt)) / 1000));
  const time = sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}p${sec % 60}s`;
  return `${a.phase}${a.total > 1 ? ` ${a.done}/${a.total}` : ""} · ${time}`;
}
