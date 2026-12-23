// Một lượt tạo video trên đúng tài khoản đã chọn: không cân bằng tải sang tài khoản khác, không đổi nhà cung cấp.
import { videoRequestText, type VideoOutput } from "../../../../../shared/video-jobs.js";
import { recordAiUsage } from "../../../../infrastructure/ai-usage.js";
import { getDb } from "../../../../infrastructure/store.js";
import { driverFor } from "./index.js";
import { aiAccounts, openBalanced } from "./pool.js";
import type { Provider } from "./settings.js";

export const videoAccounts = (provider: Provider) =>
  aiAccounts(provider).map((a) => ({ id: a.id, label: a.label || a.id, usable: a.status !== "bad" && a.status !== "blocked" }));

export async function makeVideoOnAccount(
  turn: { accountId: string; prompt: string; files: string[]; output: VideoOutput },
  hooks: { onSend(): Promise<void>; onSent(): Promise<void>; signal: AbortSignal },
  provider: Provider = "muse",
) {
  // Chỉ Muse gọi `beforeSubmit`; nhà cung cấp khác phải bổ sung trước khi dùng đường này.
  if (provider !== "muse" || !getDb().accounts.some((a: { id: string }) => a.id === turn.accountId)) throw new Error("tài khoản không tạo video được");
  const session = openBalanced(provider, turn.accountId);
  const stop = () => void session.close().catch(() => {});
  hooks.signal.addEventListener("abort", stop, { once: true });
  try {
    const driver = driverFor(provider);
    const page = await session.newPage();
    await driver.newChat(page);
    await driver.send(page, videoRequestText(turn.prompt, turn.output), { files: turn.files, beforeSubmit: hooks.onSend });
    await hooks.onSent();
    await recordAiUsage("video", provider, "", "browser_tasks", 1);
    return await driver.readMedia(page, "video");
  } finally {
    hooks.signal.removeEventListener("abort", stop);
    await session.close().catch(() => {});
  }
}
