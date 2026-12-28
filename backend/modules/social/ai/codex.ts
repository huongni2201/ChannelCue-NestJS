// Chạy Codex CLI (`codex exec`) làm nhà cung cấp AI, thay cho tự động hoá ChatGPT web.
// Codex là agent, còn prompt có nội dung của người lạ: đổi cờ khoá quyền phải sửa test và spec
// (docs/superpowers/specs/2026-12-28-codex-cli-provider-design.md).
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { killTree } from "../../../infrastructure/kill-tree.js";
import { createLogger, errorMeta } from "../../../infrastructure/logger.js";
import { checkImages } from "./agy.js";
import { jobQueue } from "./job-queue.js";
import { RateLimitError } from "./webchat/types.js";

const TEXT_TIMEOUT_MS = 180_000;
const IMAGE_TIMEOUT_MS = 300_000;
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCKED = ["--sandbox", "read-only", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
  ...["shell_tool", "unified_exec", "plugins", "apps", "multi_agent", "browser_use", "computer_use", "in_app_browser"].flatMap((f) => ["--disable", f])];
const codexLog = createLogger("codex");

/** Chạy codex với `input` qua stdin, trả stdout. Test thay bằng bản giả. */
type CodexRun = (args: string[], input: string, cwd: string, timeoutMs: number) => Promise<string>;
interface CodexOptions { files?: string[]; timeoutMs?: number; background?: boolean; run?: CodexRun; imageRoot?: string }

/** Đường dẫn chương trình codex, "" khi chưa cài. Bản npm chỉ có shim `.cmd` trên PATH nên tìm thẳng tệp exe. */
export function codexPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CODEX_PATH !== undefined) return fs.existsSync(env.CODEX_PATH) ? env.CODEX_PATH : "";
  const name = process.platform === "win32" ? "codex.exe" : "codex";
  const files = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean).map((d) => path.join(d, name));
  if (process.platform === "win32" && env.APPDATA) {
    const triple = process.arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
    files.push(path.join(env.APPDATA, "npm", "node_modules", "@openai", "codex", "node_modules", "@openai", `codex-win32-${process.arch}`, "vendor", triple, "bin", name));
  }
  return files.find((file) => fs.existsSync(file)) ?? "";
}

const running = new Set<ChildProcess>();

/** App tắt: dừng mọi codex đang chạy. */
export function stopCodex(): void {
  for (const child of running) killTree(child);
}

function codexError(message: string): Error {
  if (/usage limit|quota|rate.?limit|\b429\b/i.test(message)) return new RateLimitError(`Codex hết hạn mức: ${message}`);
  if (/log ?in|sign ?in|unauthorized|\b401\b/i.test(message)) return new Error("Codex chưa đăng nhập, chạy: codex login");
  return new Error(`Codex lỗi: ${message}`);
}

const runInstalled: CodexRun = (args, input, cwd, timeoutMs) => new Promise((resolve, reject) => {
  const exe = codexPath();
  if (!exe) { reject(new Error("chưa cài Codex CLI")); return; }
  const child = spawn(exe, args, { cwd, windowsHide: true });
  running.add(child);
  let out = "", err = "";
  const timer = setTimeout(() => { killTree(child); done(() => reject(new Error("Codex chạy quá giờ"))); }, timeoutMs);
  const done = (finish: () => void) => { clearTimeout(timer); running.delete(child); finish(); };
  child.stdout.setEncoding("utf8").on("data", (d: string) => { out += d; });
  child.stderr.setEncoding("utf8").on("data", (d: string) => { err += d; });
  child.stdin.on("error", () => {}); // codex thoát sớm: lỗi thật lấy từ stdout/stderr
  child.on("error", (e) => done(() => reject(e)));
  child.on("close", (code) => done(() => (out.trim() ? resolve(out) : reject(codexError(err.trim().slice(-500) || `thoát mã ${code}`)))));
  child.stdin.end(input);
});

interface CodexEvent {
  type?: string; thread_id?: string; message?: string; error?: { message?: string };
  item?: { type?: string; text?: string }; usage?: { input_tokens?: number; output_tokens?: number };
}

function parseEvents(stdout: string): { thread: string; text: string; tokens: number } {
  let thread = "", text = "", failure = "", tokens: number | null = null;
  for (const line of stdout.split("\n")) {
    let event: CodexEvent;
    try { event = JSON.parse(line) as CodexEvent; } catch { continue; }
    if (event.type === "thread.started") thread = event.thread_id ?? "";
    else if (event.type === "item.completed" && event.item?.type === "agent_message") text = (event.item.text ?? "").trim();
    else if (event.type === "turn.completed") tokens = (event.usage?.input_tokens ?? 0) + (event.usage?.output_tokens ?? 0);
    else if (event.type === "turn.failed" || event.type === "error") failure = event.error?.message ?? event.message ?? "không rõ";
  }
  if (tokens === null) throw failure ? codexError(failure) : new Error(`Codex không trả về kết quả: ${stdout.trim().slice(-300)}`);
  return { thread: THREAD_ID.test(thread) ? thread : "", text, tokens };
}

const queued = jobQueue();

/** Một lượt codex trong thư mục tạm riêng; ảnh đính kèm được chép vào đó với tên an toàn. */
function runJob<T>(opts: CodexOptions, prompt: string, timeoutMs: number, read: (result: ReturnType<typeof parseEvents>) => T): Promise<T> {
  const files = checkImages(opts.files ?? []);
  return queued(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-codex-"));
    try {
      const images = files.flatMap((file, i) => {
        const copy = path.join(dir, `ref${i}${path.extname(file).toLowerCase()}`);
        fs.copyFileSync(file, copy);
        return ["-i", copy];
      });
      const args = ["exec", ...images, "--json", ...LOCKED, "-"];
      return read(parseEvents(await (opts.run ?? runInstalled)(args, prompt, dir, opts.timeoutMs ?? timeoutMs)));
    } finally {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 }); }
      catch (err) { codexLog.warn("Không xoá được thư mục của codex", errorMeta(err, { dir })); }
    }
  }, opts.background);
}

export async function askCodex(prompt: string, opts: CodexOptions = {}): Promise<{ text: string; tokens: number }> {
  return runJob(opts, prompt, TEXT_TIMEOUT_MS, ({ text, tokens }) => {
    if (!text) throw new Error("Codex không trả lời");
    return { text, tokens };
  });
}

/** Tạo một ảnh. Codex lưu ảnh ở `generated_images/<thread>`; đọc xong thì xoá thư mục đó. */
export async function makeCodexImage(prompt: string, opts: CodexOptions = {}): Promise<{ buf: Buffer; type: string; tokens: number }> {
  const full = `Use the image generation tool to make exactly one image. Attached images, if any, are its reference inputs, in order.\n\n${prompt}`;
  return runJob(opts, full, IMAGE_TIMEOUT_MS, ({ thread, text, tokens }) => {
    const root = opts.imageRoot ?? path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "generated_images");
    const dir = thread ? path.join(root, thread) : "";
    const made = dir && fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((name) => /\.(jpe?g|png)$/i.test(name)).map((name) => path.join(dir, name))
      : [];
    const newest = made.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    if (!newest) throw new Error(`Codex không tạo được ảnh: ${text.slice(0, 300)}`);
    const out = { buf: fs.readFileSync(newest), type: newest.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg", tokens };
    try { fs.rmSync(dir, { recursive: true, force: true }); }
    catch (err) { codexLog.warn("Không xoá được ảnh của codex", errorMeta(err, { dir })); }
    return out;
  });
}
