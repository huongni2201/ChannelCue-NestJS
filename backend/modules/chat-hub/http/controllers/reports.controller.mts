import { Get, Inject } from "@nestjs/common";
import { botReport, type MsgRow } from "../../domain/bot-report.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController()
export class ReportsController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Get("api/reports/bot")
  @Access("public")
  @RawHandler()
  async getApiReportsBot(ctx: RequestContext) {
    const { db } = this.svc;
    const { url } = ctx;
    const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days")) || 7));
    const since = Date.now() - days * 86400e3;
    const rows = (await db.all(
      "SELECT conversation_key, role, sent_at FROM messages WHERE sent_at >= $1 AND conversation_key NOT LIKE 'sandbox:%' ORDER BY conversation_key, sent_at",
      [since],
    )) as MsgRow[];
    return ctx.json(200, botReport(rows));
  }
}
