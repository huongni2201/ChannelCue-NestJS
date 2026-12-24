import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toText } from '../tools/tour-xlsx-to-txt.mjs';

const header = ['Mã', 'Tên', 'Nhóm', 'Thời gian', 'Giá', 'Ngày khởi hành', 'Ghi chú', 'Lịch trình tóm tắt'];
const sheets = [
  { sheet: 'Tour', data: [
    header,
    ['VIDU01', 'Tour ví dụ', 'Hè', '1 ngày', 1000, '', '', ''],
    ['T01', 'Đại Lý - Côn Minh', 'Tết', '4N4Đ', 8790000, '06/02/2027', 'Có yến tiệc', 'Ngày 1. Đi bộ '.repeat(40)],
    ['T02', 'Đại Lý - Côn Minh', 'Tết', '4N4Đ', 7390000, new Date('2027-02-11T00:00:00Z'), 'Không yến tiệc', ''],
  ] },
  { sheet: 'Thông tin chung', data: [['Mục', 'Nội dung'], ['Hotline', '0900.000.000'], ['Website', null]] },
];
const lines = toText(sheets).trim().split('\n');

test('bảng tour đổi ra dòng: giá đi cùng biến thể tour, ô ngày ra ngày', () => {
  assert.ok(lines.includes('Tết: Đại Lý - Côn Minh 4N4Đ (Không yến tiệc): khởi hành 11/02/2027, giá 7.390.000đ/khách'));
  assert.ok(lines.includes('Hotline: 0900.000.000'));
});

test('danh sách tour gộp biến thể, lấy giá thấp nhất và bỏ dòng ví dụ', () => {
  assert.ok(lines.includes('Danh sách tour Tết: tour Đại Lý - Côn Minh 4N4Đ từ 7.390.000đ'));
  assert.ok(!lines.some((l) => l.includes('ví dụ')));
});

test('dòng dài được tách, dòng nào cũng còn tên tour và không có chỗ cắt giữa dòng', () => {
  const long = lines.filter((l) => l.includes('Đi bộ'));
  assert.ok(long.length > 1);
  assert.ok(long.every((l) => l.startsWith('Tết: Đại Lý - Côn Minh 4N4Đ (Có yến tiệc):')));
  assert.ok(lines.every((l) => l.length <= 270 && !l.includes('. ')));
});

test('thiếu cột Tên hoặc Giá thì báo lỗi', () => {
  assert.throws(() => toText([{ sheet: 'Tour', data: [['Mã']] }]), /Tên/);
});
