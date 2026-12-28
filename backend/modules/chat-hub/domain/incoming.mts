import { asError } from "../../../infrastructure/errors.js";

// Nền tảng coi tin là "đã giao" ngay khi ta trả 200 (hoặc tăng offset Telegram) và không gửi lại.
// Vì vậy tin được ghi xuống đĩa trước đó; app sập thì lần mở sau xử lý tiếp.
// Dòng được xoá ngay khi tin vào hộp thư (onSaved), nên không bao giờ trả lời khách hai lần.

const MAX_REPLAYS = 3;   // tin làm hỏng bộ xử lý không được lặp mãi qua các lần mở app
const KEEP_FAILED_MS = 7 * 24 * 3600e3;

type IncomingHandler = (event: any, onSaved: () => void) => Promise<unknown>;

/** Không có `db` (test kênh riêng lẻ) thì chỉ chuyển tin cho bộ xử lý, không ghi. */
export function openIncoming(db?: import("./erp-repository.mjs").Database) {
  const handlers = new Map<string, IncomingHandler>();
  const preparers = new Map<string, (events: any[]) => void>();
  const drop = async (id?: number) => { if (id !== undefined) await db!.exec("DELETE FROM incoming_events WHERE id = $1", [id]); };
  const run = async (channel: string, event: unknown, id?: number) => {
    try {
      await handlers.get(channel)!(event, () => void drop(id).catch(() => {}));
    } catch (caught) {
      // Tin được giữ lại, kèm lỗi để Cảnh báo hiện cho chủ.
      if (id !== undefined) await db!.exec("UPDATE incoming_events SET error = $1, failed_at = $2 WHERE id = $3", [asError(caught).message.slice(0, 200), Date.now(), id]);
      throw caught;
    }
    await drop(id);
  };

  return {
    /** `beforeReplay` thấy cả lô tin còn sót trước khi xử lý từng tin (lô mới thì kênh tự xem lúc nhận). */
    on(channel: string, handler: IncomingHandler, beforeReplay?: (events: any[]) => void) {
      handlers.set(channel, handler);
      if (beforeReplay) preparers.set(channel, beforeReplay);
    },

    /** Ghi hết tin xong mới trả về hàm xử lý — chỉ báo "đã nhận" sau lệnh này. */
    async accept(channel: string, events: unknown[]) {
      const rows: { event: unknown; id?: number }[] = [];
      for (const event of events) {
        rows.push({ event, id: (await db?.get("INSERT INTO incoming_events(channel, payload) VALUES($1, $2) RETURNING id", [channel, JSON.stringify(event)]))?.id });
      }
      return async () => {
        // Một tin lỗi không được giữ chân các tin sau trong lô; lỗi vẫn ném ra sau cùng để nơi gọi ghi nhật ký.
        const failures: Error[] = [];
        for (const { event, id } of rows) await run(channel, event, id).catch((caught) => failures.push(asError(caught)));
        if (failures.length) throw new AggregateError(failures, failures.map((e) => e.message).join("; "));
      };
    },

    /** Số tin xử lý hỏng còn giữ và lỗi gần nhất. */
    async failed() {
      const row = await db?.get("SELECT count(*) AS n, (SELECT error FROM incoming_events WHERE failed_at IS NOT NULL ORDER BY failed_at DESC LIMIT 1) AS last FROM incoming_events WHERE failed_at IS NOT NULL");
      return { count: Number(row?.n || 0), error: String(row?.last || "") };
    },

    /** Đọc tin còn sót từ lần chạy trước. Gọi TRƯỚC khi nhận tin mới; trả về hàm xử lý chúng. */
    async pending(report: (error: Error) => void) {
      if (!db) return async () => {};
      // Hết lượt thử mà chưa ghi lỗi nào = lần nào app cũng dừng giữa chừng.
      await db.exec("UPDATE incoming_events SET error = 'App dừng khi đang xử lý tin', failed_at = $1 WHERE tries >= $2 AND failed_at IS NULL", [Date.now(), MAX_REPLAYS]);
      await db.exec("DELETE FROM incoming_events WHERE tries >= $1 AND failed_at < $2", [MAX_REPLAYS, Date.now() - KEEP_FAILED_MS]);
      const rows = await db.all("SELECT id, channel, payload FROM incoming_events WHERE tries < $1 ORDER BY id", [MAX_REPLAYS]);
      await db.exec("UPDATE incoming_events SET tries = tries + 1 WHERE tries < $1", [MAX_REPLAYS]);
      return async () => {
        for (const [channel, prepare] of preparers) prepare(rows.filter((r) => r.channel === channel).map((r) => JSON.parse(r.payload)));
        for (const r of rows) await run(r.channel, JSON.parse(r.payload), r.id).catch((caught) => report(asError(caught)));
      };
    },
  };
}

export type Incoming = ReturnType<typeof openIncoming>;
