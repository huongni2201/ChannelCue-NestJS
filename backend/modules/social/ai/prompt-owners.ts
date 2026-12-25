// Prompt sửa được của Social, đăng ký cho AI Inspector. Đọc/ghi qua đúng đường lưu hiện có; xem trước không gọi AI.
import type { PlaygroundDraft } from "../../../../shared/ai-inspector.js";
import { registerPromptOwner, type PromptOwner, type PromptPreview } from "../../../infrastructure/ai-trace/index.js";
import { outreachPrompt } from "../social/outreach-drafting.js";
import { getSettings, saveSettings } from "../social/outreach-settings.js";
import * as javis from "./javis.js";
import { askWebChatMessages, resolveTextPurpose, type ChatMessage } from "./webchat/run.js";

type Built = { messages: ChatMessage[]; segments: () => PromptPreview["segments"] };

const NO_TOOLS = "Gửi qua trang chat hoặc agy đã cấu hình: model và trần token do nơi đó quyết định.";

function preview(built: Built, notes: string[]): PromptPreview {
  return { request: { messages: built.messages }, segments: built.segments(), notes: [NO_TOOLS, ...notes], provider: "webchat", model: resolveTextPurpose("write") };
}

async function run(built: Built, notes: string[]) {
  const answer = await askWebChatMessages(built.messages, { purpose: resolveTextPurpose("write"), timeoutMs: 180_000, segments: built.segments });
  return { ...preview(built, notes), response: String(answer.text || "").trim(), inputTokens: null, outputTokens: null };
}

const chatbot = (draft: Partial<PlaygroundDraft>) => javis.chatPrompt(
  [...(draft.history ?? []).slice(-(draft.historyLimit ?? 11) || Infinity), { role: "user", content: draft.message ?? "" }],
  draft.persona ?? String(javis.brain().chatbot.persona || ""),
);

const outreach = (draft: Partial<PlaygroundDraft>) => outreachPrompt(
  { author: draft.senderName || "Khách thử", text: draft.message ?? "" },
  { ...getSettings(), ...(draft.persona !== undefined && { aiPrompt: draft.persona }) },
);

const CHATBOT: PromptOwner = {
  id: "social.chatbot-persona", label: "Giọng điệu chatbot Social", botId: "social", maxLength: 1000, sourceType: "social.chatbot.persona",
  description: "Cách xưng hô/giọng của chatbot và gợi ý trả lời bên Social.",
  read: () => String(javis.brain().chatbot.persona || ""),
  write: (content) => { javis.saveChatbot({ persona: content }); },
  defaults: () => ({ persona: String(javis.brain().chatbot.persona || ""), historyLimit: 11 }),
  preview: async (draft) => preview(chatbot(draft), []),
  live: (draft) => run(chatbot(draft), []),
};

const OUTREACH: PromptOwner = {
  id: "social.outreach-prompt", label: "Prompt soạn tin tiếp thị", botId: "social", maxLength: 4000, sourceType: "social.outreach.aiPrompt",
  description: "Yêu cầu riêng cho AI khi soạn tin chào khách. Để trống thì dùng mẫu mặc định. Ô tin nhắn đóng vai bài viết của khách.",
  read: () => String(getSettings().aiPrompt || ""),
  write: (content) => { saveSettings({ aiPrompt: content }); },
  defaults: () => ({ persona: String(getSettings().aiPrompt || "") }),
  preview: async (draft) => preview(outreach(draft), ["Lịch sử, tài liệu và bộ nhớ không được dùng ở prompt này."]),
  live: (draft) => run(outreach(draft), []),
};

export function registerSocialPrompts() {
  const undo = [CHATBOT, OUTREACH].map(registerPromptOwner);
  return () => undo.forEach((remove) => remove());
}
