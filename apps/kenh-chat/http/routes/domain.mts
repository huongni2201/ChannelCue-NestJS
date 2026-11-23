import { normalizeDomain } from "../../tunnel/custom-domain.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerDomainRoutes(router: Router, svc: Pick<AppServices, "domainSetup">) {
  const { domainSetup } = svc;
  router.add("POST", "/api/ten-mien", "owner-only", async (ctx) => {
    const { tenMien } = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const name = normalizeDomain(tenMien);
    if (name === null) return ctx.json(400, { loi: "Tên miền không hợp lệ — ví dụ đúng: chat.tenmien.vn" });
    if (domainSetup.job.dangChay) return ctx.json(409, { loi: "Đang đặt tên miền, đợi chút." });
    domainSetup.run(name);   // chạy nền: tự cài HTTPS có thể mất 1–3 phút, quá hạn chờ của đường hầm
    return ctx.json(200, {});
  });
  router.add("*", "/api/ten-mien", "owner-only", (ctx) => {
    return ctx.json(200, { ...domainSetup.job, nhatKy: domainSetup.job.nhatKy.slice(-4000) });
  });
}
