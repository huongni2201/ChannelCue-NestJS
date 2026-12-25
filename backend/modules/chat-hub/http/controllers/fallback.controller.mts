import { All } from "@nestjs/common";
import { ChatHubController, RawHandler } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

function notFound(ctx: RequestContext) {
  const { res, path } = ctx;
  if (!path.startsWith("/api/")) { res.writeHead(404); return res.end(); }
  return ctx.json(404, { error: "Không có đường dẫn này." });
}

/** Registered last: whatever no other controller took under /chat-hub. */
@ChatHubController()
export class FallbackController {
  @All(["", "{*path}"])
  @RawHandler()
  notFound(ctx: RequestContext) { return notFound(ctx); }
}

/**
 * Đường công khai ở gốc (webhook, widget, tệp xác minh Zalo) là của Kênh Chat: route không có thật
 * trả 404 trống như trước, không rơi xuống trang SPA của dashboard.
 */
@ChatHubController("")
export class PublicFallbackController {
  @All(["web-widget.js", "zalo_verifier:name", "webhook/{*path}"])
  @RawHandler()
  notFound(ctx: RequestContext) { return notFound(ctx); }
}
