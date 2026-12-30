// Chạy Antigravity CLI (`agy`) làm nhà cung cấp AI: mỗi việc một tiến trình, lần lượt, luôn kèm luật cấm quyền.
// agy là agent đọc được tệp và chạy được lệnh, còn prompt có nội dung của người lạ: đổi luật cấm phải sửa test và spec
// (docs/superpowers/specs/2026-12-23-agy-provider-design.md).
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { killTree } from "../../../infrastructure/kill-tree.js";
import { createLogger, errorMeta } from "../../../infrastructure/logger.js";
import { DATA_DIR, ROOT, getDb } from "../../../infrastructure/store.js";
import { hideEmail } from "../../../infrastructure/util.js";
import { wantsVideoSkills } from "../../../infrastructure/video-prompt.js";
import { RateLimitError } from "./webchat/types.js";
import { jobQueue } from "./job-queue.js";
import { parallelLimit } from "./webchat/settings.js";

export const AGY_MODEL = "gemini-4-neon-medium";
const TEXT_TIMEOUT_MS = 180_000;
const IMAGE_TIMEOUT_MS = 300_000;
const EDIT_TIMEOUT_MS = 30 * 60_000;
/** Máy chủ ảnh của Google hết chỗ (503) thường chỉ vài giây tới vài phút: chờ từng này rồi thử lại. */
const IMAGE_RETRY_DELAYS_MS = [10_000, 30_000];
const KILL_GRACE_MS = 5_000;
/** agy đã thoát mà tiến trình con còn giữ stdout: chờ thêm chừng này rồi chốt. */
const EXIT_GRACE_MS = 1_000;
const agyLog = createLogger("agy");
const IMAGE_FILE = /\.(jpe?g|png|webp)$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Chạy agy với `input` qua stdin, trả stdout. Test thay bằng bản giả. */
type AgyRun = (args: string[], input: string, cwd: string, timeoutMs: number, signal?: AbortSignal) => Promise<string>;
/** `background`: việc nền (tự gợi ý, viết lại bài, radar) nhường chỗ cho việc người dùng đang chờ. */
interface AgyOptions { model?: string; files?: string[]; timeoutMs?: number; run?: AgyRun; brainRoot?: string; skillsRoot?: string; background?: boolean; parallel?: boolean; signal?: AbortSignal }

// shortcut: agy cắt AGENTS.md ở khoảng 24.000 ký tự, nên chỉ lấy tệp dùng để viết cảnh (~20.000); thêm tệp thì đo lại.
const VIDEO_SKILL_FILES = [
  "story-and-shots/SKILL.md", "story-and-shots/references/beats-and-shot-lists.md", "story-and-shots/references/storyboard.md",
  "cinematic-direction/SKILL.md", "cinematic-direction/references/camera-language.md",
  "cinematic-direction/references/lighting-and-color.md", "cinematic-direction/references/style-lenses.md",
  "character-consistency/SKILL.md",
];
const VIDEO_SKILL_HEADER = "Tài liệu tham khảo khi viết cảnh video, lấy từ các skill story-and-shots, cinematic-direction, character-consistency. "
  + "Áp dụng kiến thức về nhịp cảnh, máy quay, ánh sáng và giữ nhận diện. Bỏ qua quy trình duyệt, lệnh và đường dẫn tệp trong tài liệu. "
  + "Yêu cầu, số cảnh và định dạng trả lời trong tin nhắn luôn được ưu tiên.";

/** Nội dung AGENTS.md cho việc viết cảnh video, "" khi máy chưa cài skill nào. */
function videoSkillDocs(root: string): string {
  const docs = VIDEO_SKILL_FILES.flatMap((file) => {
    try { return [fs.readFileSync(path.join(root, file), "utf8")]; } catch { return []; }
  });
  if (docs.length < VIDEO_SKILL_FILES.length) agyLog.warn("Thiếu tệp skill video cho agy", { root, found: docs.length });
  return docs.length ? [VIDEO_SKILL_HEADER, ...docs].join("\n\n") : "";
}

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
  // Các chỗ cấu hình được để dữ liệu app nằm ngoài ROOT/DATA_DIR (xem backup.ts, logger.ts).
  const { CHAT_HUB_DATA, VIDEO_STUDIO_DATA, CHANNELCUE_DB, LOG_DIR } = process.env;
  const moved = [CHAT_HUB_DATA, VIDEO_STUDIO_DATA, CHANNELCUE_DB && path.dirname(CHANNELCUE_DB), LOG_DIR].filter((d): d is string => Boolean(d));
  return [...own.map((d) => path.join(home, d)), ROOT, DATA_DIR, ...moved.map((d) => path.resolve(d))];
}

// shortcut: danh sách cấm không phủ hết máy và agy không cho cấm tìm mạng; siết lại khi agy giới hạn được việc đọc theo thư mục.
export function agyDenyRules(allowRead: boolean, dirs: string[] = sensitiveDirs()): string[] {
  const base = ["write_file(*)", "command(*)", "read_url(*)", "execute_url(*)", "mcp(*)"];
  if (!allowRead) return ["read_file(*)", ...base];
  // agy bỏ qua luật không đọc được, nên đường dẫn có ngoặc là không chặn chắc được.
  if (dirs.some((d) => /[()]/.test(d))) throw new Error("không mở được quyền đọc tệp an toàn cho agy: thư mục cần chặn có dấu ngoặc");
  return [...base, ...dirs.map((d) => `read_file(${d})`)];
}

/**
 * Quyền cho lượt dựng video: agy được chạy lệnh (người dùng đã chọn). Luật cấm đọc chỉ chặn công cụ đọc tệp,
 * không chặn được lệnh, và --sandbox trên Windows cũng không chặn: đừng dùng quyền này cho việc khác.
 */
function agyEditRules(dir: string) {
  // Skill và VieNeu của người dùng nằm trong ~/.gemini nên không cấm đọc thư mục đó.
  const blocked = sensitiveDirs().filter((d) => d !== path.join(os.homedir(), ".gemini"));
  return {
    allow: ["command(*)", `write_file(${dir})`, "read_file(*)"],
    deny: agyDenyRules(true, blocked).filter((rule) => rule !== "write_file(*)" && rule !== "command(*)"),
  };
}

function agyError(raw: string): Error {
  // Thông báo này đi vào log và lượt của hội đồng: bỏ email tài khoản.
  const message = hideEmail(raw);
  if (/quota|rate.?limit|RESOURCE_EXHAUSTED|\b429\b/i.test(message)) return new RateLimitError(`agy hết hạn mức: ${message}`);
  if (/login|sign ?in|unauthenticated/i.test(message)) return new Error("agy chưa đăng nhập, chạy: agy login");
  return new Error(`agy lỗi: ${message}`);
}

/** Đọc dòng `result` cuối cùng trong stdout của agy, không có thì null. */
function findResult(stdout: string): AgyResult | null {
  for (const line of stdout.split("\n").reverse()) {
    if (!line.trimStart().startsWith("{")) continue;
    try {
      const event = JSON.parse(line) as { event?: string; result?: AgyResult };
      if (event.event === "result" && event.result) return event.result;
    } catch { /* dòng bị cắt hoặc không phải JSON */ }
  }
  return null;
}

export { killTree };

const running = new Set<ChildProcess>();

/** App tắt: dừng mọi agy đang chạy. */
export function stopAgy(): void {
  for (const child of running) killTree(child);
}

/** Thư mục việc còn sót từ lần tắt giữa chừng. Chỉ xoá bản cũ hơn 1 giờ, tránh đụng việc đang chạy của tiến trình khác. */
export function cleanStaleAgyDirs(root = os.tmpdir()): void {
  for (const name of fs.readdirSync(root)) {
    if (!name.startsWith("cc-agy-")) continue;
    const dir = path.join(root, name);
    try {
      if (Date.now() - fs.statSync(dir).mtimeMs > 3_600_000) fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* tiến trình khác vừa xoá hoặc đang giữ: để lần sau */ }
  }
}

/** Chạy agy; chỉ trả stdout khi có dòng `result`, không thì ném lỗi agy báo. Không bao giờ chờ quá `timeoutMs + graceMs`. */
export function spawnAgy(exe: string, args: string[], input: string, cwd: string, timeoutMs: number, graceMs = KILL_GRACE_MS, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const stopped = () => new Error("agy đã dừng");
    if (signal?.aborted) { reject(stopped()); return; }
    const child = spawn(exe, args, { cwd, windowsHide: true });
    running.add(child);
    let out = "", err = "", settled = false;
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
    const finish = (failure: string) => settle(() => {
      if (findResult(out)) { resolve(out); return; }
      // Bỏ các dòng JSON khi dò lỗi: chúng có thể lặp lại prompt ("login", "429"...).
      const plain = out.split("\n").filter((line) => !line.trimStart().startsWith("{")).join("\n").trim();
      reject(agyError(err.trim().slice(-500) || plain.slice(-500) || failure));
    });
    const timer = setTimeout(() => {
      killTree(child);
      if (findResult(out)) finish("");
      else settle(() => reject(new Error("agy chạy quá giờ")));
    }, timeoutMs + graceMs);
    child.stdout.setEncoding("utf8").on("data", (d: string) => { out += d; });
    child.stderr.setEncoding("utf8").on("data", (d: string) => { err += d; });
    child.stdin.on("error", () => {}); // agy thoát sớm: lỗi thật lấy từ stdout/stderr
    child.on("error", (e) => settle(() => reject(e)));
    child.on("exit", (code) => { exitTimer = setTimeout(() => finish(`thoát mã ${code}`), EXIT_GRACE_MS); });
    child.on("close", (code) => finish(`thoát mã ${code}`));
    child.stdin.end(input);
  });
}

const runInstalled: AgyRun = async (args, input, cwd, timeoutMs, signal) => {
  const exe = agyPath();
  if (!exe) throw new Error("chưa cài Antigravity CLI (agy)");
  return spawnAgy(exe, args, input, cwd, timeoutMs, KILL_GRACE_MS, signal);
};

interface AgyResult {
  status?: string; response?: string; error?: string; conversation_id?: string;
  usage?: { total_tokens?: number }; denied_actions?: { action?: string }[];
}

function parseResult(stdout: string): AgyResult {
  const result = findResult(stdout);
  if (!result) throw new Error(`agy không trả về kết quả: ${hideEmail(stdout.trim()).slice(-300)}`);
  return result;
}

const queued = jobQueue();
/** Việc `parallel` (viết lại bài) có hàng riêng, không chặn và không bị chặn bởi các việc chữ khác. */
const parallelQueue = jobQueue(() => parallelLimit(getDb().settings.aiParallel));

export function checkImages(files: string[]): string[] {
  for (const file of files) {
    if (!IMAGE_FILE.test(file) || !fs.existsSync(file)) throw new Error(`tệp đính kèm cho agy phải là ảnh đang tồn tại: ${path.basename(file)}`);
  }
  return files.map((file) => path.resolve(file));
}

/** Dọn không được (Windows còn giữ tệp) thì chỉ ghi log: kết quả đã tốn hạn mức, không được vứt. */
function removeDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
  } catch (err) {
    agyLog.warn("Không xoá được thư mục của agy", errorMeta(err, { dir }));
  }
}

/** agy mở cuộc hội thoại phụ (ví dụ để vẽ ảnh) và không tự dọn: thư mục nào nhận tin từ cuộc này thì thuộc việc này. */
function removeSubagentDirs(root: string, parentId: string): void {
  const sentByParent = (file: string) => {
    try { return (JSON.parse(fs.readFileSync(file, "utf8")) as { sender?: unknown } | null)?.sender === parentId; } catch { return false; }
  };
  const list = (dir: string) => { try { return fs.readdirSync(dir); } catch { return []; } };
  for (const name of list(root)) {
    const inbox = path.join(root, name, ".system_generated", "messages");
    if (UUID.test(name) && name !== parentId && list(inbox).some((f) => sentByParent(path.join(inbox, f)))) removeDir(path.join(root, name));
  }
}

/** Một lượt agy trong thư mục tạm riêng; `read` lấy kết quả trước khi cuộc hội thoại bị xoá. */
function runJob<T>(
  opts: AgyOptions & {
    allowRead: boolean; timeoutMs: number;
    /** Thay bộ quyền mặc định (cấm ghi, cấm chạy lệnh). */
    permissions?: (dir: string) => object;
    /** Cho agy nạp skill đã cài. */
    skills?: boolean;
    /** Không xếp chung hàng: việc dài không được chặn các việc chữ. */
    solo?: boolean;
  },
  prompt: (dir: string) => string,
  read: (result: AgyResult, brainDir: string) => T,
): Promise<T> {
  const job = async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-agy-"));
    try {
      const lock = path.join(dir, "lock.json");
      fs.writeFileSync(lock, JSON.stringify({ permissions: opts.permissions?.(dir) ?? { deny: agyDenyRules(opts.allowRead) } }));
      const args = ["--settings", lock, "--model", opts.model || AGY_MODEL, ...(opts.skills ? [] : ["--disable-slash-commands"]),
        "--input-format", "stream-json", "--output-format", "stream-json", "--print-timeout", `${Math.ceil(opts.timeoutMs / 1000)}s`];
      const input = `${JSON.stringify({ event: "user", message: { content: prompt(dir) } })}\n`;
      const call = async () => parseResult(await (opts.run ?? runInstalled)(args, input, dir, opts.timeoutMs, opts.signal));
      let result = await call();
      // Token agy hết hạn lúc khởi động thì danh sách model có thể thiếu AGY_MODEL. Lỗi này chưa tốn token và lượt sau token đã mới: chạy lại một lần.
      if (result.status !== "SUCCESS" && /not recognized as a known model/.test(result.error ?? "")) result = await call();
      const id = result.conversation_id ?? "";
      const root = opts.brainRoot ?? path.join(os.homedir(), ".gemini", "antigravity-cli", "brain");
      const brainDir = UUID.test(id) ? path.join(root, id) : "";
      try {
        if (result.status !== "SUCCESS") throw agyError(result.error || result.status || "không rõ");
        return read(result, brainDir);
      } finally {
        if (brainDir) { removeSubagentDirs(root, id); removeDir(brainDir); }
      }
    } finally {
      removeDir(dir);
    }
  };
  return opts.solo ? job() : (opts.parallel ? parallelQueue : queued)(job, opts.background);
}

/** Việc chữ. Có ảnh đính kèm thì chép vào thư mục việc và mở quyền đọc (trừ các thư mục nhạy cảm). */
export async function askAgy(prompt: string, opts: AgyOptions = {}): Promise<{ text: string; tokens: number }> {
  const files = checkImages(opts.files ?? []);
  const withFiles = (dir: string) => {
    // agy tự nạp AGENTS.md của thư mục việc kể cả khi cấm read_file, nên đưa skill vào đây thay vì nới quyền đọc.
    if (wantsVideoSkills(prompt)) {
      const docs = videoSkillDocs(opts.skillsRoot ?? path.join(os.homedir(), ".gemini", "config", "skills"));
      if (docs) fs.writeFileSync(path.join(dir, "AGENTS.md"), docs);
    }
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

/** Giao các clip (`clip-1.mp4`, `clip-2.mp4`… theo thứ tự) cho agy dựng thành một video trong thư mục việc riêng; kết quả được chép ra `output`. */
export async function makeAgyVideoEdit(inputs: string[], output: string, prompt: string, opts: AgyOptions = {}): Promise<{ tokens: number }> {
  let work = "";
  return runJob({ ...opts, allowRead: true, timeoutMs: opts.timeoutMs ?? EDIT_TIMEOUT_MS, permissions: agyEditRules, skills: true, solo: true },
    (dir) => {
      work = dir;
      inputs.forEach((input, i) => fs.copyFileSync(input, path.join(dir, `clip-${i + 1}.mp4`)));
      return prompt;
    },
    (result) => {
      const made = path.join(work, "output.mp4");
      if (!fs.statSync(made, { throwIfNoEntry: false })?.size) throw new Error(`agy không xuất được video: ${(result.response ?? "").slice(0, 300)}`);
      fs.copyFileSync(made, output);
      return { tokens: result.usage?.total_tokens ?? 0 };
    });
}

/** Máy chủ ảnh hết chỗ tạm thời, chưa có ảnh nào được tạo: thử lại được. */
class ImageBusyError extends Error {}

/** agy vẫn báo SUCCESS khi công cụ ảnh hỏng, nên phải đọc lý do từ câu trả lời. */
function noImageError(response: string): Error {
  if (/RESOURCE_EXHAUSTED|\b429\b/.test(response)) return agyError(response.slice(0, 500));
  if (/\b503\b|\bUNAVAILABLE\b|No capacity available/.test(response)) return new ImageBusyError(`Máy chủ tạo ảnh của Google đang quá tải, hãy thử lại sau vài phút. Chi tiết: ${response.slice(0, 300)}`);
  return new Error(`agy không tạo được ảnh: ${response.slice(0, 300)}`);
}

/** Tạo một ảnh. Ảnh tham chiếu đi thẳng vào công cụ tạo ảnh nên không cần mở quyền đọc. */
export async function makeAgyImage(prompt: string, opts: AgyOptions & { retryDelaysMs?: number[] } = {}): Promise<{ buf: Buffer; type: string; tokens: number }> {
  const files = checkImages(opts.files ?? []);
  const refs = files.length
    ? `Đưa thẳng các tệp sau làm ảnh đầu vào theo đúng thứ tự, không tự mở:\n${files.map((f, i) => `${i + 1}. ${f}`).join("\n")}\n\n`
    : "";
  const full = `Dùng công cụ tạo ảnh để tạo đúng một ảnh.\n${refs}${prompt}\n\nChỉ trả về đường dẫn ảnh kết quả.`;
  const attempt = () => runJob({ ...opts, allowRead: false, timeoutMs: opts.timeoutMs ?? IMAGE_TIMEOUT_MS }, () => full, (result, brainDir) => {
    const images = brainDir && fs.existsSync(brainDir)
      ? fs.readdirSync(brainDir).filter((name) => /\.(jpe?g|png)$/i.test(name)).map((name) => path.join(brainDir, name))
      : [];
    const newest = images.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    if (!newest) throw noImageError(result.response ?? "");
    return { buf: fs.readFileSync(newest), type: newest.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg", tokens: result.usage?.total_tokens ?? 0 };
  });
  // Chờ ngoài hàng đợi để việc chữ không bị chặn.
  for (const delay of opts.retryDelaysMs ?? IMAGE_RETRY_DELAYS_MS) {
    try {
      return await attempt();
    } catch (err) {
      if (!(err instanceof ImageBusyError)) throw err;
      agyLog.warn(`Máy chủ tạo ảnh quá tải, thử lại sau ${delay / 1000} giây`, errorMeta(err));
      await sleep(delay, undefined, { signal: opts.signal });
    }
  }
  return attempt();
}
