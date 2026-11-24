import { findDriveFolder } from "../../domain/erp.mjs";
import { permissionsOf, canRead, redactForView, filterWrites } from "../../domain/permissions.mjs";
import { scriptSheet } from "../../lib/sheet-script.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerErpRoutes(router: Router, svc: Pick<AppServices, "config" | "patchConfig" | "reportError" | "erp" | "tunnel">) {
  const { config, patchConfig, reportError, erp, tunnel } = svc;
  const erpHandler = async (ctx) => {
    const { req, res, url } = ctx;
    const p = ctx.path;
    const toi = ctx.session!;
    // Nhân viên: chỉ kéo/ghi trong quyền bộ phận (domain/permissions.mts). Nhập Sheet, Drive, xuất CSV chỉ chủ.
    const q = permissionsOf(toi);
    if (p === "/api/erp/toi") return ctx.json(200, { vai: toi.vai, ten: toi.ten || "Chủ", boPhan: toi.boPhan || "", tenBoPhan: q?.ten || "Chủ" });
    if (p === "/api/erp/doi") {
      const r = await erp.changesSince(url.searchParams.get("tu"));
      if (q) r.doi = r.doi.filter((d) => canRead(q, d.db, d.kho)).map((d) => ({ ...d, v: redactForView(q, d.v) }));
      return ctx.json(200, r);
    }
    if (p === "/api/erp/dem") {
      const count = Object.fromEntries(Object.entries(await erp.countRecords()).filter(([k]) => { const [db, kho] = k.split("/"); return canRead(q, db, kho); }));
      return ctx.json(200, q ? { seq: await erp.currentSeq(), dem: count, drive: "", driveGoiY: [] } : { seq: await erp.currentSeq(), dem: count, drive: config.get().driveThuMuc || "", driveGoiY: findDriveFolder() });
    }
    if (p === "/api/erp/ghi" && req.method === "POST") {
      const { doi, may } = JSON.parse((await ctx.readBody(64e6)).toString() || "{}");
      if (!Array.isArray(doi)) return ctx.json(400, { loi: "Thiếu doi." });
      const { duoc, bo } = await filterWrites(q, doi, async (db, kho, id) => await erp.readOne(db, kho, id));
      // Dòng đơn mới do người không thấy giá vốn tạo: điền giá vốn theo hàng hoá để lãi không sai.
      if (q?.an.includes("giaVon")) for (const d of duoc) if (d.kho === "donHang" && Array.isArray(d.v?.dong))
        for (const x of d.v.dong) if (!("giaVon" in x)) x.giaVon = (await erp.readOne("revidapi-erp", "sanPham", x.spId))?.giaVon || 0;
      if (bo) reportError("erp", `${toi.ten} (${q.ten}) gửi ${bo} bản ghi ngoài quyền — đã bỏ`);
      return ctx.json(200, { seq: duoc.length ? await erp.writeMany(duoc, "bang:" + String(may || "").slice(0, 40)) : await erp.currentSeq(), bo });
    }
    if (q) return ctx.json(403, { loi: "Chỉ chủ mới nhập Sheet, đọc Drive hay xuất dữ liệu." });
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
      return ctx.json(200, { tamThoi: !config.get().tenMien, script: scriptSheet(tunnel.origin + "/webhook/google-sheet", config.get().sheetBiMat, kind) });
    }
    if (p === "/api/erp/drive" && req.method === "POST") {
      const { thuMuc: folder } = JSON.parse((await ctx.readBody(8192)).toString() || "{}");
      try { const count = await erp.scanFolder(folder); patchConfig({ driveThuMuc: folder }); return ctx.json(200, { so: count, seq: await erp.currentSeq() }); } catch (e) { return ctx.json(400, { loi: e.message }); }
    }
    return ctx.json(404, { loi: "Không có." });
  };
  router.add("*", /^\/api\/erp\/(doi|ghi|dem|toi)$/, "any-session", erpHandler);
  router.add("*", "/api/erp/*", "owner-only", erpHandler);
}
