import { All, Controller } from "@nestjs/common";
import { RawHandler } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

/** Registered last: whatever no other controller took. */
@Controller()
export class FallbackController {
  @All("{*path}")
  @RawHandler()
  notFound(ctx: RequestContext) {
    const { res, path } = ctx;
    if (!path.startsWith("/api/")) { res.writeHead(404); return res.end(); }
    return ctx.json(404, { loi: "Không có đường dẫn này." });
  }
}
