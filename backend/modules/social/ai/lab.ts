import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { DATA_DIR, getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso } from "../../../infrastructure/util.js";
import { MEDIA_DIR, saveMediaBuffer } from "../../../infrastructure/media.js";
import { buildVideoGenerationPrompt, withVideoDirectorSystemPrompt } from "../../../infrastructure/video-prompt.js";
import { readContent } from "../../../../shared/post-content.js";
import * as javis from "./javis.js";
import { killTree } from "./agy.js";
import { isTransientStatusText } from "./webchat/common.js";
import { askWebChat, makeWebMedia, resolveTextPurpose } from "./webchat/run.js";

/**
 * AI Research (tìm + đọc nguồn rồi viết bài), Hồ sơ doanh nghiệp, Video Lab
 * (phân tích video bằng rea-video chạy trên máy, rồi AI viết kịch bản làm lại / dựng lại).
 */
const LAB_DIR = path.join(DATA_DIR, "lab");
import { readBusinessProfile, tourPostProblem, updateBusinessBrand } from "../../chat-hub/public-api.mjs";
import { capCurrentField, fieldStamp, inCurrentField } from "../../../infrastructure/fields.js";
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
function binOf(find: () => string, name: string) {
  try {
    const p = find();
    if (p && fs.existsSync(p)) return p;
  } catch {}
  for (const d of [path.join(os.homedir(), ".local", "bin"), path.join(os.homedir(), ".channelcue", "bin")]) {
    const f = path.join(d, name + EXE);
    if (fs.existsSync(f)) return f;
  }
  return name;
}
// Đường chuẩn cho máy khách: ffmpeg-static, và ffprobe đi kèm Remotion (gói compositor theo hệ điều hành).
const req = (await import("node:module")).createRequire(import.meta.url);
function awaitImport(pkg: string) {
  const m = req(pkg);
  return typeof m === "string" ? m : m.path;
}
function remotionFfprobe() {
  const scope = path.dirname(path.dirname(req.resolve("@remotion/cli/package.json")));
  const dir = fs.readdirSync(scope).find((d) => d.startsWith("compositor-") && fs.existsSync(path.join(scope, d, "ffprobe" + EXE)));
  return dir ? path.join(scope, dir, "ffprobe" + EXE) : "";
}
export const FFMPEG = binOf(() => String(awaitImport("ffmpeg-static") || ""), "ffmpeg");
export const FFPROBE = binOf(remotionFfprobe, "ffprobe");

function reaBin() {
  const home = path.join(os.homedir(), ".channelcue", "rea-video", ".venv");
  const f = process.platform === "win32" ? path.join(home, "Scripts", "rea-video.exe") : path.join(home, "bin", "rea-video");
  return process.env.REA_VIDEO_BIN || (fs.existsSync(f) ? f : "");
}

export function toolPath() {
  const dirs = [path.dirname(FFMPEG), path.dirname(FFPROBE)].filter((d) => d !== ".");
  // rea-video gọi "ffmpeg" theo tên → đặt bản sao tên chuẩn vào một thư mục riêng.
  // ffprobe cần các DLL nằm cạnh nó nên không sao chép: thư mục của nó đã có trong PATH.
  const shim = path.join(LAB_DIR, "_bin");
  fs.mkdirSync(shim, { recursive: true });
  fs.rmSync(path.join(shim, "ffprobe" + EXE), { force: true }); // bản sao 4.0 của ffprobe-static từ lần cài cũ
  const dst = path.join(shim, "ffmpeg" + EXE);
  if (path.isAbsolute(FFMPEG) && !fs.existsSync(dst)) { try { fs.copyFileSync(FFMPEG, dst); fs.chmodSync(dst, 0o755); } catch {} }
  return [shim, ...dirs, process.env.PATH].join(path.delimiter);
}

function run(cmd: string, args: string[], { cwd, timeout = 30 * 60_000 }: {cwd?: string; timeout?: number} = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, PATH: toolPath() }, windowsHide: true });
    let out = "", err = "";
    p.stdout.on("data", (b) => { out += b; if (out.length > 2e6) out = out.slice(-1e6); });
    p.stderr.on("data", (b) => { err += b; if (err.length > 2e6) err = err.slice(-1e6); });
    const t = setTimeout(() => killTree(p), timeout); // Windows: kill() chỉ dừng cha
    p.on("error", (e) => { clearTimeout(t); reject(e); });
    p.on("close", (code) => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error((err || out).trim().split("\n").slice(-4).join(" ").slice(0, 400) || `thoát mã ${code}`)); });
  });
}

export function status() {
  return { reaVideo: !!reaBin(), ffmpeg: FFMPEG, ffprobe: FFPROBE };
}

/* ---------------- hồ sơ doanh nghiệp ---------------- */
export function getBusiness() {
  const profile = readBusinessProfile();
  return profile === undefined ? db().brain.business : profile ?? {};
}
export function saveBusiness(body: unknown) { return updateBusinessBrand(body); }

/* ---------------- AI Research ---------------- */
export function listResearch() { return db().lab.research.filter(inCurrentField).map((r: { post?: string }) => ({ ...r, warning: tourPostProblem(r.post ?? "") })).reverse(); }
export function deleteResearch(rid: string) {
  const d = db(); d.lab.research = d.lab.research.filter((r: { id: string; fieldId?: string }) => r.id !== rid || !inCurrentField(r)); saveDb(); return { ok: true };
}

export function startResearch({ topic, goal, contentType, channels }: { topic: string; goal: string; contentType?: unknown; channels?: unknown }) {
  topic = String(topic || "").trim().slice(0, 300);
  if (!topic) throw new Error("nhập chủ đề cần nghiên cứu");
  const content = readContent(contentType, channels);
  const d = db();
  const r = { id: id("rs"), topic, goal: String(goal || "").trim().slice(0, 500), status: "running", step: "Đang tìm nguồn…", sources: [], at: nowIso(), credits: 0, ...content, ...fieldStamp() };
  d.lab.research.push(r);
  capCurrentField(d.lab.research, 50, "last");
  saveDb();
  doResearch(r).catch((e) => { r.status = "error"; r.step = ""; Object.assign(r, {error: e.message}); saveDb(); log("warn", `nghiên cứu lỗi: ${e.message}`); });
  return r;
}

async function doResearch(r: Record<string, any>) {
  r.step = "AI đang nghiên cứu & tổng hợp…"; saveDb();
  const prompt = [
    "Bạn là chuyên viên nghiên cứu nội dung mạng xã hội cho doanh nghiệp Việt Nam. Hãy dùng khả năng tìm kiếm web (nếu có) và kiến thức cập nhật, không bịa số liệu.",
    javis.context() || "",
    `Chủ đề: ${r.topic}`,
    r.goal ? `Mục tiêu bài đăng: ${r.goal}` : "",
    "Trả lời bằng tiếng Việt với hai mục Markdown: ## Tóm tắt và ## Góc viết. Tóm tắt 5–8 điểm chính, đề xuất 3 góc viết. Chỉ nghiên cứu, chưa soạn bài.",
  ].filter(Boolean).join("\n\n");
  const { text, provider } = await askWebChat(prompt, { purpose: resolveTextPurpose("research"), task: "market-research", timeoutMs: 300_000 });
  if (!text.trim() || isTransientStatusText(text)) {
    throw new Error(`AI mới trả về trạng thái tạm ("${text.trim().slice(0, 80)}") chưa hoàn tất báo cáo — hãy thử lại`);
  }
  r.provider = provider;
  r.report = text;
  r.step = "Đang viết bài từ kết quả nghiên cứu…";
  saveDb();
  const post = await javis.composePost({ topic: r.topic, extra: r.goal, contentType: r.contentType, channels: r.channels }, text);
  r.post = post.text;
  r.writeProvider = post.provider;
  r.status = "done"; r.step = ""; r.doneAt = nowIso();
  saveDb();
}

/* ---------------- Video Lab ---------------- */
export function listVideos() { return db().lab.videos.filter(inCurrentField).reverse(); }
const findVideo = (vid: string) => { const v = db().lab.videos.find((x: { id: string; fieldId?: string }) => x.id === vid && inCurrentField(x)); if (!v) throw new Error("không thấy video"); return v; };

export function deleteVideo(vid: string) {
  const d = db(); const v = findVideo(vid);
  d.lab.videos = d.lab.videos.filter((x: Record<string, any>) => x !== v); saveDb();
  if (/^lv_[\w-]+$/.test(v.id)) fs.rmSync(path.join(LAB_DIR, v.id), { recursive: true, force: true });
  return { ok: true };
}

export function addVideo({ dataUrl, name }: { dataUrl: string; name?: string }) {
  if (!dataUrl) throw new Error("hãy chọn tệp video từ máy để phân tích");
  const v = { id: id("lv"), source: String(name || "tệp tải lên").slice(0, 120), status: "running", step: "Đang chuẩn bị video…", at: nowIso(), credits: 0, ...fieldStamp() };
  const dir = path.join(LAB_DIR, v.id);
  fs.mkdirSync(dir, { recursive: true });
  const m = String(dataUrl).match(/^data:video\/[\w.+-]+;base64,(.+)$/);
  if (!m) throw new Error("tệp phải là video");
  fs.writeFileSync(path.join(dir, "src.mp4"), Buffer.from(m[1], "base64"));
  db().lab.videos.push(v); saveDb();
  analyze(v, dir).catch((e) => { v.status = "error"; Object.assign(v, {error: e.message}); v.step = ""; saveDb(); log("warn", `video lab lỗi: ${e.message}`); });
  return v;
}

async function analyze(v: Record<string, any>, dir: string) {
  const src = path.join(dir, "src.mp4");
  const rea = reaBin();
  if (!rea) throw new Error("ChannelCue chưa tìm thấy bộ phân tích rea-video trên máy");
  v.step = "Đang phân tích cảnh, chữ, nhịp (1-3 phút)…"; saveDb();
  const out = path.join(dir, "out");
  await run(rea, ["decompose", src, "-o", out, "--lang", "en", "--no-vlm", "--no-stems"]);
  Object.assign(v, readReport(out));
  v.status = "done"; v.step = ""; v.doneAt = nowIso();
  saveDb();
}

/** VIDEO.md của rea-video chỉ là trang đầu: mốc cảnh và chữ nằm ở tệp con. AI chỉ nhận đoạn đầu tóm tắt nên xếp phần cần nhất lên trước. */
export function readReport(out: string): { summary: string; meta?: { duration?: number; shots: number } } {
  const read = (file: string) => {
    const full = path.join(out, file);
    return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
  };
  const summary = [
    read("VIDEO.md").split(/^## Next steps/m)[0], // phần sau là lệnh và mục lục cho công cụ khác
    ...["timeline", "packaging", "sound", "content"].map((part) => read(`video/${part}.md`)),
  ].map((text) => text.trim()).filter(Boolean).join("\n\n").slice(0, 20000);
  try {
    const b = JSON.parse(read("breakdown.json"));
    return { summary, meta: { duration: b.source?.duration, shots: (b.shots || []).length } };
  } catch {
    return { summary };
  }
}

/** AI đọc bản phân tích + hồ sơ doanh nghiệp → kịch bản làm lại cho chủ đề mới. */
export async function remakeScript(vid: string, { topic }: { topic: string }) {
  const v = findVideo(vid);
  if (v.status !== "done") throw new Error("video chưa phân tích xong");
  topic = String(topic || "").trim().slice(0, 400);
  if (!topic) throw new Error("nhập chủ đề/sản phẩm cho video mới");
  const { text, credits } = await javis.ai([
    { role: "system", content: withVideoDirectorSystemPrompt("Bạn là đạo diễn video ngắn. Học CẤU TRÚC và NHỊP của video mẫu, không chép hình, nhân vật, câu chữ. Chỉ nói điều đúng với doanh nghiệp.\n\n" + (javis.context() || "")) },
    { role: "user", content: `Bản phân tích video mẫu:\n${v.summary.slice(0, 12000)}\n\nChủ đề video mới: ${topic}\n\nTrả về DUY NHẤT JSON: {"hook":"câu mở 3 giây","caption":"caption đăng kèm, có hashtag","shots":[{"duration":4,"text":"chữ/lời trên màn hình","prompt":"mô tả hình bằng tiếng Anh cho AI tạo video, dọc 9:16"}]}. Số cảnh 3-6, mỗi cảnh 3-8 giây, giữ nhịp như mẫu.` },
  ], undefined, "video-script");
  const m = text.match(/\{[\s\S]*\}/);
  let plan;
  try { plan = JSON.parse(m?.[0] ?? ""); } catch { throw new Error("AI trả kịch bản sai định dạng, bấm lại"); }
  // KHÔNG ép thời lượng ở đây: bảng giá thật quyết định (kling-3.0-video có 3s, đa số 5/10/15s).
  // Render sẽ hỏi models.priceVideo và dùng đúng giá trị có thật.
  plan.shots = (plan.shots || []).slice(0, 6).map((s: Record<string, any>) => ({ duration: Number(s.duration) || null, text: String(s.text || ""), prompt: String(s.prompt || "") })).filter((s: Record<string, any>) => s.prompt);
  if (!plan.shots.length) throw new Error("kịch bản không có cảnh nào, bấm lại");
  v.remake = { topic, ...plan, credits, at: nowIso() };
  v.credits += credits;
  saveDb();
  return v;
}

/** Dựng thật: mỗi cảnh một lượt video AI qua trình duyệt rồi nối bằng ffmpeg. */
export function renderRemake(vid: string, media = makeWebMedia) {
  const v = findVideo(vid);
  if (!v.remake?.shots?.length) throw new Error("chưa có kịch bản");
  if (v.render?.status === "running") throw new Error("đang dựng rồi");
  // Dựng lại bản đã xong nghĩa là muốn cảnh mới; còn lại dùng tiếp các cảnh đã tạo, không tốn thêm lượt AI.
  if (v.render?.status === "done") for (const s of v.remake.shots) delete s.mediaId;
  v.render = { status: "running", step: "Bắt đầu…", at: nowIso() };
  saveDb();
  (async () => {
    const dir = path.join(LAB_DIR, v.id);
    const parts: string[] = [];
    for (const [i, s] of v.remake.shots.entries()) {
      if (s.mediaId && fs.existsSync(path.join(MEDIA_DIR, s.mediaId))) { parts.push(path.join(MEDIA_DIR, s.mediaId)); continue; }
      v.render.step = `Tạo cảnh ${i + 1}/${v.remake.shots.length} bằng AI trình duyệt…`; saveDb();
      const dur = Math.max(5, Math.min(10, Math.round(Number(s.duration) || 5)));
      const r = await media(
        "video",
        buildVideoGenerationPrompt(s.prompt, { duration: dur, aspectRatio: "9:16", mode: "single" }),
      );
      const saved = saveMediaBuffer(r.buf, r.type);
      v.render.model = r.provider;
      v.render.duration = dur;
      s.mediaId = saved.mediaId; saveDb();
      parts.push(path.join(MEDIA_DIR, saved.mediaId));
    }
    v.render.step = "Đang nối cảnh…"; saveDb();
    const list = path.join(dir, "ghep.txt");
    fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
    const name = `${id("m")}.mp4`;
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    await run(FFMPEG, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an", path.join(MEDIA_DIR, name)], { timeout: 10 * 60_000 });
    Object.assign(v.render, { status: "done", step: "", url: `/media/${name}`, doneAt: nowIso() });
    saveDb();
  })().catch((e) => { Object.assign(v.render, { status: "error", error: e.message, step: "" }); saveDb(); });
  return v;
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".md": "text/plain; charset=utf-8", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".css": "text/css", ".js": "text/javascript" };
/** Đường dẫn tệp kết quả an toàn cho /lab/<id>/<tệp>. */
export function labFile(vid: string, rel: string) {
  if (!/^lv_[\w-]+$/.test(vid)) return null;
  const base = path.join(LAB_DIR, vid, "out");
  const full = path.resolve(base, decodeURIComponent(rel || "report.html"));
  if (!full.startsWith(base + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  return { full, type: TYPES[path.extname(full).toLowerCase()] || "application/octet-stream" };
}
