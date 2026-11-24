import { All, Controller, Inject } from "@nestjs/common";
import { findDriveFolder } from "../../domain/erp.mjs";
import { permissionsOf, canRead, redactForView, filterWrites } from "../../domain/permissions.mjs";
import { buildSheetScript } from "../../lib/sheet-script.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

/** Helpers that used to live inside the route registration function. */
function createHelpers(svc: AppServices) {
  const { config, patchConfig, reportError, erp, tunnel } = svc;
  const erpHandler = async (ctx) => {
      const { req, res, url } = ctx;
      const p = ctx.path;
      const viewer = ctx.session!;
      // Nhân viên: chỉ kéo/ghi trong quyền bộ phận (domain/permissions.mts). Nhập Sheet, Drive, xuất CSV chỉ chủ.
      const perms = permissionsOf(viewer);
      if (p === "/api/erp/toi") return ctx.json(200, { vai: viewer.vai, ten: viewer.ten || "Chủ", boPhan: viewer.boPhan || "", tenBoPhan: perms?.ten || "Chủ" });
      if (p === "/api/erp/doi") {
        const r = await erp.changesSince(url.searchParams.get("tu"));
        if (perms) r.doi = r.doi.filter((d) => canRead(perms, d.db, d.kho)).map((d) => ({ ...d, v: redactForView(perms, d.v) }));
        return ctx.json(200, r);
      }
      if (p === "/api/erp/dem") {
        const counts = Object.fromEntries(Object.entries(await erp.countRecords()).filter(([k]) => { const [db, kho] = k.split("/"); return canRead(perms, db, kho); }));
        return ctx.json(200, perms ? { seq: await erp.currentSeq(), dem: counts, drive: "", driveGoiY: [] } : { seq: await erp.currentSeq(), dem: counts, drive: config.get().driveFolder || "", driveGoiY: findDriveFolder() });
      }
      if (p === "/api/erp/ghi" && req.method === "POST") {
        const { doi: changes, may: machineId } = JSON.parse((await ctx.readBody(64e6)).toString() || "{}");
        if (!Array.isArray(changes)) return ctx.json(400, { loi: "Thiếu doi." });
        const { duoc: allowed, bo: dropped } = await filterWrites(perms, changes, async (db, kho, id) => await erp.readOne(db, kho, id));
        // Dòng đơn mới do người không thấy giá vốn tạo: điền giá vốn theo hàng hoá để lãi không sai.
        if (perms?.an.includes("giaVon")) for (const d of allowed) if (d.kho === "donHang" && Array.isArray(d.v?.dong))
          for (const x of d.v.dong) if (!("giaVon" in x)) x.giaVon = (await erp.readOne("revidapi-erp", "sanPham", x.spId))?.giaVon || 0;
        if (dropped) reportError("erp", `${viewer.ten} (${perms.ten}) gửi ${dropped} bản ghi ngoài quyền — đã bỏ`);
        return ctx.json(200, { seq: allowed.length ? await erp.writeMany(allowed, "bang:" + String(machineId || "").slice(0, 40)) : await erp.currentSeq(), bo: dropped });
      }
      if (perms) return ctx.json(403, { loi: "Chỉ chủ mới nhập Sheet, đọc Drive hay xuất dữ liệu." });
      if (p === "/api/erp/csv") {
        const csv = await erp.exportCsv(url.searchParams.get("db"), url.searchParams.get("kho"));
        res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${url.searchParams.get("kho")}.csv"` });
        return res.end(csv);
      }
      if (p === "/api/erp/sheet" && req.method === "POST") {
        const { link, loai: kind } = JSON.parse((await ctx.readBody(8192)).toString() || "{}");
        try {
          const count = await erp.importSheet(link, kind);
          patchConfig({ sheets: [...(config.get().sheets || []).filter((x) => !(x.link === link && x.loai === kind)), { link, loai: kind }] });
          return ctx.json(200, { so: count, seq: await erp.currentSeq() });
        } catch (e) { return ctx.json(400, { loi: e.message }); }
      }
      // Trang Nạp dữ liệu: bảng hàng hoá / khách hàng đọc từ Excel trên trình duyệt gửi lên dạng CSV.
      if (p === "/api/erp/nhap-csv" && req.method === "POST") {
        try { const { csv, loai: kind } = JSON.parse((await ctx.readBody(2e7)).toString() || "{}"); return ctx.json(200, { so: await erp.importCsv(String(csv || ""), kind), seq: await erp.currentSeq() }); }
        catch (e) { return ctx.json(400, { loi: e.message }); }
      }
      if (p === "/api/erp/sheet-script") {
        const kind = url.searchParams.get("loai") === "lienHe" ? "lienHe" : "sanPham";
        if (!tunnel.origin) return ctx.json(400, { loi: "Chưa có địa chỉ HTTPS công khai — chờ vài giây sau khi Kênh Chat khởi động rồi bấm lại." });
        return ctx.json(200, { tamThoi: true, script: buildSheetScript(tunnel.origin + "/webhook/google-sheet", config.get().sheetSecret, kind) });
      }
      if (p === "/api/erp/drive" && req.method === "POST") {
        const { thuMuc: folder } = JSON.parse((await ctx.readBody(8192)).toString() || "{}");
        try { const count = await erp.scanFolder(folder); patchConfig({ driveFolder: folder }); return ctx.json(200, { so: count, seq: await erp.currentSeq() }); } catch (e) { return ctx.json(400, { loi: e.message }); }
      }
      return ctx.json(404, { loi: "Không có." });
    };
  return { erpHandler };
}

@Controller()
export class ErpController {
  private readonly h: ReturnType<typeof createHelpers>;
  constructor(@Inject(SERVICES) private readonly svc: AppServices) { this.h = createHelpers(svc); }

  @All(["api/erp/doi","api/erp/ghi","api/erp/dem","api/erp/toi"])
  @Access("any-session")
  @RawHandler()
  anyApiErpDoi(ctx: RequestContext) {
    const { config, patchConfig, reportError, erp, tunnel } = this.svc;
    return this.h.erpHandler(ctx);
  }

  @All("api/erp/{*path}")
  @Access("owner-only")
  @RawHandler()
  anyApiErpWildcard(ctx: RequestContext) {
    const { config, patchConfig, reportError, erp, tunnel } = this.svc;
    return this.h.erpHandler(ctx);
  }
}
