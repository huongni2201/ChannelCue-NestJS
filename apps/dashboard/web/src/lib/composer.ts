import { apiBlob } from "@/lib/api";
import { createStore } from "@/lib/store";
import type { Media, PostFormat, Target } from "@/tabs/planner/post-model";

export type { Media as ComposerMedia };
/** What the composer opens with. `postId` edits an existing post; everything else seeds a new one. */
export interface ComposerPreset { postId?: string; scheduledAt?: Date; kind?: "post" | "comment"; postUrl?: string; targets?: Target[]; content?: string; media?: Media[]; format?: PostFormat }

/** The dialog is mounted once in the shell (<ComposerHost/>) and watches this. */
export const composerRequest = createStore<ComposerPreset | null>(null);

/** Open the post composer on top of the current page. */
export function openComposer(preset: ComposerPreset = {}) {
  composerRequest.set(preset);
}

/** Same, but first go to the calendar (used by pages that hand content over: AI writer, research, video lab). */
export function openComposerOnCalendar(preset: ComposerPreset = {}) {
  location.hash = "calendar";
  openComposer(preset);
}

/** Fetch same-origin media URLs and turn them into the data-URL attachments the composer takes. */
export const urlsToMedia = (urls: string[]): Promise<Media[]> =>
  Promise.all(urls.map(async (u) => {
    const blob = await apiBlob(u);
    const dataUrl = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
    return { name: u.split("/").pop() ?? "media", type: blob.type, dataUrl };
  }));
