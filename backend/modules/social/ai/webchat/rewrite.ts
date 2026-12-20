import { recordAiUsage } from "../../../../infrastructure/ai-usage.js";
import type { Page } from "playwright-core";
import { buildPrompt, keepsFacts, rewriteProblem } from "./prompt.js";
import { RateLimitError, type RewriteJob, type RewriteOutcome, type WebChatDriver, type WebChatSession } from "./types.js";

export interface RewriteOptions {
  driver: WebChatDriver;
  provider?: string;
  /** Mở MỘT phiên trình duyệt; các tab dùng chung context nên không vướng khoá profile. */
  open: () => Promise<WebChatSession>;
  tabs: number;
  /** Nghỉ ngẫu nhiên giữa hai lần của cùng một tab (ms). */
  gapMs?: [number, number];
  sleep?: (ms: number) => Promise<void>;
  shouldStop?: () => boolean;
  /** Gọi ngay khi từng bản xong để người gọi lưu DB. */
  onResult?: (outcome: RewriteOutcome) => void | Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Viết lại từng job qua web chat, tối đa `tabs` tab song song trong một phiên.
 * Không bao giờ ném: mọi lỗi thành outcome `ok:false` để người gọi đăng bản gốc.
 */
export async function rewriteMany(jobs: RewriteJob[], opts: RewriteOptions): Promise<RewriteOutcome[]> {
  const out: RewriteOutcome[] = [];
  const emit = async (o: RewriteOutcome) => { out.push(o); await opts.onResult?.(o); };
  const fail = (job: RewriteJob, error: string) => emit({ key: job.key, ok: false, error });
  if (!jobs.length) return out;

  let session: WebChatSession;
  try { session = await opts.open(); } catch (e) {
    for (const job of jobs) await fail(job, message(e));
    return out;
  }

  const sleep = opts.sleep ?? wait;
  const [gapLo, gapHi] = opts.gapMs ?? [2000, 6000];
  let next = 0;
  let blocked = "";
  let pageError = "";

  const worker = async () => {
    let page: Page;
    try { page = await session.newPage(); } catch (e) { pageError = message(e); return; }
    while (!blocked && !opts.shouldStop?.() && next < jobs.length) {
      const job = jobs[next++];
      try {
        await opts.driver.newChat(page);
        if (opts.provider) await recordAiUsage("post-rewrite", opts.provider, "", "browser_tasks", 1);
        await opts.driver.send(page, buildPrompt(job.text));
        const reply = (await opts.driver.readReply(page)).trim();
        const problem = rewriteProblem(job.text, reply);
        if (problem) await fail(job, problem);
        else if (!keepsFacts(job.text, reply)) await fail(job, "bản viết lại làm mất link, số điện thoại hoặc giá");
        else await emit({ key: job.key, ok: true, text: reply });
      } catch (e) {
        if (e instanceof RateLimitError) blocked = message(e) || "giới hạn tốc độ / bị chặn";
        await fail(job, message(e));
      }
      if (!blocked && next < jobs.length) await sleep(gapLo + Math.random() * (gapHi - gapLo));
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(Math.max(1, opts.tabs), jobs.length) }, worker));
    // Phần chưa chạy: bị chặn/không mở được tab ⇒ failed (đăng bản gốc); người dùng bấm dừng ⇒ để trống để viết tiếp sau.
    const reason = blocked || pageError;
    if (reason) for (const job of jobs.slice(next)) await fail(job, reason);
  } finally {
    await session.close().catch(() => {});
  }
  return out;
}
