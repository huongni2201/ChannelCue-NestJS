import { saveDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { aiProblem, textConcurrency, webChatStatus } from "../ai/webchat/run.js";
import { rewriteMany } from "../ai/webchat/rewrite.js";

/**
 * Viết lại nội dung bài cho từng nơi (`keys`) một bản riêng qua AI, lưu vào `post.rewrites[key]`.
 * Không ném: bản lỗi hoặc thiếu cấu hình thì nơi đó đăng bản gốc (xem `postText` ở post-text.ts).
 */
export async function rewritePost(post: Record<string, any>, keys: string[], onProgress?: (done: number, total: number) => void) {
  const todo = keys.filter((k) => post.rewrites?.[k]?.status !== "ok");
  delete post.rewriteNote;
  if (!todo.length) return;
  const problem = aiProblem();
  if (problem) {
    // Ghi lên bài để người dùng biết nội dung gốc đã được đăng, không chỉ có trong nhật ký.
    post.note = post.rewriteNote = `Chưa viết lại bằng AI (${problem}), đã dùng nội dung gốc.`;
    saveDb();
    log("warn", `Bỏ qua viết lại AI: ${problem}`, { ref: post.id });
    return;
  }
  post.rewrites ||= {};
  let done = 0;
  onProgress?.(done, todo.length);
  await rewriteMany(todo.map((key) => ({ key, text: post.content })), {
    previous: post.rewrites,
    concurrency: textConcurrency("rewrite"),
    onResult: (o, provider) => {
      const base = { provider: provider || webChatStatus("rewrite").provider, at: nowIso() };
      post.rewrites[o.key] = o.ok ? { ...base, text: o.text, status: "ok", ...(o.note ? { note: o.note } : {}) } : { ...base, text: "", status: "failed", error: o.error };
      saveDb();
      onProgress?.(++done, todo.length);
    },
  });
  const ok = keys.filter((k) => post.rewrites[k]?.status === "ok").length;
  if (ok < keys.length) post.note = post.rewriteNote = `${keys.length - ok}/${keys.length} nơi dùng nội dung gốc vì viết lại lỗi.`;
  log("info", `Đã viết lại ${ok}/${keys.length} bản bằng AI, phần còn lại đăng bản gốc`, { ref: post.id });
}
