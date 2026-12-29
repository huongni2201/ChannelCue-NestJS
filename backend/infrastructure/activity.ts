import { createLogger } from "./logger.js";
import { id, nowIso } from "./util.js";
import type { Activity } from "../../shared/activity.js";

// Việc đang chạy chỉ giữ trong bộ nhớ: tắt app thì việc cũng dừng.
const live = new Map<string, Activity>();

export function startActivity(scope: string, { ref, title, total, quiet }: { ref: string; title: string; total: number; quiet?: boolean }) {
  const log = createLogger(scope);
  const run = id("run");
  const at = nowIso();
  // `quiet`: việc định kỳ, vẫn hiện ở "Đang chạy" nhưng không làm đầy nhật ký.
  const note = quiet ? log.debug : log.info;
  const meta = { run, ref };
  const item: Activity = { run, scope, ref, title, total, done: 0, phase: "Bắt đầu", startedAt: at, stepAt: at };
  live.set(run, item);
  note(`${title}: bắt đầu`, meta);
  return {
    meta,
    step(phase: string, done = item.done) {
      Object.assign(item, { phase, done, stepAt: nowIso() });
      note(`${title}: ${phase}${total > 1 ? ` ${done}/${total}` : ""}`, meta);
    },
    /** Một bước lỗi; việc vẫn có thể chạy tiếp. */
    fail(message: string) {
      log.warn(`${title}: ${item.phase} lỗi: ${message}`, meta);
    },
    end() {
      if (live.delete(run)) note(`${title}: kết thúc lượt`, { ...meta, ms: Date.now() - Date.parse(at) });
    },
  };
}

export const listActivities = (): Activity[] => [...live.values()].map((a) => ({ ...a }));
export const activityOf = (ref: string) => listActivities().find((a) => a.ref === ref);
