import crypto from "node:crypto";

// Tin do chính chương trình gửi đi (bot hoặc hộp thư) — để phân biệt với tin nhân viên
// gõ trên điện thoại, vì Zalo/Messenger đều báo lại cả hai là "tin của mình".
export class SentTracker {
  private readonly sent = new Map<string, number>();

  private key(threadId: string, text: string): string {
    return threadId + "|" + crypto.createHash("sha1").update(String(text).trim()).digest("hex");
  }

  add(threadId: string, text: string): void {
    this.sent.set(this.key(threadId, text), Date.now());
    this.prune();
  }

  /** true (và quên tin đó) nếu tin này do chính ta gửi gần đây. */
  consumeIfOwn(threadId: string, text: string): boolean {
    return this.sent.delete(this.key(threadId, text));
  }

  private prune(): void {
    const cutoff = Date.now() - 5 * 60e3;
    for (const [key, at] of this.sent) if (at < cutoff) this.sent.delete(key);
  }
}
