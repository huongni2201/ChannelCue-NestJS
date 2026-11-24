import { publicConfig } from "../../config.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerStatusRoutes(router: Router, svc: Pick<AppServices, "PORT" | "config" | "journal" | "knowledgeBase" | "inbox" | "replyEngine" | "ZALO_ACCOUNT_IDS" | "zaloAccounts" | "zaloPersonal" | "zaloOA" | "facebookPage" | "telegram" | "staffUrls" | "listPostChannels" | "tunnel" | "domainSetup">) {
  const { PORT, config, journal, knowledgeBase, inbox, replyEngine, ZALO_ACCOUNT_IDS, zaloAccounts, zaloPersonal, zaloOA, facebookPage, telegram, staffUrls, listPostChannels, tunnel, domainSetup } = svc;
  router.add("*", "/api/status", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
    const cfg = config.get();
    const channels = { zalo: zaloPersonal.status, zalo2: zaloAccounts.zalo2.status, zalo3: zaloAccounts.zalo3.status, zaloOA: zaloOA.status, facebook: facebookPage.status, telegram: telegram.status };
    if (staffId) {
      return ctx.json(200, { viewer: session, unreadTotal: await inbox.totalUnread(staffId), staff: (cfg.staff || []).map(({ id, name }) => ({ id, name })), tags: cfg.tags, templates: cfg.templates, channels });
    }
    return ctx.json(200, {
      config: publicConfig(cfg),
      channels,
      kenhDang: listPostChannels(),
      oaError: zaloOA.error || "", apiError: replyEngine.apiError || "",
      qr: zaloPersonal.qr, qrByAccount: Object.fromEntries(ZALO_ACCOUNT_IDS.map((k) => [k, zaloAccounts[k].qr])), documents: await knowledgeBase.list(), unreadTotal: await inbox.totalUnread(),
      webhook: { origin: tunnel.origin, error: tunnel.error || "", facebook: "/webhook/facebook", zaloOA: "/webhook/zalo-oa", woocommerce: "/webhook/woocommerce" },
      customDomain: { running: domainSetup.job.running, name: cfg.customDomain || "", canAutoInstall: domainSetup.canAutoInstall(), port: PORT },
      viewer: session, staffUrls: staffUrls(),
    });
  });
  router.add("*", "/api/journal", "owner-only", async (ctx) => {
  return ctx.json(200, await journal.recent(100));
  });
  router.add("*", "/api/stats", "owner-only", async (ctx) => {
    const { url } = ctx;
  return ctx.json(200, await inbox.getStats(Math.min(90, Math.max(1, Number(url.searchParams.get("days")) || 7))));
  });
}
