import { route } from "../router.js";
import { id } from "../../core/util.js";
import { gateways as revidGateways } from "../../ai/revid.js";

// Routes /api: revid. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/revidapi$/, async () => {
  const { creds } = await import("../../ai/revid.js");
  const M = await import("../../ai/models.js");
  const c = creds();
  const cat = await M.catalog();
  const d = await M.defaults();
  return {
    base: c.base, keySource: c.keySource, hasKey: !!c.key,
    balance: cat.balance, balanceVnd: cat.balanceVnd, vndPerCredit: cat.vndPerCredit,
    models: cat.chat.map((m) => m.id),
    modelList: cat.chat.map((m) => ({ id: m.id, name: m.name, free: m.free, creditsTurn: m.turnCredits, available: m.available })),
    defaults: d,
    stale: cat.errors.length > 0,
    fetchedAt: cat.fetchedAt,
  };
});

/** Danh mục + bảng giá đầy đủ (chat/ảnh/video) đọc live, kèm tình trạng cache. */
// ── chẩn đoán hai cổng RevidAPI (cổng bán vs cổng nguồn AI) ───────────────
// Không tốn credit: chỉ đọc danh mục/số dư và một POST rỗng bị từ chối trước
// khi trừ tiền. Dùng khi "AI không chạy" để biết ngay là do key, do cổng, hay
// do hết lượt miễn phí.
route("GET", /^\/api\/revid\/gateways$/, async () => revidGateways());

route("POST", /^\/api\/revid\/reset-free-tier$/, async () => {
  const M = await import("../../ai/models.js");
  M.clearFreeTierExhausted();
  return { ok: true, freeTierExhausted: M.freeTierExhausted(), note: "Đã xoá cờ hết lượt miễn phí; lần gọi tới sẽ thử lại model miễn phí." };
});

route("GET", /^\/api\/models(?:\/(\w+))?$/, async (req, [kind]) => {
  const M = await import("../../ai/models.js");
  const cat = await M.catalog();   // phải await trước khi đọc status (tránh race)
  const st = M.status();
  const out = { status: st, vndPerCredit: cat.vndPerCredit, balance: cat.balance, balanceVnd: cat.balanceVnd, defaults: await M.defaults(), stale: cat.errors.length > 0, fetchedAt: cat.fetchedAt };
  if (kind === "chat" || kind === "image" || kind === "video") {
    out.kind = kind;
    out.list = await M.priceTable(kind);
    out.raw = cat[kind];
  } else { out.counts = { chat: cat.chat.length, image: cat.image.length, video: cat.video.length }; }
  return out;
});
