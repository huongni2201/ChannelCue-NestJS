import { z } from 'zod';

export interface SpecSceneInput {
  id: string;
  duration?: number;
  narration: string;
  mediaType: string;
  mediaFileName?: string;
  fitClip?: boolean;
  /** Video sản phẩm: một đoạn gộp lời cả bảng; đây là phần lời của cảnh 1. */
  opening?: string;
}

export interface HookVariant {
  text: string;
  title: string;
}

export function clampVariantCount(n: unknown): number {
  if (typeof n !== 'number' && (typeof n !== 'string' || !n.trim())) return 5;
  const num = Number(n);
  if (!Number.isFinite(num)) return 5;
  return Math.min(10, Math.max(3, Math.round(num)));
}

export function withHook(scenes: SpecSceneInput[], hook: HookVariant): SpecSceneInput[] {
  if (!scenes.length) return [];
  const text = String(hook.text || '').trim();
  const { opening, ...head } = scenes[0];
  const rest = scenes.slice(1).map((s) => ({ ...s }));
  if (typeof opening === 'string' && head.narration.startsWith(opening)) {
    return [{ ...head, narration: `${text} ${head.narration.slice(opening.length).trim()}`.trim() }, ...rest];
  }
  const { duration: _drop, ...first } = head;
  return [{ ...first, narration: text }, ...rest];
}

export const hooksSchema: z.ZodType<{ hooks: HookVariant[] }, unknown> = z.object({
  hooks: z.array(
    z.object({
      text: z.string().trim().min(1, 'thiếu lời thoại hook'),
      title: z.string().trim().min(1, 'thiếu tiêu đề hook').max(40, 'tiêu đề tối đa 40 ký tự'),
    }),
  ).min(1, 'hooks cần ít nhất 1 biến thể'),
});
