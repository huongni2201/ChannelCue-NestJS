import type http from "node:http";
import { BadRequestException, PayloadTooLargeException } from "@nestjs/common";
import { isRecord } from "../config.mjs";
import { realIp, viaTunnel, type Session } from "./auth.mjs";

/** Kênh Chat gắn dưới tiền tố này; các handler so khớp đường dẫn đã bỏ tiền tố. */
export const CHAT_HUB_PREFIX = "/chat-hub";
const PREFIX = /^\/chat-hub(?=[/?]|$)/;

export class RequestContext {
  readonly url: URL;
  readonly path: string;
  /** "/chat-hub" nếu request đi qua tiền tố, "" nếu qua đường công khai gốc (/webhook, /board…); dùng cho Location của redirect. */
  readonly prefix: string;
  session: Session | null = null;

  constructor(readonly req: http.IncomingMessage, readonly res: http.ServerResponse) {
    const raw = req.url || "/";
    this.prefix = PREFIX.exec(raw)?.[0] ?? "";
    this.url = new URL(raw.slice(this.prefix.length) || "/", "http://x");
    this.path = this.url.pathname;
    this.session = (req as { session?: Session }).session ?? null;   // set by GatewayMiddleware
  }

  get method(): string { return this.req.method || "GET"; }
  get realIp(): string { return realIp(this.req); }
  get viaTunnel(): boolean { return viaTunnel(this.req); }

  json(status: number, body: unknown): void {
    this.res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    this.res.end(JSON.stringify(body));
  }

  /** Body JSON phải là một object (trống = {}); hỏng hoặc sai kiểu thì trả 400 `{ loi }`. */
  async readJson(maxBytes = 5e6): Promise<Record<string, unknown>> {
    const text = (await this.readBody(maxBytes)).toString() || "{}";
    let value: unknown;
    try { value = JSON.parse(text); } catch { /* báo chung ở dưới */ }
    if (!isRecord(value)) throw new BadRequestException({ error: "Dữ liệu gửi lên không hợp lệ." });
    return value;
  }

  readBody(maxBytes = 5e6): Promise<Buffer> {
    return new Promise((ok, fail) => {
      const parts: Buffer[] = [];
      let size = 0;
      this.req.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size <= maxBytes) return void parts.push(chunk);
        parts.length = 0;
        // Đọc bỏ phần thừa để còn trả được 413 kèm lời giải thích; vượt quá xa thì cắt kết nối.
        fail(Object.assign(new PayloadTooLargeException({ error: "Dữ liệu gửi lên quá lớn." }), { message: "quá lớn" }));
        if (size > maxBytes * 2 + 1e6) this.req.destroy();
      });
      this.req.on("end", () => ok(Buffer.concat(parts)));
      this.req.on("error", fail);
    });
  }
}
