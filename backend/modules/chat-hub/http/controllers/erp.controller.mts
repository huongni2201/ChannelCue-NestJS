import { asError } from "../../../../infrastructure/errors.js";
import { All, Inject } from "@nestjs/common";
import { findDriveFolder } from "../../domain/erp.mjs";
import { buildSheetScript } from "../../lib/sheet-script.mjs";
import { isRecord } from "../../config.mjs";
import type { Change } from "../../domain/erp-repository.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

/** Helpers that used to live inside the route registration function. */
function createHelpers(svc: AppServices) {
  const { config, patchConfig, erp, tunnel } = svc;
  const erpHandler = async (ctx: RequestContext) => {
      const { req, res, url } = ctx;
      const p = ctx.path;
      // Không còn đăng nhập hay phân vai: ai tới được đây đều là chủ máy (xem GatewayMiddleware).
      if (p === "/api/erp/toi") return ctx.json(200, { vai: "chu", ten: "Chủ", boPhan: "", tenBoPhan: "Chủ" });
      if (p === "/api/erp/doi") return ctx.json(200, await erp.changesSince(Number(url.searchParams.get("tu"))));
      if (p === "/api/erp/dem") return ctx.json(200, { seq: await erp.currentSeq(), dem: await erp.countRecords(), drive: config.get().driveFolder || "", driveGoiY: findDriveFolder(), sheets: config.get().sheets || [] });
      if (p === "/api/erp/ghi" && req.method === "POST") {
        const { doi: changes, may: machineId } = await ctx.readJson(64e6);
        if (!Array.isArray(changes) || !changes.every(isRecord)) return ctx.json(400, { loi: "Thiếu doi." });
        // Từng bản ghi (db, kho, id) được writeMany kiểm trước khi ghi.
        return ctx.json(200, { seq: changes.length ? await erp.writeMany(changes as Change[], "bang:" + String(machineId || "").slice(0, 40)) : await erp.currentSeq(), bo: 0 });
      }
      if (p === "/api/erp/csv") {
        const csv = await erp.exportCsv(url.searchParams.get("db") ?? "", url.searchParams.get("kho") ?? "");
        res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${url.searchParams.get("kho")}.csv"` });
        return res.end(csv);
      }
      if (p === "/api/erp/sheet" && req.method === "POST") {
        const m = await ctx.readJson(8192), link = String(m.link || ""), kind = String(m.loai || ""), { dongY, go } = m;
        const others = (config.get().sheets || []).filter((x: { link: string; loai: string }) => !(x.link === link && x.loai === kind));
        // Gỡ chỉ ngừng đồng bộ; dữ liệu đã nhập giữ nguyên.
        if (go) { patchConfig({ sheets: others }); return ctx.json(200, { so: 0 }); }
        try {
          const count = await erp.importSheet(link, kind, { allowMassDelete: dongY === true });
          patchConfig({ sheets: [...others, { link, loai: kind }] });
          return ctx.json(200, { so: count, seq: await erp.currentSeq() });
        } catch (caught) {
          const e = asError(caught);
          const saved = (config.get().sheets || []).find((x: { link: string; loai: string }) => x.link === link && x.loai === kind);
          if (saved) saved.loi = e.message;
          return ctx.json(400, { loi: e.message });
        }
      }
      // Trang Nạp dữ liệu: bảng hàng hoá / khách hàng đọc từ Excel trên trình duyệt gửi lên dạng CSV.
      if (p === "/api/erp/nhap-csv" && req.method === "POST") {
        const { csv, loai: kind } = await ctx.readJson(2e7);
        try { return ctx.json(200, { so: await erp.importCsv(String(csv || ""), String(kind || "")), seq: await erp.currentSeq() }); }
        catch (caught) { const e = asError(caught); return ctx.json(400, { loi: e.message }); }
      }
      if (p === "/api/erp/sheet-script") {
        const kind = url.searchParams.get("loai") === "lienHe" ? "lienHe" : "sanPham";
        if (!tunnel.origin) return ctx.json(400, { loi: "Chưa có địa chỉ HTTPS công khai — chờ vài giây sau khi Kênh Chat khởi động rồi bấm lại." });
        return ctx.json(200, { tamThoi: true, script: buildSheetScript(tunnel.origin + "/webhook/google-sheet", config.get().sheetSecret, kind) });
      }
      if (p === "/api/erp/drive" && req.method === "POST") {
        const folder = String((await ctx.readJson(8192)).thuMuc || "");
        try { const count = await erp.scanFolder(folder); patchConfig({ driveFolder: folder }); return ctx.json(200, { so: count, seq: await erp.currentSeq() }); } catch (caught) { const e = asError(caught); return ctx.json(400, { loi: e.message }); }
      }
      return ctx.json(404, { loi: "Không có." });
    };
  return { erpHandler };
}

@ChatHubController()
export class ErpController {
  private helpers?: ReturnType<typeof createHelpers>;
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  /** Dịch vụ của Kênh Chat chỉ có sau khi module khởi động, nên helper dựng ở request đầu tiên. */
  private get h() { return (this.helpers ??= createHelpers(this.svc)); }

  @All(["api/erp/doi","api/erp/ghi","api/erp/dem","api/erp/toi"])
  @Access("public")
  @RawHandler()
  anyApiErpDoi(ctx: RequestContext) {
    return this.h.erpHandler(ctx);
  }

  @All("api/erp/{*path}")
  @Access("public")
  @RawHandler()
  anyApiErpWildcard(ctx: RequestContext) {
    return this.h.erpHandler(ctx);
  }
}
