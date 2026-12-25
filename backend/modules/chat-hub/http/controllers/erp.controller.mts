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
      if (p === "/api/erp/me") return ctx.json(200, { role: "owner", name: "Chủ", department: "", departmentName: "Chủ" });
      if (p === "/api/erp/changes") return ctx.json(200, await erp.changesSince(Number(url.searchParams.get("from"))));
      if (p === "/api/erp/count") return ctx.json(200, { seq: await erp.currentSeq(), count: await erp.countRecords(), drive: config.get().driveFolder || "", driveSuggestions: findDriveFolder(), ...await erp.sheetHealth(config.get().sheets || []) });
      if (p === "/api/erp/write" && req.method === "POST") {
        const { changes, machineId } = await ctx.readJson(64e6);
        if (!Array.isArray(changes) || !changes.every(isRecord)) return ctx.json(400, { error: "Thiếu danh sách thay đổi." });
        // Từng bản ghi (db, store, id) được writeMany kiểm trước khi ghi.
        return ctx.json(200, { seq: changes.length ? await erp.writeMany(changes as Change[], "bang:" + String(machineId || "").slice(0, 40)) : await erp.currentSeq(), dropped: 0 });
      }
      if (p === "/api/erp/csv") {
        const csv = await erp.exportCsv(url.searchParams.get("db") ?? "", url.searchParams.get("store") ?? "");
        res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${url.searchParams.get("store")}.csv"` });
        return res.end(csv);
      }
      if (p === "/api/erp/sheet" && req.method === "POST") {
        const m = await ctx.readJson(8192), link = String(m.link || ""), kind = String(m.kind || ""), { allowMassDelete, remove, preview: previewRequested, untrackKey } = m;
        // Sheet không có trong danh sách đã lưu: xoá trạng thái đồng bộ, dữ liệu giữ nguyên và từ đó do app quản lý.
        if (untrackKey) { await erp.deleteSheetSync(String(untrackKey)); return ctx.json(200, { count: 0 }); }
        const others = (config.get().sheets || []).filter((x: { link: string; kind: string }) => !(x.link === link && x.kind === kind));
        // Gỡ chỉ ngừng đồng bộ; dữ liệu đã nhập giữ nguyên.
        if (remove) {
          patchConfig({ sheets: others });
          if (!others.some((x: { link: string }) => x.link === link)) await erp.forgetSheet(link);
          return ctx.json(200, { count: 0 });
        }
        try {
          const report = {};
          const preview = previewRequested === true;   // xem trước: đọc và báo cột, không lưu gì
          const count = await erp.importSheet(link, kind, { allowMassDelete: allowMassDelete === true, preview, report });
          if (!preview) patchConfig({ sheets: [...others, { link, kind: kind }] });
          return ctx.json(200, { ...report, count: count, seq: await erp.currentSeq() });
        } catch (caught) { const e = asError(caught); return ctx.json(400, { error: e.message }); }
      }
      // Trang Nạp dữ liệu: bảng hàng hoá / khách hàng đọc từ Excel trên trình duyệt gửi lên dạng CSV.
      if (p === "/api/erp/import-csv" && req.method === "POST") {
        const { csv, kind: kind } = await ctx.readJson(2e7);
        try {
          const report = {};
          const count = await erp.importCsv(String(csv || ""), String(kind || ""), "", { report });
          return ctx.json(200, { ...report, count: count, seq: await erp.currentSeq() });
        }
        catch (caught) { const e = asError(caught); return ctx.json(400, { error: e.message }); }
      }
      if (p === "/api/erp/sheet-script") {
        const kind = url.searchParams.get("kind") === "contacts" ? "contacts" : "products";
        if (!tunnel.origin) return ctx.json(400, { error: "Chưa có địa chỉ HTTPS công khai — chờ vài giây sau khi Kênh Chat khởi động rồi bấm lại." });
        return ctx.json(200, { temporary: true, script: buildSheetScript(tunnel.origin + "/webhook/google-sheet", config.get().sheetSecret, kind) });
      }
      if (p === "/api/erp/drive" && req.method === "POST") {
        const folder = String((await ctx.readJson(8192)).folder || "");
        try { const count = await erp.scanFolder(folder); patchConfig({ driveFolder: folder }); return ctx.json(200, { count: count, seq: await erp.currentSeq() }); } catch (caught) { const e = asError(caught); return ctx.json(400, { error: e.message }); }
      }
      return ctx.json(404, { error: "Không có." });
    };
  return { erpHandler };
}

@ChatHubController()
export class ErpController {
  private helpers?: ReturnType<typeof createHelpers>;
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  /** Dịch vụ của Kênh Chat chỉ có sau khi module khởi động, nên helper dựng ở request đầu tiên. */
  private get h() { return (this.helpers ??= createHelpers(this.svc)); }

  @All(["api/erp/changes","api/erp/write","api/erp/count","api/erp/me"])
  @Access("public")
  @RawHandler()
  getErpChanges(ctx: RequestContext) {
    return this.h.erpHandler(ctx);
  }

  @All("api/erp/{*path}")
  @Access("public")
  @RawHandler()
  anyApiErpWildcard(ctx: RequestContext) {
    return this.h.erpHandler(ctx);
  }
}
