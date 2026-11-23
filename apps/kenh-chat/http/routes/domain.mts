import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerDomainRoutes(router: Router, svc: AppServices) {
  const { viecTenMien, chuanTenMien, datTenMien } = svc;
  router.add("POST", "/api/ten-mien", "owner-only", async (ctx) => {
    const { tenMien } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const ten = chuanTenMien(tenMien);
    if (ten === null) return ctx.json(400, { loi: "Tên miền không hợp lệ — ví dụ đúng: chat.tenmien.vn" });
    if (viecTenMien.dangChay) return ctx.json(409, { loi: "Đang đặt tên miền, đợi chút." });
    datTenMien(ten);   // chạy nền: tự cài HTTPS có thể mất 1–3 phút, quá hạn chờ của đường hầm
    return ctx.json(200, {});
  });
  router.add("*", "/api/ten-mien", "owner-only", async (ctx) => {
return ctx.json(200, { ...viecTenMien, nhatKy: viecTenMien.nhatKy.slice(-4000) });
  });
}
