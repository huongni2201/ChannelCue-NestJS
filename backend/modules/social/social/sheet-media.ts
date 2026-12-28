import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { MEDIA_DIR } from "../../../infrastructure/media.js";

interface SheetFile { id: string; rev: string; size: number; type: string; name?: string }
interface SheetProgress { done: boolean; offset: number }

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov" };
const MAX_FILE = 1024 ** 3;
const KEEP_FREE = 1024 ** 3; // chừa chỗ cho SQLite và bản sao lưu
const STALE_PART_MS = 7 * 86_400_000;

export function checkSheetFile(input: unknown): SheetFile {
  const f = (input || {}) as Record<string, unknown>;
  const id = String(f.id ?? ""), rev = String(f.rev ?? ""), type = String(f.type ?? ""), size = Number(f.size);
  const name = String(f.name ?? "").slice(0, 200);
  const label = name || "tệp";
  if (!/^[\w-]{5,200}$/.test(id) || !rev || rev.length > 100) throw new Error("link Drive không hợp lệ");
  if (!Object.hasOwn(EXT, type)) throw new Error(`${label}: chỉ nhận PNG, JPG, WEBP, MP4, MOV (ảnh HEIC của iPhone cần đổi sang JPG)`);
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error(`${label}: tệp rỗng hoặc không đọc được dung lượng`);
  if (size > MAX_FILE) throw new Error(`${label}: tệp lớn hơn 1GB`);
  return { id, rev, size, type, ...(name ? { name } : {}) };
}

export function sheetMediaName(f: SheetFile): string {
  const hash = crypto.createHash("sha1").update(`${f.id}:${f.rev}:${f.size}`).digest("hex").slice(0, 20);
  return `sheet-${hash}.${EXT[f.type]}`;
}

const sizeOf = (file: string) => (fs.existsSync(file) ? fs.statSync(file).size : -1);

export function sheetMediaProgress(f: SheetFile): SheetProgress {
  const file = path.join(MEDIA_DIR, sheetMediaName(f));
  if (sizeOf(file) === f.size) return { done: true, offset: f.size };
  return { done: false, offset: Math.max(0, sizeOf(file + ".part")) };
}

function diskFree() {
  const s = fs.statfsSync(MEDIA_DIR);
  return s.bavail * s.bsize;
}

/** Drive đổi bản thì tên tệp đổi, phần tải dở của bản cũ không còn ai ghi tiếp. */
function removeStaleParts() {
  for (const name of fs.readdirSync(MEDIA_DIR)) {
    if (!/^sheet-.*\.part$/.test(name)) continue;
    const file = path.join(MEDIA_DIR, name);
    try {
      if (Date.now() - fs.statSync(file).mtimeMs > STALE_PART_MS) fs.rmSync(file);
    } catch { /* đang bị khoá: lượt sau xoá */ }
  }
}

/** Đồng bộ từ lúc đọc kích thước đến lúc ghi, để hai request cho cùng tệp không chen nhau. */
export function appendSheetChunk(f: SheetFile, offset: number, chunk: Buffer, freeBytes: () => number = diskFree): SheetProgress {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const now = sheetMediaProgress(f);
  if (now.done || offset !== now.offset) return now;
  if (offset + chunk.length > f.size) throw new Error("khúc gửi lên lớn hơn kích thước tệp đã khai");
  if (offset === 0) removeStaleParts(); // dọn trước khi đo chỗ trống
  if (offset === 0 && freeBytes() < f.size + KEEP_FREE) throw new Error("ổ đĩa của máy sắp hết chỗ trống");
  const file = path.join(MEDIA_DIR, sheetMediaName(f));
  fs.appendFileSync(file + ".part", chunk);
  const next = offset + chunk.length;
  if (next < f.size) return { done: false, offset: next };
  fs.renameSync(file + ".part", file);
  return { done: true, offset: next };
}
