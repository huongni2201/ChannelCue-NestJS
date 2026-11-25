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

  /** Kênh như Telegram chạy vòng lặp vô hạn trong start(), nên không chờ: chỉ khởi chạy và ghi lỗi nếu có. */
  startAll(): void {
    for (const channel of this.channels.values()) {
      Promise.resolve().then(() => channel.start?.()).catch((e) => console.error("[" + channel.id + "] " + (e?.message || e)));
    }
  }
}
