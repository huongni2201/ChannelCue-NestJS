import { Inject, Post } from "@nestjs/common";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController()
export class ChannelsController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/zalo/qr")
  @Access("public")
  @RawHandler()
  async postApiZaloQr(ctx: RequestContext) {
    const { zaloAccounts, zaloPersonal } = this.svc;

    const { url } = ctx;
    await (zaloAccounts[url.searchParams.get("account") ?? ""] || zaloPersonal).scanQr(); return ctx.json(200, {});
  }

  @Post("api/zalo/disconnect")
  @Access("public")
  @RawHandler()
  async postApiZaloDisconnect(ctx: RequestContext) {
    const { zaloAccounts, zaloPersonal } = this.svc;

    const { url } = ctx;
    (zaloAccounts[url.searchParams.get("account") ?? ""] || zaloPersonal).disconnect(); return ctx.json(200, {});
  }
}
