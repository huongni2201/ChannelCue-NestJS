import { http } from "../lib/http.mjs";
import { execFile, type ExecFileException } from "node:child_process";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import type { ConfigStore } from "../config.mjs";
import { startQuickTunnel, stopQuickTunnel, type TunnelState } from "./cloudflared.mjs";

/** "" = bỏ tên miền; chuỗi hợp lệ; null = sai định dạng. */
export function normalizeDomain(input: unknown): string | null {
  const t = String(input ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "");
  if (!t) return "";
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(t) && t.length <= 253 ? t : null;
}

function runCommand(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; output: string }> {
  return new Promise((ok) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1e6, env: { ...process.env, DEBIAN_FRONTEND: "noninteractive" } },
      (err: ExecFileException | null, out, errOut) => ok({ code: err ? ((err.code as number | undefined) ?? 1) : 0, output: String(out) + String(errOut) }));
  });
}

async function publicIp(): Promise<string> {
  try { return String((await http.get("https://ifconfig.me/ip", { timeout: 6000, responseType: "text" })).data).trim(); } catch { return ""; }
}

function manualInstructions(domain: string, port: number): string {
  return `Thêm vào web server đang chạy trên máy này một site cho ${domain}, chuyển tiếp về http://127.0.0.1:${port}\n` +
    `và gửi kèm header X-Real-IP. Ví dụ nginx:\n` +
    `  server {\n    server_name ${domain};\n    location / {\n      proxy_pass http://127.0.0.1:${port};\n` +
    `      proxy_set_header Host $host;\n      proxy_set_header X-Real-IP $remote_addr;\n    }\n  }\n` +
    `Bật HTTPS cho site đó (certbot --nginx -d ${domain}) rồi bấm "Kiểm tra & dùng" lại.\n` +
    `Máy tính ở nhà/văn phòng (không có IP công khai): dùng Cloudflare Tunnel có tên của bạn trỏ ${domain} → http://localhost:${port}.`;
}

export interface CustomDomainDeps {
  config: Pick<ConfigStore, "get" | "patch">;
  state: TunnelState;
  appDir: string;
  dataDir: string;
  port: number;
  /** Chỗ đang nghe (127.0.0.1 hoặc 0.0.0.0) và chỗ cần nghe theo cấu hình hiện tại. */
  currentHost: string;
  wantedHost: () => string;
}

/** Ô "Dùng tên miền riêng" trên trang quản trị. `job` được trả thẳng cho giao diện. */
export class CustomDomainSetup {
  /** Trang quản trị gọi https://<tên miền>/.well-known/kenh-chat; đúng mã này thì tên miền đã trỏ tới chính bot này. */
  readonly verificationCode = crypto.randomBytes(16).toString("hex");
  readonly job: { running: boolean; domain: string; ok: boolean | null; message: string; log: string } = { running: false, domain: "", ok: null, message: "", log: "" };
  private readonly installScript: string;

  constructor(private readonly deps: CustomDomainDeps) {
    this.installScript = path.join(deps.appDir, "dat-ten-mien.sh");
  }

  /** Tự cài HTTPS (Caddy / nginx + certbot) chỉ khi là VPS Linux chạy bằng root, như bộ cài VPS. */
  canAutoInstall = () => process.platform === "linux" && process.getuid?.() === 0 && fs.existsSync(this.installScript);

  private async reachable(domain: string): Promise<boolean> {
    try {
      const r = await http.get(`https://${domain}/.well-known/kenh-chat`, { timeout: 8000, maxRedirects: 0, responseType: "text" });
      return r.status < 300 && String(r.data).trim() === this.verificationCode;
    } catch { return false; }
  }

  private apply(domain: string): void {
    const { config, state, dataDir, appDir, port, currentHost, wantedHost } = this.deps;
    config.patch({ customDomain: domain });
    if (domain) { state.origin = "https://" + domain; stopQuickTunnel(state); }
    else { state.origin = ""; startQuickTunnel({ state, config: config as ConfigStore, dataDir, appDir, port }); }
    // Có/bỏ tên miền thì đổi chỗ nghe (127.0.0.1 ↔ 0.0.0.0): dưới systemd thoát để nó chạy lại
    // với chỗ nghe mới. Trả lời trang quản trị xong mới thoát.
    if (!process.env.HOST && wantedHost() !== currentHost && process.env.INVOCATION_ID) setTimeout(() => process.exit(0), 3000);
  }

  async run(domain: string): Promise<void> {
    const { port } = this.deps;
    Object.assign(this.job, { running: true, domain: domain, ok: null, message: "", log: "" });
    const log = (s: string) => { this.job.log += s.endsWith("\n") ? s : s + "\n"; };
    const finish = (ok: boolean, message: string) => { Object.assign(this.job, { running: false, ok, message: message }); if (!ok) console.error("[ten-mien] " + message.split("\n")[0]); };
    try {
      if (!domain) {
        this.apply("");
        return finish(true, "Đã bỏ tên miền — quay lại đường hầm Cloudflare, địa chỉ webhook mới hiện sau vài giây.");
      }
      log(`• Kiểm https://${domain}…`);
      let ok = await this.reachable(domain);
      if (!ok && this.canAutoInstall()) {
        const [ip, records] = await Promise.all([publicIp(), dns.resolve4(domain).catch(() => [] as string[])]);
        if (!records.length || (ip && !records.includes(ip))) {
          return finish(false, `${domain} đang trỏ về: ${records.join(", ") || "(chưa có bản ghi)"}${ip ? ` — máy này là ${ip}` : ""}.\n` +
            `Vào nơi quản lý tên miền, thêm bản ghi A: ${domain.split(".")[0]} → ${ip || "IP của VPS"} (dùng Cloudflare thì tắt đám mây cam),\n` +
            `chờ vài phút rồi bấm "Kiểm tra & dùng" lại.`);
        }
        log("• Tên miền trỏ đúng máy này. Đặt HTTPS (Caddy hoặc nginx + certbot)…");
        const r = await runCommand("bash", [this.installScript, domain, String(port)], 4 * 60e3);
        log(r.output);
        const proxy = /PROXY=(\w+)\s*$/.exec(r.output)?.[1] || "tay";
        if (r.code !== 0 || proxy === "tay") {
          return finish(false, `Chưa tự đặt được HTTPS cho ${domain} (xem nhật ký bên dưới).\n\n` + manualInstructions(domain, port));
        }
        log("• Chờ chứng chỉ HTTPS…");
        for (let i = 0; i < 20 && !(ok = await this.reachable(domain)); i++) await new Promise((r2) => setTimeout(r2, 3000));
        if (!ok) {
          return finish(false, `Đã đặt ${proxy} cho ${domain} nhưng https://${domain} chưa trả lời. Kiểm tường lửa của nhà cung cấp VPS\n` +
            `đã mở cổng 80 và 443 chưa, rồi bấm "Kiểm tra & dùng" lại (xem log: journalctl -u ${proxy} -n 50).`);
        }
      }
      if (!ok) return finish(false, `https://${domain}/.well-known/kenh-chat chưa tới được bot này.\n\n` + manualInstructions(domain, port));
      this.apply(domain);
      finish(true, `Đã dùng https://${domain}. Dán lại địa chỉ webhook mới vào Zalo OA / Facebook (xác thực domain lại với tên miền này).`);
    } catch (e) {
      finish(false, String((e as Error)?.message || e));
    }
  }
}
