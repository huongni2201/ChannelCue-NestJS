import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { isWebProvider, readAiSettings, type Purpose } from "../ai/webchat/settings.js";
import { agyPath } from "../ai/agy.js";
import { driverFor } from "../ai/webchat/index.js";
import { rewriteMany } from "../ai/webchat/rewrite.js";
import { aiAccounts, aiCapacity, openBalanced } from "../ai/webchat/pool.js";

/** Thiết lập AI đã đủ để viết lại chưa? Trả về lỗi tiếng Việt, hoặc "" nếu đủ. */
export function aiProblem(purpose: Purpose = "rewrite"): string {
  const ai = readAiSettings(getDb().settings, purpose);
  if (!ai.provider) return "chưa chọn nhà cung cấp AI ở Cài đặt";
  if (ai.provider === "agy") return agyPath() ? "" : "chưa cài Antigravity CLI (agy)";
  if (!aiAccounts(ai.provider).length) return "chưa có tài khoản AI nào thuộc nhà cung cấp đã chọn (thêm ở Thêm kênh)";
  return "";
}

/**
 * Viết lại nội dung bài cho từng nơi (`keys`) một bản riêng qua web chat AI, lưu vào `post.rewrites[key]`.
 * Không ném: bản lỗi hoặc thiếu cấu hình thì nơi đó đăng bản gốc (xem `postText` ở rotation-text.ts).
 */
export async function rewritePost(post: Record<string, any>, keys: string[]) {
  const todo = keys.filter((k) => post.rewrites?.[k]?.status !== "ok");
  if (!todo.length) return;
  const problem = aiProblem();
  if (problem) { log("warn", `Bỏ qua viết lại AI: ${problem}`); return; }
  const ai = readAiSettings(getDb().settings);
  const provider = ai.provider;
  if (!isWebProvider(provider)) return;
  post.rewrites ||= {};
  await rewriteMany(todo.map((key) => ({ key, text: post.content })), {
    provider,
    driver: driverFor(provider),
    open: async () => openBalanced(provider),
    tabs: aiCapacity(provider),
    onResult: (o) => {
      const base = { provider, at: nowIso() };
      post.rewrites[o.key] = o.ok ? { ...base, text: o.text, status: "ok" } : { ...base, text: "", status: "failed", error: o.error };
      saveDb();
    },
  });
  const ok = keys.filter((k) => post.rewrites[k]?.status === "ok").length;
  log("info", `Đã viết lại ${ok}/${keys.length} bản bằng AI, phần còn lại đăng bản gốc`);
}
