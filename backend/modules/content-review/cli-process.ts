// Chạy CLI AI đã đăng nhập sẵn trên máy: thư mục tạm trống, hết giờ, dừng được, không mang biến môi trường dẫn tới đường tính phí.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { killTree } from "../../infrastructure/kill-tree.js";

export type CliName = "codex" | "claude";
export interface CliResult { code: number | null; stdout: string; stderr: string }
export interface CliOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  input?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Gặp dòng stdout này thì dừng tiến trình ngay. */
  forbid?: (line: string) => boolean;
}
export type CliRun = (name: CliName, args: string[], options: CliOptions) => Promise<CliResult>;

const EXIT_GRACE_MS = 2_000;
const PAID_ENV = /^(OPENAI_|ANTHROPIC_|CLAUDE_CODE_USE_|CODEX_API_KEY$)/i;
const running = new Set<ChildProcess>();

export const cleanEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([key]) => !PAID_ENV.test(key)));

/** Thông báo lỗi có thể chép từ CLI: bỏ email tài khoản trước khi hiện hoặc lưu. */
export const hideEmail = (text: string) => text.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]");

/** App tắt: dừng mọi CLI đang chạy. */
export function stopReviewCli(): void {
  for (const child of running) killTree(child);
}

export async function inEmptyDir<T>(job: (dir: string) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-panel-"));
  try { return await job(dir); }
  finally {
    // Windows có thể còn giữ thư mục một lúc: không được làm mất kết quả đã tốn lượt.
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* hệ điều hành dọn sau */ }
  }
}

export function spawnCli(command: string, args: string[], { cwd, env, input, timeoutMs, signal, forbid }: CliOptions): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const stopped = () => new Error("đã dừng");
    if (signal?.aborted) { reject(stopped()); return; }
    const child = spawn(command, args, { cwd, env, windowsHide: true });
    running.add(child);
    let stdout = "", stderr = "", partial = "", settled = false;
    let exitTimer: NodeJS.Timeout | undefined;
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      running.delete(child);
      signal?.removeEventListener("abort", abort);
      clearTimeout(timer);
      clearTimeout(exitTimer);
      child.stdout.destroy();
      child.stderr.destroy();
      finish();
    };
    const abort = () => { killTree(child); settle(() => reject(stopped())); };
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => { killTree(child); settle(() => reject(new Error("chạy quá giờ"))); }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      if (!forbid) return;
      const lines = (partial + chunk).split("\n");
      partial = lines.pop()!;
      if (lines.some(forbid)) { killTree(child); settle(() => resolve({ code: null, stdout, stderr })); }
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    child.stdin.on("error", () => {}); // CLI thoát sớm: lỗi thật lấy từ stdout/stderr
    child.on("error", (e) => settle(() => reject(e)));
    // Tiến trình cháu giữ ống mở thì "close" không tới: chờ thêm một lúc sau "exit".
    child.on("exit", (code) => { exitTimer = setTimeout(() => settle(() => resolve({ code, stdout, stderr })), EXIT_GRACE_MS); });
    child.on("close", (code) => settle(() => resolve({ code, stdout, stderr })));
    child.stdin.end(input ?? "");
  });
}

/** Lệnh và đối số đầu để chạy CLI không qua shell (shell trên Windows làm hỏng dấu nháy của đối số). */
function findCli(name: CliName, env = process.env): [string, ...string[]] {
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const exe = path.join(dir, process.platform === "win32" ? `${name}.exe` : name);
    if (fs.existsSync(exe)) return [exe];
    if (process.platform !== "win32" || !fs.existsSync(path.join(dir, `${name}.cmd`))) continue;
    // Bản cài qua npm trên Windows chỉ có file .cmd: chạy thẳng chương trình bên trong gói.
    // shortcut: chỉ biết hai đường dẫn gói hiện tại, thêm khi gói đổi chỗ.
    const inside = path.join(dir, "node_modules", ...(name === "codex" ? ["@openai", "codex", "bin", "codex.js"] : ["@anthropic-ai", "claude-code", "bin", "claude.exe"]));
    if (fs.existsSync(inside)) return inside.endsWith(".js") ? [process.execPath, inside] : [inside];
  }
  throw new Error(`chưa cài ${name === "codex" ? "Codex CLI" : "Claude Code CLI"}`);
}

export const runCli: CliRun = async (name, args, options) => {
  const [command, ...first] = findCli(name);
  return spawnCli(command, [...first, ...args], options);
};
