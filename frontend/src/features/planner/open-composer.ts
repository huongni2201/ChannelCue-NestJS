import { navigateTo } from "@/dashboard/navigation";
import { apiBlob } from "@/dashboard/api";
import { createStore } from "@/shared/lib/store";
import { clearDraft, draftKey, readDraft } from "@/features/planner/composer/draft";
import { holdField } from "@/shared/lib/field";
import type { Media, PostFormat, Target } from "@/features/planner/post-model";
import { readDataUrl } from "@/shared/lib/read-data-url";

/** What the composer opens with. `postId` edits an existing post; everything else seeds a new one. */
export interface ComposerPreset { postId?: string; scheduledAt?: Date; kind?: "post" | "comment"; postUrl?: string; targets?: Target[]; content?: string; media?: Media[]; format?: PostFormat }

/** Handed to the Facebook page (<FacebookPage/>), which picks it up and clears it. */
export const composerRequest = createStore<ComposerPreset | null>(null);

/** Preset có mang nội dung (không phải chỉ mở trang soạn). */
export const isSeeded = (preset: ComposerPreset) => Object.values(preset).some((v) => (Array.isArray(v) ? v.length : v));

/** Go to the Facebook posting tab, seeded with `preset`. */
export function openComposer(preset: ComposerPreset = {}) {
  const replaces = !preset.postId && isSeeded(preset);
  if (replaces && readDraft(draftKey("new"))) {
    if (confirm("Đang có bài soạn dở. Thay bằng nội dung mới?")) clearDraft(draftKey("new"));
    else preset = {};
  }
  composerRequest.set(preset);
  navigateTo("post-facebook");
}

/** Same thing; kept for the pages that hand content over (AI writer, research, video lab). */
export const openComposerOnCalendar = openComposer;

/** Fetch same-origin media URLs and turn them into the data-URL attachments the composer takes. */
export async function urlsToMedia(urls: string[]): Promise<Media[]> {
  const sameField = holdField();
  const media = await Promise.all(urls.map(async (u) => {
    const blob = await apiBlob(u);
    const dataUrl = await readDataUrl(blob);
    return { name: u.split("/").pop() ?? "media", type: blob.type, dataUrl };
  }));
  sameField();
  return media;
}
