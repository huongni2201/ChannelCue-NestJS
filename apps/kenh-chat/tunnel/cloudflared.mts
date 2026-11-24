import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { ConfigStore } from "../config.mjs";

// Facebook/Zalo chỉ gửi webhook tới địa chỉ HTTPS công khai. Có tên miền riêng thì dùng nó;
// không thì tự mở đường hầm Cloudflare miễn phí nếu máy có cloudflared (bộ cài tải sẵn).
// Không có cả hai thì Telegram và Zalo cá nhân vẫn chạy — hai kênh đó không cần webhook.
export interface TunnelState { origin: string; error?: string; proc?: ChildProcess | null }

export interface QuickTunnelOptions { state: TunnelState; config: ConfigStore; dataDir: string; appDir: string; port: number }

export function createTunnelState(domain: string): TunnelState {
  return { origin: domain ? "https://" + domain : "" };
}

export function startQuickTunnel(opts: QuickTunnelOptions): void {
  const { state, config, dataDir, appDir, port } = opts;
  if (config.get().customDomain || state.proc || process.env.KHONG_DUONG_HAM === "1") return;
  const cfg = path.join(dataDir, "cloudflared.yml");
  fs.writeFileSync(cfg, "no-autoupdate: true\n");   // tách khỏi ~/.cloudflared/config.yml của tunnel khác
  const cf = process.env.CLOUDFLARED || [path.join(appDir, "..", "bin", "cloudflared"), path.join(appDir, "bin", "cloudflared")].find((f) => fs.existsSync(f)) || "cloudflared";
  const proc = spawn(cf,
    ["tunnel", "--config", cfg, "--protocol", "http2", "--url", `http://127.0.0.1:${port}`],
    { stdio: ["ignore", "ignore", "pipe"] });
  proc.stderr!.on("data", (b) => {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(b.toString());
    if (m && m[0] !== state.origin && state.proc === proc) { state.origin = m[0]; state.error = ""; console.log("Địa chỉ webhook HTTPS: " + m[0]); }
  });
  const done = () => {
    if (state.proc !== proc) return;   // đã tắt có chủ ý (chuyển sang tên miền)
    state.proc = null; state.origin = "";
    setTimeout(() => startQuickTunnel(opts), 15000);
  };
  proc.on("error", (e: NodeJS.ErrnoException) => { state.error = e.code === "ENOENT" ? "Máy chưa có cloudflared — chạy lại bộ cài, hoặc dùng tên miền riêng" : e.message; done(); });   // chưa cài cloudflared
  proc.on("exit", done);
  state.proc = proc;
}

export function stopQuickTunnel(state: TunnelState): void {
  const proc = state.proc;
  state.proc = null;
  proc?.kill();
}
