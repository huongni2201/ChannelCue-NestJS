import { All, Inject } from "@nestjs/common";
import { publicConfig } from "../../config.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController()
export class StatusController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @All("api/status")
  @Access("public")
  @RawHandler()
  async anyApiStatus(ctx: RequestContext) {
    const { PORT, config, journal, knowledgeBase, inbox, replyEngine, ZALO_ACCOUNT_IDS, zaloAccounts, zaloPersonal, zaloOA, facebookPage, telegram, staffUrls, listPostChannels, tunnel, domainSetup } = this.svc;

    const cfg = config.get();
    const channels = { zalo: zaloPersonal.status, zalo2: zaloAccounts.zalo2.status, zalo3: zaloAccounts.zalo3.status, zaloOA: zaloOA.status, facebook: facebookPage.status, telegram: telegram.status };
    return ctx.json(200, {
      config: publicConfig(cfg),
      channels,
      kenhDang: listPostChannels(),
      oaError: zaloOA.error || "", apiError: replyEngine.apiError || "",
      qr: zaloPersonal.qr, qrByAccount: Object.fromEntries(ZALO_ACCOUNT_IDS.map((k) => [k, zaloAccounts[k].qr])), documents: await knowledgeBase.list(), unreadTotal: await inbox.totalUnread(),
      webhook: { origin: tunnel.origin, error: tunnel.error || "", facebook: "/webhook/facebook", zaloOA: "/webhook/zalo-oa", woocommerce: "/webhook/woocommerce" },
     
      staffUrls: staffUrls(),
    });
  }

  @All("api/journal")
  @Access("public")
  @RawHandler()
  async anyApiJournal(ctx: RequestContext) {
    const { PORT, config, journal, knowledgeBase, inbox, replyEngine, ZALO_ACCOUNT_IDS, zaloAccounts, zaloPersonal, zaloOA, facebookPage, telegram, staffUrls, listPostChannels, tunnel, domainSetup } = this.svc;

  return ctx.json(200, await journal.recent(100));
  }

  @All("api/stats")
  @Access("public")
  @RawHandler()
  async anyApiStats(ctx: RequestContext) {
    const { PORT, config, journal, knowledgeBase, inbox, replyEngine, ZALO_ACCOUNT_IDS, zaloAccounts, zaloPersonal, zaloOA, facebookPage, telegram, staffUrls, listPostChannels, tunnel, domainSetup } = this.svc;

    const { url } = ctx;
  return ctx.json(200, await inbox.getStats(Math.min(90, Math.max(1, Number(url.searchParams.get("days")) || 7))));
  }
}
