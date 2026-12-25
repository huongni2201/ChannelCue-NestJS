// ReplyEngine thật với hộp thư/kho giả trong bộ nhớ và http.post giả: không gọi AI, không gửi tin.
const { http } = await import('../../dist/backend/modules/chat-hub/lib/http.mjs');
const { ReplyEngine } = await import('../../dist/backend/modules/chat-hub/domain/reply-engine.mjs');

export type Posted = { url: string; body: Record<string, unknown>; headers: unknown };

export function mockModel(handler: (body: Record<string, unknown>, n: number) => { status?: number; content?: string } | Error | Promise<{ status?: number; content?: string }> = () => ({ content: 'Dạ còn ạ' })) {
  const calls: Posted[] = [];
  const real = http.post;
  http.post = (async (url: string, body: Record<string, unknown>, options: { headers?: unknown }) => {
    calls.push({ url, body: structuredClone(body), headers: options?.headers });
    const out = await handler(body, calls.length);
    if (out instanceof Error) throw out;
    const status = out.status ?? 200;
    return { status, data: status < 400 ? { choices: [{ message: { content: out.content } }], usage: { prompt_tokens: 30, completion_tokens: 5 } } : { error: { message: 'lỗi ' + status } } };
  }) as never;
  return { calls, restore: () => { http.post = real; } };
}

export function makeEngine(configPatch: Record<string, unknown> = {}, passages: { source: string; text: string; strong?: boolean }[] = [{ source: 'gia.txt', text: 'Cây kim tiền 150.000đ', strong: true }]) {
  const config: Record<string, any> = { enabled: true, apiBaseUrl: 'http://api.test', apiKey: 'sk-live-TEST1111222233334444', model: 'model-a', persona: 'Xưng em.', ...configPatch };
  const messages: { id: number; key: string; role: string; text: string }[] = [];
  const writes: string[] = [];
  const inbox = {
    recordMessage: async (channel: string, contactId: string, o: { role: string; text: string; onSaved?: (id: number) => void }) => {
      writes.push('message');
      messages.push({ id: messages.length + 1, key: `${channel}:${contactId}`, role: o.role, text: o.text });
      o.onSaved?.(messages.length);
      return `${channel}:${contactId}`;
    },
    addNote: async () => { writes.push('note'); },
    isTakenOver: async () => false,
    getConversation: async () => ({}),
    recentMessages: async (key: string, n: number) => messages.filter((m) => m.key === key).slice(-n),
    recentMessagesForTrace: async (key: string, n: number) => messages.filter((m) => m.key === key).slice(-n).map((m) => ({ ...m, sent_at: 1 })),
    lastCustomerMessageId: async () => null,
    readMemory: async () => ({}),
    saveMemory: async (_p: string, m: unknown) => { writes.push('memory'); return m; },
    saveLesson: async () => { writes.push('lesson'); },
  };
  const knowledgeBase = { search: async () => passages, list: async () => [{ name: 'gia.txt', chars: 20, saved_at: 1 }], version: async () => '1' };
  const tickets = { create: async () => ({ ticketNo: 1 }), get: async () => null, close: async () => {} };
  const patchConfig = (p: object) => { Object.assign(config, p); };
  const engine = new ReplyEngine({ getConfig: () => config, patchConfig, knowledgeBase, inbox, logEvent: () => {}, tickets } as never);
  engine.quietMs = 0;
  const sent: unknown[] = [];
  engine.sendVia = async (...a: unknown[]) => { sent.push(a); };
  return { engine, config, patchConfig, messages, writes, sent };
}
