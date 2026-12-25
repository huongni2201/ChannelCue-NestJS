import { asError } from "../../../infrastructure/errors.js";
import type { Channel } from "./channel.mjs";

export class ChannelRegistry {
  private readonly channels = new Map<string, Channel>();

  register<T extends Channel>(channel: T): T {
    if (this.channels.has(channel.id)) throw new Error("kênh " + channel.id + " đã đăng ký");
    this.channels.set(channel.id, channel);
    return channel;
  }

  get(id: string): Channel | undefined { return this.channels.get(id); }

  require(id: string): Channel {
    const channel = this.channels.get(id);
    if (!channel) throw new Error("kênh " + id + " không gửi được");
    return channel;
  }

  all(): Channel[] { return [...this.channels.values()]; }

  /**
   * `replyEngine.sendVia`: tin gửi ngoài lượt trả lời khách (báo chủ/nhân viên, câu trả lời theo vé).
   * Tin không phải người gõ mà bị từ chối thì ghi lỗi kênh, vì nơi gọi thường nuốt lỗi.
   */
  sender(reportError: (channel: string, error: string) => void) {
    return async (channel: string, contactId: string, text: string, kind?: string, byStaff?: boolean) => {
      try {
        return await this.require(channel).send(contactId, text, kind, byStaff);
      } catch (caught) {
        if (!byStaff) reportError(channel, asError(caught).message);
        throw caught;
      }
    };
  }

  /** Kênh như Telegram chạy vòng lặp vô hạn trong start(), nên không chờ: chỉ khởi chạy và ghi lỗi nếu có. */
  startAll(): void {
    for (const channel of this.channels.values()) {
      Promise.resolve().then(() => channel.start?.()).catch((e) => console.error("[" + channel.id + "] " + (e?.message || e)));
    }
  }
}
