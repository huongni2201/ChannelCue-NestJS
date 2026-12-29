import fs from 'node:fs';
import path from 'node:path';
import { buildVideoGenerationPrompt } from '../../infrastructure/video-prompt.js';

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

const videoFormat = (value: unknown) => (['9:16', '1:1', '16:9'].includes(String(value)) ? String(value) : '9:16');
const oneLine = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);

/** AI video tự làm giọng đọc, phụ đề và nhạc theo các dòng "Lời thoại". */
function spokenRules(language: unknown): string[] {
  const name = language === 'en' ? 'English' : 'Vietnamese';
  return [
    `Audio: ${name} voice-over reading every "Lời thoại" line verbatim and in order, with light instrumental music and natural action sounds underneath.`,
    `Captions: burn in ${name} subtitles that match the voice-over word for word, large and easy to read near the bottom, with correct spelling and diacritics. Add no other on-screen text or price tags. Keep text already printed on the product.`,
  ];
}

/** Prompt video của một bảng storyboard. `hasEditor`: Antigravity sẽ thêm lời đọc và phụ đề sau, clip phải sạch. */
export function sheetVideoPrompt(t: Record<string, any>, provider: string, hasEditor: boolean): string {
  const scenesIn = Array.isArray(t.scenes) ? t.scenes : [];
  const gridSize = resolveGridSize(t, scenesIn.length);
  const scenes = scenesIn.slice(0, gridSize * gridSize);
  const topic = String(t.topic || '').trim().slice(0, 200);
  const spoken = !hasEditor && scenes.some((sc: any) => oneLine(sc?.narration));
  let clock = 0;
  const shots = scenes.map((sc: any, i: number) => {
    const sec = Math.max(0.4, Number(sc?.duration) || 1);
    const span = `${clock.toFixed(1)}–${(clock + sec).toFixed(1)}s`;
    clock += sec;
    const motion = String(sc?.motionPrompt || '').trim().slice(0, 350);
    // Ảnh lưới đã có bố cục: chỉ tả khung bằng chữ khi cảnh không có chuyển động.
    const action = motion || String(sc?.visualPrompt || '').trim().slice(0, 450);
    const line = spoken ? oneLine(sc?.narration) : '';
    return `Shot ${i + 1} (${span}, row ${Math.floor(i / gridSize) + 1} col ${(i % gridSize) + 1}): ${action}${line ? ` | Lời thoại: "${line}"` : ''}`;
  });
  const content = [
    `Video quảng cáo sản phẩm${topic ? ` "${topic}"` : ''}.`,
    `Ảnh đính kèm là storyboard lưới ${gridCodeOf(gridSize)} (${gridSize * gridSize} khung, đọc từ trái sang phải, từ trên xuống dưới). Video phải đi lần lượt qua đúng ${scenes.length} shot theo thứ tự, giữ nguyên sản phẩm, màu sắc, bố cục và ánh sáng của từng khung.`,
    'Shot 1 is the hook: clear subject movement from the very first frame.',
    'If a person appears, keep the same face, hair, body, outfit and accessories in every shot unless a shot changes them.',
    ...(spoken ? spokenRules(t.brief?.language) : [
      'Audio: light upbeat instrumental music and natural action sounds, no voice-over, no dialogue.',
      `No on-screen text, captions or price tags, even if a shot mentions them${hasEditor ? '; they are added in editing' : ''}. Keep text already printed on the product.`,
    ]),
    'Avoid: objects appearing or vanishing mid-shot, extra fingers, face changes, flickering fabric or surfaces.',
    'Chi tiết từng shot:',
    ...shots,
  ].join('\n');
  return buildVideoGenerationPrompt(content, {
    duration: Math.round(clock),
    aspectRatio: videoFormat(t.format),
    mode: 'storyboard-grid',
    hasReferenceImage: true,
    targetModel: provider,
  });
}

/** Prompt video 5–10s của một cảnh. */
export function sceneVideoPrompt(t: Record<string, any>, provider: string): string {
  const motion = String(t.motionPrompt || '').trim();
  const description = String(t.prompt || '').trim();
  const line = oneLine(t.narration);
  const hasImage = !!t.imageFileName;
  const content = [
    motion ? `Chuyển động camera & hành động: ${motion}` : '',
    description ? `Mô tả bối cảnh: ${description}` : '',
    ...(line ? [`Lời thoại: "${line}"`, ...spokenRules(t.language)] : []),
  ].filter(Boolean).join('\n');
  return buildVideoGenerationPrompt(content, {
    duration: sceneSeconds(t.duration),
    aspectRatio: videoFormat(t.format),
    mode: hasImage ? 'image-to-video' : 'single',
    hasReferenceImage: hasImage,
    targetModel: provider,
  });
}

export const sceneSeconds = (value: unknown) => Math.max(5, Math.min(10, Math.round(Number(value) || 5)));
