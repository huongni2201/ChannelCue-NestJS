import { Inject, Post } from "@nestjs/common";
import { schedulePosts } from "../../domain/post-scheduler.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

const clip = (value, max = 300) => String(value || "").trim().slice(0, max);

@ChatHubController()
export class PostChannelsController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/post-channels")
  @Access("public")
  @RawHandler()
  async postApiKenhDang(ctx: RequestContext) {
    const { config, patchConfig, browserPool, postChannels } = this.svc;
    const listPostChannels = () => postChannels.list();
    const m = JSON.parse((await ctx.readBody(2e4)).toString() || "{}");
    const posting = postChannels.posting();
    if (m.lichTuDong) {   // chế độ AI tự lên lịch: bật/tắt, số ngày, bài/ngày, giờ, kênh, tự duyệt
      const l = m.lichTuDong;
      patchConfig({ lichTuDong: { bat: !!l.bat, tuDuyet: !!l.tuDuyet, soNgay: +l.soNgay || 7, moiNgay: +l.moiNgay || 1, gio: clip(l.gio, 5) || "19:00", chuDe: clip(l.chuDe, 500), model: clip(l.model, 100), kenh: Array.isArray(l.kenh) ? l.kenh.map(String) : [] } });
      if (!l.chayNgay) return ctx.json(200, { kenhDang: listPostChannels() });
      try { return ctx.json(200, { kenhDang: listPostChannels(), so: await schedulePosts.lapNgay() }); } catch (e) { return ctx.json(400, { loi: e.message }); }
    }
    if (m.sheetSync) {   // n8n: địa chỉ webhook nhận thay đổi + tiền tố link media trên R2 (link phải https, kết thúc "/")
      const webhook = clip(m.sheetSync.webhook, 300), mediaBase = clip(m.sheetSync.mediaBase, 300);
      if ((webhook && !/^https?:\/\//.test(webhook)) || (mediaBase && !/^https:\/\//.test(mediaBase))) return ctx.json(400, { loi: "Webhook cần http(s)://, link media cần https://." });
      patchConfig({ dangBai: { ...posting, sheetSync: { ...posting.sheetSync, webhook, mediaBase: mediaBase && mediaBase.replace(/\/*$/, "/") } } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.prompt !== undefined && m.ma) {   // system prompt AI riêng cho kênh — không phải bí mật nên trả ra được
      patchConfig({ dangBai: { ...posting, prompt: { ...(config.get().dangBai?.prompt || {}), [String(m.ma)]: String(m.prompt).slice(0, 4000) } } });
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.xoa) {
      const patch = postChannels.remove(String(m.xoa));
      if (patch) patchConfig(patch);
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    if (m.dangNhap) {   // mở lại cửa sổ đăng nhập cho kênh trình duyệt
      const browserChannel = posting.trinhDuyet.find((x) => "td:" + x.id === m.dangNhap);
      if (!browserChannel) return ctx.json(404, { loi: "Không thấy kênh." });
      try { await browserPool.openLogin(browserChannel.id, browserChannel.loai); } catch (e) { return ctx.json(400, { loi: "Không mở được Chrome: " + e.message.split("\n")[0] }); }
      return ctx.json(200, { kenhDang: listPostChannels() });
    }
    const connect = postChannels.connectorFor(m.loai);
    if (!connect) return ctx.json(400, { loi: "Loại kênh không hỗ trợ." });
    const error = await connect(m, posting);
    if (error) return ctx.json(400, { loi: error });
    return ctx.json(200, { kenhDang: listPostChannels() });
  }
}
