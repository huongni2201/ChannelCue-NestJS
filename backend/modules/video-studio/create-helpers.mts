import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { formatBusinessProfile } from '../../infrastructure/business-profile-text.js';
import { buildVideoGenerationPrompt } from '../../infrastructure/video-prompt.js';
import { CLIP_GRID, MAX_CLIPS, PRODUCT_CLIPS, PRODUCT_SECONDS, SHOTS_PER_CLIP, countWords, maxWords, tooManyWords, type ProductSeconds } from '../../../shared/video-script.js';
import { readBusinessProfile } from '../chat-hub/public-api.mjs';

export type GridSize = 2 | 3 | 4 | 5;
export const gridLabelOf = (n: GridSize) => `${n}×${n}`;
export const gridCodeOf = (n: GridSize) => `${n}x${n}`;

export const productSeconds = (value: unknown): ProductSeconds => PRODUCT_SECONDS.find((n) => n === Number(value)) ?? 30;

export function productStoryboardSpec(duration: ProductSeconds) {
  const sheetCount = PRODUCT_CLIPS[duration];
  return {
    gridSize: CLIP_GRID as GridSize,
    sheetCount,
    scenesPerSheet: SHOTS_PER_CLIP,
    expectedScenes: sheetCount * SHOTS_PER_CLIP,
    clipSeconds: duration / sheetCount,
    gridLabel: gridLabelOf(CLIP_GRID),
    gridCode: gridCodeOf(CLIP_GRID),
  };
}

export const sheetIndexOf = (value: unknown) => Math.max(0, Math.min(MAX_CLIPS - 1, Math.trunc(Number(value)) || 0));

/** Hồ sơ shop cho mọi prompt viết lời; "không được nói" luôn đủ. Chưa khai thì rỗng. */
export function shopProfile(): string {
  const text = formatBusinessProfile(readBusinessProfile());
  return text ? `Hồ sơ shop (nền chung; giá và công dụng của sản phẩm này lấy theo thông tin sản phẩm):\n${text}` : '';
}

/** Dòng giới hạn chữ cho lời đọc. */
export const wordLimit = (seconds: number, language?: unknown) =>
  `Lời đọc (hook + body + cta cộng lại) dài tối đa ${maxWords(seconds, language)} chữ để vừa ${seconds} giây. Dài hơn thì bỏ ý phụ, không nén câu.`;

/** Lời dài quá thời lượng thì yêu cầu AI viết lại đúng một lần; lần sau vẫn dài thì nhận, trang hiện cảnh báo để chủ rút. */
export function shortEnough<T extends Record<string, any>>(schema: z.ZodType<T, unknown>, texts: (value: T) => unknown[][], seconds: number, language?: unknown): z.ZodType<T, unknown> {
  let asked = 0;
  // Đếm cả lượt sai cấu trúc: đã hỏi lại một lần rồi thì lời dài không được làm hỏng kết quả.
  return z.preprocess((value) => { asked++; return value; }, schema).superRefine((value, ctx) => {
    if (asked > 1) return;
    texts(value).forEach((parts, i, all) => {
      const words = countWords(...parts);
      if (tooManyWords(words, seconds, language)) ctx.addIssue({ code: 'custom', message: `lời đọc ${all.length > 1 ? `phần ${i + 1} ` : ''}dài ${words} chữ, tối đa ${maxWords(seconds, language)} chữ` });
    });
  });
}

/** Lời của từng clip trong danh sách cảnh. */
export const clipLines = (scenes: { narration?: string | null }[]): unknown[][] =>
  Array.from({ length: Math.ceil(scenes.length / SHOTS_PER_CLIP) }, (_, i) => scenes.slice(i * SHOTS_PER_CLIP, (i + 1) * SHOTS_PER_CLIP).map((s) => s.narration));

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
  if (explicit === 2 || explicit === 3 || explicit === 4 || explicit === 5) return explicit;
  if (PRODUCT_SECONDS.some((n) => n === Number(t.targetDuration)) || scenesLen <= 4) return CLIP_GRID;
  return scenesLen <= 9 ? 3 : 4;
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

// Các clip của một video được tạo riêng: tả cùng một giọng và nhạc để ghép lại không lệch.
const MUSIC = 'the same light acoustic instrumental track in every clip, around 100 BPM, no vocals';

/** AI video tự làm giọng đọc, phụ đề và nhạc theo các dòng "Lời thoại". */
function spokenRules(language: unknown): string[] {
  const name = language === 'en' ? 'English' : 'Vietnamese';
  return [
    `Audio: ${name} voice-over reading every "Lời thoại" line verbatim and in order. Use the same narrator in every clip: a ${name} woman about 30, warm clear voice, medium pace, neutral accent. Underneath: ${MUSIC}, kept low, and natural action sounds.`,
    `Captions: burn in ${name} subtitles that match the voice-over word for word, large and easy to read near the bottom, with correct spelling and diacritics. Add no other on-screen text or price tags. Keep text already printed on the product.`,
  ];
}

/** Prompt video của một bảng storyboard. `hasEditor`: Antigravity sẽ thêm lời đọc và phụ đề sau, clip phải sạch. */
export function sheetVideoPrompt(t: Record<string, any>, provider: string, hasEditor: boolean): string {
  const scenesIn = Array.isArray(t.scenes) ? t.scenes : [];
  const gridSize = resolveGridSize(t, scenesIn.length);
  const scenes = scenesIn.slice(0, gridSize * gridSize);
  const topic = String(t.topic || '').trim().slice(0, 200);
  const sheetIndex = sheetIndexOf(t.sheetIndex);
  const clips = Math.max(1, Math.min(MAX_CLIPS, Math.trunc(Number(t.sheetCount)) || 1));
  const manyScenes = t.imageUse === 'scenes';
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
    `${manyScenes ? 'Video ngắn' : 'Video quảng cáo sản phẩm'}${topic ? ` "${topic}"` : ''}.`,
    `Ảnh đính kèm là storyboard lưới ${gridCodeOf(gridSize)} (${gridSize * gridSize} khung, đọc từ trái sang phải, từ trên xuống dưới). Video phải đi lần lượt qua đúng ${scenes.length} shot theo thứ tự, giữ nguyên ${manyScenes ? 'nơi chốn, người, đồ vật' : 'sản phẩm'}, màu sắc, bố cục và ánh sáng của từng khung.`,
    ...(clips > 1 ? [`This is clip ${sheetIndex + 1} of ${clips} of one ${manyScenes ? 'video' : 'ad'}; the clips are generated separately and joined in order. ${manyScenes ? 'Each shot may be a different place: keep the place, people and light of its own storyboard panel.' : 'Keep the same product, people, location, light and color grade as the storyboard.'} ${sheetIndex + 1 < clips ? 'End on a clean cut, with no outro and no fade.' : `End on the final ${manyScenes ? 'storyboard' : 'product'} shot.`}`] : []),
    ...(sheetIndex === 0 ? ['Shot 1 is the hook: clear subject movement from the very first frame.'] : []),
    'If a person appears, keep the same face, hair, body, outfit and accessories in every shot unless a shot changes them.',
    ...(spoken ? spokenRules(t.brief?.language) : [
      `Audio: ${MUSIC}, and natural action sounds. No voice-over, no dialogue.`,
      `No on-screen text, captions or price tags, even if a shot mentions them${hasEditor ? '; they are added in editing' : ''}. Keep text already ${manyScenes ? 'visible in the storyboard' : 'printed on the product'}.`,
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
