import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { startPublisher, queueState, maxConcurrentBrowsers } from "../social/publisher.js";
import { startCampaigns } from "../social/campaigns.js";
// import { startInbox } from "../social/inbox.js"; // tạm tắt, xem boot()
import { startCare, recoverApprovals } from "../social/customer-care.js";
import { recoverLeadSends } from "../social/marketing-leads.js";
import { stopAgy, cleanStaleAgyDirs } from "../ai/agy.js";
import { stopCodex } from "../ai/codex.js";
import { startMarketing } from "../social/marketing.js";
import { startAgent } from "../ai/agent.js";
import { startScheduler as startJobScheduler, stopScheduler as stopJobScheduler } from "./jobs.js";
import { resumeEngagements } from "../social/engage.js";
import { moveMediaToFiles } from "../social/posts.js";
import { releaseStale } from "../social/outreach.js";
import { startHealth } from "../accounts/health.js";
import { startEvergreen } from "../social/evergreen.js";
import { startCompetitors } from "../social/competitors.js";
import { startIdeas } from "../social/idea-generator.js";
import { startPagePlan } from "../social/page-plan.js";
import * as tasks from "./tasks.js";
import { startBrowserTasks } from "../social/browser-tasks.js";
import "../analytics/index.js";   // đăng ký việc và lịch lấy số liệu phân tích
import "../social/comment-actions.js";   // đăng ký handler tự xử lý bình luận
import { bindPostSheet } from "../../chat-hub/public-api.mjs";
import { syncSheetRows } from "../social/sheet-posts.js";
import { appendSheetChunk, checkSheetFile } from "../social/sheet-media.js";

let unbindPostSheet: (() => void) | undefined;

/**
 * Bộ khởi động tác vụ nền.
 *
 * Trước bản này, 6 hàm `start*` đã được viết nhưng KHÔNG nơi nào gọi, nên app chỉ
 * phản ứng khi có request HTTP: bài hẹn giờ không tự đăng, chiến dịch không tự
 * bình luận, hộp thư không tự quét, agent không chạy việc định kỳ, job interval
 * không tới hạn. Tệp này là chỗ DUY NHẤT bật chúng, theo đúng thứ tự:
 *
 *  1. Phục hồi trạng thái kẹt (đồng bộ, xong trước khi mở cổng).
 *  2. Bật các vòng lặp định kỳ.
 *
 * Mọi hàm start đều idempotent (tự kiểm `timer`), gọi 2 lần không sinh 2 interval.
 */

const state = {
  startedAt: null as string | null,
  booted: false,
  parts: {},
  lastTickAt: null as string | null,
};

/** Các khoá trạng thái sẽ được đưa vào /api/health để nhìn thấy scheduler còn sống. */
async function snapshotParts() {
  const db = getDb();
  const posts = db.posts || [];
  return {
    publisher: {
      pending: posts.filter((p: { status: string }) => p.status === "scheduled").length,
      publishing: posts.filter((p: { status: string }) => p.status === "publishing").length,
      queue: await queueState(),
    },
    campaigns: { active: (db.campaigns || []).filter((c: { status: string }) => c.status === "active").length },
    inbox: { items: (db.inbox || []).length },
    agent: { running: (db.agentRuns || []).filter((r: { status: string }) => r.status === "running").length },
    jobs: { interval: (db.jobs || []).filter((j) => j.schedule?.type === "interval").length },
    engagements: { live: (db.engagements || []).filter((j: { status: string }) => ["queued", "running"].includes(j.status)).length },
    // Sức khoẻ vòng lặp nền + hàng đợi: nếu loop chết thì mọi thứ ở trên đứng im.
    tasks: await (async () => {
      const st = await tasks.stats();
      const tk = tasks.tickerStats();
      return {
        loopRunning: tk.loop.running,
        ticks: tk.loop.ticks,
        tickers: tk.count,
        tickersFailing: tk.failing,
        queued: st.byStatus.queued,
        running: st.byStatus.running,
        blocked: st.byStatus.blocked,
        dead: st.byStatus.dead,
        live: st.live,
      };
    })(),
  };
}

/**
 * Phục hồi trạng thái sau khi tiến trình chết giữa chừng.
 * Chạy ĐỒNG BỘ và xong trước `listen()` để không có request nào thấy dữ liệu nửa vời.
 */
export function recover() {
  const db = getDb();
  let restored = 0;

  const moved = moveMediaToFiles();
  if (moved) log("info", `Đã chuyển ảnh/video của ${moved} bài ra thư mục media`);

  // Bài đang đăng dở → trả về hàng đợi kèm cờ chỉ-thử-lại (tránh đăng trùng).
  for (const p of db.posts || []) {
    if (p.status === "publishing") {
      p.status = "scheduled";
      p.retryOnly = true;
      p.lastError = p.lastError || "máy chủ khởi động lại giữa lúc đăng";
      restored++;
    }
  }

  // Job đang chạy dở khi tiến trình chết: runJob từ chối job có status "running", nên phải mở lại.
  for (const j of db.jobs || []) {
    if (j.status === "running") { j.status = "idle"; restored++; }
  }

  // Lượt chạy AI đang chạy dở → đánh dấu dừng, không để treo mãi ở "running".
  for (const r of db.agentRuns || []) {
    if (r.status === "running") {
      r.status = "stopped";
      r.error = "máy chủ khởi động lại";
      r.endedAt = r.endedAt || new Date().toISOString();
      restored++;
    }
  }

  // Lượt nhắn lại khách dở dang không tự chạy tiếp; để "running" thì không tạo được lượt mới.
  for (const r of db.remarketing?.runs || []) {
    if (r.status === "running") { r.status = "stopped"; r.note = "máy chủ khởi động lại"; restored++; }
  }

  // Việc của Lab, Studio, Thử đồ và xin vào nhóm chạy trong bộ nhớ: khởi động lại là mất.
  const dead = "máy chủ khởi động lại";
  for (const x of [...(db.lab?.research || []), ...(db.lab?.videos || []), ...(db.studio || []), ...(db.tryons || [])]) {
    if (x.status === "running" || x.status === "queued") { x.status = "error"; x.error = dead; restored++; }
  }
  for (const v of db.lab?.videos || []) {
    if (v.render?.status === "running") { Object.assign(v.render, { status: "error", error: dead, step: "" }); restored++; }
  }
  for (const s of db.groupScans || []) {
    for (const g of s.items || []) if (g.joinState === "queued") { g.joinState = "failed"; g.joinError = dead; restored++; }
  }

  restored += recoverApprovals() + recoverLeadSends();
  try { cleanStaleAgyDirs(); } catch (caught) { log("warn", `Không dọn được thư mục agy cũ: ${asError(caught).message}`); }

  // Engagement / campaign dở dang → giữ nguyên, resumeEngagements() sẽ đẩy lại.
  if (restored) {
    saveDb();
    log("warn", `Khôi phục ${restored} bản ghi kẹt sau khởi động lại`);
  }

  // Tin nhắn đang gửi dở → trả về "approved" để lần gửi sau nhặt lại.
  // Không có bước này thì một tin kẹt ở "sending" sẽ nằm đó MÃI MÃI vì chỉ
  // releaseStale() mới gỡ được mà không ai gọi nó.
  let released = 0;
  try {
    released = releaseStale({ olderThanMs: 0 });
  } catch (caught) {
    const err = asError(caught);
    log("error", `Không gỡ được tin nhắn kẹt: ${err.message}`);
  }

  return { restored, released };
}

/**
 * Bật toàn bộ tác vụ nền. Gọi đúng một lần từ server.js, sau getDb().
 * @param {{quiet?: boolean}} opts
 */
export async function boot({ quiet = false } = {}) {
  if (state.booted) return { ok: true, already: true, ...(await status()) };

  const startedAt = new Date().toISOString();
  const rec = recover();
  // Việc đang chạy dở khi tiến trình chết quay về hàng đợi trước khi vòng lặp nền bật.
  const requeued = await tasks.recoverStale({ all: true });
  if (requeued) log("info", `Đã đưa ${requeued} việc đang chạy dở về hàng đợi`);

  // 1) Đăng bài theo lịch — cần chạy sớm nhất vì đây là cam kết với người dùng.
  const parts: Record<string, string> = {};
  const guard = (name: string, fn: () => unknown) => {
    try {
      fn();
      parts[name] = "ok";
    } catch (caught) {
      const err = asError(caught);
      parts[name] = `lỗi: ${err.message}`;
      log("error", `Bật ${name} thất bại: ${err.message}`);
    }
  };

  tasks.setPauseCheck(() => getDb().settings.automationPaused === true);
  guard("publisher", () => startPublisher());
  guard("browser", () => startBrowserTasks());
  guard("customer-care", () => startCare());
  guard("campaigns", () => startCampaigns());
  // Tạm tắt tự quét Hộp thư (Facebook + Zalo cá nhân) từ 29/12/2026. Bật lại: bỏ comment dòng dưới và dòng import.
  // guard("inbox", () => startInbox());
  guard("marketing", () => startMarketing());
  guard("agent", () => startAgent());
  guard("jobs", () => startJobScheduler());
  guard("engagements", () => resumeEngagements());
  guard("health", () => startHealth());
  guard("evergreen", () => startEvergreen());
  guard("competitors", () => startCompetitors());
  guard("y-tuong", () => startIdeas());
  guard("lich-page", () => startPagePlan());
  guard("sheet-dang-bai", () => {
    unbindPostSheet = bindPostSheet({
      sync: (rows) => syncSheetRows(rows),
      chunk: (file, offset, data) => appendSheetChunk(checkSheetFile(file), offset, data),
    });
  });

  // Hàng đợi công việc: bộ thực thi chạy trên CÙNG vòng lặp nền ở trên, mỗi nhịp
  // nhặt tối đa vài việc. Đây là "worker" thật — không phải một interval riêng.
  guard("queue", () => {
    tasks.registerTicker("queue", tasks.TICK_MS, () => tasks.pump({ concurrency: maxConcurrentBrowsers }));
    tasks.start();
  });

  state.startedAt = startedAt;
  state.booted = true;
  state.parts = parts;
  state.lastTickAt = new Date().toISOString();

  const failed = Object.entries(parts).filter(([, v]) => v !== "ok");
  if (!quiet) {
    log(
      "info",
      `Tác vụ nền: ${Object.keys(parts).length - failed.length}/${Object.keys(parts).length} bộ chạy` +
        (rec.restored ? `, phục hồi ${rec.restored} bản ghi kẹt` : "") +
        (rec.released ? `, mở khoá ${rec.released} tin nhắn` : ""),
    );
  }

  return { ok: failed.length === 0, recovered: rec.restored, released: rec.released, ...(await status()) };
}

/** Tắt êm: dừng vòng lặp, ghi sạch đĩa. Dùng trong SIGTERM/SIGINT. */
export function shutdown() {
  try { stopJobScheduler(); } catch {  }
  try { tasks.stop(); } catch {  }
  stopAgy();
  stopCodex();
  unbindPostSheet?.();
  state.booted = false;
  return { ok: true };
}

/** Ảnh chụp trạng thái để nhét vào GET /api/health. */
export async function status() {
  return {
    booted: state.booted,
    startedAt: state.startedAt,
    uptimeSec: state.startedAt ? Math.round((Date.now() - Date.parse(state.startedAt)) / 1000) : 0,
    parts: state.parts,
    ...(await snapshotParts()),
  };
}
