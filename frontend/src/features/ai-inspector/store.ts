// Trạng thái Playground và So sánh sống qua việc đổi view; chỉ nằm trong bộ nhớ trang.
import type { PlaygroundDraft, PlaygroundResult } from "@shared/ai-inspector";
import { createStore } from "@/shared/lib/store";
import type { Snapshot } from "./compare";
import type { SourceKey } from "./playground-draft";

/** Nguồn của bản sao: một trace, hoặc cấu hình hiện tại của scope; `override` đè lên bản máy chủ trả về. */
export interface Seed { traceId?: string; scope?: string; override?: Partial<PlaygroundDraft> }

export interface PlaygroundState {
  seed: Seed;
  original: PlaygroundDraft | null;
  draft: PlaygroundDraft | null;
  notes: string[];
  off: SourceKey[];
  mockResponse: string;
  result: { value: PlaygroundResult; draft: PlaygroundDraft } | null;
  /** Đổi khi "Đặt lại" để các ô nhập nạp lại chữ. */
  revision: number;
}

const fresh = (seed: Seed): PlaygroundState => ({ seed, original: null, draft: null, notes: [], off: [], mockResponse: "", result: null, revision: 0 });

export const playgroundStore = createStore<PlaygroundState>(fresh({ scope: "chat-hub.persona" }));
export const seedPlayground = (seed: Seed) => playgroundStore.set(fresh(seed));

export const compareStore = createStore<{ a: Snapshot | null; b: Snapshot | null }>({ a: null, b: null });
export const setCompareSide = (side: "a" | "b", snapshot: Snapshot | null) => compareStore.set((s) => ({ ...s, [side]: snapshot }));
