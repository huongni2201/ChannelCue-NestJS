-- Lần đồng bộ thành công cuối và lỗi gần nhất của từng Google Sheet (key = "<id>#<gid>", trùng sheetSource của bản ghi).
CREATE TABLE sheet_sync (
  key text PRIMARY KEY,
  last_ok_at integer,
  last_error text NOT NULL DEFAULT '',
  report text NOT NULL DEFAULT ''   -- JSON kết quả lần nhập thành công cuối (ô giá trống, dòng bỏ qua…)
);
-- Sheet đã có dữ liệu từ trước: chưa biết mới hay cũ cho tới lần đồng bộ đầu tiên.
INSERT INTO sheet_sync(key)
  SELECT DISTINCT json_extract(v, '$.sheetSource') FROM erp WHERE v IS NOT NULL AND json_extract(v, '$.sheetSource') IS NOT NULL;
