// Claude qua `claude -p` bằng gói của chính chủ máy. Chỉ nhận chữ, không công cụ, không MCP. Không dùng cho bản cài phát cho người khác.
import { RateLimitError } from "../social/public-api.js";
import { hideEmail } from "../../infrastructure/util.js";
import { cleanEnv, type CliRun, inEmptyDir, runCli } from "./cli-process.js";
import { confirmations, gate, type Gate, NotSentError } from "./connections.js";

const STATUS_TIMEOUT_MS = 30_000;
const ASK_TIMEOUT_MS = 300_000;
// Không dùng --bare: cờ đó chỉ nhận khóa API.
const ARGS = ["-p", "--restricted", "--strict-mcp-config", "--tools", "", "--no-session-persistence", "--output-format", "json"];

interface ClaudeReply {
  result?: string;
  is_error?: boolean;
  usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
}

function parse<T>(text: string): T | null {
  try { return JSON.parse(text) as T; } catch { return null; }
}

export async function claudeStatus(run: CliRun = runCli): Promise<Gate> {
  if (!confirmations().claudeNoUsageCredits) return gate("cần chủ kênh xác nhận đã tắt Usage credits của Claude");
  try {
    const out = await inEmptyDir((cwd) => run("claude", ["auth", "status", "--json"], { cwd, env: cleanEnv(), timeoutMs: STATUS_TIMEOUT_MS }));
    const auth = parse<{ loggedIn?: boolean; authMethod?: string; apiProvider?: string }>(out.stdout);
    if (!auth?.loggedIn) return gate("Claude CLI chưa đăng nhập (chạy: claude auth login)");
    if (auth.authMethod !== "claude.ai" || auth.apiProvider !== "firstParty") return gate("Claude CLI không đăng nhập bằng gói claude.ai");
    return gate("");
  } catch (caught) {
    return gate(hideEmail((caught as Error).message));
  }
}

export async function askClaude(prompt: string, opts: { model?: string; effort?: string; timeoutMs?: number; signal?: AbortSignal; run?: CliRun } = {}): Promise<{ text: string; tokens: number }> {
  const run = opts.run ?? runCli;
  const status = await claudeStatus(run);
  if (!status.ready) throw new NotSentError(status.problem);
  const out = await inEmptyDir((cwd) => run("claude", [...ARGS, ...(opts.model ? ["--model", opts.model] : []), ...(opts.effort ? ["--effort", opts.effort] : [])], { cwd, env: cleanEnv(), input: prompt, timeoutMs: opts.timeoutMs ?? ASK_TIMEOUT_MS, signal: opts.signal }));
  const reply = parse<ClaudeReply>(out.stdout);
  const text = reply?.result?.trim();
  if (reply && !reply.is_error && text) {
    const u = reply.usage ?? {};
    return { text, tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) };
  }
  const message = hideEmail(text || out.stderr.trim().slice(-300) || "không trả lời");
  if (/usage.?limit|rate.?limit|hit your (\w+ )?limit|quota|\b429\b/i.test(message)) throw new RateLimitError(`Claude hết hạn mức: ${message}`);
  throw new Error(`Claude lỗi: ${message}`);
}
