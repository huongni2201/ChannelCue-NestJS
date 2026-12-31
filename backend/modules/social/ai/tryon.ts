import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { RESOLUTIONS, type Resolution } from "../../../../shared/video-script.js";
import { FFMPEG } from "./lab.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso } from "../../../infrastructure/util.js";
import { MEDIA_DIR, saveMediaBuffer } from "../../../infrastructure/media.js";
import { makeWebMedia, resolveTryOnPurpose, webTryOnStatus } from "./webchat/run.js";
import { aiAccounts } from "./webchat/pool.js";
import type { Provider } from "./webchat/settings.js";

const TRYON_ASPECTS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"] as const;
type TryOnAspect = (typeof TRYON_ASPECTS)[number];

export const DEFAULT_TRYON_PROMPT =
  "A high-quality fashion editorial photo of the person from the first image wearing the exact outfit from the second image. " +
  "Keep the person's exact face, hairstyle, body proportions, skin tone, pose, and natural lighting consistent with the first image. " +
  "Transfer the garment's exact fabric texture, color, pattern, cut, and fit naturally onto the person. " +
  "Photorealistic, crisp details, studio-grade fashion photography. Only generate the image, no explanation.";

export interface TryOnJob {
  id: string;
  modelUrl: string;
  outfitUrl: string;
  aspectRatio: string;
  autoAspect: boolean;
  /** Cạnh ngắn (px) của ảnh lưu lại; lượt cũ không có. */
  resolution?: Resolution;
  note: string;
  customPrompt: string;
  prompt: string;
  status: "queued" | "running" | "done" | "error";
  provider?: Provider | "";
  url?: string;
  mediaId?: string;
  error?: string;
  createdAt: string;
  doneAt?: string;
}

interface TryOnLibraryItem {
  url: string;
  kind: "model" | "outfit" | "result" | "studio";
  label: string;
  createdAt: string;
}

function db() {
  const d = getDb();
  d.tryons ||= [];
  return d;
}

/** Giải mã URL cục bộ `/media/<file>` thành đường dẫn tệp hợp lệ trong MEDIA_DIR. */
export function resolveMediaFile(mediaUrl: string, fieldLabel: string): string {
  const raw = String(mediaUrl || "").trim();
  const m = /^\/media\/([\w.-]+)$/.exec(raw);
  if (!m) throw new Error(`${fieldLabel} không hợp lệ`);
  const file = path.join(MEDIA_DIR, m[1]);
  if (!fs.existsSync(file)) throw new Error(`không tìm thấy tệp ${fieldLabel}`);
  return file;
}

/** Dựng prompt thay đổi trang phục từ prompt mặc định/tuỳ chỉnh, ghi chú thêm và tỉ lệ khung hình. */
export function buildTryOnPrompt(opts: { aspectRatio?: string; note?: string; customPrompt?: string }): string {
  const aspect = TRYON_ASPECTS.includes(opts.aspectRatio as TryOnAspect) ? (opts.aspectRatio as TryOnAspect) : "9:16";
  const custom = String(opts.customPrompt || "").trim();
  const note = String(opts.note || "").trim();
  const parts = [custom || DEFAULT_TRYON_PROMPT];
  parts.push(`Target aspect ratio: ${aspect}.`);
  if (note) parts.push(`Additional styling notes: ${note}`);
  return parts.join("\n\n");
}

/** AI tự chọn cỡ ảnh nên phải phóng/thu sau khi tạo: cạnh ngắn đúng `shortSide` px. Phóng to không thêm chi tiết. */
export async function resizeImage(buf: Buffer, type: string, shortSide: Resolution): Promise<Buffer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-tryon-"));
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const input = path.join(dir, `in.${ext}`), output = path.join(dir, `out.${ext}`);
  try {
    fs.writeFileSync(input, buf);
    const scale = `scale='if(gt(iw,ih),-2,${shortSide})':'if(gt(iw,ih),${shortSide},-2)':flags=lanczos`;
    await promisify(execFile)(FFMPEG, ["-y", "-i", input, "-vf", scale, "-frames:v", "1", ...(ext === "jpg" ? ["-q:v", "2"] : []), output], { windowsHide: true, timeout: 60_000 });
    return fs.readFileSync(output);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function statusInfo() {
  const s = webTryOnStatus();
  // CLI (agy, codex) dùng lần đăng nhập trên máy, không có tài khoản trong app: sẵn sàng thì tính là 1.
  const accountCount = s.provider === "agy" || s.provider === "codex" ? Number(s.ready) : s.provider ? aiAccounts(s.provider).length : 0;
  return { ...s, accountCount };
}

export function list(): TryOnJob[] {
  return (db().tryons as TryOnJob[]).slice(0, 50);
}

/** Tập hợp ảnh gần đây (người mẫu, trang phục, kết quả thay đồ, ảnh Studio) để chọn nhanh trong Thư viện. */
export function library(): TryOnLibraryItem[] {
  const d = db();
  const seen = new Set<string>();
  const items: TryOnLibraryItem[] = [];
  const push = (url: string | undefined, kind: TryOnLibraryItem["kind"], label: string, createdAt: string) => {
    if (!url || !/^\/media\/[\w.-]+$/.test(url) || seen.has(url)) return;
    const file = path.join(MEDIA_DIR, url.slice("/media/".length));
    if (!fs.existsSync(file)) return;
    seen.add(url);
    items.push({ url, kind, label, createdAt });
  };

  for (const j of (d.tryons as TryOnJob[]) || []) {
    if (j.status === "done" && j.url) push(j.url, "result", j.note || "Kết quả thay đồ", j.doneAt || j.createdAt);
    push(j.modelUrl, "model", "Ảnh người mẫu", j.createdAt);
    push(j.outfitUrl, "outfit", "Ảnh trang phục", j.createdAt);
  }
  for (const s of (d.studio as any[]) || []) {
    if (s?.kind !== "video" && s?.status === "done" && s?.url) {
      push(s.url, "studio", String(s.prompt || "Ảnh Studio").slice(0, 60), s.doneAt || s.createdAt || nowIso());
    }
  }
  return items.slice(0, 60);
}

export function create(body: {
  modelUrl?: string;
  outfitUrl?: string;
  aspectRatio?: string;
  autoAspect?: boolean;
  resolution?: unknown;
  note?: string;
  customPrompt?: string;
}): TryOnJob {
  const modelUrl = String(body.modelUrl || "").trim();
  const outfitUrl = String(body.outfitUrl || "").trim();
  if (!modelUrl) throw new Error("hãy chọn ảnh người mẫu");
  if (!outfitUrl) throw new Error("hãy chọn ảnh trang phục");

  const modelFile = resolveMediaFile(modelUrl, "ảnh người mẫu");
  const outfitFile = resolveMediaFile(outfitUrl, "ảnh trang phục");

  const st = webTryOnStatus();
  if (!st.ready) throw new Error(st.problem || "chưa cấu hình AI web ở Cài đặt");

  const d = db();
  const active = (d.tryons as TryOnJob[]).some(
    (x) => (x.status === "running" || x.status === "queued") && Date.now() - Date.parse(x.createdAt) < 15 * 60_000,
  );
  if (active) throw new Error("đang có lượt thay trang phục khác chạy, đợi xong rồi bấm tiếp");

  const aspectRatio: TryOnAspect = TRYON_ASPECTS.includes(body.aspectRatio as TryOnAspect)
    ? (body.aspectRatio as TryOnAspect)
    : "9:16";
  const note = String(body.note || "").trim();
  const customPrompt = String(body.customPrompt || "").trim();
  const prompt = buildTryOnPrompt({ aspectRatio, note, customPrompt });

  const job: TryOnJob = {
    id: id("to"),
    modelUrl,
    outfitUrl,
    aspectRatio,
    autoAspect: body.autoAspect !== false,
    resolution: RESOLUTIONS.find((r) => r === body.resolution),
    note,
    customPrompt,
    prompt,
    status: "queued",
    provider: st.provider,
    createdAt: nowIso(),
  };

  d.tryons.unshift(job);
  d.tryons.length = Math.min(d.tryons.length, 100);
  saveDb("tryons");

  (async () => {
    try {
      job.status = "running";
      saveDb("tryons");
      const purpose = resolveTryOnPurpose();
      const r = await makeWebMedia("image", prompt, { files: [modelFile, outfitFile], purpose });
      let buf = r.buf;
      if (job.resolution) {
        // Đổi cỡ hỏng thì vẫn giữ ảnh gốc: lượt tạo đã tốn hạn mức.
        try { buf = await resizeImage(r.buf, r.type, job.resolution); } catch (e) {
          job.resolution = undefined;
          log("error", `Thay trang phục: không đổi được độ phân giải, giữ ảnh gốc. ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      const saved = saveMediaBuffer(buf, r.type);
      Object.assign(job, {
        status: "done",
        url: saved.url,
        mediaId: saved.mediaId,
        provider: r.provider,
        doneAt: nowIso(),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Object.assign(job, { status: "error", error: msg });
      log("error", `Thay trang phục: ${msg}`);
    }
    saveDb("tryons");
  })();

  return job;
}

export function remove(jobId: string) {
  const d = db();
  d.tryons = (d.tryons as TryOnJob[]).filter((x) => x.id !== jobId || x.status === "running");
  saveDb("tryons");
  return { ok: true };
}
