import fs from 'node:fs';
import path from 'node:path';
import { PRODUCTS_DIR } from './service.mjs';

type GridSize = 3 | 4 | 5;
export const gridLabelOf = (n: GridSize) => `${n}×${n}`;
export const gridCodeOf = (n: GridSize) => `${n}x${n}`;

export function productStoryboardSpec(duration: number): {
  gridSize: GridSize;
  sheetCount: 1 | 2;
  scenesPerSheet: 9 | 16 | 25;
  expectedScenes: 9 | 16 | 25 | 32;
  gridLabel: string;
  gridCode: string;
} {
  const gridSize: GridSize = duration <= 15 ? 3 : duration === 60 ? 5 : 4;
  const sheetCount: 1 | 2 = 1;
  const scenesPerSheet = (gridSize * gridSize) as 9 | 16 | 25;
  const expectedScenes = (sheetCount * scenesPerSheet) as 9 | 16 | 25 | 32;
  return {
    gridSize,
    sheetCount,
    scenesPerSheet,
    expectedScenes,
    gridLabel: gridLabelOf(gridSize),
    gridCode: gridCodeOf(gridSize),
  };
}

/** Ảnh tham chiếu đã chỉ định mà thiếu tệp thì dừng, không gửi AI bản thiếu ảnh. Tên không phải ảnh (clip, logo) thì bỏ qua. */
export function referenceImages(dir: string, names: unknown): string[] {
  const files = (Array.isArray(names) ? names : [])
    .filter((n): n is string => typeof n === 'string' && /\.(jpe?g|png|webp)$/i.test(n))
    .map((n) => path.basename(n));
  const missing = files.find((n) => !dir || !fs.existsSync(path.join(dir, n)));
  if (missing) throw Object.assign(new Error(`Không thấy ảnh tham chiếu ${missing}, hãy chọn lại ảnh rồi thử lại`), { status: 400 });
  return files.map((n) => path.join(dir, n));
}

/** Thời lượng từng cảnh theo nhịp AI đề xuất, co giãn để tổng vẫn đúng thời lượng video. */
export function sceneDurations(wanted: unknown[], count: number, total: number): number[] {
  const even = total / count;
  const raw = Array.from({ length: count }, (_, i) => {
    const d = Number(wanted[i]);
    return d > 0 ? Math.min(even * 3, Math.max(even / 2, d)) : even;
  });
  const scale = total / raw.reduce((sum, d) => sum + d, 0);
  return raw.map((d) => Number((d * scale).toFixed(2)));
}

export function resolveGridSize(t: Record<string, any>, scenesLen = 0): GridSize {
  const explicit = Number(t.gridSize);
  if (explicit === 3 || explicit === 4 || explicit === 5) return explicit;
  const dur = Number(t.targetDuration);
  if (dur === 10 || dur === 15) return 3;
  if (dur === 60) return 5;
  if (dur === 30) return 4;
  if (scenesLen > 0 && scenesLen <= 9) return 3;
  return 4;
}

export const ASSET_CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

export async function readJsonBody(req: any, limit = 65536) {
  let body = '';
  req.setEncoding('utf8'); // giải mã liền mạch: gói tin có thể cắt giữa một ký tự nhiều byte
  for await (const c of req) {
    body += c;
    if (body.length > limit) throw Object.assign(new Error('Yêu cầu quá lớn'), { status: 413 });
  }
  try { return JSON.parse(body || '{}'); }
  catch { throw Object.assign(new Error('JSON hỏng'), { status: 400 }); }
}

/** Video sản phẩm gộp lời cả bảng (tới 25 cảnh × 300 ký tự) vào một đoạn. */
const MAX_NARRATION_CHARS = 8000;

export function buildRenderSpec(t: Record<string, any>, projectId: string) {
  const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
  const format = ['9:16', '1:1', '16:9'].includes(t.format) ? t.format : '9:16';
  const transitionStyle = ['auto', 'fade', 'slide', 'wipe', 'none'].includes(String(t.transitionStyle)) ? String(t.transitionStyle) : 'auto';
  if (!Array.isArray(t.scenes) || !t.scenes.length || t.scenes.length > 64) {
    throw Object.assign(new Error('Storyboard cần từ 1 đến 64 cảnh'), { status: 400 });
  }
  const dir = path.join(PRODUCTS_DIR, projectId);
  fs.mkdirSync(dir, { recursive: true });
  const resolveAsset = (fileName: unknown, label: string) => {
    if (!fileName || typeof fileName !== 'string') return undefined;
    const full = path.join(dir, path.basename(fileName));
    // Thiếu tệp mà vẫn dựng thì ra nền trống báo "hoàn tất".
    if (!fs.statSync(full, { throwIfNoEntry: false })?.isFile()) {
      throw Object.assign(new Error(`Thiếu tệp ${label}. Tải lại hoặc tạo lại trước khi xuất.`), { status: 400 });
    }
    return full;
  };
  const scenes = t.scenes.map((s: any, idx: number) => {
    const narration = String(s?.narration || '');
    // Không cắt im lặng: phần cuối (thường là CTA) sẽ mất khỏi giọng đọc và phụ đề.
    if (narration.length > MAX_NARRATION_CHARS) {
      throw Object.assign(new Error(`Lời thoại cảnh ${idx + 1} dài ${narration.length} ký tự, tối đa ${MAX_NARRATION_CHARS}. Hãy rút gọn hoặc tách cảnh.`), { status: 400 });
    }
    return {
      id: String(s?.id || `scene-${idx}`),
      duration: Math.max(0.4, Math.min(30, Number(s?.duration) || 3)),
      narration,
      mediaType: s?.mediaType === 'video' ? 'video' : s?.mediaType === 'image' ? 'image' : 'none',
      mediaFile: resolveAsset(s?.mediaFileName, `của cảnh ${idx + 1}`),
      fitClip: s?.fitClip === true,
    };
  });
  const hookText = typeof t.hookText === 'string' && t.hookText.trim() ? t.hookText.trim().slice(0, 40) : undefined;
  return {
    dir,
    spec: {
      projectId,
      createType,
      format,
      transitionStyle,
      pauseSeconds: createType === 'product' || createType === 'long' ? 0 : 0.25,
      language: String(t.language || 'vi'),
      musicVolume: Math.min(1, Math.max(0, Number.isFinite(Number(t.musicVolume ?? NaN)) ? Number(t.musicVolume) : 0.25)),
      includeSubtitles: t.includeSubtitles !== false,
      voiceover: t.voiceover === true,
      keepClipAudio: t.keepClipAudio !== false,
      logoFile: resolveAsset(t.logoFileName, 'logo'),
      musicFile: resolveAsset(t.musicFileName, 'nhạc nền'),
      ...(hookText ? { hookText } : {}),
      scenes,
    },
  };
}
