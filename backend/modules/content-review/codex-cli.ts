// ChatGPT qua `codex exec`, dùng đăng nhập ChatGPT của chủ máy. Chỉ nhận chữ, tắt mọi công cụ.
import { RateLimitError } from "../social/public-api.js";
import { hideEmail } from "../../infrastructure/util.js";
import { cleanEnv, type CliRun, inEmptyDir, runCli } from "./cli-process.js";
import { confirmations, gate, type Gate, NotSentError } from "./connections.js";

const STATUS_TIMEOUT_MS = 30_000;
const ASK_TIMEOUT_MS = 300_000;
const DISABLED = ["shell_tool", "unified_exec", "apps", "plugins", "hooks", "browser_use", "computer_use", "in_app_browser", "image_generation", "multi_agent"];
const ARGS = [
  "exec", "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--json",
  "-c", 'forced_login_method="chatgpt"', "-c", 'web_search="disabled"',
  ...DISABLED.flatMap((feature) => ["--disable", feature]),
];
/** Mọi mục khác (chạy lệnh, công cụ, sửa tệp, loại mới) đều làm hỏng lượt. */
const HARMLESS = new Set(["agent_message", "reasoning", "todo_list", "error"]);

interface CodexEvent {
  type?: string;
  message?: string;
  error?: { message?: string };
  item?: { type?: string; text?: string };
  usage?: { input_tokens?: number; output_tokens?: number };
}

function parse(line: string): CodexEvent | null {
  try { return JSON.parse(line) as CodexEvent; } catch { return null; }
}

const usesTool = (line: string) => {
  const item = parse(line)?.item;
  return Boolean(item && !HARMLESS.has(item.type ?? ""));
};

export async function codexStatus(run: CliRun = runCli): Promise<Gate> {
  if (!confirmations().codexNoCredit) return gate("cần chủ kênh xác nhận số dư credit ChatGPT bằng 0 và đã tắt tự nạp");
  try {
    const out = await inEmptyDir((cwd) => run("codex", ["login", "status"], { cwd, env: cleanEnv(), timeoutMs: STATUS_TIMEOUT_MS }));
    const text = `${out.stdout}\n${out.stderr}`;
    if (/api key/i.test(text)) return gate("Codex đang đăng nhập bằng khóa API, không phải gói ChatGPT");
    if (out.code !== 0 || !/logged in using chatgpt/i.test(text)) return gate("Codex chưa đăng nhập bằng ChatGPT (chạy: codex login)");
    return gate("");
  } catch (caught) {
    return gate(hideEmail((caught as Error).message));
  }
}

export async function askCodex(prompt: string, opts: { model?: string; effort?: string; timeoutMs?: number; signal?: AbortSignal; run?: CliRun } = {}): Promise<{ text: string; tokens: number }> {
  const run = opts.run ?? runCli;
  const status = await codexStatus(run);
  if (!status.ready) throw new NotSentError(status.problem);
  const out = await inEmptyDir((cwd) => run("codex", [...ARGS, ...(opts.model ? ["--model", opts.model] : []), ...(opts.effort ? ["-c", `model_reasoning_effort="${opts.effort}"`] : []), "-"], { cwd, env: cleanEnv(), input: prompt, timeoutMs: opts.timeoutMs ?? ASK_TIMEOUT_MS, signal: opts.signal, forbid: usesTool }));
  if (out.stdout.split("\n").some(usesTool)) throw new Error("Codex định dùng công cụ nên đã dừng và bỏ kết quả");
  const events = out.stdout.split("\n").map(parse).filter((e) => e !== null);
  const done = events.findLast((e) => e.type === "turn.completed");
  const text = events.findLast((e) => e.type === "item.completed" && e.item?.type === "agent_message")?.item?.text?.trim();
  if (done && text) return { text, tokens: (done.usage?.input_tokens ?? 0) + (done.usage?.output_tokens ?? 0) };
  const reason = events.findLast((e) => e.type === "turn.failed" || e.type === "error");
  const message = hideEmail(reason?.error?.message ?? reason?.message ?? (out.stderr.trim().slice(-300) || "không trả lời"));
  if (/usage.?limit|rate.?limit|quota|\b429\b/i.test(message)) throw new RateLimitError(`Codex hết hạn mức: ${message}`);
  throw new Error(`Codex lỗi: ${message}`);
}
