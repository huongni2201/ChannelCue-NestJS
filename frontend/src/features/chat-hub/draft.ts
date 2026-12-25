import type { BotConfig, FacebookPage } from "./types";

// Form state for "Connections" + "Reply settings". Inputs hold strings/booleans; `draftToConfigPayload` converts back to what /api/cau-hinh expects.
export interface Draft {
  enabled: boolean; apiKey: string; model: string; persona: string; maxOutputTokens: string; fallbackModel: string; timeoutSeconds: string;
  activeHours: string; afterHoursReply: string; onErrorReply: string; askOwnerWhenUnsure: boolean; waitingReply: string; quickReplies: string;
  zaloReplyInGroups: boolean; zaloMentionName: string;
  oaAppId: string; oaAppSecret: string; oaWebhookSecret: string; oaRefreshToken: string; oaVerifyContent: string; oaVerifyFileName: string;
  fbAppSecret: string; fbPages: FacebookPage[];
  tgToken: string; tgReplyInGroups: boolean; tgMentionName: string;
  widgetName: string; widgetColor: string; widgetGreeting: string;
  wooUrl: string; wooKey: string; wooSecret: string;
}
export type DraftTextKey = { [K in keyof Draft]: Draft[K] extends string ? K : never }[keyof Draft];
export type DraftFlagKey = { [K in keyof Draft]: Draft[K] extends boolean ? K : never }[keyof Draft];

const QUICK_REPLY_SEPARATOR = "=>";

export const configToDraft = (config: BotConfig): Draft => ({
  enabled: config.enabled, apiKey: config.apiKey, model: config.model, persona: config.persona,
  maxOutputTokens: String(config.maxOutputTokens), fallbackModel: config.fallbackModel || "", timeoutSeconds: String(config.timeoutSeconds || 12),
  activeHours: config.activeHours, afterHoursReply: config.afterHoursReply, onErrorReply: config.onErrorReply, askOwnerWhenUnsure: !!config.askOwnerWhenUnsure, waitingReply: config.waitingReply || "",
  quickReplies: (config.quickReplies || []).map((q) => `${q.when} ${QUICK_REPLY_SEPARATOR} ${q.reply}`).join("\n"),
  zaloReplyInGroups: config.zalo.replyInGroups, zaloMentionName: config.zalo.mentionName,
  oaAppId: config.zaloOA.appId || "", oaAppSecret: config.zaloOA.secretKey || "", oaWebhookSecret: config.zaloOA.oaSecretKey || "", oaRefreshToken: config.zaloOA.refreshToken || "",
  oaVerifyContent: config.zaloOA.verifyContent || "", oaVerifyFileName: config.zaloOA.verifyFileName || "",
  fbAppSecret: config.facebook.appSecret || "", fbPages: (config.facebook.pages || []).map((page) => ({ ...page })),
  tgToken: config.telegram.token, tgReplyInGroups: config.telegram.replyInGroups, tgMentionName: config.telegram.mentionName,
  widgetName: config.web?.name || "", widgetColor: config.web?.color || "#2f9e44", widgetGreeting: config.web?.greeting || "",
  wooUrl: config.woocommerce?.url || "", wooKey: config.woocommerce?.consumerKey || "", wooSecret: config.woocommerce?.consumerSecret || "",
});

export const draftToConfigPayload = (draft: Draft, current: { ignoreList?: unknown[] } | undefined) => ({
  enabled: draft.enabled, apiKey: draft.apiKey, model: draft.model, persona: draft.persona, maxOutputTokens: +draft.maxOutputTokens,
  fallbackModel: draft.fallbackModel, timeoutSeconds: +draft.timeoutSeconds,
  activeHours: draft.activeHours, afterHoursReply: draft.afterHoursReply, onErrorReply: draft.onErrorReply, askOwnerWhenUnsure: draft.askOwnerWhenUnsure, waitingReply: draft.waitingReply,
  quickReplies: draft.quickReplies.split("\n").map((line) => line.split(QUICK_REPLY_SEPARATOR)).filter((parts) => parts.length === 2)
    .map(([when, reply]) => ({ when: when.trim(), reply: reply.trim() })),
  ignoreList: current?.ignoreList || [],
  zalo: { replyInGroups: draft.zaloReplyInGroups, mentionName: draft.zaloMentionName },
  zaloOA: { appId: draft.oaAppId, secretKey: draft.oaAppSecret, oaSecretKey: draft.oaWebhookSecret, refreshToken: draft.oaRefreshToken, verifyContent: draft.oaVerifyContent, verifyFileName: draft.oaVerifyFileName },
  facebook: { appSecret: draft.fbAppSecret, pages: draft.fbPages },
  telegram: { token: draft.tgToken, replyInGroups: draft.tgReplyInGroups, mentionName: draft.tgMentionName },
  web: { name: draft.widgetName, color: draft.widgetColor, greeting: draft.widgetGreeting },
  woocommerce: { url: draft.wooUrl, consumerKey: draft.wooKey, consumerSecret: draft.wooSecret },
});
