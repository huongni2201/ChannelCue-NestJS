import { Get, Inject } from "@nestjs/common";
import { buildPostSheetScript } from "../../lib/post-sheet-script.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController()
export class PostSheetController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  /** Mã chứa khoá nên chỉ trả cho máy này; đường hầm đã bị GatewayMiddleware chặn. */
  @Get("api/post-sheet/script")
  @Access("public")
  @RawHandler()
  getApiPostSheetScript(ctx: RequestContext) {
    const { config, tunnel } = this.svc;
    if (!tunnel.origin) return ctx.json(400, { error: "Chưa có địa chỉ HTTPS công khai — chờ vài giây sau khi Kênh Chat khởi động rồi bấm lại." });
    return ctx.json(200, {
      script: buildPostSheetScript(tunnel.origin, config.get().postSheetSecret),
      temporary: !process.env.BACKEND_URL?.trim().startsWith("https://"), // địa chỉ tạm đổi sau mỗi lần khởi động
    });
  }
}
