// Đo truy xuất trên tập giả lập (test/fixtures/rag-eval.json). Sau `npm run build`:
//   node test/rag-eval.mts [--split tune|eval] [--scale 1000] [--model <thư mục model>]
//   node test/rag-eval.mts --calibrate --model <thư mục model>   → gợi ý ngưỡng, chỉ dùng tập tune
// Không có --model chỉ đo FTS. Chỉ đo truy xuất, không gọi AI sinh câu trả lời.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { initDb, closeDb } = await import('../dist/backend/infrastructure/db.js');
const { runMigrations } = await import('../dist/backend/infrastructure/migrate.js');
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { KnowledgeBase } = await import('../dist/backend/modules/chat-hub/domain/knowledge-base.mjs');
const { RagEngine, fuse, keepStrong, noDiacritics } = await import('../dist/backend/modules/chat-hub/domain/hybrid-search.mjs');
const { load } = await import('../dist/backend/modules/chat-hub/domain/rag-onnx.mjs');

const { values: args } = parseArgs({ options: { split: { type: 'string', default: 'eval' }, scale: { type: 'string', default: '0' }, model: { type: 'string' }, calibrate: { type: 'boolean', default: false } } });
if (args.calibrate) args.split = 'tune';
type Intent = { id: string; split: string; expect: string; questions: [string, string][] };
const data = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/rag-eval.json'), 'utf8')) as { docs: Record<string, string>; intents: Intent[] };
const cases = data.intents.filter((i) => i.split === args.split).flatMap((i) => i.questions.map(([group, q]) => ({ group, q, expect: i.expect })));
if (!cases.length) throw new Error('--split phải là tune hoặc eval');

const dir = mkdtempSync(path.join(os.tmpdir(), 'cc-rag-eval-'));
const file = path.join(dir, 'eval.db');
let peak = 0;
const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 100);
const percentile = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))].toFixed(1);
const share = (n: number, total: number) => total ? `${(100 * n / total).toFixed(1)}%` : '-';

await initDb({ file });
try {
  await runMigrations();
  const db = await openDatabase();
  const kb = new KnowledgeBase(db);
  for (const [name, text] of Object.entries(data.docs)) await kb.save(name, text);
  // Đoạn nhiễu để đo ở kho lớn; mỗi tài liệu ngắn là một đoạn.
  for (let i = 0; i < Number(args.scale) - Object.keys(data.docs).length; i++) await kb.save(`nhieu-${i}`, `Ghi chép nội bộ số ${i}: kiểm kê kệ hàng khu ${i % 97}.`);

  const before = process.memoryUsage().rss;
  let commit = '?';
  try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: import.meta.dirname }).toString().trim(); } catch { /* không có git */ }
  console.log(`${os.cpus()[0].model.trim()} × ${os.cpus().length}, RAM ${(os.totalmem() / 2 ** 30).toFixed(0)} GB, Node ${process.version}, mã ${commit}, tập ${args.split} (${cases.length} câu), ${(await db.get('SELECT count(*) AS n FROM document_chunks')).n} đoạn`);

  async function measure(name: string, search: (q: string) => Promise<{ text: string; strong?: boolean }[]>) {
    const times: number[] = [];
    const hit = new Map<string, [number, number]>();
    const sure = new Map<string, number>();   // theo nhóm: số câu có đoạn mạnh chứa đáp án
    let answerable = 0, top = 0, mrr = 0, missing = 0, falseAnswer = 0, falseSend = 0;
    for (const c of cases) {
      const started = performance.now();
      const found = await search(c.q);
      times.push(performance.now() - started);
      // Tự gửi sai = đoạn mạnh (được vào câu tự gửi) không chứa đáp án.
      const strong = found.filter((p) => p.strong !== false);
      if (strong.length && (!c.expect || !strong.some((p) => p.text.includes(c.expect)))) falseSend++;
      if (!c.expect) { missing++; if (found.length) falseAnswer++; continue; }
      answerable++;
      const rank = found.findIndex((p) => p.text.includes(c.expect));
      if (rank >= 0) { top++; mrr += 1 / (rank + 1); }
      const g = hit.get(c.group) ?? [0, 0];
      hit.set(c.group, [g[0] + (rank >= 0 ? 1 : 0), g[1] + 1]);
      sure.set(c.group, (sure.get(c.group) ?? 0) + (strong.some((p) => p.text.includes(c.expect)) ? 1 : 0));
    }
    console.log(`\n[${name}] đúng top3 ${share(top, answerable)}, MRR@3 ${(mrr / answerable).toFixed(3)}, trả nhầm khi thiếu đáp án ${share(falseAnswer, missing)}, bằng chứng mạnh sai ${falseSend}`);
    console.log('  theo nhóm: ' + [...hit].map(([g, [ok, n]]) => `${g} ${share(ok, n)}`).join(', '));
    console.log('  mạnh đúng: ' + [...hit].map(([g, [, n]]) => `${g} ${sure.get(g)}/${n}`).join(', '));
    console.log(`  câu đầu ${times[0].toFixed(1)} ms; nóng p50 ${percentile(times.slice(1), 0.5)} ms, p95 ${percentile(times.slice(1), 0.95)} ms`);
  }

  // Sweep ngưỡng bằng đúng hàm gộp của app: ưu tiên không trả nhầm hơn FTS, rồi mới đến top3.
  async function calibrate(modelDir: string) {
    const models = await load(modelDir);
    const unit = (v: ArrayLike<number>) => { const a = Array.from(v); const n = Math.hypot(...a); return a.map((x) => x / n); };
    const rows = await db.all('SELECT id, document_name, content FROM document_chunks ORDER BY id');
    const vectors = (await models.embed(rows.map((r) => `${r.document_name.replace(/\.txt$/, '')}\n${r.content}`), 'passage')).map(unit);
    const prepared = [];
    for (const c of cases) {
      let words: any[] = [];
      kb.rag = { search: async (_q: string, keyword: (n: number) => Promise<any[]>) => { words = await keyword(20); return []; } } as never;
      await kb.search(c.q);
      kb.rag = undefined;
      const query = unit((await models.embed([c.q], 'query'))[0]);
      const hits = rows.map((r, i) => ({ id: r.id, source: r.document_name, content: r.content, strong: false, score: query.reduce((s, x, d) => s + x * vectors[i][d], 0) }))
        .sort((a, b) => b.score - a.score).slice(0, noDiacritics(c.q) ? 0 : 20);
      prepared.push({ ...c, words, hits });
    }
    type Ranked = { content: string }[];
    const judge = (results: Ranked[]) => {
      let top = 0, answerable = 0, para = 0, paraN = 0, wrong = 0, missing = 0;
      prepared.forEach((c, i) => {
        if (!c.expect) { missing++; if (results[i].length) wrong++; return; }
        const ok = results[i].slice(0, 3).some((m) => m.content.includes(c.expect)) ? 1 : 0;
        answerable++; top += ok;
        if (c.group === 'paraphrase') { paraN++; para += ok; }
      });
      return { top: top / answerable, para: para / paraN, wrong: wrong / missing };
    };
    const baseline = judge(prepared.map((c) => c.words));
    // Giữ lợi ích (diễn đạt khác ≥ FTS+10 điểm, top3 không kém FTS) rồi lấy mức trả nhầm thấp nhất.
    const keeps = (r: { top: number; para: number }) => Number(r.para >= baseline.para + 0.1 && r.top >= baseline.top);
    const pick = (candidates: number[], results: (t: number) => Ranked[]) => candidates
      .map((t) => ({ t, ...judge(results(t)) }))
      .sort((a, b) => keeps(b) - keeps(a) || a.wrong - b.wrong || b.top - a.top || b.para - a.para || b.t - a.t)[0];
    const fused = (c: (typeof prepared)[number], t: number) => keepStrong(fuse(c.q, c.words, c.hits.filter((h) => h.score >= t)));
    const distinct = (list: number[], digits: number) => [...new Set(list.map((x) => Number(x.toFixed(digits))))];
    const cosine = pick(distinct(prepared.flatMap((c) => c.hits.slice(0, 3).map((h) => h.score)), 3), (t) => prepared.map((c) => fused(c, t)));
    console.log(`\nFTS: top3 ${share(baseline.top, 1)}, trả nhầm ${share(baseline.wrong, 1)}`);
    console.log(`cosine = ${cosine.t} → top3 ${share(cosine.top, 1)}, trả nhầm ${share(cosine.wrong, 1)}`);
    if (models.rerank) {
      const scored: any[] = [];
      for (const c of prepared) {
        const list = fused(c, cosine.t).slice(0, 8);
        // Câu không dấu: app không chấm lại, giữ nguyên danh sách ở mọi ngưỡng.
        const scores = noDiacritics(c.q) ? list.map(() => Infinity) : list.length ? await models.rerank(c.q, list.map((m) => m.content)) : [];
        scored.push(list.map((m, i) => ({ ...m, score: scores[i] })).sort((a, b) => b.score - a.score));
      }
      const rerank = pick(distinct(scored.flatMap((l) => l.slice(0, 3).map((m: any) => m.score)).filter(Number.isFinite), 2), (t) => scored.map((l) => keepStrong(l.filter((m: any) => m.score >= t))));
      console.log(`rerank = ${rerank.t} → top3 ${share(rerank.top, 1)}, trả nhầm ${share(rerank.wrong, 1)}`);
    }
    await models.close?.();
  }

  if (args.calibrate) {
    if (!args.model) throw new Error('--calibrate cần --model');
    await calibrate(path.resolve(args.model));
  } else {
  await measure('FTS', (q) => kb.search(q));

  if (args.model) {
    for (const [name, rerank] of [['vector', false], ['hybrid', false], ['hybrid + rerank', true]] as const) {
      const rag = new RagEngine(db, { dir: path.resolve(args.model), mode: 'hybrid', rerank, timeoutMs: 60_000, rerankTimeoutMs: 60_000 });
      const started = performance.now();
      await rag.start();
      console.log(`\nnạp model + lập chỉ mục phần thiếu: ${((performance.now() - started) / 1000).toFixed(1)} s (${rag.tag})`);
      kb.rag = rag;
      // Vector riêng = hybrid với nhánh từ khoá rỗng.
      await measure(name, name === 'vector' ? (q) => rag.search(q, async () => []) : (q) => kb.search(q));
      await rag.close();
      kb.rag = undefined;
    }
  }
  }
  console.log(`\nRAM đỉnh ${(Math.max(peak, process.memoryUsage().rss) / 2 ** 20).toFixed(0)} MB (tăng ${((Math.max(peak, before) - before) / 2 ** 20).toFixed(0)} MB), DB ${((statSync(file).size + (statSync(file + '-wal', { throwIfNoEntry: false })?.size ?? 0)) / 2 ** 20).toFixed(1)} MB`);
} finally {
  clearInterval(sampler);
  await closeDb();
  rmSync(dir, { recursive: true, force: true });
}
