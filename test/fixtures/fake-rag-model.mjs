// Model giả cho test hybrid: mỗi chiều là một "ý" nhận ra bằng vài từ. Điều khiển qua <dir>/fake.json.
import fs from 'node:fs';
import path from 'node:path';

const CONCEPTS = [
  /đổi|trả|hoàn|không ưng/i,
  /giao|ship|vận chuyển|gửi tới|bưu/i,
  /bảo hành|hỏng|sửa/i,
  /áo|quần|mã/i,
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function load(dir) {
  const opt = JSON.parse(fs.readFileSync(path.join(dir, 'fake.json'), 'utf8'));
  const vector = (text) => {
    if (opt.fail === 'dim') return [1, 0];
    if (opt.fail === 'nan' || text.includes('HỎNG-NAN')) return [NaN, 0, 0, 0, 0];
    const hits = CONCEPTS.map((re) => (re.test(text) ? 1 : 0));
    return [...hits, hits.some(Boolean) ? 0 : 1];
  };
  return {
    key: opt.key ?? 'fake-1',
    dimensions: 5,
    thresholds: opt.thresholds ?? { cosine: 0.5 },
    async embed(texts, kind) {
      fs.appendFileSync(path.join(dir,'started.log'), `${kind}\n`);
      await sleep((kind === 'query' ? opt.queryDelayMs : opt.passageDelayMs) ?? 0);
      // Ghi lại việc đã tính xong để test biết worker làm gì.
      fs.appendFileSync(path.join(dir, 'calls.log'), `${kind}\n`);
      return texts.map(vector);
    },
    ...(opt.rerank && {
      async rerank(question, passages) {
        if (opt.rerank === 'fail') throw new Error('rerank hỏng');
        return passages.map((p) => (p.includes('ƯU TIÊN') ? 2 : p.includes('LOẠI') ? -2 : 1));
      },
    }),
  };
}
