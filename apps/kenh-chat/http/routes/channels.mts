import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerChannelsRoutes(router: Router, svc: Pick<AppServices, "zaloAccounts" | "zaloPersonal">) {
  const { zaloAccounts, zaloPersonal } = svc;
  router.add("POST", "/api/zalo/qr", "owner-only", async (ctx) => {
    const { url } = ctx;
    await (zaloAccounts[url.searchParams.get("account")] || zaloPersonal).scanQr(); return ctx.json(200, {});
  });
  router.add("POST", "/api/zalo/disconnect", "owner-only", async (ctx) => {
    const { url } = ctx;
    (zaloAccounts[url.searchParams.get("account")] || zaloPersonal).stop(); return ctx.json(200, {});
  });
}
