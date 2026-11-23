import { extractImages } from "../lib/web-content.mjs";
import type { Channel } from "./channel.mjs";

export class WebChat implements Channel {
  readonly id = "web";

  constructor({ replyEngine, inbox, reportError }) {
    Object.assign(this, { replyEngine, inbox, reportError });
    this.hop = new Map();   // ma khách → [{ id, chu, anh, luc }]
    this.so = Date.now();
    this.status = "sẵn sàng";
  }

  async send(ma, chuDu) {
    const { chu, anh } = extractImages(chuDu);
    const ds = this.hop.get(ma) || [];
    ds.push({ id: ++this.so, chu, anh, luc: Date.now() });
    this.hop.set(ma, ds.slice(-50));
  }

  pollMessages(ma, sau) {
    const han = Date.now() - 2 * 3600e3;
    for (const [k, ds] of this.hop) if (!ds.length || ds[ds.length - 1].luc < han) this.hop.delete(k);
    return (this.hop.get(ma) || []).filter((t) => t.id > sau);
  }

  async receive(ma, chu, ten) {
    const ra = await this.replyEngine.reply("web", ma, chu, {
      maTin: `web:${ma}:${Date.now()}`, tenCuoc: ten || `Khách web ${ma.slice(0, 4)}`, loai: "rieng" });
    if (ra) await this.send(ma, ra);
  }
}
