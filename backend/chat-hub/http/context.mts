import type http from "node:http";
import { realIp, viaTunnel, type Session } from "./auth.mjs";

export class RequestContext {
  readonly url: URL;
  readonly path: string;
  session: Session | null = null;

  constructor(readonly req: http.IncomingMessage, readonly res: http.ServerResponse) {
    this.url = new URL(req.url || "/", "http://x");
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

  readBody(maxBytes = 5e6): Promise<Buffer> {
    return new Promise((ok, fail) => {
      const parts: Buffer[] = [];
      let size = 0;
      this.req.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) { fail(new Error("quá lớn")); this.req.destroy(); } else parts.push(chunk);
      });
      this.req.on("end", () => ok(Buffer.concat(parts)));
      this.req.on("error", fail);
    });
  }
}
