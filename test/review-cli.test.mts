import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { withTestDb } from "./helpers/db.mts";
import { flushDb, initializeStore } from "../dist/backend/infrastructure/store.js";
import { RateLimitError } from "../dist/backend/modules/social/ai/webchat/types.js";
import { spawnCli, stopReviewCli, type CliRun } from "../dist/backend/modules/content-review/cli-process.js";
import { askCodex, codexStatus } from "../dist/backend/modules/content-review/codex-cli.js";
import { askClaude, claudeStatus } from "../dist/backend/modules/content-review/claude-cli.js";
import { agyStatus, confirmations, setConfirmations } from "../dist/backend/modules/content-review/connections.js";

const line = (o: object) => JSON.stringify(o);
const CODEX_OK = [
  line({ type: "thread.started", thread_id: "t" }),
  line({ type: "turn.started" }),
  line({ type: "item.completed", item: { id: "i0", type: "reasoning", text: "nghĩ" } }),
  line({ type: "item.completed", item: { id: "i1", type: "agent_message", text: "Góp ý của Codex" } }),
  line({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 10, output_tokens: 20 } }),
].join("\n");
const CLAUDE_OK = line({ type: "result", subtype: "success", is_error: false, result: "Góp ý của Claude", usage: { input_tokens: 5, output_tokens: 7, cache_creation_input_tokens: 2, cache_read_input_tokens: 1 } });
const CLAUDE_LOGIN = line({ loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: "chu@example.com", subscriptionType: "max" });

interface Call { name: string; args: string[]; input: string; cwd: string; env: NodeJS.ProcessEnv; files: string[] }

/** CLI giả: lệnh trạng thái trả lời theo `login`, lệnh hỏi trả `reply`. */
function fake(opts: { codexLogin?: string; claudeLogin?: string; reply?: { stdout?: string; stderr?: string; code?: number } | Error }) {
  const calls: Call[] = [];
  const run: CliRun = async (name, args, o) => {
    const status = args.includes("status");
    if (status) {
      if (name === "codex") return { code: 0, stdout: "", stderr: opts.codexLogin ?? "Logged in using ChatGPT\n" };
      return { code: 0, stdout: opts.claudeLogin ?? CLAUDE_LOGIN, stderr: "" };
    }
    calls.push({ name, args, input: o.input ?? "", cwd: o.cwd, env: o.env, files: fs.readdirSync(o.cwd) });
    if (opts.reply instanceof Error) throw opts.reply;
    return { code: opts.reply?.code ?? 0, stdout: opts.reply?.stdout ?? (name === "codex" ? CODEX_OK : CLAUDE_OK), stderr: opts.reply?.stderr ?? "" };
  };
  return { calls, run };
}

async function confirmed() {
  await initializeStore();
  setConfirmations({ codexNoCredit: true, claudeNoUsageCredits: true });
}

const PAID_ENV = ["OPENAI_API_KEY", "OPENAI_BASE_URL", "CODEX_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK"];
async function withPaidEnv(fn: () => Promise<void>) {
  const before = PAID_ENV.map((k) => [k, process.env[k]] as const);
  for (const k of PAID_ENV) process.env[k] = "gia-tri-gia";
  try { await fn(); } finally {
    for (const [k, v] of before) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test("codex: đủ cờ khoá, prompt qua stdin, thư mục tạm trống, không mang biến tính phí", withTestDb(async () => {
  await confirmed();
  const f = fake({});
  await withPaidEnv(async () => {
    assert.deepEqual(await askCodex("câu hỏi", { run: f.run }), { text: "Góp ý của Codex", tokens: 120 });
  });
  const [call] = f.calls;
  assert.equal(call.args[0], "exec");
  for (const flag of ["--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check", "--json", 'forced_login_method="chatgpt"', 'web_search="disabled"']) assert.ok(call.args.includes(flag), flag);
  assert.equal(call.args[call.args.indexOf("--sandbox") + 1], "read-only");
  const disabled = call.args.filter((_, i) => call.args[i - 1] === "--disable");
  for (const feature of ["shell_tool", "apps", "plugins", "hooks", "browser_use", "computer_use", "in_app_browser", "image_generation", "multi_agent"]) assert.ok(disabled.includes(feature), feature);
  assert.equal(call.input, "câu hỏi");
  assert.ok(!call.args.includes("câu hỏi"));
  for (const k of PAID_ENV) assert.equal(call.env[k], undefined, k);
  assert.deepEqual(call.files, []);
  assert.equal(fs.existsSync(call.cwd), false);
  await flushDb();
}));

test("model và effort đã chọn đi vào lệnh CLI; không chọn thì không có cờ", withTestDb(async () => {
  await confirmed();
  const f = fake({});
  await askCodex("x", { run: f.run, model: "gpt-6.2-sol", effort: "high" });
  await askClaude("x", { run: f.run, model: "opus", effort: "max" });
  await askCodex("x", { run: f.run });
  await askClaude("x", { run: f.run });
  const [codex, claude, ...plain] = f.calls.map((c) => c.args);
  assert.deepEqual(codex.slice(-5), ["--model", "gpt-6.2-sol", "-c", 'model_reasoning_effort="high"', "-"]);
  assert.equal(claude[claude.indexOf("--model") + 1], "opus");
  assert.equal(claude[claude.indexOf("--effort") + 1], "max");
  assert.equal(plain[0].at(-1), "-");
  for (const args of plain) assert.ok(!args.some((a) => a === "--model" || a === "--effort" || a.startsWith("model_reasoning_effort")));
  await flushDb();
}));

test("claude: chế độ hạn chế, không --bare, không mang biến tính phí", withTestDb(async () => {
  await confirmed();
  const f = fake({});
  await withPaidEnv(async () => {
    assert.deepEqual(await askClaude("câu hỏi", { run: f.run }), { text: "Góp ý của Claude", tokens: 15 });
  });
  const [call] = f.calls;
  for (const flag of ["-p", "--restricted", "--strict-mcp-config", "--no-session-persistence"]) assert.ok(call.args.includes(flag), flag);
  assert.equal(call.args[call.args.indexOf("--tools") + 1], "");
  assert.equal(call.args[call.args.indexOf("--output-format") + 1], "json");
  assert.ok(!call.args.includes("--bare"));
  assert.equal(call.input, "câu hỏi");
  for (const k of PAID_ENV) assert.equal(call.env[k], undefined, k);
  assert.equal(fs.existsSync(call.cwd), false);
  await flushDb();
}));

test("chưa xác nhận credit, chưa đăng nhập hoặc dùng khóa API thì không chạy lượt nào", withTestDb(async () => {
  await initializeStore();
  const f = fake({});
  await assert.rejects(askCodex("x", { run: f.run }), /xác nhận/);
  await assert.rejects(askClaude("x", { run: f.run }), /xác nhận/);
  assert.equal((await codexStatus(f.run)).ready, false);

  setConfirmations({ codexNoCredit: true, claudeNoUsageCredits: true });
  assert.deepEqual(await codexStatus(f.run), { ready: true, problem: "" });
  assert.deepEqual(await claudeStatus(f.run), { ready: true, problem: "" });

  const apiKey = fake({ codexLogin: "Logged in using an API key\n", claudeLogin: line({ loggedIn: true, authMethod: "api_key", apiProvider: "firstParty" }) });
  await assert.rejects(askCodex("x", { run: apiKey.run }), /khóa API/);
  await assert.rejects(askClaude("x", { run: apiKey.run }), /gói/);
  const out = fake({ codexLogin: "Not logged in\n", claudeLogin: line({ loggedIn: false, authMethod: "none", apiProvider: "firstParty" }) });
  await assert.rejects(askCodex("x", { run: out.run }), /chưa đăng nhập/);
  await assert.rejects(askClaude("x", { run: out.run }), /chưa đăng nhập/);
  assert.equal(f.calls.length + apiKey.calls.length + out.calls.length, 0);
  await flushDb();
}));

test("codex chạy lệnh hoặc gọi công cụ thì bỏ kết quả", withTestDb(async () => {
  await confirmed();
  for (const type of ["command_execution", "mcp_tool_call", "web_search", "file_change", "loai_la"]) {
    const stdout = `${line({ type: "item.started", item: { id: "c", type } })}\n${CODEX_OK}`;
    await assert.rejects(askCodex("x", { run: fake({ reply: { stdout } }).run }), /công cụ/, type);
  }
  await flushDb();
}));

test("trả lời hỏng, hết hạn mức, hết giờ: lỗi rõ, không gọi lại, không lộ email", withTestDb(async () => {
  await confirmed();
  const broken = fake({ reply: { stdout: "không phải json", code: 1, stderr: "lỗi của chu@example.com" } });
  await assert.rejects(askCodex("x", { run: broken.run }), (e: Error) => /Codex/.test(e.message) && !e.message.includes("@example"));
  await assert.rejects(askClaude("x", { run: broken.run }), (e: Error) => /Claude/.test(e.message) && !e.message.includes("@example"));
  assert.equal(broken.calls.length, 2);

  const codexLimit = fake({ reply: { stdout: line({ type: "turn.failed", error: { message: "You've hit your usage limit. chu@example.com" } }), code: 1 } });
  await assert.rejects(askCodex("x", { run: codexLimit.run }), (e: Error) => e instanceof RateLimitError && !e.message.includes("@example"));
  const claudeLimit = fake({ reply: { stdout: line({ type: "result", subtype: "success", is_error: true, result: "You've hit your limit · resets 5pm" }), code: 1 } });
  await assert.rejects(askClaude("x", { run: claudeLimit.run }), RateLimitError);
  assert.equal(codexLimit.calls.length + claudeLimit.calls.length, 2);

  const slow = fake({ reply: new Error("chạy quá giờ") });
  await assert.rejects(askCodex("x", { run: slow.run }), /quá giờ/);
  assert.equal(slow.calls.length, 1);
  await flushDb();
}));

const node = process.execPath;
const sleep = "setTimeout(() => {}, 60000)";
const base = () => ({ cwd: os.tmpdir(), env: process.env, timeoutMs: 20_000 });

test("tiến trình: nhận stdin, hết giờ, hủy, dừng khi tắt app, cắt sớm khi gặp dòng cấm", async () => {
  const echo = await spawnCli(node, ["-e", "process.stdin.pipe(process.stdout)"], { ...base(), input: "chào" });
  assert.deepEqual([echo.code, echo.stdout], [0, "chào"]);
  await assert.rejects(spawnCli(node, ["-e", sleep], { ...base(), timeoutMs: 300 }), /quá giờ/);

  const stop = new AbortController();
  const aborted = spawnCli(node, ["-e", sleep], { ...base(), signal: stop.signal });
  stop.abort();
  await assert.rejects(aborted, /đã dừng/);
  await assert.rejects(spawnCli(node, ["-e", sleep], { ...base(), signal: stop.signal }), /đã dừng/);

  const running = spawnCli(node, ["-e", sleep], base());
  stopReviewCli();
  assert.notEqual((await running).code, 0);

  const started = Date.now();
  const cut = await spawnCli(node, ["-e", `console.log("CAM"); ${sleep}`], { ...base(), forbid: (l) => l.includes("CAM") });
  assert.match(cut.stdout, /CAM/);
  assert.ok(Date.now() - started < 15_000);
});

test("Gemini: useG1Credits bật thì chặn; thiếu khoá thì cần chủ kênh xác nhận", withTestDb(async () => {
  await initializeStore();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-set-"));
  const file = path.join(dir, "settings.json");
  const env = { AGY_PATH: process.execPath };
  try {
    assert.equal(agyStatus({ file, env }).ready, false);
    fs.writeFileSync(file, "{}");
    assert.match(agyStatus({ file, env }).problem, /xác nhận/);
    setConfirmations({ agyNoCredits: true });
    assert.equal(confirmations().agyNoCredits, true);
    assert.deepEqual(agyStatus({ file, env }), { ready: true, problem: "" });
    fs.writeFileSync(file, '{"useG1Credits": true}');
    assert.match(agyStatus({ file, env }).problem, /useG1Credits/);
    fs.writeFileSync(file, '{"useG1Credits": false}');
    setConfirmations({ agyNoCredits: false });
    assert.equal(agyStatus({ file, env }).ready, true);
    fs.writeFileSync(file, '{"useG1Credits": false, "modelProvider": "gemini"}');
    assert.match(agyStatus({ file, env }).problem, /modelProvider/);
    fs.writeFileSync(file, "hỏng");
    assert.equal(agyStatus({ file, env }).ready, false);
    assert.match(agyStatus({ file, env: { AGY_PATH: "" } }).problem, /chưa cài/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await flushDb();
}));
