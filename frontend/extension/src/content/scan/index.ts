/**
 * Săn khách (Lead Radar) chạy NGAY TRONG TAB của người dùng, dùng phiên đăng nhập
 * thật. Bám DOM theo role/article + dir="auto" thay vì class hash của FB; ưu tiên
 * GraphQL qua net-hook khi đã học được operation.
 *
 *   HARVEST feed nhóm · COMMENTS bài đang mở · GROUPS nhóm đã tham gia ·
 *   BUMP bình luận đẩy bài · DETECT loại trang · SEND_DM tin nhắn Messenger
 */
import { allPhones, intentScore } from "../../shared/lead-text.ts";
import { bump } from "./bump.ts";
import { comments } from "./comments.ts";
import { detect } from "./detect.ts";
import { dmStatus, sendDm } from "./dm.ts";
import { harvest } from "./feed.ts";
import { groups } from "./groups.ts";
import { installRelay, relay } from "./relay.ts";

declare global {
  interface Window { __revidScanInstalled?: boolean }
}

// Module bundle chạy mọi import ngay khi nạp, nên mọi tác dụng phụ (listener) nằm trong khối này:
// nạp đôi (content_scripts + executeScript) không được đăng ký listener lần hai, nếu không SEND_DM chạy hai lần.
if (!window.__revidScanInstalled) {
  window.__revidScanInstalled = true;
  installRelay();

// content.js chạy ở CÙNG isolated world và cũng nghe kênh này. Chỉ trả lời
// message SCAN_*; trả `false` cho message khác để content.js xử lý (record /
// fetch / page-info), tránh "unknown message" cướp phản hồi.
const OWNED_MESSAGES = new Set([
  "SCAN_DETECT",
  "SCAN_HARVEST",
  "SCAN_COMMENTS",
  "SCAN_GROUPS",
  "SCAN_BUMP",
  "SCAN_PHONES",
  "SCAN_RELAY",
  "SEND_DM",
  "DM_STATUS",
]);

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!OWNED_MESSAGES.has(msg?.type)) return false;
  (async () => {
    try {
      switch (msg.type) {
        case "SCAN_DETECT":
          return sendResponse({ ok: true, result: detect() });
        case "SCAN_HARVEST":
          return sendResponse({ ok: true, result: await harvest(msg.options || {}) });
        case "SCAN_COMMENTS":
          return sendResponse({ ok: true, result: await comments(msg.options || {}) });
        case "SCAN_GROUPS":
          return sendResponse({ ok: true, result: await groups(msg.options || {}) });
        case "SCAN_BUMP":
          return sendResponse({ ok: true, result: await bump(msg.options || {}) });
        case "SCAN_PHONES": {
          const t = String(msg.text || "");
          return sendResponse({ ok: true, result: { phones: allPhones(t), intent: intentScore(t) } });
        }
        case "SCAN_RELAY": {
          try {
            const ping = await relay("PING", {}, 3000);
            const ops = await relay("OPS", {}, 4000);
            const tokens = await relay("TOKENS", {}, 4000).catch(() => null);
            return sendResponse({
              ok: true,
              result: {
                ready: !!ping?.ready,
                learned: ops?.length || 0,
                ops: (ops || []).map((o: Record<string, unknown>) => ({
                  friendlyName: o.friendlyName,
                  docId: o.docId,
                  count: o.count,
                  at: o.at,
                })),
                hasDtsg: !!tokens?.dtsg,
                userId: tokens?.userId || null,
                parser: true,
              },
            });
          } catch (err) {
            return sendResponse({ ok: false, error: (err instanceof Error ? err.message : String(err)) });
          }
        }
        case "DM_STATUS":
          return sendResponse({ ok: true, result: dmStatus({ expect: msg.expect || null, expectName: msg.expectName || null }) });
        case "SEND_DM": {
          try {
            const result = await sendDm({
              text: msg.text,
              expect: msg.expect || null,
              expectName: msg.expectName || null,
              timeoutMs: msg.timeoutMs || 20000,
            });
            return sendResponse({ ok: true, result });
          } catch (err) {
            return sendResponse({ ok: false, error: (err instanceof Error ? err.message : String(err)) });
          }
        }
        default:
          return false;
      }
    } catch (err) {
      sendResponse({ ok: false, error: (err instanceof Error ? err.message : String(err)) });
    }
  })();
  return true;
});

  // Cho phép nội dung trang biết đã sẵn sàng (dùng khi debug).
  document.documentElement.setAttribute("data-revid-scan", "1");
}
