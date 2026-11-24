import { http } from "../lib/http.mjs";
import { docToRows, FOLDER, PLATFORMS, type SheetRow } from "./sheet-sync.mjs";

const OPS_DB = "revidapi-vanhanh", BATCH = 200;

/**
 * Gửi thay đổi của "Lịch đăng bài" ra webhook n8n (n8n ghi vào Google Sheet). Đọc `erp.changesSince(seq)`:
 * mọi ghi vào ERP đều có seq + nguồn, nên không phải móc vào từng chỗ sửa bài.
 * Chỉ nhớ seq (trong cấu hình) khi n8n trả 2xx → n8n sập thì lần sau gửi lại.
 * Bài vừa ghi từ Sheet cũng được gửi lại (để các tab khác của bài cùng cập nhật); không thành vòng lặp vì n8n bỏ dòng có syncHash khớp nội dung.
 */
export function startSheetPush({ erp, getConfig, patchConfig, reportError, postChannels, startTimers = true }) {
  let cursor: number | null = null, running = false;   // cursor trong bộ nhớ: không ghi cấu hình khi chỉ có thay đổi không liên quan

  async function post(webhook: string, secret: string, rows: { platform: string; row: SheetRow }[], xoa: string[]) {
    const r = await http.post(webhook, { rows, xoa }, { timeout: 30e3, headers: { "x-sheet-secret": secret } });
    if (r.status >= 300) throw new Error("n8n trả HTTP " + r.status);
  }

  /** Trả số dòng đã gửi. */
  async function tick(): Promise<number> {
    const settings = getConfig().dangBai?.sheetSync;
    if (!settings?.webhook || running) return 0;
    running = true;
    try {
      let sent = 0, seq = cursor ?? settings.seq ?? 0;
      const channels = postChannels.list().map(({ ma, ten, loai }) => ({ ma, ten, loai }));
      for (;;) {
        const page = await erp.changesSince(seq);
        const rows: { platform: string; row: SheetRow }[] = [], xoa: string[] = [];
        for (const d of page.doi) {
          if (d.db !== OPS_DB || d.kho !== "taiLieu") continue;
          if (d.v === null) xoa.push(d.id);
          else if (d.v.thuMuc === FOLDER) try { rows.push(...docToRows(d.v, channels).filter((r) => PLATFORMS.includes(r.platform))); } catch { /* bản ghi hỏng: bỏ qua */ }
        }
        for (let i = 0; i < rows.length; i += BATCH) await post(settings.webhook, getConfig().sheetSecret, rows.slice(i, i + BATCH), i ? [] : xoa);
        if (!rows.length && xoa.length) await post(settings.webhook, getConfig().sheetSecret, [], xoa);
        seq = cursor = page.seq; sent += rows.length;
        if (rows.length || xoa.length) patchConfig({ dangBai: { ...getConfig().dangBai, sheetSync: { ...getConfig().dangBai.sheetSync, seq } } });
        if (page.het) return sent;
      }
    } finally { running = false; }
  }

  if (startTimers) setInterval(() => tick().catch((e) => reportError("sheet-sync", e.message)), 30e3).unref();
  return { tick };
}
