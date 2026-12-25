// Một lượt tạo video trên đúng tài khoản đã chọn: không cân bằng tải sang tài khoản khác, không đổi nhà cung cấp.
import { videoRequestText, type VideoOutput } from "../../../../../shared/video-jobs.js";
import { recordAiUsage } from "../../../../infrastructure/ai-usage.js";
import { getDb } from "../../../../infrastructure/store.js";
import { driverFor } from "./index.js";
import { aiAccounts, openBalanced } from "./pool.js";
import { readAiSettings, type WebProvider } from "./settings.js";
import { recordCall } from "../../../../infrastructure/ai-trace/index.js";

export function videoAccounts(provider: WebProvider) {
  if (readAiSettings(getDb().settings, "video").provider !== provider) return [];
  return aiAccounts(provider).map((a) => ({ id: a.id, label: a.label || a.id, usable: a.status !== "bad" && a.status !== "blocked" }));
}

export async function makeVideoOnAccount(
  turn: { accountId: string; prompt: string; files: string[]; output: VideoOutput },
  hooks: { onSend(): Promise<void>; onSent(): Promise<void>; signal: AbortSignal },
  provider: WebProvider,
) {
  if (!getDb().accounts.some(a => a.id === turn.accountId && a.platform === provider)) {
    throw new Error("Tài khoản không thuộc nhà cung cấp video đã chọn");
  }
  const session = openBalanced(provider, turn.accountId);
  const stop = () => void session.close().catch(() => {});
  hooks.signal.addEventListener("abort", stop, { once: true });
  try {
    const driver = driverFor(provider);
    const page = await session.newPage();
    await driver.newChat(page);
    const prompt = videoRequestText(turn.prompt, turn.output);
    return await recordCall({
      botId: "video-studio", source: "video-studio.video", purpose: "video", provider, model: "", captureBoundary: "media-prompt",
      request: () => ({ prompt, files: turn.files.length }),
      parameters: { files: turn.files.length },
      segments: () => [{ category: "unknown", role: "user", sourceType: "video-studio.video.prompt", content: prompt }],
    }, async () => {
      await driver.send(page, prompt, { files: turn.files, beforeSubmit: hooks.onSend });
      await hooks.onSent();
      await recordAiUsage("video", provider, "", "browser_tasks", 1);
      return await driver.readMedia(page, "video");
    });
  } finally {
    hooks.signal.removeEventListener("abort", stop);
    await session.close().catch(() => {});
  }
}
