import { navigateTo } from "@/dashboard/navigation";
import { apiBlob } from "@/dashboard/api";
import { createStore } from "@/shared/lib/store";
import { clearDraft, readDraft } from "@/features/planner/composer/draft";
import type { Media, PostFormat, Target } from "@/features/planner/post-model";

export type { Media as ComposerMedia };
/** What the composer opens with. `postId` edits an existing post; everything else seeds a new one. */
export interface ComposerPreset { postId?: string; scheduledAt?: Date; kind?: "post" | "comment"; postUrl?: string; targets?: Target[]; content?: string; media?: Media[]; format?: PostFormat }

/** Handed to the Facebook page (<FacebookPage/>), which picks it up and clears it. */
export const composerRequest = createStore<ComposerPreset | null>(null);

/** Go to the Facebook posting tab, seeded with `preset`. */
export function openComposer(preset: ComposerPreset = {}) {
  const replaces = !preset.postId && Object.values(preset).some((v) => (Array.isArray(v) ? v.length : v));
  if (replaces && readDraft("new")) {
    if (confirm("Đang có bài soạn dở. Thay bằng nội dung mới?")) clearDraft("new");
    else preset = {};
  }
  composerRequest.set(preset);
  navigateTo("post-facebook");
}

/** Same thing; kept for the pages that hand content over (AI writer, research, video lab). */
export const openComposerOnCalendar = openComposer;

/** Fetch same-origin media URLs and turn them into the data-URL attachments the composer takes. */
export const urlsToMedia = (urls: string[]): Promise<Media[]> =>
  Promise.all(urls.map(async (u) => {
    const blob = await apiBlob(u);
    const dataUrl = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
    return { name: u.split("/").pop() ?? "media", type: blob.type, dataUrl };
  }));
