import { asError } from "../../../infrastructure/errors.js";
/**
 * Hàng đợi công việc thống nhất + một vòng lặp nền duy nhất.
 *
 * ── Vì sao có tệp này ────────────────────────────────────────────────────────
 * Trước đây mỗi bộ phận tự giữ `setInterval` riêng: publisher 30 giây, marketing
 * 15 giây, campaigns 60 giây, inbox 60 giây, agent 60 giây, scheduler job 5 giây.
 * Sáu vòng lặp rời rạc nghĩa là sáu nguồn tranh chấp không ai điều phối:
 *
 *   • Hai bộ phận có thể cùng đụng một account trong cùng một giây (publisher
 *     đang đăng bài của kênh A, campaign cùng lúc bình luận bằng kênh A) mà
 *     không có khoá nào chặn — đây chính là kiểu hành vi làm Facebook gắn cờ.
 *   • Không có chỗ nào trả lời được "hệ thống đang có bao nhiêu việc, của ai,
 *     việc nào tới hạn" — muốn biết phải đọc 5 mảng dữ liệu khác nhau.
 *   • Muốn tạm dừng mọi tác vụ nền thì phải sửa 6 tệp.
 *
 * Tệp này gom lại thành hai thứ:
 *
 *   1. MỘT `setInterval` duy nhất (mặc định 10 giây) gọi mọi "ticker" đã đăng ký
 *      theo nhịp riêng của từng ticker (`everyMs`), nên nhịp cũ được giữ nguyên
 *      còn số timer giảm từ 6 xuống 1.
 *   2. MỘT hàng đợi công việc có thứ tự ưu tiên, có khoá theo account, và có
 *      ghi nhận AI NGƯỜI TẠO (`createdBy`) để phân biệt việc do người bấm, do AI
 *      tự quyết, và do lịch hẹn.
 *
 * ── Nguyên tắc thiết kế ──────────────────────────────────────────────────────
 *   • Không giả lập thành công: việc chạy hỏng thì ghi `status: "failed"` kèm
 *     `error` tiếng Việt; hết lượt thử thì `status: "dead"` và KHÔNG tự hồi sinh,
 *     để người vận hành nhìn thấy thay vì hệ thống thử lại vô hạn.
 *   • Không import ngược: tệp này KHÔNG import publisher/campaigns/agent… Các
 *     module đó tự đăng ký ticker và tự đăng ký handler (`registerHandler`), nhờ
 *     vậy không có vòng import tròn và tệp này test được một mình.
 *   • Khoá account và hàng đợi nằm trong SQLite (account-locks.ts, task-queue.ts), sống sót khi khởi động lại.
 */
import { createLogger, errorMeta } from "../../../infrastructure/logger.js";
import { nowIso } from "../../../infrastructure/util.js";
import { isPaused } from "./task-queue.js";

const taskLog = createLogger("tasks");

/* ══════════════════════════ 1. Vòng lặp nền duy nhất ══════════════════════════ */

/** Nhịp gốc của vòng lặp. Mọi ticker đều là bội số của nhịp này. */
export const TICK_MS = 10_000;

/**
 * @type {Map<string, {everyMs:number, fn:Function, nextAt:number, running:boolean,
 *                     runs:number, fails:number, lastRunAt:string|null,
 *                     lastError:string|null, lastMs:number|null}>}
 */
const tickers = new Map();
let loopTimer: NodeJS.Timeout | null = null;
let loopTicks = 0;
let loopStartedAt: string | null = null;

/** Tên ticker → mô tả tiếng Việt để /api/tasks/stats đọc được dễ hiểu. */
const TICKER_LABELS: Record<string, string> = {
  publisher: "Đăng bài theo lịch",
  campaigns: "Chiến dịch bình luận",
  marketing: "Radar khách + quét nhóm",
  inbox: "Quét hộp thư",
  agent: "Việc định kỳ của AI",
  jobs: "Job chạy theo khoảng thời gian",
  queue: "Bộ thực thi hàng đợi công việc",
};

/**
 * Đăng ký (hoặc thay thế) một ticker. Gọi lại cùng tên là cập nhật, không sinh
 * thêm vòng lặp — nhờ vậy các hàm `start*()` cũ vẫn idempotent như trước.
 *
 * @param {string} name        tên duy nhất
 * @param {number} everyMs     nhịp riêng, tối thiểu TICK_MS
 * @param {Function} fn        hàm được gọi; được phép async, lỗi không làm chết vòng lặp
 */
export function registerTicker(name: string, everyMs: number, fn: () => unknown) {
  if (typeof fn !== "function") throw new Error(`ticker "${name}": fn phải là hàm`);
  const period = Math.max(TICK_MS, Math.floor(Number(everyMs) || TICK_MS));
  const prev = tickers.get(name);
  tickers.set(name, {
    everyMs: period,
    fn,
    // Ticker mới đăng ký chạy ngay ở nhịp kế tiếp; ticker đăng ký lại giữ nguyên
    // hạn kế tiếp để không bị dồn dập khi một module gọi start*() hai lần.
    nextAt: prev ? prev.nextAt : 0,
    running: false,
    runs: prev?.runs || 0,
    fails: prev?.fails || 0,
    lastRunAt: prev?.lastRunAt || null,
    lastError: prev?.lastError || null,
    lastMs: prev?.lastMs || null,
  });
  return { name, everyMs: period };
}

export function unregisterTicker(name: string) {
  return tickers.delete(name);
}

/** Chạy từng ticker đã tới hạn. Không chờ ticker này xong mới tới ticker kia. */
function runDueTickers() {
  if (isPaused()) return;
  const now = Date.now();
  loopTicks += 1;
  for (const [name, t] of tickers) {
    if (now < t.nextAt) continue;
    // Ticker chậm hơn nhịp (đang chạy dở) thì bỏ nhịp này thay vì xếp chồng —
    // xếp chồng là cách nhanh nhất để một ticker chậm biến thành một cơn bão.
    if (t.running) {
      t.nextAt = now + t.everyMs;
      continue;
    }
    t.nextAt = now + t.everyMs;
    t.running = true;
    const startedAt = Date.now();
    const done = (ok: boolean, err?: Error) => {
      t.running = false;
      t.runs += 1;
      t.lastRunAt = nowIso();
      t.lastMs = Date.now() - startedAt;
      if (ok) t.lastError = null;
      else {
        t.fails += 1;
        t.lastError = err?.message || String(err);
      }
    };
    let out;
    try {
      out = t.fn();
    } catch (caught) {
      const err = asError(caught);
      done(false, err);
      taskLog.error(`Ticker ${name} lỗi: ${err.message}`, errorMeta(err));
      continue;
    }
    if (out && typeof out.then === "function") {
      out.then(() => done(true), (err: Error) => {
        done(false, err);
        taskLog.error(`Ticker ${name} lỗi: ${err?.message || err}`, errorMeta(err));
      });
    } else {
      done(true);
    }
  }
}

/** Bật vòng lặp duy nhất. Idempotent. */
export function start({ tickMs = TICK_MS } = {}) {
  if (loopTimer) return { ok: true, already: true, tickMs: TICK_MS };
  loopStartedAt = nowIso();
  loopTicks = 0;
  const period = Math.max(1000, Number(tickMs) || TICK_MS);
  taskLog.info("Khởi động vòng lặp nền", { tickMs: period, tickers: [...tickers.keys()] });
  loopTimer = setInterval(() => {
    try {
      runDueTickers();
    } catch (caught) {
      const err = asError(caught);
      // Không bao giờ để một lỗi bất ngờ giết vòng lặp: mất vòng lặp là mất toàn
      // bộ tác vụ nền của app mà không ai biết.
      taskLog.error(`Vòng lặp nền lỗi: ${err.message}`, errorMeta(err));
    }
  }, period);
  loopTimer.unref?.();
  return { ok: true, tickMs: period };
}

export function stop() {
  if (loopTimer) clearInterval(loopTimer);
  loopTimer = null;
  return { ok: true };
}

/** Chạy một lượt ngay lập tức, bỏ qua hạn — dùng cho test và cho nút "chạy ngay". */
export function tickNow() {
  const before = loopTicks;
  for (const t of tickers.values()) t.nextAt = 0;
  runDueTickers();
  return { ticks: loopTicks - before, tickers: tickers.size };
}

export function isRunning() {
  return Boolean(loopTimer);
}

export function tickerStats() {
  const rows: { name: string; label: string; everyMs: number; running: boolean; runs: number; fails: number; lastRunAt: string | null; lastError: string | null; lastMs: number; nextInMs: number }[] = [];
  for (const [name, t] of tickers) {
    rows.push({
      name,
      label: TICKER_LABELS[name] || name,
      everyMs: t.everyMs,
      running: t.running,
      runs: t.runs,
      fails: t.fails,
      lastRunAt: t.lastRunAt,
      lastError: t.lastError,
      lastMs: t.lastMs,
      nextInMs: t.nextAt ? Math.max(0, t.nextAt - Date.now()) : 0,
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return {
    loop: { running: isRunning(), startedAt: loopStartedAt, ticks: loopTicks, tickMs: TICK_MS },
    count: rows.length,
    failing: rows.filter((r) => r.lastError).length,
    rows,
  };
}

/* ══════ 2. Khoá tài khoản và hàng đợi việc: nằm trong SQLite (hàm trả Promise) ══════ */
export * from "./account-locks.js";
export * from "./task-queue.js";
