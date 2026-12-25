// Làm sạch: che bí mật và thông tin khách, không che giá và mã sản phẩm, không sửa đầu vào. Toàn dữ liệu giả.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRedactor, maskPersonal } from '../dist/backend/infrastructure/ai-trace/redact.js';

const { text, value } = createRedactor();

test('che khoá, token, cookie, mật khẩu, URL, liên hệ, thẻ và địa chỉ trong văn bản', () => {
  const cases: [input: string, secret: string][] = [
    ['Authorization: Bearer abc.def-ghi123456', 'abc.def-ghi123456'],
    ['khoá sk-proj-AbCdEf123456789', 'sk-proj-AbCdEf123456789'],
    ['jwt eyJhbGciOi.eyJzdWIiOiIx.SflKxwRJSMeKKF2QT4', 'SflKxwRJSMeKKF2QT4'],
    ['token a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8', 'a1B2c3D4e5F6g7H8i9J0'],
    ['Cookie: c_user=100012345; xs=42:abcDEF', '100012345'],
    ['gửi kèm xs=42%3AabcDEF; datr=zzz', '42%3AabcDEF'],
    ['mật khẩu: MatKhau!2024', 'MatKhau!2024'],
    ['https://x.test/cb?access_token=abc123&page=2', 'abc123'],
    ['socks5://user:hunter2pass@10.0.0.1:1080', 'hunter2pass'],
    ['bot 123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw', 'AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'],
    ['gọi 0912345678 nhé', '0912345678'],
    ['số +84 912 345 678', '912 345 678'],
    ['SĐT: 091.234.5678', '091.234.5678'],
    ['mail khach.hang@example.com.vn', 'khach.hang@example.com.vn'],
    ['STK 19031234567890 Vietcombank', '19031234567890'],
    ['thẻ 4111 1111 1111 1111', '4111 1111 1111 1111'],
    ['thẻ 4111111111111111', '4111111111111111'],
    ['địa chỉ: số 12 ngõ 5 đường Lê Lợi, phường 3', 'Lê Lợi'],
    ['ship về 45 đường Trần Phú, quận Hải Châu giúp em', 'Trần Phú'],
    ['mình ở phường Bến Nghé, quận 1 đó', 'Bến Nghé'],
    ['Tên khách: Trần Văn Bình, hỏi giá', 'Trần Văn Bình'],
    ['{"ten_nguoi":"Bình Minh","phoneNumber":"x"}', 'Bình Minh'],
  ];
  for (const [input, secret] of cases) assert.ok(!text(input).includes(secret), `${input} → ${text(input)}`);
});

test('không che giá, mã sản phẩm, slug, ngày giờ và câu hỏi thường', () => {
  for (const input of [
    'Giá 199.000đ, combo 1.250.000 VND, tổng 84.900.000đ', 'Mã AT-2024-XL, SKU SP000123, mã vạch 8936012345671',
    'link /ao-thun-nam-cotton-cao-cap-mau-den-size-xl-2024', 'Giao ngày 25/12/2026 lúc 14:30', 'cho em xin địa chỉ nhé', 'max_tokens 600, còn 5 cái',
  ]) assert.equal(text(input), input);
});

test('che theo tên trường, lan sang văn bản tự do và giữ nguyên đầu vào', () => {
  const data = {
    ten_nguoi: 'Lê Thu Hà', ghi_nho: { dia_chi: 'Xóm Đoài', size: 'M' }, apiKey: 'abc', max_tokens: 600, promptTokens: 12,
    headers: { Authorization: 'x', Cookie: 'y' }, 'Địa chỉ': 'nhà số 1', 'SĐT': 912345678, cau: 'Chị Lê Thu Hà ơi, còn ở Xóm Đoài không', image: 'data:image/png;base64,AAAAAAAA',
  };
  const before = structuredClone(data);
  const out = createRedactor([data]).value(data) as Record<string, any>;
  assert.deepEqual(data, before);
  const json = JSON.stringify(out);
  for (const secret of ['Lê Thu Hà', 'Xóm Đoài', 'nhà số 1', '912345678', 'AAAAAAAA', '"abc"']) assert.ok(!json.includes(secret), secret);
  assert.deepEqual([out.max_tokens, out.promptTokens, out.ghi_nho.size === 'M'], [600, 12, false]);
  assert.match(out.image, /data URI image\/png, 6 bytes/);
});

test('đoạn thông tin khách: giữ nhãn, che giá trị', () => {
  assert.equal(maskPersonal('Ghi nhớ:\nsize: M\nthích màu đen'), 'Ghi nhớ:\nsize: [đã ẩn]\n[đã ẩn]');
  assert.equal(maskPersonal('{"size":"M"}'), '{"size":"[đã ẩn]"}');
});

test('chuỗi rất dài không làm biểu thức chính quy chạy quá lâu', () => {
  const started = Date.now();
  for (const long of ['a'.repeat(300_000), '1 '.repeat(100_000), 'abc def '.repeat(30_000), 'a.'.repeat(100_000)]) value({ long });
  assert.ok(Date.now() - started < 5000, `${Date.now() - started}ms`);
});
