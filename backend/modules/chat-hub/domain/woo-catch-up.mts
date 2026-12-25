// Kéo bù đơn website bị lỡ: máy tắt hay đường hầm đứt thì webhook mất, Woo giao lỗi 5 lần còn tự tắt webhook.
import { asError } from "../../../infrastructure/errors.js";
import { http, jsonBody } from "../lib/http.mjs";
import type { Database } from "./erp-repository.mjs";
import type { Erp } from "./erp.mjs";

export const WOO_CATCH_UP_MS = 15 * 60e3;
// shortcut: lần đầu chỉ lấy 7 ngày gần nhất; cần xa hơn thì cho người dùng chọn mốc.
const FIRST_LOOKBACK_MS = 7 * 86400e3;
const OVERLAP_MS = 60e3;

export type WooSettings = { secret?: string; url?: string; consumerKey?: string; consumerSecret?: string };
const catchUpOn = (w: WooSettings) => !!(w.url && w.consumerKey && w.consumerSecret);
const gmt = (ms: number) => new Date(ms).toISOString().slice(0, 19);

/** Trạng thái cho thẻ kết nối: kéo bù đơn và lần cuối webhook tới. */
export async function readWooStatus(db: Database, woo: WooSettings) {
  const row = await db.get("SELECT synced_at, error, received_at, rejected_at FROM woo_sync WHERE id = 1");
  return { on: catchUpOn(woo), syncedAt: Number(row?.synced_at) || 0, error: String(row?.error || ""),
    receivedAt: Number(row?.received_at) || 0, rejectedAt: Number(row?.rejected_at) || 0 };
}

/** `accepted` = chữ ký đúng. */
export async function markWooWebhook(db: Database, accepted: boolean) {
  const column = accepted ? "received_at" : "rejected_at";
  await db.exec(`INSERT INTO woo_sync(id, ${column}) VALUES(1, $1) ON CONFLICT(id) DO UPDATE SET ${column} = excluded.${column}`, [Date.now()]);
}

export function createWooCatchUp({ db, erp, getConfig, reportError }: {
  db: Database; erp: Erp; getConfig: () => Record<string, any>; reportError: (channel: string, error: string) => void;
}) {
  let running = false;

  async function pull(woo: WooSettings) {
    const stored = (await db.get("SELECT modified_after FROM woo_sync WHERE id = 1"))?.modified_after;
    const since = String(stored || gmt(Date.now() - FIRST_LOOKBACK_MS));
    let newest = since, failed = "";
    for (let page = 1, pages = 1; page <= pages; page++) {
      const r = await http.get(woo.url + "/wp-json/wc/v3/orders", {
        auth: { username: woo.consumerKey!, password: woo.consumerSecret! }, timeout: 30e3,
        // Mới sửa trước: đơn đổi giữa hai trang chỉ làm lặp chứ không làm sót.
        params: { modified_after: gmt(Date.parse(since + "Z") - OVERLAP_MS), dates_are_gmt: true, orderby: "modified", order: "desc", per_page: 100, page },
      });
      if (r.status !== 200 || !Array.isArray(r.data)) throw new Error(`Woo trả HTTP ${r.status} ${jsonBody(r).message || ""}`.trim());
      pages = Number(r.headers["x-wp-totalpages"]) || 1;
      for (const order of r.data) {
        const modified = String(order?.date_modified_gmt || "");
        if (modified > newest) newest = modified;
        try {
          // Đơn nhân viên đã xoá thì không kéo về lại; giỏ hàng nháp chưa phải đơn.
          if (/draft/.test(order?.status || "") || await db.get("SELECT 1 FROM erp WHERE db = 'revidapi-erp' AND store = 'orders' AND id = $1 AND v IS NULL", ["woo-" + order?.id])) continue;
          await erp.receiveWooOrder(order);
        } catch (caught) { failed = `đơn ${order?.id}: ${asError(caught).message}`; }
      }
    }
    if (failed) throw new Error(failed);   // giữ mốc cũ để lần sau kéo lại đơn lỗi
    return newest;
  }

  return async function run() {
    const woo = getConfig().woocommerce || {};
    if (running || !catchUpOn(woo)) return;
    running = true;
    try {
      const newest = await pull(woo);
      await db.exec(`INSERT INTO woo_sync(id, modified_after, synced_at, error) VALUES(1, $1, $2, '')
        ON CONFLICT(id) DO UPDATE SET modified_after = excluded.modified_after, synced_at = excluded.synced_at, error = ''`, [newest, Date.now()]);
    } catch (caught) {
      const message = "Kéo bù đơn lỗi: " + asError(caught).message;
      reportError("woocommerce", message);
      await db.exec("INSERT INTO woo_sync(id, error) VALUES(1, $1) ON CONFLICT(id) DO UPDATE SET error = excluded.error", [message]).catch(() => {});
    } finally { running = false; }
  };
}
