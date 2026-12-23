import type { Page } from "playwright-core";
import { getDb } from "../../../../infrastructure/store.js";
import { openAiSession } from "../../social/browser.js";
import { readAiSettings, type Provider, type WebProvider } from "./settings.js";
import type { WebChatSession } from "./types.js";

type Account = { id: string; platform: string; status?: string; label?: string };
/** Một trình duyệt mỗi tài khoản (một profile chỉ mở được một phiên), dùng chung cho mọi tab của tài khoản đó. */
const live = new Map<string, { session: Promise<WebChatSession>; pages: number }>();
const closing = new Map<string, Promise<unknown>>();
let waiters: (() => void)[] = [];

/** Tài khoản AI cùng loại được dùng (tối đa `aiMaxAccounts`); ưu tiên tài khoản chưa báo lỗi. */
export function aiAccounts(provider: Provider | ""): Account[] {
  const all: Account[] = getDb().accounts.filter((a: Account) => a.platform === provider);
  const good = all.filter((a) => a.status !== "bad" && a.status !== "blocked");
  return (good.length ? good : all).slice(0, readAiSettings(getDb().settings).maxAccounts);
}

/** Số chat chạy được cùng lúc: số tài khoản × số tab mỗi tài khoản. */
export const aiCapacity = (provider: WebProvider) => aiAccounts(provider).length * readAiSettings(getDb().settings).tabs[provider];

async function release(id: string, page?: Page) {
  await page?.close().catch(() => {});
  const e = live.get(id);
  if (e && --e.pages <= 0) {
    live.delete(id);
    const done = e.session.then((s) => s.close()).catch(() => {});
    closing.set(id, done);
    await done;
    if (closing.get(id) === done) closing.delete(id);
  }
  const w = waiters; waiters = []; w.forEach((f) => f());
}

/**
 * Phiên "cân bằng tải": mỗi `newPage()` lấy tab ở tài khoản đang rảnh nhất (tối đa `tabs` tab mỗi tài khoản,
 * kể cả giữa nhiều việc chạy cùng lúc); hết chỗ thì đợi. Tài khoản không mở được bị bỏ qua, còn tài khoản khác thì chạy tiếp.
 */
export function openBalanced(provider: WebProvider, accountId?: string): WebChatSession {
  const ai = readAiSettings(getDb().settings);
  const held: { id: string; page: Page }[] = [];
  const dead = new Set<string>();
  let lastError = "";
  return {
    async newPage() {
      for (;;) {
        const usable = aiAccounts(provider).filter((a) => !dead.has(a.id) && (!accountId || a.id === accountId));
        if (!usable.length) throw new Error(lastError || `chưa có tài khoản ${provider} nào dùng được`);
        const load = (a: Account) => live.get(a.id)?.pages ?? 0;
        const acc = usable.filter((a) => load(a) < ai.tabs[provider]).sort((a, b) => load(a) - load(b))[0];
        if (!acc) { await new Promise<void>((r) => waiters.push(r)); continue; }
        // Giữ chỗ ngay (đồng bộ) trước khi await để hai tab không cùng chiếm một chỗ.
        let e = live.get(acc.id);
        if (!e) {
          e = { session: (closing.get(acc.id) ?? Promise.resolve()).then(() => openAiSession(acc, { headless: ai.headless })), pages: 0 };
          live.set(acc.id, e);
        }
        e.pages++;
        try {
          const page = await (await e.session).newPage();
          held.push({ id: acc.id, page });
          return page;
        } catch (err) {
          dead.add(acc.id);
          lastError = err instanceof Error ? err.message : String(err);
          await release(acc.id); // về 0 thì đóng/bỏ phiên, lần sau mở lại
        }
      }
    },
    async close() {
      await Promise.all(held.splice(0).map((h) => release(h.id, h.page)));
    },
  };
}
