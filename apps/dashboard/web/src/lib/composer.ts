import { postToLegacy } from "@/components/legacy-frame";

export interface ComposerMedia { name: string; type: string; dataUrl: string }
export interface ComposerPreset { content?: string; media?: ComposerMedia[]; postId?: string; scheduledAt?: string; kind?: string; postUrl?: string; targets?: unknown }

/** Open the post composer on the calendar page. Until the calendar is ported this drives the old dashboard. */
export function openComposer(preset: ComposerPreset = {}) {
  location.hash = "calendar";
  postToLegacy({ type: "composer", preset });
}

/** Fetch same-origin media URLs and turn them into the data-URL attachments the composer takes. */
export const urlsToMedia = (urls: string[]): Promise<ComposerMedia[]> =>
  Promise.all(urls.map(async (u) => {
    const blob = await (await fetch(u)).blob();
    const dataUrl = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
    return { name: u.split("/").pop() ?? "media", type: blob.type, dataUrl };
  }));
