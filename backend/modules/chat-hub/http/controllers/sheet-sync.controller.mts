import { Inject, Post } from "@nestjs/common";
import crypto from "node:crypto";
import type { AppServices } from "../../bootstrap.mjs";
import { applyRow, CLIENT_ID, docToRows, FOLDER, PLATFORMS } from "../../domain/sheet-sync.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

const OPS_DB = "revidapi-vanhanh";

/** n8n đẩy một dòng Google Sheet vào "Lịch đăng bài"; trả dòng chuẩn của backend để n8n ghi đè lại ô. */
@ChatHubController()
export class SheetSyncController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/sheet-sync/posts")
  @Access("open")
  @RawHandler()
  async postSheetSyncPosts(ctx: RequestContext) {
    const { config, erp, postChannels, reportError } = this.svc;
    const given = Buffer.from(String(ctx.req.headers["x-sheet-secret"] || "")), expected = Buffer.from(config.get().sheetSecret);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return ctx.json(403, { loi: "sai mã" });
    try {
      const { platform, row } = JSON.parse((await ctx.readBody(2e5)).toString() || "{}");
      if (!PLATFORMS.includes(platform)) return ctx.json(400, { loi: "Tab không hỗ trợ: " + platform });
      if (!row || typeof row !== "object") return ctx.json(400, { loi: "Thiếu dòng" });
      const channels = postChannels.list().map(({ ma, ten, loai }) => ({ ma, ten, loai }));
      const doc = row.id ? await erp.readOne(OPS_DB, "taiLieu", String(row.id)) : null;
      // Dòng mồ côi của bài đã xoá ở backend: không tạo lại bài từ id cũ.
      if (row.id && !doc && await erp.isDeleted(OPS_DB, "taiLieu", String(row.id))) return ctx.json(400, { loi: "Bài đã xoá ở backend: " + row.id });
      // Có id mà chưa có bài: chỉ chấp nhận id n8n tự gán cho dòng mới (CLIENT_ID); id khác thì báo không thấy.
      if (row.id && (doc ? doc.thuMuc !== FOLDER : !CLIENT_ID.test(String(row.id)))) return ctx.json(400, { loi: "Không thấy bài: " + row.id });
      const mediaBase = config.get().dangBai?.sheetSync?.mediaBase || "";
      const applied = applyRow(doc, platform, row, channels, mediaBase, () => (row.id ? String(row.id) : "sheet-" + Date.now().toString(36) + crypto.randomBytes(3).toString("hex")));
      if ("loi" in applied) return ctx.json(400, { loi: applied.loi });
      if (applied.changed) await erp.writeMany([{ db: OPS_DB, kho: "taiLieu", id: applied.doc.id, v: applied.doc }], "sheet-sync");
      return ctx.json(200, { row: docToRows(applied.doc, channels).find((x) => x.platform === platform)?.row, changed: applied.changed });
    } catch (e) { reportError("sheet-sync", e.message); return ctx.json(400, { loi: e.message }); }
  }
}
