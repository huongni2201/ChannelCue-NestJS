// Chạy Antigravity CLI (`agy`) làm nhà cung cấp AI: mỗi việc một tiến trình, lần lượt, luôn kèm luật cấm quyền.
// agy là agent đọc được tệp và chạy được lệnh, còn prompt có nội dung của người lạ: đổi luật cấm phải sửa test và spec
// (docs/superpowers/specs/2026-12-23-agy-provider-design.md).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, ROOT } from "../../../infrastructure/store.js";
import { RateLimitError } from "./webchat/types.js";

export const AGY_MODEL = "gemini-4-neon-medium";
const TEXT_TIMEOUT_MS = 180_000;
const IMAGE_TIMEOUT_MS = 300_000;
const KILL_GRACE_MS = 5_000;
const IMAGE_FILE = /\.(jpe?g|png|webp)$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Chạy agy với `input` qua stdin, trả stdout. Test thay bằng bản giả. */
export type AgyRun = (args: string[], input: string, cwd: string, timeoutMs: number) => Promise<string>;
export interface AgyOptions { files?: string[]; timeoutMs?: number; run?: AgyRun; brainRoot?: string }

/** Đường dẫn chương trình agy, "" khi chưa cài. */
export function agyPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.AGY_PATH !== undefined) return fs.existsSync(env.AGY_PATH) ? env.AGY_PATH : "";
  const name = process.platform === "win32" ? "agy.exe" : "agy";
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  if (env.LOCALAPPDATA) dirs.push(path.join(env.LOCALAPPDATA, "agy", "bin"));
  return dirs.map((d) => path.join(d, name)).find((file) => fs.existsSync(file)) ?? "";
}

function sensitiveDirs(): string[] {
  const home = os.homedir();
  const own = [".ssh", ".aws", ".azure", ".gnupg", ".config", ".gemini", ".claude", "Documents", "Desktop", "Downloads", "Pictures", "OneDrive",
    "AppData/Roaming", "AppData/Local/Google", "AppData/Local/Microsoft"];
  return [...own.map((d) => path.join(home, d)), ROOT, DATA_DIR];
}

// shortcut: danh sách cấm không phủ hết máy và agy không cho cấm tìm mạng; siết lại khi agy giới hạn được việc đọc theo thư mục.
export function agyDenyRules(allowRead: boolean, dirs: string[] = sensitiveDirs()): string[] {
  const base = ["write_file(*)", "command(*)", "read_url(*)", "execute_url(*)", "mcp(*)"];
  if (!allowRead) return ["read_file(*)", ...base];
  // agy bỏ qua luật không đọc được, nên đường dẫn có ngoặc là không chặn chắc được.
  if (dirs.some((d) => /[()]/.test(d))) throw new Error("không mở được quyền đọc tệp an toàn cho agy: thư mục cần chặn có dấu ngoặc");
  return [...base, ...dirs.map((d) => `read_file(${d})`)];
}

function agyError(message: string): Error {
  if (/quota|rate.?limit|RESOURCE_EXHAUSTED|\b429\b/i.test(message)) return new RateLimitError(`agy hết hạn mức: ${message}`);
  if (/login|sign ?in|unauthenticated/i.test(message)) return new Error("agy chưa đăng nhập, chạy: agy login");
  return new Error(`agy lỗi: ${message}`);
}

const spawnAgy: AgyRun = (args, input, cwd, timeoutMs) => new Promise((resolve, reject) => {
  const exe = agyPath();
  if (!exe) { reject(new Error("chưa cài Antigravity CLI (agy)")); return; }
  const child = spawn(exe, args, { cwd, windowsHide: true });
  let out = "", err = "", timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs + KILL_GRACE_MS);
  child.stdout.setEncoding("utf8").on("data", (d: string) => { out += d; });
  child.stderr.setEncoding("utf8").on("data", (d: string) => { err += d; });
  child.stdin.on("error", () => {}); // agy thoát sớm: lỗi thật lấy từ stdout/stderr
  child.on("error", (e) => { clearTimeout(timer); reject(e); });
  child.on("close", (code) => {
    clearTimeout(timer);
    if (timedOut) reject(new Error("agy chạy quá giờ"));
    else if (!out.trim()) reject(agyError(err.trim().slice(-500) || `thoát mã ${code}`));
    else resolve(out);
  });
  child.stdin.end(input);
});

interface AgyResult {
  status?: string; response?: string; error?: string; conversation_id?: string;
  usage?: { total_tokens?: number }; denied_actions?: { action?: string }[];
}

function parseResult(stdout: string): AgyResult {
  for (const line of stdout.split("\n").reverse()) {
    if (!line.trimStart().startsWith("{")) continue;
    try {
      const event = JSON.parse(line) as { event?: string; result?: AgyResult };
      if (event.event === "result" && event.result) return event.result;
    } catch { /* dòng bị cắt hoặc không phải JSON */ }
  }
  throw new Error(`agy không trả về kết quả: ${stdout.trim().slice(-300)}`);
}

let queue: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => {});
  return next;
}

function checkImages(files: string[]): string[] {
  for (const file of files) {
    if (!IMAGE_FILE.test(file) || !fs.existsSync(file)) throw new Error(`tệp đính kèm cho agy phải là ảnh đang tồn tại: ${path.basename(file)}`);
  }
  return files.map((file) => path.resolve(file));
}

/** Một lượt agy trong thư mục tạm riêng; `read` lấy kết quả trước khi cuộc hội thoại bị xoá. */
function runJob<T>(
  opts: AgyOptions & { allowRead: boolean; timeoutMs: number },
  prompt: (dir: string) => string,
  read: (result: AgyResult, brainDir: string) => T,
): Promise<T> {
  return queued(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-agy-"));
    try {
      const lock = path.join(dir, "lock.json");
      fs.writeFileSync(lock, JSON.stringify({ permissions: { deny: agyDenyRules(opts.allowRead) } }));
      const args = ["--settings", lock, "--model", AGY_MODEL, "--disable-slash-commands",
        "--input-format", "stream-json", "--output-format", "stream-json", "--print-timeout", `${Math.ceil(opts.timeoutMs / 1000)}s`];
      const input = `${JSON.stringify({ event: "user", message: { content: prompt(dir) } })}\n`;
      const result = parseResult(await (opts.run ?? spawnAgy)(args, input, dir, opts.timeoutMs));
      const id = result.conversation_id ?? "";
      const brainDir = UUID.test(id) ? path.join(opts.brainRoot ?? path.join(os.homedir(), ".gemini", "antigravity-cli", "brain"), id) : "";
      try {
        if (result.status !== "SUCCESS") throw agyError(result.error || result.status || "không rõ");
        return read(result, brainDir);
      } finally {
        if (brainDir) fs.rmSync(brainDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

/** Việc chữ. Có ảnh đính kèm thì chép vào thư mục việc và mở quyền đọc (trừ các thư mục nhạy cảm). */
export async function askAgy(prompt: string, opts: AgyOptions = {}): Promise<{ text: string; tokens: number }> {
  const files = checkImages(opts.files ?? []);
  const withFiles = (dir: string) => {
    if (!files.length) return prompt;
    const copies = files.map((file, i) => {
      let target = path.join(dir, path.basename(file));
      if (fs.existsSync(target)) target = path.join(dir, `${i}-${path.basename(file)}`);
      fs.copyFileSync(file, target);
      return target;
    });
    return `${prompt}\n\nẢnh đính kèm, mở từng tệp bằng read_file:\n${copies.join("\n")}`;
  };
  return runJob({ ...opts, allowRead: files.length > 0, timeoutMs: opts.timeoutMs ?? TEXT_TIMEOUT_MS }, withFiles, (result) => {
    const text = (result.response ?? "").trim();
    if (!text) {
      const denied = result.denied_actions?.map((d) => d.action).join(", ");
      throw new Error(`agy không trả lời${denied ? ` (bị từ chối quyền: ${denied})` : ""}`);
    }
    return { text, tokens: result.usage?.total_tokens ?? 0 };
  });
}

/** Tạo một ảnh. Ảnh tham chiếu đi thẳng vào công cụ tạo ảnh nên không cần mở quyền đọc. */
export async function makeAgyImage(prompt: string, opts: AgyOptions = {}): Promise<{ buf: Buffer; type: string; tokens: number }> {
  const files = checkImages(opts.files ?? []);
  const refs = files.length
    ? `Đưa thẳng các tệp sau làm ảnh đầu vào theo đúng thứ tự, không tự mở:\n${files.map((f, i) => `${i + 1}. ${f}`).join("\n")}\n\n`
    : "";
  const full = `Dùng công cụ tạo ảnh để tạo đúng một ảnh.\n${refs}${prompt}\n\nChỉ trả về đường dẫn ảnh kết quả.`;
  return runJob({ ...opts, allowRead: false, timeoutMs: opts.timeoutMs ?? IMAGE_TIMEOUT_MS }, () => full, (result, brainDir) => {
    const images = brainDir && fs.existsSync(brainDir)
      ? fs.readdirSync(brainDir).filter((name) => /\.(jpe?g|png)$/i.test(name)).map((name) => path.join(brainDir, name))
      : [];
    const newest = images.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    if (!newest) throw new Error(`agy không tạo được ảnh: ${(result.response ?? "").slice(0, 300)}`);
    return { buf: fs.readFileSync(newest), type: newest.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg", tokens: result.usage?.total_tokens ?? 0 };
  });
}
