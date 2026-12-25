import { asError } from "../../../../infrastructure/errors.js";
import { Inject, Post } from "@nestjs/common";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";
import { isRecord } from "../../config.mjs";

const clip = (value: unknown, max = 300) => String(value || "").trim().slice(0, max);

@ChatHubController()
export class PostChannelsController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/post-channels")
  @Access("public")
  @RawHandler()
  async updatePublishingChannel(ctx: RequestContext) {
    const { config, patchConfig, browserPool, postChannels } = this.svc;
    const listPostChannels = () => postChannels.list();
    const m = await ctx.readJson(2e4);
    const posting = postChannels.posting();
    if (isRecord(m.autoSchedule)) {   // chế độ AI tự lên lịch: bật/tắt, số ngày, bài/ngày, giờ, kênh, tự duyệt
      const l = m.autoSchedule;
      patchConfig({ autoSchedule: { enabled: !!l.enabled, autoApprove: !!l.autoApprove, days: Number(l.days) || 7, perDay: Number(l.perDay) || 1, hours: clip(l.hours, 5) || "19:00", topic: clip(l.topic, 500), model: clip(l.model, 100), channel: Array.isArray(l.channel) ? l.channel.map(String) : [] } });
      if (!l.runNow) return ctx.json(200, { publishingChannels: listPostChannels() });
      try { return ctx.json(200, { publishingChannels: listPostChannels(), count: await this.svc.postScheduler.dailyRepeat() }); } catch (caught) { const e = asError(caught); return ctx.json(400, { error: e.message }); }
    }
    if (m.prompt !== undefined && m.code) {   // system prompt AI riêng cho kênh — không phải bí mật nên trả ra được
      patchConfig({ publishing: { ...posting, prompt: { ...(config.get().publishing?.prompt || {}), [String(m.code)]: String(m.prompt).slice(0, 4000) } } });
      return ctx.json(200, { publishingChannels: listPostChannels() });
    }
    if (m.deleted) {
      const patch = postChannels.remove(String(m.deleted));
      if (patch) patchConfig(patch);
      return ctx.json(200, { publishingChannels: listPostChannels() });
    }
    if (m.loggedIn) {   // mở lại cửa sổ đăng nhập cho kênh trình duyệt
      const browserChannel = posting.browser.find((x) => "td:" + x.id === m.loggedIn);
      if (!browserChannel) return ctx.json(404, { error: "Không thấy kênh." });
      try { await browserPool.openLogin(browserChannel.id, browserChannel.kind); } catch (caught) { const e = asError(caught); return ctx.json(400, { error: "Không mở được Chrome: " + e.message.split("\n")[0] }); }
      return ctx.json(200, { publishingChannels: listPostChannels() });
    }
    const connect = postChannels.connectorFor(String(m.kind || ""));
    if (!connect) return ctx.json(400, { error: "Loại kênh không hỗ trợ." });
    const error = await connect(m);
    if (error) return ctx.json(400, { error: error });
    return ctx.json(200, { publishingChannels: listPostChannels() });
  }
}
