import { getDb, saveDb, log } from "../core/store.js";
import { nowIso } from "../core/util.js";
import { readAiSettings, type Provider } from "../ai/webchat/settings.js";
import { driverFor } from "../ai/webchat/index.js";
import { rewriteMany } from "../ai/webchat/rewrite.js";
import { openAiSession } from "./browser.js";

/** Thiết lập AI đã đủ để viết lại chưa? Trả về lỗi tiếng Việt, hoặc "" nếu đủ. */
export function aiProblem(): string {
  const ai = readAiSettings(getDb().settings);
  if (!ai.provider) return "chưa chọn nhà cung cấp AI ở Cài đặt";
  const acc = getDb().accounts.find((a) => a.id === ai.accountId);
  if (!acc || acc.platform !== ai.provider) return "chưa chọn tài khoản AI (đúng loại nhà cung cấp) ở Cài đặt";
  return "";
}

/**
 * Viết lại nội dung bài cho từng nơi (`keys`) một bản riêng qua web chat AI, lưu vào `post.rewrites[key]`.
 * Không ném: bản lỗi hoặc thiếu cấu hình thì nơi đó đăng bản gốc (xem `postText` ở rotation-text.ts).
 */
export async function rewritePost(post, keys: string[]) {
  const todo = keys.filter((k) => post.rewrites?.[k]?.status !== "ok");
  if (!todo.length) return;
  const problem = aiProblem();
  if (problem) { log("warn", `Bỏ qua viết lại AI: ${problem}`); return; }
  const ai = readAiSettings(getDb().settings);
  const acc = getDb().accounts.find((a) => a.id === ai.accountId);
  const provider = ai.provider as Provider;
  post.rewrites ||= {};
  await rewriteMany(todo.map((key) => ({ key, text: post.content })), {
    driver: driverFor(provider),
    open: () => openAiSession(acc, { headless: ai.headless }),
    tabs: ai.tabs[provider],
    onResult: (o) => {
      const base = { provider, at: nowIso() };
      post.rewrites[o.key] = o.ok ? { ...base, text: o.text, status: "ok" } : { ...base, text: "", status: "failed", error: o.error };
      saveDb();
    },
  });
  const ok = keys.filter((k) => post.rewrites[k]?.status === "ok").length;
  log("info", `Đã viết lại ${ok}/${keys.length} bản bằng AI, phần còn lại đăng bản gốc`);
}
