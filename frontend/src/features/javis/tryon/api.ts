import { api, get } from "@/dashboard/api";
import type { Resolution } from "../../../../../shared/video-script";

export interface TryOnJob {
  id: string;
  modelUrl: string;
  outfitUrl: string;
  aspectRatio: string;
  autoAspect: boolean;
  resolution?: Resolution;
  note: string;
  customPrompt: string;
  prompt: string;
  status: "queued" | "running" | "done" | "error";
  provider?: string;
  url?: string;
  mediaId?: string;
  error?: string;
  createdAt: string;
  doneAt?: string;
}

interface TryOnStatus {
  ready: boolean;
  provider: string;
  providerLabel: string;
  accountLabel: string;
  accountCount: number;
  problem: string;
  providers: { id: string; label: string }[];
}

interface TryOnResponse {
  jobs: TryOnJob[];
  status: TryOnStatus;
  defaultPrompt: string;
}

interface LibraryItem {
  url: string;
  kind: "model" | "outfit" | "result" | "studio";
  label: string;
  createdAt: string;
}

type TryOnInput = Pick<TryOnJob, "modelUrl" | "outfitUrl" | "aspectRatio" | "autoAspect" | "resolution" | "note" | "customPrompt">;

export async function readJobs(signal: AbortSignal) {
  const data = await get<TryOnResponse>("/api/tryon", signal);
  if (!Array.isArray(data?.jobs) || typeof data.status?.ready !== "boolean") throw new Error("Không đọc được lịch sử thay trang phục");
  return data;
}

export async function readLibrary(signal: AbortSignal) {
  const items = await get<LibraryItem[]>("/api/tryon/library", signal);
  if (!Array.isArray(items)) throw new Error("Không đọc được thư viện ảnh");
  return items;
}

export const createJob = (input: TryOnInput) => api<TryOnJob>("POST", "/api/tryon", input);
export const removeJob = (id: string) => api<unknown>("DELETE", "/api/tryon/" + encodeURIComponent(id));

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("không đọc được tệp ảnh"));
    reader.readAsDataURL(file);
  });
}

export async function uploadImageFile(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh PNG, JPG hoặc WEBP");
  }
  if (file.size > 15e6) throw new Error("Ảnh vượt quá 15MB");
  const dataUrl = await fileToDataUrl(file);
  const res = await api<{ url: string }>("POST", "/api/media/upload", { dataUrl });
  return res.url;
}
