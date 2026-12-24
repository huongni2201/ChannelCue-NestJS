// Endpoint thử cho bước 0 của docs/superpowers/plans/2026-12-23-botcake-chat-hub.md.
// Không đụng tới app hay DB. Log chỉ in cấu trúc và dấu vân tay, không in giá trị.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";

const PATH = "/webhook/botcake";
const MAX_BODY = 64 * 1024;
const key = process.env.PROBE_KEY || randomBytes(16).toString("hex");
const salt = randomBytes(8);
let count = 0;

// Cùng giá trị cho cùng vân tay trong một lần chạy, không suy ngược ra được.
const mark = (value) => createHash("sha256").update(salt).update(String(value)).digest("hex").slice(0, 8);

function shape(value) {
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)]));
  }
  if (typeof value === "string") {
    if (value === "") return "string rỗng";
    if (/\{\{.*\}\}/.test(value)) return "BIẾN CHƯA ĐƯỢC THAY";
    return `string(${value.length}) #${mark(value)}`;
  }
  return `${value === null ? "null" : typeof value} #${mark(value)}`;
}

// Hai dạng trong một: `content.messages` cho Dynamic block, `status`/`reply` cho thẻ JSON API.
function answer(mode, code) {
  const reply = mode === "silent" ? "" : `Mã thử ${code}`;
  return {
    version: "v2",
    content: { messages: reply ? [{ type: "text", text: reply }] : [] },
    status: reply ? "ok" : "silent",
    reply,
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://probe");
  if (url.pathname !== PATH || req.method !== "POST") return res.writeHead(404).end();

  const id = ++count;
  const start = Date.now();
  const mode = url.searchParams.get("mode") || "ok";
  const seconds = Math.min(Number(url.searchParams.get("s")) || 0, 120);
  const sent = req.headers["x-probe-key"];
  const log = (text) => console.log(`[${new Date().toISOString()}] #${id} ${text}`);

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return res.writeHead(413).end();
    chunks.push(chunk);
  }

  log(`POST mode=${mode} s=${seconds} khóa=${sent === key ? "đúng" : sent ? "SAI" : "THIẾU"}`);
  log(`header: ${Object.keys(req.headers).join(", ")}`);
  if (sent !== key) return res.writeHead(401).end();

  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    log(`body: ${JSON.stringify(shape(JSON.parse(raw)))}`);
  } catch {
    log(`body không phải JSON, ${size} byte`);
  }

  res.on("close", () => {
    const what = res.writableFinished ? "đã trả" : mode === "drop" ? "probe tự ngắt" : "BÊN GỌI NGẮT trước khi trả";
    log(`${what} sau ${Date.now() - start} ms`);
  });
  await new Promise((done) => setTimeout(done, seconds * 1000));
  if (res.destroyed) return;
  if (mode === "drop") return req.socket.destroy();
  if (mode === "error") return res.writeHead(500).end();

  const code = randomBytes(3).toString("hex");
  log(`mã thử: ${mode === "silent" ? "(im lặng)" : code}`);
  res.writeHead(200, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(answer(mode, code)));
});

async function selfTest() {
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}${PATH}`;
  const post = (query = "", probeKey = key) =>
    fetch(base + query, { method: "POST", headers: { "x-probe-key": probeKey }, body: '{"user_id":"1"}' });

  const ok = await (await post()).json();
  assert.equal(ok.status, "ok");
  assert.equal(ok.content.messages[0].text, ok.reply);
  assert.deepEqual((await (await post("?mode=silent")).json()).content.messages, []);
  assert.equal((await post("?mode=error")).status, 500);
  assert.equal((await post("", "sai")).status, 401);
  assert.equal((await fetch(base)).status, 404);
  await assert.rejects(post("?mode=drop"));
  assert.equal(shape({ a: "bí mật" }).a.includes("bí mật"), false);
  server.close();
  console.log("self-test: đạt");
}

if (process.argv.includes("--self-test")) {
  await selfTest();
} else {
  const port = Number(process.env.PROBE_PORT) || 8787;
  server.listen(port, "127.0.0.1", () => {
    console.log(`Nghe tại http://127.0.0.1:${port}${PATH}`);
    console.log(`Header cần đặt trong Botcake:  X-Probe-Key: ${key}`);
  });
}
