// Nhờ AI chữ viết prompt tạo video để người dùng tự dán sang Veo, Muse, Kling, Seedance.
// Quy tắc viết rút từ universal-video-skills và seedance-prompt-skill (MIT).
import { z } from 'zod';
import { callAiJson } from './service.mjs';
import { PROMPT_TARGETS, VIDEO_ASPECTS, type PromptTarget } from '../../../shared/video-jobs.js';
import { VIDEO_PROMPT_WRITER_MARK } from '../../infrastructure/video-prompt.js';
import { NO_INVENT_RULE } from '../../infrastructure/business-profile-text.js';

const MAX_CLIPS = 20;

const HINTS: Record<PromptTarget, string> = {
  veo: 'Veo: put each dialogue line inside the timed beat where it is spoken and name the speaker.',
  muse: 'Muse: no negative prompt field, so state the exact number of people and whether there is music or speech.',
  kling: 'Kling: one continuous action and one camera move per clip.',
  seedance: 'Seedance: refer to the attached images as @image1, @image2 and say what each one is for.',
};

const RULES = [
  VIDEO_PROMPT_WRITER_MARK,
  'Bạn viết prompt cho AI tạo video. Prompt viết bằng tiếng Anh, lời thoại giữ tiếng Việt trong ngoặc kép.',
  'Video phải có người và bối cảnh chuyển động thật. Ảnh đính kèm chỉ để tham chiếu nhân vật, sản phẩm, bối cảnh.',
  '"identity": tả một lần, thật cụ thể, từng nhân vật (tuổi, vóc dáng, khuôn mặt, tóc, trang phục), sản phẩm (hình dáng, màu, chất liệu, nhãn) và bối cảnh phải giữ. Trong từng đoạn đừng tả lại các chi tiết này.',
  'Mỗi đoạn là một prompt đầy đủ, mỗi mục một dòng, theo thứ tự:',
  'Shot: cỡ cảnh, góc máy, đúng một chuyển động máy (máy đứng yên thì ghi "locked off").',
  'Action: hành động nhìn thấy được theo mốc giây (0-3s, 3-6s...), mỗi mốc dưới 5 giây, động từ cụ thể, có cả chuyển động của người và của bối cảnh. Không tả cảm xúc trừu tượng.',
  'Lighting and style: nguồn sáng, hướng, thời điểm, bảng màu. Mọi đoạn dùng chung một phong cách.',
  'Audio: lời thoại kèm người nói, tiếng động, âm nền.',
  'Continuity: đoạn bắt đầu nối từ đâu và kết thúc ở trạng thái nào.',
  'Avoid: lỗi cụ thể cần tránh (morphing face, extra fingers, warped product label, gibberish text...).',
  'Không dùng từ rỗng như "cinematic, 8k, masterpiece".',
  NO_INVENT_RULE,
].join('\n');

export interface PromptRequest {
  idea?: string;
  target?: string;
  aspectRatio?: string;
  durationSec?: number;
  audio?: string;
  files?: string[];
}

const badRequest = (message: string) => Object.assign(new Error(message), { status: 400 });

/** Trả một văn bản duy nhất gồm mọi đoạn, sẵn để sao chép. */
export async function writeVideoPrompt(request: PromptRequest): Promise<string> {
  const idea = String(request.idea || '').trim().slice(0, 8000);
  const files = (request.files ?? []).slice(0, 4);
  if (!idea && !files.length) throw badRequest('Nhập ý tưởng hoặc tải ảnh tham chiếu trước');
  const target = Object.hasOwn(PROMPT_TARGETS, String(request.target)) ? request.target as PromptTarget : 'veo';
  const aspect = (VIDEO_ASPECTS as readonly string[]).includes(String(request.aspectRatio)) ? String(request.aspectRatio) : '9:16';
  const total = Math.max(1, Math.round(Number(request.durationSec) || 8));
  const { clipSec } = PROMPT_TARGETS[target];
  const count = Math.ceil(total / clipSec);
  if (count > MAX_CLIPS) throw badRequest(`Video dài tối đa ${MAX_CLIPS * clipSec} giây với ${PROMPT_TARGETS[target].label}`);
  // Chia phần dư cho các đoạn đầu để tổng đúng thời lượng yêu cầu (20s / 3 đoạn = 7 + 7 + 6).
  const seconds = Array.from({ length: count }, (_, i) => Math.floor(total / count) + (i < total % count ? 1 : 0));
  const audio = request.audio === 'none' ? 'Không tiếng: không lời thoại, không nhạc.' : 'Có tiếng.';

  const schema = z.object({
    identity: z.string().trim().min(1, 'thiếu identity'),
    clips: z.array(z.object({ prompt: z.string().trim().min(1, 'prompt rỗng') })).length(count, `cần đúng ${count} đoạn trong clips`),
  });
  const parsed = await callAiJson(
    `${RULES}\n${HINTS[target]}\nTrả về JSON {"identity":"...","clips":[{"prompt":"..."}]} với đúng ${count} đoạn, nối tiếp nhau thành một video.`,
    `Ý tưởng: ${idea || '(dựa vào ảnh tham chiếu)'}\nTỉ lệ ${aspect}, tổng ${total} giây, các đoạn dài lần lượt ${seconds.join(', ')} giây. ${audio}\nSố ảnh tham chiếu đính kèm: ${files.length}.`,
    files,
    schema,
  ) as z.infer<typeof schema>;

  const head = files.length ? 'Attach the same reference images, in the same order, to every clip.\n\n' : '';
  return head + parsed.clips.map((clip, i) =>
    `=== Clip ${i + 1}/${count} · ${seconds[i]}s · ${aspect} ===\nIdentity (keep identical in every clip): ${parsed.identity}\n${clip.prompt}`,
  ).join('\n\n');
}
