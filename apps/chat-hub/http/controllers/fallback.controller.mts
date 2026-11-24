import { All, Controller } from "@nestjs/common";
import { staffMayAccess } from "../auth.mjs";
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
    if (!ctx.session) return ctx.json(401, { loi: "Chưa đăng nhập." });
    if (ctx.session.vai === "nv" && !staffMayAccess(path)) return ctx.json(403, { loi: "Tài khoản nhân viên chỉ dùng Hộp thư." });
    return ctx.json(404, { loi: "Không có đường dẫn này." });
  }
}
