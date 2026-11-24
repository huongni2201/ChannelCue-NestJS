import { Controller, Inject, Post } from "@nestjs/common";
import type { AppServices } from "../../bootstrap.mjs";
import { Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@Controller()
export class ChannelsController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/zalo/qr")
  @Access("owner-only")
  @RawHandler()
  async postApiZaloQr(ctx: RequestContext) {
    const { zaloAccounts, zaloPersonal } = this.svc;

    const { url } = ctx;
    await (zaloAccounts[url.searchParams.get("account")] || zaloPersonal).scanQr(); return ctx.json(200, {});
  }

  @Post("api/zalo/disconnect")
  @Access("owner-only")
  @RawHandler()
  async postApiZaloDisconnect(ctx: RequestContext) {
    const { zaloAccounts, zaloPersonal } = this.svc;

    const { url } = ctx;
    (zaloAccounts[url.searchParams.get("account")] || zaloPersonal).stop(); return ctx.json(200, {});
  }
}
