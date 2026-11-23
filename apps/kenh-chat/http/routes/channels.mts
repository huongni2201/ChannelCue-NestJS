import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerChannelsRoutes(router: Router, svc: AppServices) {
  const { ZALO, zalo } = svc;
  router.add("POST", "/api/zalo/qr", "owner-only", async (ctx) => {
    const { url } = ctx;
await (ZALO[url.searchParams.get("tk")] || zalo).scanQr(); return ctx.json(200, {});
  });
  router.add("POST", "/api/zalo/ngat", "owner-only", async (ctx) => {
    const { url } = ctx;
(ZALO[url.searchParams.get("tk")] || zalo).stop(); return ctx.json(200, {});
  });
}
