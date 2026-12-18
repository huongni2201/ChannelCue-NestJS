import { z } from 'zod';

export interface SpecSceneInput {
  id: string;
  duration?: number;
  narration: string;
  mediaType: string;
  mediaFileName?: string;
  fitClip?: boolean;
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
  const { duration: _drop, ...first } = scenes[0];
  return [
    { ...first, narration: String(hook.text || '').trim() },
    ...scenes.slice(1).map((s) => ({ ...s })),
  ];
}

export const hooksSchema: z.ZodType<{ hooks: HookVariant[] }, z.ZodTypeDef, unknown> = z.object({
  hooks: z.array(
    z.object({
      text: z.string().trim().min(1, 'thiếu lời thoại hook'),
      title: z.string().trim().min(1, 'thiếu tiêu đề hook').max(40, 'tiêu đề tối đa 40 ký tự'),
    }),
  ).min(1, 'hooks cần ít nhất 1 biến thể'),
});
