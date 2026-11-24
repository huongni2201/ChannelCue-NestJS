import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, getDb, saveDb, log } from "../core/store.js";
import { id, nowIso } from "../core/util.js";
import { http } from "../core/http.js";
import * as revid from "./revid.js";
import * as javis from "./javis.js";

/**
 * AI Research (tìm + đọc nguồn rồi viết bài), Hồ sơ doanh nghiệp, Video Lab
 * (phân tích video bằng rea-video chạy trên máy, rồi AI viết kịch bản làm lại / dựng lại).
 */
export const LAB_DIR = path.join(ROOT, "data", "lab");
const BIZ_KEYS = ["name", "industry", "products", "audience", "usp", "tone", "avoid"];
const EXE = process.platform === "win32" ? ".exe" : "";

function db() {
  const d = getDb();
  d.brain ||= {};
  d.brain.business ||= {};
  d.lab ||= {};
  d.lab.research ||= [];
  d.lab.videos ||= [];
  return d;
}

/* ---------------- công cụ máy ---------------- */
function binOf(pkg, name) {
  try {
    const p = (awaitImport(pkg) || "").toString();
    if (p && fs.existsSync(p)) return p;
  } catch {}
  for (const d of [path.join(os.homedir(), ".local", "bin"), path.join(os.homedir(), ".revidapi", "bin")]) {
    const f = path.join(d, name + EXE);
    if (fs.existsSync(f)) return f;
  }
  return name;
}
// ffmpeg-static / ffprobe-static (cài qua npm) là đường chuẩn cho máy khách.
const req = (await import("node:module")).createRequire(import.meta.url);
function awaitImport(pkg) {
  const m = req(pkg);
  return typeof m === "string" ? m : m.path;
}
export const FFMPEG = binOf("ffmpeg-static", "ffmpeg");
export const FFPROBE = binOf("ffprobe-static", "ffprobe");

function reaBin() {
  const home = path.join(os.homedir(), ".revidapi", "rea-video", ".venv");
  const f = process.platform === "win32" ? path.join(home, "Scripts", "rea-video.exe") : path.join(home, "bin", "rea-video");
  return process.env.REA_VIDEO_BIN || (fs.existsSync(f) ? f : "");
}

function toolPath() {
  const dirs = [path.dirname(FFMPEG), path.dirname(FFPROBE)].filter((d) => d !== ".");
  // rea-video gọi "ffprobe"/"ffmpeg" theo tên → đặt bản sao tên chuẩn vào một thư mục riêng.
  const shim = path.join(LAB_DIR, "_bin");
  fs.mkdirSync(shim, { recursive: true });
  for (const [src, name] of [[FFMPEG, "ffmpeg"], [FFPROBE, "ffprobe"]]) {
    const dst = path.join(shim, name + EXE);
    if (path.isAbsolute(src) && !fs.existsSync(dst)) { try { fs.copyFileSync(src, dst); fs.chmodSync(dst, 0o755); } catch {} }
  }
  return [shim, ...dirs, process.env.PATH].join(path.delimiter);
}

function run(cmd, args, { cwd, timeout = 30 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, PATH: toolPath() }, windowsHide: true });
    let out = "", err = "";
    p.stdout.on("data", (b) => { out += b; if (out.length > 2e6) out = out.slice(-1e6); });
    p.stderr.on("data", (b) => { err += b; if (err.length > 2e6) err = err.slice(-1e6); });
    const t = setTimeout(() => p.kill(), timeout);
    p.on("error", (e) => { clearTimeout(t); reject(e); });
    p.on("close", (code) => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error((err || out).trim().split("\n").slice(-4).join(" ").slice(0, 400) || `thoát mã ${code}`)); });
  });
}

export function status() {
  return { reaVideo: !!reaBin(), ffmpeg: FFMPEG, ffprobe: FFPROBE };
}

/* ---------------- hồ sơ doanh nghiệp ---------------- */
export function getBusiness() { return db().brain.business; }
export function saveBusiness(body) {
  const d = db();
  for (const k of BIZ_KEYS) if (k in body) d.brain.business[k] = String(body[k] || "").trim().slice(0, 1500);
  d.brain.business.at = nowIso();
  saveDb();
  return d.brain.business;
}

/* ---------------- AI Research ---------------- */
export function listResearch() { return db().lab.research.slice().reverse(); }
export function deleteResearch(rid) {
  const d = db(); d.lab.research = d.lab.research.filter((r) => r.id !== rid); saveDb(); return { ok: true };
}

export function startResearch({ topic, goal }) {
  topic = String(topic || "").trim().slice(0, 300);
  if (!topic) throw new Error("nhập chủ đề cần nghiên cứu");
  const d = db();
  const r = { id: id("rs"), topic, goal: String(goal || "").trim().slice(0, 500), status: "running", step: "Đang tìm nguồn…", sources: [], at: nowIso(), credits: 0 };
  d.lab.research.push(r);
  if (d.lab.research.length > 50) d.lab.research.shift();
  saveDb();
  doResearch(r).catch((e) => { r.status = "error"; r.error = e.message; saveDb(); log("warn", `nghiên cứu lỗi: ${e.message}`); });
  return r;
}

async function doResearch(r) {
  const s = await revid.api("POST", "/search/url", { keyword: r.topic, max_results: 6 }, { timeout: 60_000 });
  r.credits += 5;
  const urls = (s.urls || s.results || []).filter((u) => u.url).slice(0, 6);
  if (!urls.length) throw new Error("không tìm thấy nguồn nào cho chủ đề này");
  r.sources = urls.map((u) => ({ url: u.url, title: u.title || u.url, snippet: u.snippet || "" }));
  r.step = "Đang đọc nguồn…"; saveDb();
  let read = 0;
  for (const src of r.sources) {
    if (read >= 3) break;
    try {
      const c = await revid.api("POST", "/website/crawl", { url: src.url, mode: "article" }, { timeout: 90_000 });
      r.credits += 5;
      const text = String(c.markdown || c.content || "").replace(/\s+\n/g, "\n").trim();
      if (text.length < 200) continue;
      src.title = c.title || src.title;
      src.text = text.slice(0, 6000);
      read++;
    } catch (e) { src.error = e.message.slice(0, 120); }
  }
  r.step = "AI đang tổng hợp…"; saveDb();
  const docs = r.sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.url}\n${s.text || s.snippet}`).join("\n\n---\n\n");
  const { text, credits } = await javis.ai([
    { role: "system", content: "Bạn là chuyên viên nghiên cứu nội dung mạng xã hội cho doanh nghiệp Việt Nam. Chỉ dùng thông tin có trong nguồn; con số nào cũng phải ghi [số nguồn]. Không bịa số liệu.\n\n" + (javis.context() || "") },
    { role: "user", content: `Chủ đề: ${r.topic}\n${r.goal ? "Mục tiêu bài đăng: " + r.goal + "\n" : ""}\nNguồn:\n${docs}\n\nTrả lời bằng tiếng Việt, đúng 3 phần với tiêu đề:\n## Tóm tắt\n5-8 gạch đầu dòng điều quan trọng nhất, có [số nguồn].\n## Góc viết\n3 góc viết phù hợp doanh nghiệp, mỗi góc 1 dòng.\n## Bài đăng\nMột bài Facebook hoàn chỉnh 120-220 chữ theo góc tốt nhất, giọng thương hiệu, có câu mở gây chú ý, không ghi [số nguồn] trong bài, cuối bài 3-5 hashtag.` },
  ]);
  r.credits += credits;
  r.report = text;
  r.post = (text.split(/^##\s*Bài đăng\s*$/m)[1] || "").trim();
  for (const s of r.sources) delete s.text;
  r.status = "done"; r.step = ""; r.doneAt = nowIso();
  saveDb();
}

/* ---------------- Video Lab ---------------- */
export function listVideos() { return db().lab.videos.slice().reverse(); }
const findVideo = (vid) => { const v = db().lab.videos.find((x) => x.id === vid); if (!v) throw new Error("không thấy video"); return v; };

export function deleteVideo(vid) {
  const d = db(); const v = findVideo(vid);
  d.lab.videos = d.lab.videos.filter((x) => x !== v); saveDb();
  if (/^lv_[\w-]+$/.test(v.id)) fs.rmSync(path.join(LAB_DIR, v.id), { recursive: true, force: true });
  return { ok: true };
}

/** Tìm link video trong kết quả /v1/download (định dạng khác nhau theo nền tảng). */
function pickVideoUrl(o) {
  const urls = [];
  (function walk(x, k = "") {
    if (!x) return;
    if (typeof x === "string") { if (/^https?:\/\//.test(x)) urls.push({ k, u: x }); return; }
    if (Array.isArray(x)) return x.forEach((y) => walk(y, k));
    if (typeof x === "object") for (const [kk, vv] of Object.entries(x)) walk(vv, kk);
  })(o);
  const score = ({ k, u }) => (/h264/i.test(k) ? 6 : 0) + (/video|play|download|nowm|hd|url/i.test(k) ? 3 : 0) + (/\.mp4/i.test(u) ? 4 : 0) - (/cover|thumb|avatar|music|audio|\.(jpe?g|png|webp|mp3)/i.test(k + u) ? 10 : 0);
  return urls.sort((a, b) => score(b) - score(a))[0]?.u;
}

export function addVideo({ url, dataUrl, name }) {
  const v = { id: id("lv"), source: url ? String(url).trim() : String(name || "tệp tải lên").slice(0, 120), status: "running", step: "Đang lấy video…", at: nowIso(), credits: 0 };
  const dir = path.join(LAB_DIR, v.id);
  fs.mkdirSync(dir, { recursive: true });
  if (dataUrl) {
    const m = String(dataUrl).match(/^data:video\/[\w.+-]+;base64,(.+)$/);
    if (!m) throw new Error("tệp phải là video");
    fs.writeFileSync(path.join(dir, "src.mp4"), Buffer.from(m[1], "base64"));
  } else if (!/^https?:\/\//.test(v.source)) throw new Error("dán link video hoặc chọn tệp");
  db().lab.videos.push(v); saveDb();
  analyze(v, dir, !dataUrl).catch((e) => { v.status = "error"; v.error = e.message; v.step = ""; saveDb(); log("warn", `video lab lỗi: ${e.message}`); });
  return v;
}

async function analyze(v, dir, needDownload) {
  const src = path.join(dir, "src.mp4");
  if (needDownload) {
    const j = await revid.api("POST", "/download", { url: v.source }, { timeout: 180_000 });
    v.credits += 5;
    const u = pickVideoUrl(j);
    if (!u) throw new Error("nguồn không trả link video (link riêng tư hoặc nền tảng chưa hỗ trợ)");
    const r = await http.get(u, { timeout: 300_000, headers: { "user-agent": "Mozilla/5.0" }, responseType: "arraybuffer" });
    if (r.status >= 400) throw new Error(`tải video lỗi ${r.status}`);
    fs.writeFileSync(src, Buffer.from(r.data));
  }
  const rea = reaBin();
  if (!rea) throw new Error("ChannelCue chưa tìm thấy bộ phân tích rea-video trên máy");
  v.step = "Đang phân tích cảnh, chữ, nhịp (1-3 phút)…"; saveDb();
  const out = path.join(dir, "out");
  await run(rea, ["decompose", src, "-o", out, "--lang", "en", "--no-vlm", "--no-stems"]);
  const md = path.join(out, "VIDEO.md");
  v.summary = fs.existsSync(md) ? fs.readFileSync(md, "utf8").slice(0, 20000) : "";
  try {
    const b = JSON.parse(fs.readFileSync(path.join(out, "breakdown.json"), "utf8"));
    v.meta = { duration: b.meta?.duration ?? b.duration, shots: (b.shots || []).length };
  } catch {}
  v.status = "done"; v.step = ""; v.doneAt = nowIso();
  saveDb();
}

/** AI đọc bản phân tích + hồ sơ doanh nghiệp → kịch bản làm lại cho chủ đề mới. */
export async function remakeScript(vid, { topic }) {
  const v = findVideo(vid);
  if (v.status !== "done") throw new Error("video chưa phân tích xong");
  topic = String(topic || "").trim().slice(0, 400);
  if (!topic) throw new Error("nhập chủ đề/sản phẩm cho video mới");
  const { text, credits } = await javis.ai([
    { role: "system", content: "Bạn là đạo diễn video ngắn. Học CẤU TRÚC và NHỊP của video mẫu, không chép hình, nhân vật, câu chữ. Chỉ nói điều đúng với doanh nghiệp.\n\n" + (javis.context() || "") },
    { role: "user", content: `Bản phân tích video mẫu:\n${v.summary.slice(0, 12000)}\n\nChủ đề video mới: ${topic}\n\nTrả về DUY NHẤT JSON: {"hook":"câu mở 3 giây","caption":"caption đăng kèm, có hashtag","shots":[{"duration":4,"text":"chữ/lời trên màn hình","prompt":"mô tả hình bằng tiếng Anh cho AI tạo video, dọc 9:16"}]}. Số cảnh 3-6, mỗi cảnh 3-8 giây, giữ nhịp như mẫu.` },
  ]);
  const m = text.match(/\{[\s\S]*\}/);
  let plan;
  try { plan = JSON.parse(m[0]); } catch { throw new Error("AI trả kịch bản sai định dạng, bấm lại"); }
  // KHÔNG ép thời lượng ở đây: bảng giá thật quyết định (kling-3.0-video có 3s, đa số 5/10/15s).
  // Render sẽ hỏi models.priceVideo và dùng đúng giá trị có thật.
  plan.shots = (plan.shots || []).slice(0, 6).map((s) => ({ duration: Number(s.duration) || null, text: String(s.text || ""), prompt: String(s.prompt || "") })).filter((s) => s.prompt);
  if (!plan.shots.length) throw new Error("kịch bản không có cảnh nào, bấm lại");
  v.remake = { topic, ...plan, credits, at: nowIso() };
  v.credits += credits;
  saveDb();
  return v;
}

/** Giá mỗi cảnh giờ lấy từ bảng giá live; hằng số này giữ lại chỉ để tương thích UI cũ. */
export const VIDEO_CREDITS_PER_SHOT = null;

/** Dựng thật: mỗi cảnh một lượt video AI rồi nối bằng ffmpeg. Tốn credit — UI đã hỏi xác nhận. */
export function renderRemake(vid, { confirm, model }) {
  const v = findVideo(vid);
  if (!v.remake?.shots?.length) throw new Error("chưa có kịch bản");
  if (!confirm) throw new Error("cần xác nhận trước khi tiêu credit");
  if (v.render?.status === "running") throw new Error("đang dựng rồi");
  v.render = { status: "running", step: "Bắt đầu…", at: nowIso() };
  saveDb();
  (async () => {
    const dir = path.join(LAB_DIR, v.id);
    const parts = [];
    for (const [i, s] of v.remake.shots.entries()) {
      v.render.step = `Tạo cảnh ${i + 1}/${v.remake.shots.length}…`; saveDb();
      const M = await import("./models.js");
      const useModel = await M.matchVideo(model || null);
      // Lấy giá + thời lượng CÓ THẬT gần nhất, không làm tròn im lặng.
      const opts = (await M.catalog()).video.find((x) => x.id === useModel)?.durations || [];
      const want = Number(s.duration) || opts[0] || 5;
      const dur = opts.length ? (opts.includes(want) ? want : opts.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), opts[0])) : want;
      const price = await M.priceVideo(useModel, { duration: dur });
      if (price?.credits) await M.assertAffordable(price.credits, `cảnh ${i + 1} (${useModel} ${dur}s)`);
      const r = await revid.generateVideo({ prompt: s.prompt, duration: dur, model: useModel, aspect_ratio: "9:16" });
      v.credits += Number(r.credits ?? price?.credits ?? 0);
      v.render.model = useModel;
      v.render.duration = dur;
      parts.push(path.join(revid.MEDIA_DIR, r.mediaId));
    }
    v.render.step = "Đang nối cảnh…"; saveDb();
    const list = path.join(dir, "ghep.txt");
    fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
    const name = `${id("m")}.mp4`;
    await run(FFMPEG, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an", path.join(revid.MEDIA_DIR, name)], { timeout: 10 * 60_000 });
    Object.assign(v.render, { status: "done", step: "", url: `/media/${name}`, doneAt: nowIso() });
    saveDb();
  })().catch((e) => { Object.assign(v.render, { status: "error", error: e.message, step: "" }); saveDb(); });
  return v;
}

const TYPES = { ".html": "text/html; charset=utf-8", ".md": "text/plain; charset=utf-8", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".css": "text/css", ".js": "text/javascript" };
/** Đường dẫn tệp kết quả an toàn cho /lab/<id>/<tệp>. */
export function labFile(vid, rel) {
  if (!/^lv_[\w-]+$/.test(vid)) return null;
  const base = path.join(LAB_DIR, vid, "out");
  const full = path.resolve(base, decodeURIComponent(rel || "report.html"));
  if (!full.startsWith(base + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  return { full, type: TYPES[path.extname(full).toLowerCase()] || "application/octet-stream" };
}
