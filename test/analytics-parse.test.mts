import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assertComplete, parseCsv, parseDateCell, parseTikTokFiles } from '../dist/backend/modules/social/analytics/tiktok-parse.js';

const fixture = (lang: string) => readdirSync(new URL(`./fixtures/tiktok/${lang}/`, import.meta.url))
  .map((name) => ({ name, data: readFileSync(new URL(`./fixtures/tiktok/${lang}/${name}`, import.meta.url)) }));
const EXPORTED = new Date(2026, 10, 25);   // 25/11/2026 theo giờ máy

test('parseCsv bỏ BOM và ra đúng 1 ô cho tiêu đề có ngoặc kép, phẩy, xuống dòng, emoji', () => {
  const text = '﻿"Time","Video title"\r\n"November 25","Có ""ngoặc"", phẩy\nvà dòng mới 🌷"\r\n';
  assert.deepEqual(parseCsv(text), [['Time', 'Video title'], ['November 25', 'Có "ngoặc", phẩy\nvà dòng mới 🌷']]);
});

test('parseDateCell đọc ngày tiếng Anh và tiếng Việt, suy năm theo ngày xuất', () => {
  assert.equal(parseDateCell('November 25', EXPORTED), '2026-11-25');
  assert.equal(parseDateCell('25 tháng Mười Một', EXPORTED), '2026-11-25');
  assert.equal(parseDateCell('26 tháng Chín', EXPORTED), '2026-09-26');
  assert.equal(parseDateCell('4 tháng Mười', EXPORTED), '2026-10-04');
});

test('parseDateCell: xuất ngày 2/1 thì dòng 30 tháng Mười Hai là năm trước', () => {
  const jan2 = new Date(2027, 0, 2);
  assert.equal(parseDateCell('30 tháng Mười Hai', jan2), '2026-12-30');
  assert.equal(parseDateCell('December 30', jan2), '2026-12-30');
  assert.equal(parseDateCell('2 tháng Một', jan2), '2027-01-02');
});

test('parseDateCell ném lỗi khi thiếu ngày hoặc không đọc được', () => {
  assert.throws(() => parseDateCell('tháng Mười Một', EXPORTED), /Không đọc được ngày: tháng Mười Một/);
  assert.throws(() => parseDateCell('25/11', EXPORTED), /Không đọc được ngày/);
  assert.throws(() => parseDateCell('', EXPORTED), /Không đọc được ngày/);
});

test('bộ CSV tiếng Anh và tiếng Việt đọc ra cùng một kết quả', () => {
  const en = parseTikTokFiles(fixture('en'), EXPORTED);
  const vi = parseTikTokFiles(fixture('vi'), EXPORTED);
  assert.deepEqual(vi, en);
});

test('parseTikTokFiles: giá trị cố định từ bộ fixture', () => {
  const b = parseTikTokFiles(fixture('en'), EXPORTED);
  const at = (day: string, metric: string) => b.daily.find((d) => d.day === day && d.metric === metric)?.value;
  assert.equal(at('2026-11-07', 'views'), 200);
  assert.equal(at('2026-11-07', 'likes'), 15);
  assert.equal(at('2026-09-26', 'followers'), undefined, 'ô undefined phải bị bỏ, không thành 0');
  assert.equal(at('2026-09-26', 'views'), 0);
  assert.equal(b.posts.length, 7);
  assert.equal(b.posts[0].id, '7704155968736627969');
  assert.equal(b.posts[0].views, 328);
  assert.equal(b.posts[0].postedOn, '2026-11-04');
  assert.equal(b.posts[0].takenOn, '2026-11-25');
  assert.equal(b.breakdown.find((x) => x.kind === 'territory' && x.key === 'VN')?.value, 0.182);
  assert.ok(b.breakdown.some((x) => x.kind === 'active_hour' && x.key === '2026-11-18:00'));
  assert.ok(b.breakdown.some((x) => x.kind === 'gender' && x.key === 'Female'));
  assert.deepEqual(b.warnings, []);
});

test('parseTikTokFiles: header sai ném lỗi nêu tên file', () => {
  const files = fixture('en').map((f) => f.name === 'Overview.csv' ? { ...f, data: Buffer.from('"Ngày","Lượt xem"\n"1","2"\n') } : f);
  assert.throws(() => parseTikTokFiles(files, EXPORTED), /Cột lạ trong Overview\.csv/);
});

test('parseTikTokFiles: Content.csv chỉ có header cho posts rỗng, file lạ vào warnings', () => {
  const header = readFileSync(new URL('./fixtures/tiktok/en/Content.csv', import.meta.url), 'utf8').split('\n')[0] + '\n';
  const files = [{ name: 'Content.csv', data: Buffer.from(header) }, { name: 'Moi.csv', data: Buffer.from('a,b\n') }];
  const b = parseTikTokFiles(files, EXPORTED);
  assert.deepEqual(b.posts, []);
  assert.equal(b.warnings.length, 1);
  assert.match(b.warnings[0], /Moi\.csv/);
});

test('parseTikTokFiles: ô ngày không đọc được làm cả lần nhập thất bại', () => {
  const files = fixture('en').map((f) => f.name === 'Overview.csv'
    ? { ...f, data: Buffer.from('﻿"Date","Video Views","Profile Views","Likes","Comments","Shares"\n"xx","1","1","1","1","1"\n') } : f);
  assert.throws(() => parseTikTokFiles(files, EXPORTED), /Không đọc được ngày: xx/);
});

test('assertComplete: đủ 7 CSV thì qua; thiếu hoặc đổi tên thì ném lỗi không retry nêu tên file thiếu', () => {
  assert.doesNotThrow(() => assertComplete(fixture('en')));
  const renamed = fixture('en').map((f) => f.name === 'FollowerHistory.csv' ? { ...f, name: 'FollowerHistory2.csv' } : f);
  assert.throws(() => assertComplete(renamed), (e: Error & { retryable?: boolean }) => /TikTok không trả đủ file.*FollowerHistory\.csv/.test(e.message) && e.retryable === false);
  assert.throws(() => assertComplete([]), /thiếu 7 file/);
});

test('parseDateCell: đồng hồ máy chậm hơn ngày của TikTok 1–2 ngày vẫn ra đúng năm', () => {
  assert.equal(parseDateCell('November 25', new Date(2026, 10, 24, 23, 0)), '2026-11-25');
  assert.equal(parseDateCell('26 tháng Mười Một', new Date(2026, 10, 24)), '2026-11-26');
  assert.equal(parseDateCell('January 1', new Date(2026, 11, 31, 23, 0)), '2027-01-01');
  assert.equal(parseDateCell('November 28', new Date(2026, 10, 24)), '2025-11-28', 'xa hơn 2 ngày thì vẫn là năm trước');
});
